import {
    parseJayFile,
    generateServerElementFile,
    generateMarkdownElementFile,
    JAY_IMPORT_RESOLVER,
    type ServerElementOptions,
    type JayHtmlScript,
} from '@jay-framework/compiler-jay-html';
import {
    checkValidationErrors,
    JAY_QUERY_HYDRATE,
    type JayHtmlHeadMeta,
    TemplatePart,
    servedHeadMeta,
} from '@jay-framework/compiler-shared';
import {
    asyncSwapScript,
    renderMarkdownBody,
    type RenderMarkdown,
    type ServerRenderContext,
} from '@jay-framework/ssr-runtime';
import type { ViteDevServer } from 'vite';
import type { HeadTag } from '@jay-framework/fullstack-component';
import type { DevServerPagePart } from './load-page-parts';
import {
    mergeHeadTags,
    fillDefaultHeadTags,
    resolveHtmlLang,
    serializeHeadTags,
    serializeScripts,
    type HeadDefaultsContext,
    frontmatterFromHeadTags,
} from '@jay-framework/stack-server-runtime';
import type { TrackByMap } from '@jay-framework/view-state-merge';
import {
    buildPageReloadHmrScript,
    buildScriptFragments,
    buildAutomationWrap,
    generatePromiseReconstruction,
    type ProjectClientInitInfo,
    type GenerateClientScriptOptions,
} from './generate-client-script';
import type { PluginClientInitInfo } from '@jay-framework/stack-server-runtime';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { getLogger } from '@jay-framework/logger';

// ============================================================================
// Server Element Module Cache
// ============================================================================

interface CachedServerModule {
    renderToStream: (vs: object, ctx: ServerRenderContext) => void;
    /** Projects html-content values to their HTML for the hydration payload (DL#261). */
    toClientViewState?: (vs: object) => object;
    headLinks: Array<{ rel: string; href: string; attributes: Record<string, string> }>;
    headMeta?: JayHtmlHeadMeta;
    cssHref?: string;
}

/**
 * Cache of compiled server element modules, keyed by jay-html file path.
 * Avoids re-parsing, re-generating, and re-loading the server element
 * on every request for the same route.
 */
const serverModuleCache = new Map<string, CachedServerModule>();

interface CachedMarkdownModule {
    renderMarkdown: RenderMarkdown;
    headMeta?: JayHtmlHeadMeta;
}

/** Cache of compiled markdown element modules (DL#257), keyed and invalidated like the above. */
const markdownModuleCache = new Map<string, CachedMarkdownModule>();

/**
 * Invalidate the cached server element module for a jay-html file.
 * Called when the source file changes (via file watcher).
 */
export function invalidateServerElementCache(jayHtmlPath: string): void {
    markdownModuleCache.delete(jayHtmlPath);
    if (serverModuleCache.delete(jayHtmlPath)) {
        getLogger().info(`[SSR] Invalidated server element cache for ${jayHtmlPath}`);
    }
}

/**
 * Invalidate all cached server element modules.
 */
export function clearServerElementCache(): void {
    serverModuleCache.clear();
    markdownModuleCache.clear();
}

// ============================================================================
// Head Meta → HeadTag conversion
// ============================================================================

function getByPath(obj: any, dotPath: string): unknown {
    const segments = dotPath.split('.');
    let current = obj;
    for (const seg of segments) {
        if (current == null || typeof current !== 'object') return undefined;
        current = current[seg];
    }
    return current;
}

function resolveParts(parts: Array<TemplatePart>, viewState?: object): string {
    return parts
        .map((p) => {
            if (p.kind === 'static') return p.value;
            if (!viewState) return `{${p.value}}`;
            const resolved = getByPath(viewState, p.value);
            return resolved !== undefined && resolved !== null ? String(resolved) : `{${p.value}}`;
        })
        .join('');
}

