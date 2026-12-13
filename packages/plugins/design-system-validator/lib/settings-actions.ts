import * as fs from 'node:fs';
import * as path from 'node:path';
import { makeJayAction, makeJayQuery } from '@jay-framework/fullstack-component';
import type { PluginAgentKitContext } from '@jay-framework/stack-server-runtime';

import { ADD_MENU_GENERATED_REL, generateDesignSystemAgentKit } from './generate-add-menu.js';
import { readAddMenuCatalog } from './add-menu-catalog-io.js';
import { applyDesignMdEdits, readDesignMdFiles, type DesignMdEdit } from './design-md-edit.js';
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
    return { files: readDesignMdFiles(projectRoot) };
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
    const files = applyDesignMdEdits(projectRoot, input.edits);
    await generateDesignSystemAgentKit(agentKitContext(projectRoot));
    const itemCount = countAddMenuItems(projectRoot);
    return {
        files,
        itemCount,
        message:
            files.length > 0
                ? `Saved ${files.join(', ')}; Add Menu has ${itemCount} items.`
                : `No changes to save; Add Menu has ${itemCount} items.`,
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
