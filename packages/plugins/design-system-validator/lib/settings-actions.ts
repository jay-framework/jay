import * as fs from 'node:fs';
import * as path from 'node:path';
import { makeJayAction, makeJayQuery } from '@jay-framework/fullstack-component';
import type { PluginAgentKitContext } from '@jay-framework/stack-server-runtime';

import { ADD_MENU_GENERATED_REL, generateDesignSystemAgentKit } from './generate-add-menu.js';
import { readAddMenuCatalog } from './add-menu-catalog-io.js';
import { applyDesignMdEdits, readDesignMdFiles, type DesignMdEdit } from './design-md-edit.js';
import {
    fetchDesignMdLibraryStyle,
    searchDesignMdLibrary as searchLibrary,
    type LibraryPage,
} from './design-md-library.js';
import {
    listDesignMdSeeds,
    listDesignMdTargets,
    readCurrentDesignMd,
    readDesignMdSeed,
    readParentDesignMd,
    summarizeDesignMdContent,
    writeDesignMd,
} from './design-md-sources.js';
import { findAllDesignMdFiles } from './design-md-files.js';
import { parseDesignMd } from './parse-design-md.js';
import { runDesignSystemAnalysis } from './run-design-analysis.js';

export type DesignMdSummary = {
    relativePath: string;
    name: string;
    colorCount: number;
    typographyCount: number;
    spacingCount: number;
    componentCount: number;
};

function countAddMenuItems(projectRoot: string): number {
    return readAddMenuCatalog(projectRoot).length;
}

function summarizeDesignMd(projectRoot: string, filePath: string): DesignMdSummary | null {
    const content = fs.readFileSync(filePath, 'utf-8');
    const tokens = parseDesignMd(content);
    if (!tokens) return null;

    const relativePath = path.relative(projectRoot, filePath);
    const name =
        tokens.name ??
        (relativePath === 'DESIGN.md'
            ? 'Design System'
            : `Design System (${path.dirname(relativePath)})`);

    return {
        relativePath,
        name,
        colorCount: Object.keys(tokens.colors).length,
        typographyCount: Object.keys(tokens.typography).length,
        spacingCount: Object.keys(tokens.spacing).length,
        componentCount: Object.keys(tokens.components).length,
    };
}

export const getDesignSystemSettingsStatus = makeJayQuery(
    'designSystem.getDesignSystemSettingsStatus',
).withHandler(async () => {
    const projectRoot = process.cwd();
    const designMdPaths = findAllDesignMdFiles(projectRoot);
    const designFiles = designMdPaths
        .map((filePath) => summarizeDesignMd(projectRoot, filePath))
        .filter((summary): summary is DesignMdSummary => summary !== null);

    return {
        hasDesignMd: designFiles.length > 0,
        designFiles,
        addMenuItemCount: countAddMenuItems(projectRoot),
        addMenuCatalogRel: ADD_MENU_GENERATED_REL,
        message:
            designFiles.length > 0
                ? `${designFiles.length} DESIGN.md file(s); ${countAddMenuItems(projectRoot)} Add Menu items.`
                : 'No DESIGN.md found — add one at the project root or under src/pages/.',
    };
});

export const runDesignSystemAnalysisAction = makeJayQuery(
    'designSystem.runDesignSystemAnalysis',
).withHandler(async () => {
    const projectRoot = process.cwd();
    return runDesignSystemAnalysis(projectRoot);
});

export const loadDesignSystemTokens = makeJayQuery(
    'designSystem.loadDesignSystemTokens',
).withHandler(async () => {
    const projectRoot = process.cwd();
    return {
        files: readDesignMdFiles(projectRoot),
        targets: listDesignMdTargets(projectRoot),
        seeds: listDesignMdSeeds(),
    };
});

function agentKitContext(projectRoot: string): PluginAgentKitContext {
    return {
        pluginName: 'design-system-validator',
        projectRoot,
        referencesDir: path.join(projectRoot, 'agent-kit', 'references', 'design-system-validator'),
        services: new Map(),
        force: true,
    };
}

