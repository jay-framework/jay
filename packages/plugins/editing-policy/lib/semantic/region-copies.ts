import fs from 'fs';
import path from 'path';
import { parse as parseYaml } from 'yaml';
import { HTMLElement, NodeType } from 'node-html-parser';
import {
    CONTENT_MARKER,
    isRegionTag,
    LoadedTemplate,
    materialise,
    normalizeExpr,
    parseInlineDeclarations,
    readAttr,
} from '@jay-framework/compiler-inline-composition';
import { isContentAttribute } from '../changes/attributes.js';
import { CssBlock, CssEvidence, isCssOverride, normalizeCss } from '../changes/css.js';
import { parseJayHtml, POLICY_ATTR } from '../changes/parts.js';
import { ParsedPage } from './regions.js';

// Is a region, or its CSS, what `jay-stack sync` copies from the template? (DL#291 §3)

/** The contract name of a region, by which provenance is keyed; its tag is `jay:<name>`. */
function contractName(region: HTMLElement): string {
    return (region.rawTagName ?? '').toLowerCase().replace(/^jay:/, '');
}

function elementChildren(el: HTMLElement): HTMLElement[] {
    return el.childNodes.filter((n): n is HTMLElement => n.nodeType === NodeType.ELEMENT_NODE);
}

function regionsIn(root: HTMLElement): HTMLElement[] {
    return elementChildren(root).flatMap((el) => [
        ...(isRegionTag(el) ? [el] : []),
        ...regionsIn(el),
    ]);
}

/** The regions of a page's candidate version, with their templates read from the candidate on disk. */
export class RegionCopies {
    private readonly templates = new Map<string, Template | null>();

    constructor(
        private readonly provenance: ParsedPage['provenance'],
        private readonly candidateRoot: string,
        private readonly page: string,
    ) {}

    private template(templatePath: string): Template | null {
        let template = this.templates.get(templatePath);
        if (template === undefined) {
            template = loadTemplate(this.candidateRoot, templatePath);
            this.templates.set(templatePath, template);
        }
        return template;
    }

    private templatePath(region: HTMLElement): string | undefined {
        return this.provenance.get(contractName(region));
    }

    /** The markup of the region after a `sync` that starts from `source`, or `undefined` if it fails. */
    private synced(source: string): string | undefined {
        const { html, errors } = materialise(source, {
            preserveOverrides: true,
            resolveTemplate: (name) => this.provenance.get(name) ?? null,
            loadTemplate: (templatePath) => this.template(templatePath),
        });
        if (errors.length > 0) return undefined;
        return markup(parseJayHtml(html).childNodes[0] as HTMLElement);
    }

    /** Is `after` what `sync` makes of `before`, with the overrides and slots that one already had? */
    isReflatten(before: HTMLElement, after: HTMLElement): boolean {
        // Without a template the region is left as it is, so it could only match itself.
        if (!this.templatePath(after)) return false;
        return this.synced(before.outerHTML) === markup(after);
    }

    /** Is the region an exact copy of its template, without overrides? */
    isCopy(region: HTMLElement): boolean {
        if (!this.templatePath(region)) return false;
        const empty = parseJayHtml(region.outerHTML).childNodes[0] as HTMLElement;
        empty.set_content('');
        return this.synced(empty.outerHTML) === markup(region);
    }

    /** Every element that is, or is inside, an exact copy. */
    copiedElements(root: HTMLElement): Set<HTMLElement> {
        const copied = new Set<HTMLElement>();
        const addAll = (el: HTMLElement) => {
            copied.add(el);
            elementChildren(el).forEach(addAll);
        };
        for (const region of regionsIn(root)) {
            if (!copied.has(region) && this.isCopy(region)) addAll(region);
        }
        return copied;
    }

    /**
     * The imports that `sync` copied from the templates of the regions into the page (DL#289). Counts every
     * template this instance has read, so use one that has only seen `root`.
     */
    carriedImports(root: HTMLElement): Set<HTMLElement> {
        // Comparing a region loads its template, and those of the regions in it.
        regionsIn(root).forEach((region) => this.isCopy(region));
        const declared = new Set([...this.templates.values()].flatMap((t) => t?.imports ?? []));
        return new Set(
            headlessImports(root).filter((el) => declared.has(importKey(el, this.page))),
        );
    }

    /**
     * Is a CSS change only what `sync` does to the `@scope` blocks of regions? Each added block is a
     * copy of a template's CSS. A block that went away is replaced by one, or its regions are gone.
     */
    isRegionCss({ removed, added, cand, candBlocks }: CssEvidence): boolean {
        const regions = regionsIn(cand);
        const elements = cand.querySelectorAll('*');
        const isUsed = (name: string) =>
            regions.some((r) => readAttr(r, 'ref') === name) ||
            elements.some((el) => hasStaticClass(el, name));
        const isCanonical = (block: CssBlock) => this.isTemplateCss(block, regions, elements);
        return (
            added.every(({ block }) => block !== undefined && isCanonical(block)) &&
            removed.every(
                ({ block }) =>
                    block !== undefined &&
                    !isCssOverride(block.body) &&
                    block.roots
                        .filter(isUsed)
                        .every((root) =>
                            candBlocks.some((c) => c.roots.includes(root) && isCanonical(c)),
                        ),
            )
        );
    }

