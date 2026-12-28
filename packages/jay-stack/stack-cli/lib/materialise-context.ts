/**
 * DL#196 / DL#289 — wire the `@jay-framework/compiler-inline-composition` materialiser to the filesystem.
 *
 * The materialiser (`materialise` / `mergeOverrides`) is pure: template loading and the contract→template
 * map are injected. This module supplies the CLI-side implementation, shared by `jay-stack sync` (re-flatten)
 * and `jay-stack validate` (recursion detection), so both resolve `template=` provenance the same way.
 *
 * Only **design-system elements** — nested `<jay:X>` regions whose `application/jay-headless` import
 * carries `template=` — are resolvable. A region without `template=` is a plain nested/keyed component and
 * `resolveTemplate` returns null for it (the materialiser leaves it as authored).
 */

import path from 'path';
import YAML from 'yaml';
import { paramCase } from 'change-case';
import { parse as parseHtml, type HTMLElement } from 'node-html-parser';
import type {
    LoadedTemplate,
    MaterialiseOptions,
} from '@jay-framework/compiler-inline-composition';

/** A keyless headless import read from a template head, re-based to the page folder (DL#289). */
export interface CarriedImport {
    /** the `<jay:X>` tag it backs: `as=` | plugin `contract=` | paramCase(contract name) */
    tagName: string;
    /** `plugin:<plugin>:<contract>` | `local:<abs contract path>` */
    identity: string;
    /** attributes in source order; relative paths re-based to the page folder */
    attributes: [string, string][];
    /** YAML props body, verbatim */
    body: string;
    /** absolute path of the template that declared it, for messages */
    fromTemplate: string;
}

export interface MaterialiseContext {
    options: MaterialiseOptions;
    /** keyless headless imports of every template loaded so far, in load order */
    nestedImports(): CarriedImport[];
    /** skipped keyed imports, differing plugin props bodies */
    warnings: string[];
    /** tag conflicts, unreadable contracts */
    errors: string[];
}

type ReadFile = (absPath: string) => string | undefined;

const HEADLESS_SCRIPT = 'head script[type="application/jay-headless"]';
const REBASED_ATTRIBUTES = ['template', 'src'];

/**
 * Build the `resolveTemplate` / `loadTemplate` pair for a page, collecting each loaded template's headless
 * imports as it goes.
 *
 * The contract→path map is seeded from the page's own `template=` imports and grows as templates load: a
 * template's `template=` imports join the map, so a nested `<jay:Y>` the page never declared is still
 * re-flattened from its source. This relies on `fillRegions` loading a region's template before it recurses
 * into the region body. Sync carries the collected imports into the page head (`mergeHeadImports`), so the
 * flattened page stands alone at compile time.
 *
 * @param pageDir  directory of the page `.jay-html` (template paths resolve relative to it)
 * @param pageHtml the raw page HTML — its head is read for page-side tag identities
 * @param readFile read an absolute path to a UTF-8 string, or undefined when it cannot be read
 */
export function buildMaterialiseContext(
    pageDir: string,
    pageHtml: string,
    readFile: ReadFile,
    extra: Pick<MaterialiseOptions, 'preserveOverrides' | 'prettify' | 'scopeSelector'> = {},
): MaterialiseContext {
    const warnings: string[] = [];
    const errors: string[] = [];
    const nameToPath = new Map<string, string>();
    const pageImports = new Map<string, string>(); // tag → identity
    const carried = new Map<string, CarriedImport>(); // tag → import

    const pageReader = { pageDir, sourceDir: pageDir, source: 'the page', readFile, errors };
    for (const imp of readHeadImports(parseHtml(pageHtml), pageReader)) {
        // A keyed import is not an inline `<jay:tag>`, but its template= still seeds the map (as before DL#289).
        if (imp.templatePath) nameToPath.set(imp.tagName, imp.templatePath);
        if (!imp.key) pageImports.set(imp.tagName, imp.identity);
    }

    function collect(root: HTMLElement, templatePath: string): void {
        const source = relativeTo(pageDir, templatePath);
        const reader = { pageDir, sourceDir: path.dirname(templatePath), source, readFile, errors };
        for (const imp of readHeadImports(root, reader)) {
            if (imp.key) {
                warnings.push(
                    `template ${source} declares keyed import key="${imp.key}"; keyed imports are not carried into pages`,
                );
                continue;
            }
            // The conflict check runs before the map grows: a template's `template=` may fill the map for a
            // tag the page imports without `template=` only when both name the same identity.
            if (!acceptImport(imp, templatePath)) continue;
            if (imp.templatePath && !nameToPath.has(imp.tagName)) {
                nameToPath.set(imp.tagName, imp.templatePath);
            }
        }
    }

    function acceptImport(imp: HeadImport, templatePath: string): boolean {
        const source = relativeTo(pageDir, templatePath);
        const pageIdentity = pageImports.get(imp.tagName);
        if (pageIdentity !== undefined) {
            if (pageIdentity === imp.identity) return true;
            errors.push(conflictMessage(pageDir, imp, source, pageIdentity, 'the page'));
            return false;
        }
        const earlier = carried.get(imp.tagName);
        if (earlier) {
            if (earlier.identity !== imp.identity) {
                const earlierSource = relativeTo(pageDir, earlier.fromTemplate);
                errors.push(conflictMessage(pageDir, imp, source, earlier.identity, earlierSource));
                return false;
            }
            if (earlier.body.trim() !== imp.body.trim()) {
                warnings.push(
                    `<jay:${imp.tagName}> is imported by ${source} and ${relativeTo(pageDir, earlier.fromTemplate)} with different props; the page keeps the props from ${relativeTo(pageDir, earlier.fromTemplate)}`,
                );
            }
            return true;
        }
        carried.set(imp.tagName, {
            tagName: imp.tagName,
            identity: imp.identity,
            attributes: imp.attributes,
            body: imp.body,
            fromTemplate: templatePath,
        });
        return true;
    }

    const options: MaterialiseOptions = {
        resolveTemplate: (name) => nameToPath.get(name.toLowerCase()) ?? null,
        loadTemplate: (absPath): LoadedTemplate | null => {
            const content = readFile(absPath);
            if (content === undefined) return null;
            const root = parseHtml(content);
            collect(root, absPath);
            const body = root.querySelector('body');
            const css = root
                .querySelectorAll('style')
                .map((s) => s.textContent)
                .join('\n\n');
            return {
                body: body ? body.innerHTML : content,
                css: css.trim() ? css : undefined,
            };
        },
        ...extra,
    };

    return { options, nestedImports: () => [...carried.values()], warnings, errors };
}

