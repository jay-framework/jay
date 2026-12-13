/**
 * DL#270: create or replace a DESIGN.md from a source — the nearest parent file, an upload,
 * a bundled seed, or the designmd.app library.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { resolvePackagedAgentKitPath } from './aiditor/write-settings-contribution.js';
import { findAllDesignMdFiles } from './design-md-files.js';
import { parseDesignMd } from './parse-design-md.js';

/** Largest DESIGN.md accepted from any source. */
export const MAX_DESIGN_MD_BYTES = 512 * 1024;

// ── Locations ───────────────────────────────────────────────────────────

export interface DesignMdTarget {
    /** Directory relative to the project root: '' for the root, else `src/pages/...`. */
    dir: string;
    designMdPath: string;
    /** A DESIGN.md already exists here — writing replaces it. */
    exists: boolean;
    /** Nearest DESIGN.md above `dir` (relative path) — the "parent" source. */
    parent?: string;
}

function walkPageDirs(dir: string, out: string[]): void {
    out.push(dir);
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory() && !entry.name.startsWith('.')) {
            walkPageDirs(path.join(dir, entry.name), out);
        }
    }
}

/**
 * Where a DESIGN.md can be created or replaced: every `src/pages/**` dir. The project root is listed
 * only when it already has a DESIGN.md (so it can be replaced); new files go under `src/pages`.
 */
export function listDesignMdTargets(projectRoot: string): DesignMdTarget[] {
    const existing = new Set(findAllDesignMdFiles(projectRoot));
    const dirs = existing.has(path.join(projectRoot, 'DESIGN.md')) ? [projectRoot] : [];
    const pagesRoot = path.join(projectRoot, 'src', 'pages');
    if (fs.existsSync(pagesRoot)) walkPageDirs(pagesRoot, dirs);

    return dirs.map((absoluteDir) => {
        const designMd = path.join(absoluteDir, 'DESIGN.md');
        const parent = nearestParentDesignMd(projectRoot, absoluteDir, existing);
        return {
            dir: path.relative(projectRoot, absoluteDir),
            designMdPath: path.relative(projectRoot, designMd),
            exists: existing.has(designMd),
            ...(parent ? { parent: path.relative(projectRoot, parent) } : {}),
        };
    });
}

function nearestParentDesignMd(
    projectRoot: string,
    absoluteDir: string,
    existing: Set<string>,
): string | undefined {
    const root = path.resolve(projectRoot);
    let dir = path.resolve(absoluteDir);
    while (dir !== root && dir.startsWith(root)) {
        dir = path.dirname(dir);
        const candidate = path.join(dir, 'DESIGN.md');
        if (existing.has(candidate)) return candidate;
    }
    return undefined;
}

export function findDesignMdTarget(projectRoot: string, dir: string): DesignMdTarget {
    const normalized = dir === '' || dir === '.' ? '' : path.normalize(dir).replace(/\/$/, '');
    const target = listDesignMdTargets(projectRoot).find((entry) => entry.dir === normalized);
    if (!target) {
        throw new Error(`Not a DESIGN.md location of this project: ${dir || '(root)'}`);
    }
    return target;
}

// ── Review ──────────────────────────────────────────────────────────────

export type DesignMdKindCounts = {
    colors: number;
    typography: number;
    spacing: number;
    rounded: number;
    breakpoints: number;
    animations: number;
    components: number;
};

export type DesignMdSummary =
    | {
          ok: true;
          name?: string;
          counts: DesignMdKindCounts;
          tokenCount: number;
          /** Token names (`colors.primary`) in the replaced file that the new content doesn't have. */
          removedTokens: string[];
          instructionsPreview: string;
      }
    | { ok: false; reason: string };

function tokenNames(content: string): string[] {
    const tokens = parseDesignMd(content);
    if (!tokens) return [];
    const sections = [
        'colors',
        'typography',
        'spacing',
        'rounded',
        'breakpoints',
        'animations',
    ] as const;
    const names = sections.flatMap((section) =>
        Object.keys(tokens[section]).map((name) => `${section}.${name}`),
    );
    return [...names, ...Object.keys(tokens.rawComponents).map((name) => `components.${name}`)];
}

function instructionsOf(content: string): string {
    const match = content.match(/^---\s*\n[\s\S]*?\n---[^\n]*\n?/);
    return match ? content.slice(match[0].length) : content;
}

