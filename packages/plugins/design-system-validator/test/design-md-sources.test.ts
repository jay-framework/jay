import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
    listDesignMdSeeds,
    listDesignMdTargets,
    readDesignMdSeed,
    readParentDesignMd,
    summarizeDesignMdContent,
    writeDesignMd,
} from '../lib/design-md-sources.js';
import { parseDesignMd } from '../lib/parse-design-md.js';

const FIXTURES = path.join(__dirname, 'fixtures', 'design-md-sources');
const ROOT_DESIGN_MD = fs.readFileSync(path.join(FIXTURES, 'root.DESIGN.md'), 'utf-8');

/** root DESIGN.md (optional) + src/pages/{shop,shop/[slug],about,.hidden}; shop has its own DESIGN.md. */
function makeProject(withRoot = true): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsv-design-md-sources-'));
    for (const page of ['shop/[slug]', 'about', '.hidden']) {
        fs.mkdirSync(path.join(dir, 'src', 'pages', page), { recursive: true });
    }
    if (withRoot) fs.writeFileSync(path.join(dir, 'DESIGN.md'), ROOT_DESIGN_MD);
    fs.writeFileSync(
        path.join(dir, 'src/pages/shop/DESIGN.md'),
        '---\ncolors:\n  sale: "#e11"\n---\n',
    );
    return dir;
}

function read(projectRoot: string, rel: string): string {
    return fs.readFileSync(path.join(projectRoot, rel), 'utf-8');
}

describe('listDesignMdTargets', () => {
    it('lists the root and every page directory with existence and nearest parent', () => {
        expect(listDesignMdTargets(makeProject())).toEqual([
            { dir: '', designMdPath: 'DESIGN.md', exists: true },
            {
                dir: 'src/pages',
                designMdPath: 'src/pages/DESIGN.md',
                exists: false,
                parent: 'DESIGN.md',
            },
            {
                dir: 'src/pages/about',
                designMdPath: 'src/pages/about/DESIGN.md',
                exists: false,
                parent: 'DESIGN.md',
            },
            {
                dir: 'src/pages/shop',
                designMdPath: 'src/pages/shop/DESIGN.md',
                exists: true,
                parent: 'DESIGN.md',
            },
            {
                dir: 'src/pages/shop/[slug]',
                designMdPath: 'src/pages/shop/[slug]/DESIGN.md',
                exists: false,
                parent: 'src/pages/shop/DESIGN.md',
            },
        ]);
    });

    it('omits the project root without a root DESIGN.md (new files go under src/pages)', () => {
        const targets = listDesignMdTargets(makeProject(false));
        expect(targets.map((target) => [target.dir, target.exists, target.parent ?? null])).toEqual(
            [
                ['src/pages', false, null],
                ['src/pages/about', false, null],
                ['src/pages/shop', true, null],
                ['src/pages/shop/[slug]', false, 'src/pages/shop/DESIGN.md'],
            ],
        );
    });
});

describe('summarizeDesignMdContent', () => {
    it('counts tokens per type and previews the instructions', () => {
        expect(summarizeDesignMdContent(ROOT_DESIGN_MD)).toEqual({
            ok: true,
            name: 'Onsko',
            counts: {
                colors: 4,
                typography: 2,
                spacing: 2,
                rounded: 2,
                breakpoints: 1,
                animations: 0,
                components: 1,
            },
            tokenCount: 12,
            removedTokens: [],
            instructionsPreview:
                '# Onsko design system\n\nUse warm neutrals. Never use pure black.',
        });
    });

    it('lists tokens of the replaced file that the new content drops', () => {
        const summary = summarizeDesignMdContent(
            '---\ncolors:\n  bg-primary: "#000"\n---\n',
            ROOT_DESIGN_MD,
        );
        expect(summary.ok && summary.removedTokens).toEqual([
            'colors.bg-surface',
            'colors.text-primary',
            'colors.accent',
            'typography.heading',
            'typography.body',
            'spacing.sm',
            'spacing.md',
            'rounded.none',
            'rounded.card',
            'breakpoints.mobile',
            'components.button-primary',
        ]);
    });

    it('rejects content without frontmatter, without tokens, or with broken YAML', () => {
        expect(
            [
                summarizeDesignMdContent(
                    fs.readFileSync(path.join(FIXTURES, 'no-frontmatter.md'), 'utf-8'),
                ),
                summarizeDesignMdContent('---\nname: Empty\n---\n# Hi\n'),
                summarizeDesignMdContent('---\ncolors: [unclosed\n---\n'),
            ].map((summary) => (summary.ok === false ? summary.reason.split(':')[0] : 'ok')),
        ).toEqual([
            'No YAML frontmatter (--- … ---) with design tokens at the top of the file.',
            'The frontmatter has no tokens (colors, typography, spacing, rounded, …).',
            "The YAML frontmatter doesn't parse",
        ]);
    });
});