export function headMetaToHeadTags(
    headMeta: JayHtmlHeadMeta | undefined,
    viewState?: object,
): HeadTag[] {
    if (!headMeta) return [];
    const tags: HeadTag[] = [];
    if (headMeta.title) {
        tags.push({ tag: 'title', children: resolveParts(headMeta.title, viewState) });
    }
    for (const m of headMeta.meta) {
        const attrs: Record<string, string> = {};
        if (m.name) attrs.name = m.name;
        if (m.property) attrs.property = m.property;
        attrs.content = resolveParts(m.content, viewState);
        tags.push({ tag: 'meta', attrs });
    }
    for (const l of headMeta.links) {
        if (l.rel === 'stylesheet' || l.rel === 'import') continue;
        const attrs: Record<string, string> = { rel: l.rel };
        attrs.href = resolveParts(l.href, viewState);
        for (const [k, v] of Object.entries(l)) {
            if (k !== 'rel' && k !== 'href' && typeof v === 'string') attrs[k] = v;
        }
        tags.push({ tag: 'link', attrs });
    }
    return tags;
}

// ============================================================================
// SSR Page Generation
// ============================================================================

/**
 * Generate a complete SSR HTML page with server-rendered content and hydration script.
 *
 * Flow:
 * 1. Load (or reuse cached) server element module
 * 2. Execute renderToStream() to produce HTML
 * 3. Build hydration script (uses ?jay-hydrate query for hydrate target)
 * 4. Return full HTML page string
 */
