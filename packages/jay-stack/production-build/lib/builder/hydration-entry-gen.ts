import path from 'node:path';
import fs from 'node:fs/promises';
import { getLogger } from '@jay-framework/logger';

export interface KeyedPartInfo {
    key: string;
    modulePath: string;
    exportName: string;
}

export interface ClientInitInfo {
    modulePath: string;
    exportName: string;
    key: string;
}

export interface RouteHydrationEntryOptions {
    hydrateImport: string;
    pageModulePath: string;
    pageExportName?: string;
    trackByMap: Record<string, string>;
    outputPath: string;
    keyedParts?: KeyedPartInfo[];
    clientInits?: ClientInitInfo[];
    /** DL#259: wrap the page with AutomationAPI (an installed plugin declares `automation: true`).
     *  Mirrors the dev wrap/register/dispatch sequence, without the dev-only freeze script. */
    enableAutomation?: boolean;
}

/**
 * Generate a per-route hydration entry (DL#144).
 * slowViewState is received as a parameter to init() instead of baked as a literal.
 * This makes the entry identical across all instances of a route.
 */
export async function generateRouteHydrationEntry(
    options: RouteHydrationEntryOptions,
): Promise<void> {
    const {
        hydrateImport,
        pageModulePath,
        pageExportName = 'page',
        trackByMap,
        outputPath,
        keyedParts = [],
        clientInits = [],
        enableAutomation = false,
    } = options;

    const partImports = keyedParts
        .map((p, i) => `import { ${p.exportName} as keyedPart${i} } from '${p.modulePath}';`)
        .join('\n');

    const hasPageModule = pageModulePath && pageExportName;
    const pagePartExpr = hasPageModule
        ? `pagePart && pagePart.comp ? { comp: pagePart.comp, contextMarkers: pagePart.contexts || [] } : null`
        : `null`;
    const partsArray = [
        pagePartExpr,
        ...keyedParts.map(
            (p, i) =>
                `keyedPart${i} && keyedPart${i}.comp ? { comp: keyedPart${i}.comp, contextMarkers: keyedPart${i}.contexts || [], key: '${p.key}' } : null`,
        ),
    ];

    const pageImport = hasPageModule
        ? `import { ${pageExportName} as pagePart } from '${pageModulePath}';`
        : '';

    const initImports = clientInits
        .map((ci, i) => `import { ${ci.exportName} as clientInit${i} } from '${ci.modulePath}';`)
        .join('\n');

    const initCalls = clientInits
        .map(
            (ci, i) =>
                `    if (clientInit${i}?._clientInit) await clientInit${i}._clientInit(clientInitData['${ci.key}'] || {});`,
        )
        .join('\n');

    const automationImports = enableAutomation
        ? `import { wrapWithAutomation, AUTOMATION_CONTEXT } from '@jay-framework/runtime-automation';
import { registerGlobalContext } from '@jay-framework/runtime';
`
        : '';

    // Client inits run before this point, so a plugin's 'jay:automation-ready' listener is
    // already registered when the event is dispatched (DL#259).
    const returnInstance = enableAutomation
        ? `    const instance = pageComp({});
    const wrapped = wrapWithAutomation(instance, { initialViewState: viewState, trackByMap });
    registerGlobalContext(AUTOMATION_CONTEXT, wrapped.automation);
    window.__jay = window.__jay || {};
    window.__jay.automation = wrapped.automation;
    window.dispatchEvent(new Event('jay:automation-ready'));
    return wrapped;`
        : `    return pageComp({});`;

    const code = `import { hydrateCompositeJayComponent } from '@jay-framework/stack-client-runtime';
import { deepMergeViewStates } from '@jay-framework/view-state-merge';
${automationImports}import { hydrate } from '${hydrateImport}';
${pageImport}
${partImports}
${initImports}

const trackByMap = ${JSON.stringify(trackByMap)};

export async function init(slowViewState, fastViewState, fastCarryForward, clientInitData) {
${initCalls}
    const viewState = deepMergeViewStates(slowViewState, fastViewState, trackByMap);
    const target = document.getElementById('target');
    const rootElement = target.firstElementChild;
    const parts = [
        ${partsArray.join(',\n        ')}
    ].filter(p => p !== null);
    const pageComp = hydrateCompositeJayComponent(
        hydrate, viewState, fastCarryForward,
        parts, trackByMap, rootElement
    );
${returnInstance}
}
`;

    const outputDir = path.dirname(outputPath);
    await fs.mkdir(outputDir, { recursive: true });
    await fs.writeFile(outputPath, code, 'utf-8');

    getLogger().info(`[Build] Generated route hydration entry: ${path.basename(outputPath)}`);
}
