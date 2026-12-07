import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildVersion } from '@jay-framework/production-build';
import {
    rebuild,
    FilesystemArtifactStore,
    type RouteManifest,
} from '@jay-framework/production-server';
import { setDevLogger, createDevLogger } from '@jay-framework/logger';
import path from 'node:path';
import fs from 'node:fs/promises';

/**
 * DL#256 — a full build is a function of the sources only. Two builds of the same version in a
 * row must not leak the first build's output (generated robots.txt/llms.txt, files deleted from
 * public/, instances dropped from loadParams), and "authored" robots.txt/llms.txt is decided from
 * public/, by both the full build and the incremental rebuild.
 */

const fixtureRoot = path.resolve(__dirname, 'fixtures/two-builds-project');
// Under the package (not os.tmpdir) so the fixture's imports and tsconfig `extends` resolve.
const workRoot = path.resolve(__dirname, '../tmp/two-builds');

const VERSION = '1';

interface BuildResult {
    manifest: RouteManifest;
    frontendDir: string;
    backendDir: string;
}

async function build(projectRoot: string, baseUrl: string): Promise<BuildResult> {
    // Read by the fixture's posts page (see its comment).
    process.env.TWO_BUILDS_PROJECT_ROOT = projectRoot;
    const buildRoot = path.join(projectRoot, 'build');
    const manifest = await buildVersion({
        version: VERSION,
        projectRoot,
        pagesRoot: path.join(projectRoot, 'src/pages'),
        buildRoot,
        concurrency: 2,
        tsConfigFilePath: path.join(projectRoot, 'tsconfig.json'),
        siteBaseUrl: baseUrl,
        site: { name: 'Two Builds', baseUrl },
    });
    const buildDir = path.join(buildRoot, `v${VERSION}`);
    return {
        manifest,
        frontendDir: path.join(buildDir, 'frontend'),
        backendDir: path.join(buildDir, 'backend'),
    };
}

async function freshProject(name: string): Promise<string> {
    const projectRoot = path.join(workRoot, name);
    await fs.rm(projectRoot, { recursive: true, force: true });
    await fs.cp(fixtureRoot, projectRoot, { recursive: true });
    return projectRoot;
}

async function setPosts(projectRoot: string, posts: string[]): Promise<void> {
    await fs.writeFile(path.join(projectRoot, 'posts.json'), JSON.stringify(posts) + '\n');
}

async function exists(p: string): Promise<boolean> {
    return fs
        .access(p)
        .then(() => true)
        .catch(() => false);
}

async function postSlugs(result: BuildResult): Promise<string[]> {
    const route = result.manifest.routes.find((r) => r.pattern === '/posts/[slug]')!;
    const store = new FilesystemArtifactStore(result.backendDir);
    const slugs: string[] = [];
    for await (const ref of store.listInstances(route)) slugs.push(ref.params.slug);
    return slugs.sort();
}

async function sitemapLocs(frontendDir: string): Promise<string[]> {
    const xml = await fs.readFile(path.join(frontendDir, 'sitemap.xml'), 'utf8');
    return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
}

async function llmsUrls(frontendDir: string): Promise<string[]> {
    const md = await fs.readFile(path.join(frontendDir, 'llms.txt'), 'utf8');
    return [...md.matchAll(/\]\((https?:[^)]+)\)/g)].map((m) => m[1]).sort();
}

async function sourceHash(result: BuildResult): Promise<string> {
    const metadata = JSON.parse(
        await fs.readFile(path.join(result.backendDir, 'build-metadata.json'), 'utf8'),
    );
    return metadata.sourceHash;
}

beforeAll(() => {
    setDevLogger(createDevLogger('silent'));
});

afterAll(async () => {
    await fs.rm(workRoot, { recursive: true, force: true });
});