    private isTemplateCss(
        block: CssBlock,
        regions: HTMLElement[],
        elements: HTMLElement[],
    ): boolean {
        const styled = regions.filter((r) => block.roots.includes(readAttr(r, 'ref') ?? ''));
        const everyRootIsARegion = block.roots.every(
            (root) =>
                styled.some((r) => readAttr(r, 'ref') === root) &&
                !elements.some((el) => hasStaticClass(el, root)),
        );
        if (!everyRootIsARegion || !block.topLevel) return false;
        const [templatePath, ...others] = new Set(styled.map((r) => this.templatePath(r)));
        if (!templatePath || others.length > 0) return false;
        const css = this.template(templatePath)?.css;
        if (css === undefined || normalizeCss(css) !== block.body) return false;
        const limits = [...block.limits].sort().join();
        return styled.every((r) => this.childRefs(r).join() === limits);
    }

    /** The refs of the regions directly inside, at which the CSS of a region stops (DL#203). */
    private childRefs(region: HTMLElement): string[] {
        const direct = (el: HTMLElement): HTMLElement[] =>
            elementChildren(el).flatMap((child) => (isRegionTag(child) ? [child] : direct(child)));
        const refs = direct(region)
            .filter((child) => this.templatePath(child))
            .flatMap((child) => readAttr(child, 'ref') || []);
        return [...new Set(refs)].sort();
    }
}

function hasStaticClass(el: HTMLElement, name: string): boolean {
    return (el.getAttribute('class') ?? '').split(/\s+/).includes(name);
}

/** A template, with the keys of the imports that `sync` copies from it. */
type Template = LoadedTemplate & { imports: string[] };

/** `sync` doesn't copy an import with a `key`: it is data of the page, not a component. */
function headlessImports(root: HTMLElement): HTMLElement[] {
    return root
        .querySelectorAll('script[type="application/jay-headless"]')
        .filter((el) => !el.getAttribute('key'));
}

/** An import with its props. Relative paths count from the project root, so two files can be compared. */
function importKey(el: HTMLElement, file: string): string {
    const { plugin } = el.attributes;
    const isPath = (name: string) =>
        name === 'template' || name === 'src' || (name === 'contract' && !plugin);
    const attributes = Object.entries(el.attributes)
        .map(([name, value]) => [
            name,
            isPath(name) ? path.posix.join(path.posix.dirname(file), value) : value,
        ])
        .sort(([a], [b]) => a.localeCompare(b));
    return JSON.stringify([attributes, importProps(el.rawText)], sortedKeys);
}

/** A `JSON.stringify` replacer: the order of keys has no meaning in props, the order of a list does. */
function sortedKeys(_key: string, value: unknown): unknown {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
}

function importProps(text: string): unknown {
    try {
        return parseYaml(text) ?? null;
    } catch {
        return text;
    }
}

function loadTemplate(projectRoot: string, templatePath: string): Template | null {
    let content: string;
    try {
        content = fs.readFileSync(path.join(projectRoot, templatePath), 'utf-8');
    } catch {
        return null;
    }
    const root = parseJayHtml(content);
    const css = root
        .querySelectorAll('style')
        .map((el) => el.rawText)
        .join('\n\n');
    const body = root.querySelector('body');
    return (
        body && {
            body: body.innerHTML,
            css: css.trim() ? css : undefined,
            imports: headlessImports(root).map((el) => importKey(el, templatePath)),
        }
    );
}

/** Never written by `sync`, or judged by `policy`. `override` and `page-scope` do count. */
const NOT_COMPARED = new Set(['jc', CONTENT_MARKER, POLICY_ATTR]);

/**
 * The elements below `parent` with their attributes, modulo formatting. Text and content attributes are
 * left out because they are a `content` change of their own, and CSS is a change of its own too.
 */
function markup(parent: HTMLElement): string {
    const describe = (el: HTMLElement): unknown => {
        const tag = el.rawTagName.toLowerCase();
        const attributes = Object.entries(el.attributes)
            .map(([name, value]) => [name.toLowerCase(), value])
            .filter(([name]) => name !== 'style' && !NOT_COMPARED.has(name))
            .filter(([name]) => !isContentAttribute(tag, name))
            .map(([name, value]) => [name, normalizeExpr(value)])
            .sort(([a], [b]) => a.localeCompare(b));
        const style = parseInlineDeclarations(el.getAttribute('style')).map(([prop, value]) => [
            prop,
            normalizeExpr(value),
        ]);
        return [tag, attributes, style, below(el)];
    };
    const below = (el: HTMLElement): unknown[] =>
        elementChildren(el)
            .filter((child) => child.rawTagName.toLowerCase() !== 'style')
            .map(describe);
    return JSON.stringify(below(parent));
}