/** DL#269: write token/instruction edits to DESIGN.md, then regenerate the catalog from it. */
export const saveDesignSystemTokens = makeJayAction(
    'designSystem.saveDesignSystemTokens',
).withHandler(async (input: { edits: DesignMdEdit[] }) => {
    const projectRoot = process.cwd();
    // Throws (writing nothing) when an edit is invalid — the client then keeps its draft.
    const files = applyDesignMdEdits(projectRoot, input.edits);
    const saved = files.length > 0 ? `Saved ${files.join(', ')}` : 'No changes to save';
    // DESIGN.md is written at this point: a failed regeneration must not read as a failed save.
    let regenerated: { message?: string };
    try {
        regenerated = await generateDesignSystemAgentKit(agentKitContext(projectRoot));
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return {
            files,
            itemCount: countAddMenuItems(projectRoot),
            regenerated: false,
            message: `${saved}, but regenerating the Add Menu failed: ${reason}`,
        };
    }
    const itemCount = countAddMenuItems(projectRoot);
    const skipped = regenerated.message?.match(/\(skipped, [^)]*\)/)?.[0];
    return {
        files,
        itemCount,
        regenerated: !skipped,
        message: `${saved}; Add Menu has ${itemCount} items${skipped ? ` ${skipped}` : ''}.`,
    };
});

export const regenerateDesignSystemAddMenu = makeJayQuery(
    'designSystem.regenerateDesignSystemAddMenu',
).withHandler(async () => {
    const projectRoot = process.cwd();
    const result = await generateDesignSystemAgentKit(agentKitContext(projectRoot));
    const itemCount = countAddMenuItems(projectRoot);

    return {
        itemCount,
        outputRel: ADD_MENU_GENERATED_REL,
        agentKitCreated: result.agentKitCreated,
        message: result.message,
    };
});

// ── DL#270: create / replace a DESIGN.md from a source ─────────────────

export type DesignMdSource =
    | { type: 'parent' }
    | { type: 'seed'; id: string }
    | { type: 'library'; slug: string }
    | { type: 'upload'; fileName: string; content: string };

export const searchDesignMdLibrary = makeJayQuery('designSystem.searchDesignMdLibrary').withHandler(
    async (input: { query: string; page?: number }): Promise<LibraryPage> =>
        searchLibrary(input.query ?? '', input.page ?? 1),
);

/** Load a source's content and summarize it against the file it would replace (the review step). */
export const resolveDesignMdSource = makeJayAction(
    'designSystem.resolveDesignMdSource',
).withHandler(async (input: { dir: string; source: DesignMdSource }) => {
    const projectRoot = process.cwd();
    const { source } = input;
    let content: string;
    let sourceLabel: string;
    let sourceUrl = '';
    switch (source.type) {
        case 'parent': {
            const parent = readParentDesignMd(projectRoot, input.dir);
            content = parent.content;
            sourceLabel = `Copy of ${parent.path}`;
            break;
        }
        case 'seed':
            content = readDesignMdSeed(source.id);
            sourceLabel = `Seed: ${source.id}`;
            break;
        case 'library': {
            const style = await fetchDesignMdLibraryStyle(source.slug);
            content = style.content;
            sourceLabel = `designmd.app: ${style.title}`;
            sourceUrl = style.sourceUrl;
            break;
        }
        case 'upload':
            content = source.content;
            sourceLabel = `Upload: ${source.fileName}`;
            break;
    }
    const current = readCurrentDesignMd(projectRoot, input.dir);
    return { content, sourceLabel, sourceUrl, summary: summarizeDesignMdContent(content, current) };
});

/** Create or replace the DESIGN.md in `dir`, then regenerate the catalog (like Save). */
export const writeDesignMdFile = makeJayAction('designSystem.writeDesignMdFile').withHandler(
    async (input: { dir: string; content: string }) => {
        const projectRoot = process.cwd();
        const { designMdPath, replaced } = writeDesignMd(projectRoot, input.dir, input.content);
        await generateDesignSystemAgentKit(agentKitContext(projectRoot));
        const itemCount = countAddMenuItems(projectRoot);
        return {
            designMdPath,
            replaced,
            itemCount,
            message: replaced
                ? `Replaced ${designMdPath}; Add Menu has ${itemCount} items. Run Validation tools to find CSS that no longer matches.`
                : `Created ${designMdPath}; Add Menu has ${itemCount} items.`,
        };
    },
);
