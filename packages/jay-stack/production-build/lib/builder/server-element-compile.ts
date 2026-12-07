import { build as viteBuild } from 'vite';
import { createHash } from 'node:crypto';
import { jayRuntime, type JayRollupConfig } from '@jay-framework/vite-plugin';
import { jayStackCompiler } from '@jay-framework/compiler-jay-stack';
import {
    parseJayFile,
    generateServerElementFile,
    generateMarkdownElementFile,
    generateElementHydrateFile,
    JAY_IMPORT_RESOLVER,
    JayHtmlSourceFile,
    type JayHtmlScript,
} from '@jay-framework/compiler-jay-html';
import {
    RuntimeMode,
    checkValidationErrors,
    type JayHtmlHeadMeta,
    WithValidations,
    servedHeadMeta,
} from '@jay-framework/compiler-shared';
import { getLogger } from '@jay-framework/logger';
import { parse as parseHtml } from 'node-html-parser';
import { transform as esbuildTransform } from 'esbuild';
import path from 'node:path';
import fs from 'node:fs/promises';

export interface ServerElementCompileResult {
    cssFile?: string;
    /** External URLs extracted from @import rules (e.g., Google Fonts) */
    cssImports?: string[];
    headMeta?: JayHtmlHeadMeta;
    /** Passthrough `<script jay-script="allow">` tags from the jay-html template (DL#149 Phase 2). */
    scripts?: JayHtmlScript[];
    /** The markdown element (DL#257) beside the server element, when compiled. */
    markdownElementFile?: string;
}

/** `route.server-element.js` → `route.markdown-element.js` (DL#257). */
export function markdownElementPathFor(serverElementPath: string): string {
    return serverElementPath.replace(/\.server-element\.js$/, '.markdown-element.js');
}