describe('writeDesignMd', () => {
    it('creates a page-scoped DESIGN.md as a byte copy of its parent', () => {
        const projectRoot = makeProject();
        const parent = readParentDesignMd(projectRoot, 'src/pages/about');
        expect(writeDesignMd(projectRoot, 'src/pages/about', parent.content)).toEqual({
            designMdPath: 'src/pages/about/DESIGN.md',
            replaced: false,
        });
        expect(read(projectRoot, 'src/pages/about/DESIGN.md')).toEqual(ROOT_DESIGN_MD);
    });

    it('replaces an existing DESIGN.md', () => {
        const projectRoot = makeProject();
        const result = writeDesignMd(projectRoot, 'src/pages/shop', readDesignMdSeed('dark'));
        expect(result).toEqual({ designMdPath: 'src/pages/shop/DESIGN.md', replaced: true });
        expect(read(projectRoot, 'src/pages/shop/DESIGN.md')).toEqual(readDesignMdSeed('dark'));
    });

    it('creates src/pages/DESIGN.md in a project without one, and refuses a new root DESIGN.md', () => {
        const projectRoot = makeProject(false);
        writeDesignMd(projectRoot, 'src/pages', readDesignMdSeed('neutral'));
        expect(read(projectRoot, 'src/pages/DESIGN.md')).toEqual(readDesignMdSeed('neutral'));
        expect(() => writeDesignMd(projectRoot, '', readDesignMdSeed('neutral'))).toThrow(
            'Not a DESIGN.md location of this project: (root)',
        );
    });

    it('writes nothing for an unknown location or content without tokens', () => {
        const projectRoot = makeProject();
        expect(() => writeDesignMd(projectRoot, '../outside', readDesignMdSeed('warm'))).toThrow(
            'Not a DESIGN.md location of this project: ../outside',
        );
        expect(() =>
            writeDesignMd(projectRoot, 'src/pages/.hidden', readDesignMdSeed('warm')),
        ).toThrow('Not a DESIGN.md location of this project: src/pages/.hidden');
        expect(() => writeDesignMd(projectRoot, 'src/pages/shop', '# no tokens\n')).toThrow(
            'Not written: No YAML frontmatter',
        );
        expect(read(projectRoot, 'src/pages/shop/DESIGN.md')).toEqual(
            '---\ncolors:\n  sale: "#e11"\n---\n',
        );
    });
});

describe('bundled seeds', () => {
    it('lists the seeds shipped in the package, each a valid DESIGN.md', () => {
        const seeds = listDesignMdSeeds();
        expect(seeds.map((seed) => [seed.id, seed.title])).toEqual([
            ['bold', 'Bold'],
            ['dark', 'Dark'],
            ['editorial', 'Editorial'],
            ['nature', 'Nature'],
            ['neutral', 'Neutral'],
            ['playful', 'Playful'],
            ['tech', 'Tech'],
            ['warm', 'Warm'],
        ]);
        for (const seed of seeds) {
            const content = readDesignMdSeed(seed.id);
            // Valid, with a description, and every `{ref}` resolves (DL#273).
            expect([
                seed.id,
                summarizeDesignMdContent(content).ok,
                !!seed.description,
                parseDesignMd(content)!.refProblems,
            ]).toEqual([seed.id, true, true, []]);
        }
    });

    it('rejects seed ids that are not plain names', () => {
        expect(() => readDesignMdSeed('../package')).toThrow('Unknown seed: ../package');
    });
});