/** Parse summary for the review step. `replacing` is the current file's content, if any. */
export function summarizeDesignMdContent(content: string, replacing?: string): DesignMdSummary {
    if (Buffer.byteLength(content, 'utf-8') > MAX_DESIGN_MD_BYTES) {
        return { ok: false, reason: `File is larger than ${MAX_DESIGN_MD_BYTES / 1024} KB.` };
    }
    let tokens;
    try {
        tokens = parseDesignMd(content);
    } catch (error) {
        const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
        return { ok: false, reason: `The YAML frontmatter doesn't parse: ${message}` };
    }
    if (!tokens) {
        return {
            ok: false,
            reason: 'No YAML frontmatter (--- … ---) with design tokens at the top of the file.',
        };
    }
    const counts: DesignMdKindCounts = {
        colors: Object.keys(tokens.colors).length,
        typography: Object.keys(tokens.typography).length,
        spacing: Object.keys(tokens.spacing).length,
        rounded: Object.keys(tokens.rounded).length,
        breakpoints: Object.keys(tokens.breakpoints).length,
        animations: Object.keys(tokens.animations).length,
        components: Object.keys(tokens.rawComponents).length,
    };
    const tokenCount = Object.values(counts).reduce((sum, count) => sum + count, 0);
    if (tokenCount === 0) {
        return {
            ok: false,
            reason: 'The frontmatter has no tokens (colors, typography, spacing, rounded, …).',
        };
    }
    const incoming = new Set(tokenNames(content));
    const removedTokens = replacing
        ? tokenNames(replacing).filter((name) => !incoming.has(name))
        : [];
    const instructions = instructionsOf(content).trim();
    return {
        ok: true,
        ...(tokens.name ? { name: tokens.name } : {}),
        counts,
        tokenCount,
        removedTokens,
        instructionsPreview:
            instructions.length > 600 ? `${instructions.slice(0, 600)}…` : instructions,
    };
}

// ── Write ───────────────────────────────────────────────────────────────

/** Create or replace the DESIGN.md in `dir`. Throws (writing nothing) on a bad location or content. */
export function writeDesignMd(
    projectRoot: string,
    dir: string,
    content: string,
): { designMdPath: string; replaced: boolean } {
    const target = findDesignMdTarget(projectRoot, dir);
    const summary = summarizeDesignMdContent(content);
    if (summary.ok === false) throw new Error(`Not written: ${summary.reason}`);
    const normalized = content.endsWith('\n') ? content : `${content}\n`;
    fs.writeFileSync(path.join(projectRoot, target.designMdPath), normalized, 'utf-8');
    return { designMdPath: target.designMdPath, replaced: target.exists };
}

export function readParentDesignMd(
    projectRoot: string,
    dir: string,
): { path: string; content: string } {
    const target = findDesignMdTarget(projectRoot, dir);
    if (!target.parent) throw new Error(`No parent DESIGN.md above ${target.designMdPath}`);
    return {
        path: target.parent,
        content: fs.readFileSync(path.join(projectRoot, target.parent), 'utf-8'),
    };
}

export function readCurrentDesignMd(projectRoot: string, dir: string): string | undefined {
    const target = findDesignMdTarget(projectRoot, dir);
    return target.exists
        ? fs.readFileSync(path.join(projectRoot, target.designMdPath), 'utf-8')
        : undefined;
}

// ── Bundled seeds ───────────────────────────────────────────────────────

export interface DesignMdSeed {
    id: string;
    title: string;
    description: string;
}

const SEEDS_DIR_REL = 'design-md-seeds';

function seedsDir(seedsRoot?: string): string | null {
    return seedsRoot ?? resolvePackagedAgentKitPath(SEEDS_DIR_REL);
}

function firstParagraph(markdown: string): string {
    const paragraph = markdown
        .split(/\n\s*\n/)
        .map((block) => block.trim())
        .find((block) => block && !block.startsWith('#'));
    return paragraph?.replace(/\s+/g, ' ') ?? '';
}

export function listDesignMdSeeds(seedsRoot?: string): DesignMdSeed[] {
    const dir = seedsDir(seedsRoot);
    if (!dir || !fs.existsSync(dir)) return [];
    return fs
        .readdirSync(dir)
        .filter((file) => file.endsWith('.md'))
        .sort()
        .map((file) => {
            const content = fs.readFileSync(path.join(dir, file), 'utf-8');
            const id = file.replace(/\.md$/, '');
            return {
                id,
                title: parseDesignMd(content)?.name ?? id,
                description: firstParagraph(instructionsOf(content)),
            };
        });
}

export function readDesignMdSeed(id: string, seedsRoot?: string): string {
    const dir = seedsDir(seedsRoot);
    if (!dir || !/^[a-z0-9-]+$/.test(id)) throw new Error(`Unknown seed: ${id}`);
    const file = path.join(dir, `${id}.md`);
    if (!fs.existsSync(file)) throw new Error(`Unknown seed: ${id}`);
    return fs.readFileSync(file, 'utf-8');
}