export async function generateSSRPageHtml(
    vite: ViteDevServer,
    jayHtmlContent: string,
    jayHtmlFilename: string,
    jayHtmlDir: string,
    viewState: object,
    jayHtmlImportPath: string,
    parts: DevServerPagePart[],
    carryForward: object,
    trackByMap: TrackByMap = {},
    clientInitData: Record<string, Record<string, any>> = {},
    buildFolder: string,
    projectRoot: string,
    routeDir: string,
    tsConfigFilePath?: string,
    projectInit?: ProjectClientInitInfo,
    pluginInits: PluginClientInitInfo[] = [],
    options: GenerateClientScriptOptions = {},
    /** Source directory for headfull FS file resolution when jayHtmlDir is pre-rendered */
    sourceDir?: string,
    /** Head tags to inject into <head> during SSR (Design Log #127) */
    headTags?: HeadTag[],
    /** Script tags with jay-script="allow" (DL#149) */
    scripts?: JayHtmlScript[],
    /** Request path + site config for canonical / og:* defaults (DL#260); absent → none */
    headDefaults?: HeadDefaultsContext,
): Promise<string> {
    const jayHtmlPath = path.join(jayHtmlDir, jayHtmlFilename);

    // Step 1: Get server element module (cached or compile fresh)
    let cached = serverModuleCache.get(jayHtmlPath);
    if (!cached) {
        cached = await compileAndLoadServerElement(
            vite,
            jayHtmlContent,
            jayHtmlFilename,
            jayHtmlDir,
            buildFolder,
            projectRoot,
            routeDir,
            tsConfigFilePath,
            sourceDir,
        );
        serverModuleCache.set(jayHtmlPath, cached);
    }

    // Step 2: Render HTML to buffer
    const htmlChunks: string[] = [];
    const asyncPromises: Array<Promise<string>> = [];
    const asyncOutcomes: Array<{ id: string; status: 'resolved' | 'rejected'; value: any }> = [];

    const ctx: ServerRenderContext = {
        write: (chunk: string) => {
            htmlChunks.push(chunk);
        },
        onAsync: (promise, id, templates) => {
            const asyncPromise = promise.then(
                (val) => {
                    asyncOutcomes.push({ id, status: 'resolved', value: val });
                    if (templates.resolved) {
                        return asyncSwapScript(id, templates.resolved(val));
                    }
                    return '';
                },
                (err) => {
                    asyncOutcomes.push({
                        id,
                        status: 'rejected',
                        value: { message: err?.message ?? String(err) },
                    });
                    if (templates.rejected) {
                        return asyncSwapScript(id, templates.rejected(err));
                    }
                    return '';
                },
            );
            asyncPromises.push(asyncPromise);
        },
    };

    cached.renderToStream(viewState, ctx);

    // Wait for all async content to resolve
    // (In buffered mode we wait for everything before sending)
    const asyncResults = await Promise.all(asyncPromises);
    const ssrHtml = htmlChunks.join('');

    // Async swap scripts replace pending placeholders with resolved/rejected content
    const asyncScripts = asyncResults.filter((r) => r !== '').join('');

    // Step 3: Build hydration script. DL#261: the client gets only the HTML of html-content values.
    const toClient = cached.toClientViewState ?? ((vs: object) => vs);
    const hydrationScript = generateHydrationScript(
        toClient(viewState),
        carryForward,
        parts,
        jayHtmlImportPath,
        trackByMap,
        clientInitData,
        projectInit,
        pluginInits,
        options.slowViewState
            ? { ...options, slowViewState: toClient(options.slowViewState) }
            : options,
        asyncOutcomes,
    );

    // Step 4: Build head tags
    // CSS is served via a Vite-processed <link> tag — this gives us PostCSS, @import
    // resolution, HMR, and avoids duplication with the hydrate module.
    const cssLink = cached.cssHref ? `    <link rel="stylesheet" href="${cached.cssHref}" />` : '';

    // Merge head tags: component tags (defaults) then jay-html <head> (template wins silently, DL#148)
    const tagSources: HeadTag[][] = [];
    if (headTags && headTags.length > 0) tagSources.push(headTags);
    const headMetaTags = headMetaToHeadTags(cached.headMeta, viewState);
    const mergedTags = headDefaults
        ? fillDefaultHeadTags(mergeHeadTags(tagSources, headMetaTags), headDefaults)
        : mergeHeadTags(tagSources, headMetaTags);
    const hasCustomTitle = mergedTags.some((t) => t.tag.toLowerCase() === 'title');
    const titleTag = hasCustomTitle ? '' : '    <title>Vite + TS</title>\n';
    const headTagsHtml = mergedTags.length > 0 ? serializeHeadTags(mergedTags) : '';
    const headScriptsHtml = serializeScripts(scripts, 'head');
    const bodyScriptsHtml = serializeScripts(scripts, 'body');
    const headExtras = [cssLink, headTagsHtml, headScriptsHtml].filter((_) => _).join('\n');
    return `<!doctype html>
<html lang="${resolveHtmlLang(cached.headMeta, viewState)}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
${titleTag}${headExtras ? headExtras + '\n' : ''}  </head>
  <body>
    <div id="target">${ssrHtml}</div>${asyncScripts}
    ${hydrationScript}${bodyScriptsHtml ? '\n    ' + bodyScriptsHtml : ''}
  </body>
</html>`;
}

/**
 * Generate a frozen page — pure SSR HTML (DL#127).
 *
 * Uses the same server element module as generateSSRPageHtml, but:
 * - No hydration script
 * - No component runtime
 * - Just rendered HTML + CSS
 *
 * Script policy:
 * - Production / `format=fragment`: no client scripts
 * - Dev full-page (`injectDevHmr: true`): minimal reload listener only — no hydration,
 *   automation, or freeze capture. Caller must run the result through `transformIndexHtml`.
 *
 * @param format - 'page' for full HTML document, 'fragment' for body-only (shadow DOM)
 */