describe('two full builds of the same version (DL#256)', () => {
    let first: BuildResult;
    let second: BuildResult;
    let third: BuildResult;

    beforeAll(async () => {
        const projectRoot = await freshProject('changed');
        first = await build(projectRoot, 'https://old.example');
        // Capture first-build facts before the second build wipes the folder.
        expect(await postSlugs(first)).toEqual(['first', 'second']);
        expect(await exists(path.join(first.frontendDir, 'remove-me.txt'))).toBe(true);

        await setPosts(projectRoot, ['first']);
        await fs.mkdir(path.join(projectRoot, 'src/pages/about'), { recursive: true });
        await fs.copyFile(
            path.join(projectRoot, 'src/pages/page.jay-html'),
            path.join(projectRoot, 'src/pages/about/page.jay-html'),
        );
        await fs.rm(path.join(projectRoot, 'public/remove-me.txt'));

        second = await build(projectRoot, 'https://new.example');
        third = await build(projectRoot, 'https://new.example');
    }, 240_000);

    it('regenerates robots.txt for the new baseUrl', async () => {
        expect(await fs.readFile(path.join(second.frontendDir, 'robots.txt'), 'utf8')).toBe(
            'User-agent: *\nAllow: /\nSitemap: https://new.example/sitemap.xml\n',
        );
    });

    it('regenerates llms.txt with the added route and without the dropped instance', async () => {
        expect(await llmsUrls(second.frontendDir)).toEqual([
            'https://new.example/',
            'https://new.example/about',
            'https://new.example/posts/first',
        ]);
    });

    it('drops a file deleted from public/ and keeps the rest', async () => {
        expect(await exists(path.join(second.frontendDir, 'remove-me.txt'))).toBe(false);
        expect(await fs.readFile(path.join(second.frontendDir, 'keep.txt'), 'utf8')).toBe('kept\n');
    });

    it('drops an instance loadParams no longer returns (cache + sitemap)', async () => {
        expect(await postSlugs(second)).toEqual(['first']);
        expect(await sitemapLocs(second.frontendDir)).toEqual([
            'https://new.example/',
            'https://new.example/about',
            'https://new.example/posts/first',
        ]);
    });

    it('produces the same sourceHash for the same sources', async () => {
        expect(await sourceHash(third)).toBe(await sourceHash(second));
    });
});

describe('author public/robots.txt and public/llms.txt (DL#256)', () => {
    const AUTHOR_ROBOTS = 'User-agent: *\nDisallow: /private\n';
    const AUTHOR_LLMS = '# Authored\n\n> Hand-written llms.txt\n';
    let projectRoot: string;

    beforeAll(async () => {
        projectRoot = await freshProject('authored');
        await fs.writeFile(path.join(projectRoot, 'public/robots.txt'), AUTHOR_ROBOTS);
        await fs.writeFile(path.join(projectRoot, 'public/llms.txt'), AUTHOR_LLMS);
    });

    it('wins on two builds in a row and after a rebuild', async () => {
        const baseUrl = 'https://example.com';
        for (let i = 0; i < 2; i++) {
            const result = await build(projectRoot, baseUrl);
            expect(await fs.readFile(path.join(result.frontendDir, 'robots.txt'), 'utf8')).toBe(
                AUTHOR_ROBOTS,
            );
            expect(await fs.readFile(path.join(result.frontendDir, 'llms.txt'), 'utf8')).toBe(
                AUTHOR_LLMS,
            );
        }

        process.env.TWO_BUILDS_PROJECT_ROOT = projectRoot;
        const rebuilt = await rebuild({
            projectRoot,
            pagesRoot: path.join(projectRoot, 'src/pages'),
            buildRoot: path.join(projectRoot, 'build'),
            version: VERSION,
            target: { mode: 'route', routePattern: '/posts/[slug]', params: { slug: 'first' } },
            tsConfigFilePath: path.join(projectRoot, 'tsconfig.json'),
            siteBaseUrl: baseUrl,
            site: { name: 'Two Builds', baseUrl },
        });
        expect(rebuilt.errors).toEqual([]);
        expect(rebuilt.rebuilt).toBe(1);
        const frontendDir = path.join(projectRoot, 'build', `v${VERSION}`, 'frontend');
        expect(await fs.readFile(path.join(frontendDir, 'llms.txt'), 'utf8')).toBe(AUTHOR_LLMS);
    }, 240_000);
});