interface HeadImport {
    tagName: string;
    identity: string;
    key?: string;
    attributes: [string, string][];
    body: string;
    /** absolute `template=` path, when present */
    templatePath?: string;
}

interface HeadReader {
    pageDir: string;
    /** folder the import's relative paths are written against */
    sourceDir: string;
    /** the file being read, for messages */
    source: string;
    readFile: ReadFile;
    errors: string[];
}

/** Syntactic read of the head's `application/jay-headless` scripts — no plugin or contract resolution. */
function readHeadImports(root: HTMLElement, reader: HeadReader): HeadImport[] {
    const imports: HeadImport[] = [];
    for (const script of root.querySelectorAll(HEADLESS_SCRIPT)) {
        const imp = readHeadImport(script, reader);
        if (imp) imports.push(imp);
    }
    return imports;
}

function readHeadImport(script: HTMLElement, reader: HeadReader): HeadImport | undefined {
    const attrs = script.attributes;
    const contract = attrs.contract;
    if (!contract) return undefined;
    const plugin = attrs.plugin;
    if (attrs.key && !attrs.template)
        return { tagName: '', identity: '', key: attrs.key, attributes: [], body: '' };
    const contractPath = plugin ? undefined : path.resolve(reader.sourceDir, contract);
    const tagName = (
        attrs.as ?? (plugin ? contract : readContractTag(contractPath!, reader))
    )?.toLowerCase();
    if (!tagName) return undefined;
    return {
        tagName,
        identity: plugin ? `plugin:${plugin}:${contract}` : `local:${contractPath}`,
        key: attrs.key,
        attributes: rebaseAttributes(attrs, !plugin, reader),
        body: script.textContent,
        templatePath: attrs.template ? path.resolve(reader.sourceDir, attrs.template) : undefined,
    };
}

/** The contract-derived tag (`paramCase(name)`), matching the compiler's naming. */
function readContractTag(contractPath: string, reader: HeadReader): string | undefined {
    const content = reader.readFile(contractPath);
    const name = content === undefined ? undefined : parseContractName(content);
    if (!name) {
        reader.errors.push(
            `cannot read contract ${relativeTo(reader.pageDir, contractPath)} imported by ${reader.source}`,
        );
        return undefined;
    }
    return paramCase(name);
}

function parseContractName(content: string): string | undefined {
    try {
        const name = YAML.parse(content)?.name;
        return typeof name === 'string' ? name : undefined;
    } catch {
        return undefined;
    }
}

function rebaseAttributes(
    attrs: Record<string, string>,
    rebaseContract: boolean,
    reader: HeadReader,
): [string, string][] {
    return Object.entries(attrs).map(([name, value]) => {
        const isPath = REBASED_ATTRIBUTES.includes(name) || (rebaseContract && name === 'contract');
        if (!isPath) return [name, value];
        return [name, relativeTo(reader.pageDir, path.resolve(reader.sourceDir, value))];
    });
}

/** POSIX relative path from `fromDir`, always starting with `./` or `../` */
function relativeTo(fromDir: string, absPath: string): string {
    const relative = path.relative(fromDir, absPath).split(path.sep).join('/');
    const isExplicitlyRelative = relative.startsWith('./') || relative.startsWith('../');
    return isExplicitlyRelative ? relative : `./${relative}`;
}

function conflictMessage(
    pageDir: string,
    imp: HeadImport,
    source: string,
    otherIdentity: string,
    otherSource: string,
): string {
    return `<jay:${imp.tagName}> is imported by ${source} from ${describeIdentity(pageDir, imp.identity)} but ${otherSource} already imports it from ${describeIdentity(pageDir, otherIdentity)} — use as= to rename one`;
}

function describeIdentity(pageDir: string, identity: string): string {
    const localPrefix = 'local:';
    if (!identity.startsWith(localPrefix)) return identity;
    return relativeTo(pageDir, identity.substring(localPrefix.length));
}