export async function generateFrozenPageHtml(
    vite: ViteDevServer,
    jayHtmlContent: string,
    jayHtmlFilename: string,
    jayHtmlDir: string,
    viewState: object,
    buildFolder: string,
    projectRoot: string,
    routeDir: string,
    tsConfigFilePath?: string,
    sourceDir?: string,
    format: 'page' | 'fragment' = 'page',
    freezeName?: string,
    options?: { injectDevHmr?: boolean },
): Promise<string> {
    const jayHtmlPath = path.join(jayHtmlDir, jayHtmlFilename);

    // Reuse the same server element cache
    let cached = serverModuleCache.get(jayHtmlPath);
    if (!cached) {
        cached = await compileAndLoadServerElement(
            vite,
            jayHtmlContent,
            jayHtmlFilename,
            jayHtmlDir,
            buildFolder,
            projectRoot,
            routeDir,
            tsConfigFilePath,
            sourceDir,
        );
        serverModuleCache.set(jayHtmlPath, cached);
    }

    // Render HTML
    const htmlChunks: string[] = [];
    const ctx: ServerRenderContext = {
        write: (chunk: string) => {
            htmlChunks.push(chunk);
        },
        onAsync: () => {
            // In frozen mode, async content is not supported — skip
        },
    };

    cached.renderToStream(viewState, ctx);
    const ssrHtml = htmlChunks.join('');

    if (format === 'fragment') {
        // Shadow DOM fragment: body content + scoped styles.
        // For shadow DOM to work cross-origin, CSS must be inlined (not linked).
        // Images use absolute URLs. Fonts would need base64 inlining for full
        // cross-origin support (deferred — requires reading font files from disk).
        let inlineCss = '';
        if (cached.cssHref) {
            try {
                // cssHref is a Vite URL like /@fs/path/to/file.css?v=hash&direct
                // Extract the filesystem path and read the CSS directly.
                const cssPath = cached.cssHref.replace(/^\/@fs/, '').replace(/\?.*$/, '');
                const cssContent = await fs.readFile(cssPath, 'utf-8');
                inlineCss = `<style>${cssContent}</style>`;
            } catch {
                // Fallback to link tag
                inlineCss = `<link rel="stylesheet" href="${cached.cssHref}" />`;
            }
        }
        return `${inlineCss}\n${ssrHtml}`;
    }

    // Full page: complete HTML document
    const frozenHeadTags = headMetaToHeadTags(cached.headMeta, viewState);
    const frozenHeadTagsHtml = frozenHeadTags.length > 0 ? serializeHeadTags(frozenHeadTags) : '';
    const cssLink = cached.cssHref ? `    <link rel="stylesheet" href="${cached.cssHref}" />` : '';
    const headExtras = [cssLink, frozenHeadTagsHtml].filter((_) => _).join('\n');
    const label = freezeName ? ` — ${freezeName}` : '';
    const devHmrScript =
        options?.injectDevHmr === true
            ? `\n    <script type="module">${buildPageReloadHmrScript()}\n    </script>`
            : '';

    return `<!doctype html>
<html lang="${resolveHtmlLang(cached.headMeta, viewState)}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Frozen${label}</title>
${headExtras ? headExtras + '\n' : ''}    <style>
      body::before {
        content: 'FROZEN${label ? `: ${freezeName}` : ''}';
        position: fixed;
        top: 0;
        right: 0;
        background: #1a1a2e;
        color: #e0e0ff;
        padding: 2px 10px;
        font: 11px/1.6 system-ui;
        z-index: 99999;
        border-bottom-left-radius: 4px;
        opacity: 0.8;
      }
    </style>
  </head>
  <body>
    <div id="target">${ssrHtml}</div>${devHmrScript}
  </body>
</html>`;
}

/**
 * Render the markdown twin of a page (DL#257): frontmatter from the merged head tags, then the
 * markdown element's body. Like {@link generateSSRPageHtml}, it compiles from the original jay-html
 * and renders the merged slow+fast ViewState, so slow-rendered content is never baked in.
 */
