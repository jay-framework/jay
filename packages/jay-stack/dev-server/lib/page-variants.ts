/**
 * Page variants (DL#278): `page.<name>.jay-html` next to a project page's `page.jay-html`. A variant
 * shares the page folder's `page.ts`, `page.jay-contract` and route; the dev server serves it for
 * `?_jay_page_variant=<name>`. Production ignores variants (the route scanner matches
 * `page.jay-html` only).
 */

import { existsSync, readdirSync } from 'fs';
import path from 'path';
import type { JayRoute } from '@jay-framework/stack-route-scanner';

/** Query param that selects a page variant in the dev server. */
export const PAGE_VARIANT_QUERY_PARAM = '_jay_page_variant';

export const PAGE_JAY_HTML = 'page.jay-html';
const VARIANT_NAME = '[a-z0-9][a-z0-9-]*';
/** A valid page variant name: `b` in `page.b.jay-html`. `jay-stack validate` checks file names against it. */
export const PAGE_VARIANT_NAME_PATTERN = new RegExp(`^${VARIANT_NAME}$`);
const VARIANT_FILE_PATTERN = new RegExp(`^page\\.(${VARIANT_NAME})\\.jay-html$`);

export interface PageVariantInfo {
    /** `b` for `page.b.jay-html`. Preview URL: `<route>?_jay_page_variant=<name>`. */
    name: string;
    jayHtmlPath: string;
}

/**
 * A route as served for one request. For a page variant, `jayHtmlPath` is the variant file and
 * `pageContractPath` is the default page's contract, which the variant shares.
 */
export type ServedRoute = JayRoute & { pageContractPath?: string };

/**
 * True for `page.jay-html` and `page.<name>.jay-html`. Checks the name only: a removed variant file
 * still belongs to its folder's route (DL#280).
 */
export function isPageTemplate(filePath: string): boolean {
    const fileName = path.basename(filePath);
    return fileName === PAGE_JAY_HTML || VARIANT_FILE_PATTERN.test(fileName);
}

/** Only project pages (`page.jay-html` under the pages root) have variants; plugin routes do not. */
export function hasPageVariants(jayHtmlPath: string, pagesRootFolder: string): boolean {
    return (
        path.basename(jayHtmlPath) === PAGE_JAY_HTML &&
        jayHtmlPath.startsWith(path.resolve(pagesRootFolder) + path.sep)
    );
}

/** The variants beside a project page, sorted by name. Read from disk on every call. */
export function listPageVariants(jayHtmlPath: string, pagesRootFolder: string): PageVariantInfo[] {
    if (!hasPageVariants(jayHtmlPath, pagesRootFolder)) return [];
    const dir = path.dirname(jayHtmlPath);
    let files: string[];
    try {
        files = readdirSync(dir);
    } catch {
        return [];
    }
    return files
        .map((file) => file.match(VARIANT_FILE_PATTERN))
        .filter((match): match is RegExpMatchArray => match !== null)
        .map((match) => ({ name: match[1], jayHtmlPath: path.join(dir, match[0]) }))
        .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The route to serve for variant `name`, or undefined when the route has no variants, the name breaks
 * the grammar, or the file does not exist.
 */
export function routeForPageVariant(
    route: JayRoute,
    name: string,
    pagesRootFolder: string,
): ServedRoute | undefined {
    if (
        !hasPageVariants(route.jayHtmlPath, pagesRootFolder) ||
        !PAGE_VARIANT_NAME_PATTERN.test(name)
    )
        return undefined;
    const variantPath = path.join(path.dirname(route.jayHtmlPath), `page.${name}.jay-html`);
    if (!existsSync(variantPath)) return undefined;
    return {
        ...route,
        jayHtmlPath: variantPath,
        pageContractPath: pageContractPathOf(route),
    };
}

/** The page contract path: the default page's sibling `.jay-contract`, shared by its variants. */
export function pageContractPathOf(route: ServedRoute): string {
    return route.pageContractPath ?? route.jayHtmlPath.replace('.jay-html', '.jay-contract');
}