export async function compileServerElement(
    jayHtmlContent: string,
    jayHtmlFilename: string,
    jayHtmlDir: string,
    outputPath: string,
    projectRoot: string,
    tsConfigFilePath?: string,
    sourceDir?: string,
    minifyCss: boolean = true,
    /** Also compile the markdown element (DL#257). */
    markdown: boolean = false,
): Promise<ServerElementCompileResult> {
    const parse = async () =>
        checkValidationErrors(
            (await parseJayFile(
                jayHtmlContent,
                jayHtmlFilename,
                jayHtmlDir,
                { relativePath: tsConfigFilePath },
                JAY_IMPORT_RESOLVER,
                projectRoot,
                sourceDir,
            )) as WithValidations<JayHtmlSourceFile>,
        );
    const parsedJayFile = await parse();

    const serverElementCode = checkValidationErrors(generateServerElementFile(parsedJayFile));

    const outputDir = path.dirname(outputPath);
    await fs.mkdir(outputDir, { recursive: true });

    const tsPath = outputPath.replace(/\.js$/, '.ts');
    await fs.writeFile(tsPath, serverElementCode as string, 'utf-8');

    // DL#257: the markdown element, from its own parse (coordinate assignment mutates the tree).
    const markdownOutputPath = markdown ? markdownElementPathFor(outputPath) : undefined;
    const markdownTsPath = markdownOutputPath?.replace(/\.js$/, '.ts');
    if (markdownTsPath) {
        const markdownCode = checkValidationErrors(generateMarkdownElementFile(await parse()));
        await fs.writeFile(markdownTsPath, markdownCode as string, 'utf-8');
    }

    const jayOptions: JayRollupConfig = { tsConfigFilePath };

    await viteBuild({
        root: projectRoot,
        publicDir: false,
        plugins: [jayRuntime(jayOptions)],
        build: {
            outDir: outputDir,
            emptyOutDir: false,
            minify: false,
            ssr: true,
            rollupOptions: {
                input: {
                    [path.basename(outputPath, '.js')]: tsPath,
                    ...(markdownOutputPath && {
                        [path.basename(markdownOutputPath, '.js')]: markdownTsPath!,
                    }),
                },
                external: [/^node:/, /^@jay-framework\//],
                output: {
                    entryFileNames: '[name].js',
                    format: 'es',
                },
            },
        },
        logLevel: 'warn',
    });

    await fs.rm(tsPath, { force: true });
    if (markdownTsPath) await fs.rm(markdownTsPath, { force: true });

    let cssFile: string | undefined;
    let cssImports: string[] | undefined;
    const css = (parsedJayFile as any).css as string | undefined;
    if (css) {
        cssImports = extractCssImportUrls(css);

        const cssContent = minifyCss
            ? (await esbuildTransform(css, { loader: 'css', minify: true })).code
            : css;
        const hash = createHash('sha256').update(cssContent).digest('hex').slice(0, 8);
        const baseName = path.basename(outputPath, '.server-element.js');
        const cssFilename = `${baseName}-${hash}.css`;
        await fs.writeFile(path.join(outputDir, cssFilename), cssContent, 'utf-8');
        cssFile = cssFilename;
    }

    getLogger().info(`[Build] Compiled server element: ${path.basename(outputPath)}`);
    return {
        cssFile,
        cssImports,
        headMeta: servedHeadMeta(parsedJayFile.headMeta),
        scripts: parsedJayFile.scripts,
        ...(markdownOutputPath && { markdownElementFile: markdownOutputPath }),
    };
}

/**
 * Compile a per-route server element from the original jay-html (DL#144).
 * All bindings (slow, fast, interactive) are dynamic — read from ViewState at render time.
 *
 * Unlike per-instance compilation where jayHtmlDir === outputDir, here the source
 * directory differs from the output directory. We resolve all relative paths in the
 * jay-html to absolute before parsing, so the generated TypeScript imports are
 * resolvable from the output directory.
 */
export async function compileRouteServerElement(
    jayHtmlPath: string,
    outputPath: string,
    projectRoot: string,
    tsConfigFilePath?: string,
    minifyCss: boolean = true,
    /** Also compile the markdown element (DL#257). */
    markdown: boolean = false,
): Promise<ServerElementCompileResult> {
    const jayHtmlContent = await fs.readFile(jayHtmlPath, 'utf-8');
    const sourceDir = path.dirname(jayHtmlPath);
    const outputDir = path.dirname(outputPath);

    const jayHtml = resolveJayHtmlPaths(jayHtmlContent, sourceDir, outputDir);

    return compileServerElement(
        jayHtml,
        path.basename(jayHtmlPath),
        outputDir,
        outputPath,
        projectRoot,
        tsConfigFilePath,
        sourceDir,
        minifyCss,
        markdown,
    );
}

export interface RouteHydrateCompileResult {
    jsFile: string;
}

/**
 * Compile a per-route hydrate script from the original jay-html (DL#144).
 * Phase-aware: only interactive bindings get coordinates and adoption code.
 * Produces a client-side ES module that exports `hydrate()`.
 */
export async function compileRouteHydrateScript(
    jayHtmlPath: string,
    outputDir: string,
    projectRoot: string,
    tsConfigFilePath?: string,
    minify: boolean = true,
): Promise<RouteHydrateCompileResult> {
    const jayHtmlContent = await fs.readFile(jayHtmlPath, 'utf-8');
    const sourceDir = path.dirname(jayHtmlPath);

    const jayHtml = resolveJayHtmlPaths(jayHtmlContent, sourceDir, outputDir);

    const jayFile = await parseJayFile(
        jayHtml,
        path.basename(jayHtmlPath),
        outputDir,
        { relativePath: tsConfigFilePath },
        JAY_IMPORT_RESOLVER,
        projectRoot,
        sourceDir,
    );
    const parsedJayFile = checkValidationErrors(jayFile);

    const hydrateCode = checkValidationErrors(
        generateElementHydrateFile(parsedJayFile, RuntimeMode.MainTrusted),
    ) as string;

    await fs.mkdir(outputDir, { recursive: true });

    const tsPath = path.join(outputDir, 'route.hydrate.ts');
    await fs.writeFile(tsPath, hydrateCode, 'utf-8');

    const jayOptions: JayRollupConfig = { tsConfigFilePath };

    await viteBuild({
        root: projectRoot,
        publicDir: false,
        plugins: [...jayStackCompiler(jayOptions)],
        build: {
            outDir: outputDir,
            emptyOutDir: false,
            minify,
            manifest: 'route-hydrate-manifest.json',
            rollupOptions: {
                input: { 'route.hydrate': tsPath },
                external: (id) => id.startsWith('@jay-framework/'),
                output: {
                    entryFileNames: '[name]-[hash].js',
                    format: 'es',
                },
                preserveEntrySignatures: 'exports-only',
            },
        },
        logLevel: 'warn',
    });

    await fs.rm(tsPath, { force: true });

    const manifestPath = path.join(outputDir, 'route-hydrate-manifest.json');
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8'));
    await fs.rm(manifestPath, { force: true });

    const entryKey = Object.keys(manifest).find((k) => (manifest[k] as any).isEntry);
    if (!entryKey) throw new Error('No entry in route hydrate manifest');
    const jsFile = (manifest[entryKey] as any).file as string;

    getLogger().info(`[Build] Compiled route hydrate script: ${jsFile}`);
    return { jsFile };
}

/**
 * Rewrite relative paths in jay-html script/link tags so they resolve from `targetDir`.
 * Resolves each relative path to absolute via `sourceDir`, then makes it relative to `targetDir`.
 */
function resolveJayHtmlPaths(html: string, sourceDir: string, targetDir: string): string {
    const root = parseHtml(html, {
        comment: true,
        blockTextElements: { script: true, style: true },
    });

    const rewrite = (el: any, attr: string) => {
        const val = el.getAttribute(attr);
        if (val && (val.startsWith('./') || val.startsWith('../'))) {
            const abs = path.resolve(sourceDir, val);
            let rel = path.relative(targetDir, abs);
            if (!rel.startsWith('.')) rel = './' + rel;
            el.setAttribute(attr, rel);
        }
    };

    for (const el of root.querySelectorAll('script[type="application/jay-data"]')) {
        rewrite(el, 'contract');
    }
    for (const el of root.querySelectorAll('script[type="application/jay-headless"]')) {
        rewrite(el, 'src');
        rewrite(el, 'contract');
    }
    for (const el of root.querySelectorAll('script[type="application/jay-headfull"]')) {
        rewrite(el, 'src');
        rewrite(el, 'contract');
    }
    for (const el of root.querySelectorAll('link[rel="stylesheet"]')) {
        rewrite(el, 'href');
    }

    return root.toString();
}

/**
 * Extract external @import URLs from CSS for preload hints (DL#146).
 * Only extracts absolute URLs — relative @imports are local and don't need preloading.
 */
function extractCssImportUrls(css: string): string[] {
    const imports: string[] = [];
    const re = /@import\s*(?:url\(\s*['"]?([^'")]+)['"]?\s*\)|['"]([^'"]+)['"])/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(css)) !== null) {
        const url = match[1] || match[2];
        if (url.startsWith('https://')) {
            imports.push(url);
        }
    }
    return imports;
}