export async function generateSSRPageMarkdown(
    vite: ViteDevServer,
    jayHtmlContent: string,
    jayHtmlFilename: string,
    jayHtmlDir: string,
    viewState: object,
    buildFolder: string,
    projectRoot: string,
    routeDir: string,
    tsConfigFilePath?: string,
    sourceDir?: string,
    headTags?: HeadTag[],
    headDefaults?: HeadDefaultsContext,
): Promise<string> {
    const jayHtmlPath = path.join(jayHtmlDir, jayHtmlFilename);
    let cached = markdownModuleCache.get(jayHtmlPath);
    if (!cached) {
        cached = await compileAndLoadMarkdownElement(
            vite,
            jayHtmlContent,
            jayHtmlFilename,
            jayHtmlDir,
            buildFolder,
            projectRoot,
            routeDir,
            tsConfigFilePath,
            sourceDir,
        );
        markdownModuleCache.set(jayHtmlPath, cached);
    }
    const tagSources: HeadTag[][] = headTags && headTags.length > 0 ? [headTags] : [];
    const merged = mergeHeadTags(tagSources, headMetaToHeadTags(cached.headMeta, viewState));
    // DL#260: the same canonical gap-filling as the HTML, so the frontmatter matches production.
    const mergedTags = headDefaults ? fillDefaultHeadTags(merged, headDefaults) : merged;
    return (
        frontmatterFromHeadTags(mergedTags) +
        (await renderMarkdownBody(cached.renderMarkdown, viewState))
    );
}

async function compileAndLoadMarkdownElement(
    vite: ViteDevServer,
    jayHtmlContent: string,
    jayHtmlFilename: string,
    jayHtmlDir: string,
    buildFolder: string,
    projectRoot: string,
    routeDir: string,
    tsConfigFilePath?: string,
    sourceDir?: string,
): Promise<CachedMarkdownModule> {
    const parsedJayFile = checkValidationErrors(
        await parseJayFile(
            jayHtmlContent,
            jayHtmlFilename,
            jayHtmlDir,
            { relativePath: tsConfigFilePath },
            JAY_IMPORT_RESOLVER,
            projectRoot,
            sourceDir,
        ),
    );
    const code = checkValidationErrors(generateMarkdownElementFile(parsedJayFile));

    const outDir = path.join(buildFolder, 'pre-rendered', routeDir);
    await fs.mkdir(outDir, { recursive: true });
    const outPath = path.join(outDir, jayHtmlFilename.replace('.jay-html', '.markdown-element.ts'));
    await fs.writeFile(outPath, rebaseRelativeImports(code, jayHtmlDir, outDir), 'utf-8');

    // build/ is outside Vite's watcher — drop the stale module before loading (see server element).
    const existing = vite.moduleGraph.getModuleById(outPath);
    if (existing) vite.moduleGraph.invalidateModule(existing);
    const markdownModule = await vite.ssrLoadModule(outPath);

    return {
        renderMarkdown: markdownModule.renderMarkdown as RenderMarkdown,
        headMeta: servedHeadMeta(parsedJayFile.headMeta),
    };
}

/**
 * Rebase relative import paths in generated code from one directory to another.
 * The compiler calculates import paths relative to the source jay-html directory,
 * but the generated server-element file lives in a different directory (build/pre-rendered/{routeDir}/).
 */
function rebaseRelativeImports(code: string, fromDir: string, toDir: string): string {
    return code.replace(/from "(\.\.\/[^"]+)"/g, (_match, relPath) => {
        const absolutePath = path.resolve(fromDir, relPath);
        let newRelPath = path.relative(toDir, absolutePath);
        if (!newRelPath.startsWith('.')) {
            newRelPath = './' + newRelPath;
        }
        return `from "${newRelPath}"`;
    });
}

/**
 * Compile a jay-html file into a server element module.
 * Parses the jay-html, generates server element TS code,
 * writes it to the build folder, and loads it via Vite SSR.
 */
async function compileAndLoadServerElement(
    vite: ViteDevServer,
    jayHtmlContent: string,
    jayHtmlFilename: string,
    jayHtmlDir: string,
    buildFolder: string,
    projectRoot: string,
    routeDir: string,
    tsConfigFilePath?: string,
    sourceDir?: string,
): Promise<CachedServerModule> {
    const jayFile = await parseJayFile(
        jayHtmlContent,
        jayHtmlFilename,
        jayHtmlDir,
        { relativePath: tsConfigFilePath },
        JAY_IMPORT_RESOLVER,
        projectRoot,
        sourceDir,
    );
    const parsedJayFile = checkValidationErrors(jayFile);

    // Construct debug path for coordinate pre-process output
    const pageName = jayHtmlFilename.replace('.jay-html', '');
    const debugCoordinatePreprocessPath = path.join(
        buildFolder,
        'debug',
        routeDir,
        `${pageName}.coordinate-preprocess.jay-html`,
    );

    const serverElementOptions: ServerElementOptions = {
        debugCoordinatePreprocessPath,
    };

    const serverElementCode = checkValidationErrors(
        generateServerElementFile(parsedJayFile, serverElementOptions),
    );

    const serverElementDir = path.join(buildFolder, 'pre-rendered', routeDir);
    await fs.mkdir(serverElementDir, { recursive: true });

    // Rebase relative import paths: the compiler calculates them relative to jayHtmlDir,
    // but the server-element file lives in serverElementDir.
    const adjustedCode = rebaseRelativeImports(serverElementCode, jayHtmlDir, serverElementDir);

    const serverElementFilename = jayHtmlFilename.replace('.jay-html', '.server-element.ts');
    const serverElementPath = path.join(serverElementDir, serverElementFilename);
    await fs.writeFile(serverElementPath, adjustedCode, 'utf-8');

    // Invalidate Vite's module graph for this path — the build/ directory is in the
    // watcher ignore list, so Vite won't detect the file was overwritten and would
    // return a stale cached module without this.
    const existingModule = vite.moduleGraph.getModuleById(serverElementPath);
    if (existingModule) {
        vite.moduleGraph.invalidateModule(existingModule);
    }

    // Also invalidate the hydrate and element modules derived from the jay-html file.
    // The hydrate script imports from this pre-rendered path (e.g. page_hash.jay-html?jay-hydrate),
    // which Vite caches in its module graph. Without invalidation, Vite serves the stale
    // compiled hydrate/element code after the jay-html content changes, causing hydration mismatches.
    const jayHtmlPath = path.join(serverElementDir, jayHtmlFilename);
    invalidateJayHtmlModules(vite, jayHtmlPath);

    const serverModule = await vite.ssrLoadModule(serverElementPath);

    // Write CSS to the build folder beside the server element and serve it as a real file.
    let cssHref: string | undefined;
    if (parsedJayFile.css) {
        const cssFilename = jayHtmlFilename.replace('.jay-html', '.css');
        const cssPath = path.join(serverElementDir, cssFilename);
        await fs.writeFile(cssPath, parsedJayFile.css, 'utf-8');

        // Invalidate Vite's module graph for the CSS file — same reason as server element above.
        const cssModules = vite.moduleGraph.getModulesByFile(cssPath);
        if (cssModules) {
            for (const mod of cssModules) {
                vite.moduleGraph.invalidateModule(mod);
            }
        }

        const hash = crypto.createHash('md5').update(parsedJayFile.css).digest('hex').slice(0, 8);
        cssHref = '/@fs' + cssPath + '?v=' + hash + '&direct';
    }

    return {
        renderToStream: serverModule.renderToStream as (
            vs: object,
            ctx: ServerRenderContext,
        ) => void,
        toClientViewState: serverModule.toClientViewState as ((vs: object) => object) | undefined,
        headLinks: parsedJayFile.headLinks,
        headMeta: servedHeadMeta(parsedJayFile.headMeta),
        cssHref,
    };
}

/**
 * Invalidate all Vite module graph entries derived from a jay-html file in the build directory.
 * This covers the element module (.jay-html.ts), hydrate module (.jay-html?jay-hydrate.ts),
 * and any other variants that Vite may have cached.
 *
 * Uses multiple lookup strategies since Vite's module graph may store modules under
 * different keys depending on how they were resolved (by file, by ID, or by URL).
 */
function invalidateJayHtmlModules(vite: ViteDevServer, jayHtmlPath: string): void {
    let count = 0;

    // Strategy 1: getModulesByFile — works when Vite mapped the module to this file path
    const byFile = vite.moduleGraph.getModulesByFile(jayHtmlPath);
    if (byFile) {
        for (const mod of byFile) {
            vite.moduleGraph.invalidateModule(mod);
            count++;
        }
    }

    // Strategy 2: getModuleById with known ID patterns (element + hydrate targets)
    const knownIds = [jayHtmlPath + '.ts', jayHtmlPath + JAY_QUERY_HYDRATE + '.ts'];
    for (const id of knownIds) {
        const mod = vite.moduleGraph.getModuleById(id);
        if (mod) {
            vite.moduleGraph.invalidateModule(mod);
            count++;
        }
    }

    // Strategy 3: scan idToModuleMap for any module whose ID contains this file path.
    // Catches modules registered with unexpected query param formats (e.g. ?import&jay-hydrate.ts).
    const idMap = vite.moduleGraph.idToModuleMap;
    for (const [id, mod] of idMap) {
        if (id.includes(jayHtmlPath)) {
            vite.moduleGraph.invalidateModule(mod);
            count++;
        }
    }

    if (count > 0) {
        getLogger().info(`[SSR] Invalidated ${count} Vite module(s) for ${jayHtmlPath}`);
    }
}

/**
 * Generate the hydration script that adopts the server-rendered DOM.
 * Uses shared buildScriptFragments() and buildAutomationWrap() from generate-client-script.
 */
function generateHydrationScript(
    defaultViewState: object,
    fastCarryForward: object,
    parts: DevServerPagePart[],
    jayHtmlPath: string,
    trackByMap: TrackByMap = {},
    clientInitData: Record<string, Record<string, any>> = {},
    projectInit?: ProjectClientInitInfo,
    pluginInits: PluginClientInitInfo[] = [],
    options: GenerateClientScriptOptions = {},
    asyncOutcomes: Array<{ id: string; status: 'resolved' | 'rejected'; value: any }> = [],
): string {
    const {
        partImports,
        compositeParts,
        pluginClientInitImports,
        projectInitImport,
        clientInitExecution,
        automationImport,
        slowViewStateDecl,
    } = buildScriptFragments(parts, clientInitData, projectInit, pluginInits, options);
    const automationWrap = buildAutomationWrap(options, 'hydrate');

    // Build the hydrate import path: append ?jay-hydrate to the jay-html path
    const hydrateImportPath = `${jayHtmlPath}${JAY_QUERY_HYDRATE}`;

    return `<script type="module">
      import {hydrateCompositeJayComponent} from "@jay-framework/stack-client-runtime";
      ${automationImport}
      ${pluginClientInitImports}
      ${projectInitImport}
      import { hydrate } from '${hydrateImportPath}';
      ${partImports}${slowViewStateDecl}
      const viewState = ${JSON.stringify(defaultViewState)};
${generatePromiseReconstruction(asyncOutcomes)}      const fastCarryForward = ${JSON.stringify(fastCarryForward)};
      const trackByMap = ${JSON.stringify(trackByMap)};

      const target = document.getElementById('target');
      const rootElement = target.firstElementChild;
      const pageComp = hydrateCompositeJayComponent(hydrate, viewState, fastCarryForward, ${compositeParts}, trackByMap, rootElement);
${clientInitExecution}
      const instance = pageComp({/* placeholder for page props */});
${automationWrap}
    </script>`;
}
