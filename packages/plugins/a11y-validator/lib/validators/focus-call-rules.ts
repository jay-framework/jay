import fs from 'node:fs';
import path from 'node:path';
import { camelCase, maskSource } from '@jay-framework/compiler-shared';
import type { JayHtmlValidationContext } from '@jay-framework/compiler-shared';
import { canTakeFocus, hasAncestor, hasAttribute, isComponentTag, tagOf } from '../dom.js';
import type { Report } from './focus-rules.js';

/**
 * DL#279 — `focus-non-focusable-ref`: the component `.ts` calls `.focus()` inside
 * `refs.<path>.exec$(…)` (or `refs.<path>.find(…)?.exec$(…)`), but the element with that `ref` in
 * the jay-html cannot take focus, so the call does nothing. No TypeScript AST: a scan of
 * `maskSource` output, where comments and string text are blanked and offsets are kept.
 */

const RULE = 'focus-non-focusable-ref';

const IDENT = '[A-Za-z_$][\\w$]*';

/** `refs.a.b` followed by `.exec$(` or `.find(`; the shortest path wins, so `exec$`/`find` are never path segments. */
const REF_CALL = new RegExp(
    `(?<![\\w$.])refs((?:\\s*\\.\\s*${IDENT})+?)\\s*(\\.\\s*find\\s*\\(|\\??\\.\\s*exec\\$\\s*\\()`,
    'g',
);

/** After `find(…)`: the `exec$(` call on the item it returns. */
const EXEC_AFTER_FIND = /\s*\??\.\s*exec\$\s*\(/y;

/** The callback's element parameter: `(el) =>`, `(el: T) =>`, `el =>`, `function (el)`. */
const CALLBACK_PARAM = new RegExp(
    `^\\s*(?:async\\s+)?(?:\\(\\s*(${IDENT})|(${IDENT})\\s*=>|function\\s*(?:${IDENT})?\\s*\\(\\s*(${IDENT}))`,
);

/** The callback makes the element focusable itself (`el.tabIndex = -1`). */
const SETS_TAB_INDEX = /\.\s*tabIndex\s*=(?!=)/;

/** `setAttribute(` in masked text; its blanked first argument is read from the original. */
const SET_ATTRIBUTE_CALL = /\.\s*setAttribute\s*\(/g;
const TABINDEX_ARGUMENT = /\s*['"`]tabindex['"`]/iy;

interface ComponentSource {
    fileName: string;
    text: string;
}

interface FocusCall {
    /** The ref path as written after `refs.`, e.g. `lineItems.heading`. */
    refPath: string;
    line: number;
}

export function checkFocusOnNonFocusableRef(
    ctx: JayHtmlValidationContext,
    elements: any[],
    report: Report,
): void {
    if (ctx.validationOverrides?.a11y?.[`allow-${RULE}`] === true) return;
    const elementsByRef = refElements(elements);
    if (elementsByRef.size === 0) return;
    const source = readComponentSource(ctx);
    if (!source) return;

    const headlessKeys = new Set(
        ctx.headlessImports.flatMap((imp) => (imp.key ? [imp.key, camelCase(imp.key)] : [])),
    );
    for (const call of findFocusCalls(source.text)) {
        if (headlessKeys.has(call.refPath.split('.')[0])) continue;
        for (const el of elementsByRef.get(refKey(call.refPath)) ?? []) {
            if (isComponentTag(el) || canTakeFocus(el)) continue;
            const tag = tagOf(el);
            report(RULE, {
                message: `<${tag} ref="${el.getAttribute('ref')}"> cannot take focus: .focus() on refs.${call.refPath} at ${source.fileName}:${call.line} does nothing.`,
                suggestion:
                    'Add tabindex="-1" to the element: it can then take focus from code and stays out of the Tab order.',
                element: `<${tag}>`,
                attribute: 'ref',
            });
        }
    }
}

/**
 * The `refs` key of a `ref` attribute: each dotted segment camelCased, as the compiler names page refs
 * (`jay-html-compiler.ts:392-393`) and nests dotted ones (`:373-376`).
 */
function refKey(ref: string): string {
    return ref
        .split('.')
        .map((segment) => camelCase(segment.trim()))
        .join('.');
}

/** A `<jay:…>` tag: the compiler gives the template inside it its own refs (`jay-html-compiler.ts:945-976`). */
function isJayInstance(el: any): boolean {
    return tagOf(el).startsWith('jay:');
}

/** Elements by page ref; a ref inside a `<jay:…>` instance belongs to the instance, not to the page. */
function refElements(elements: any[]): Map<string, any[]> {
    const byRef = new Map<string, any[]>();
    for (const el of elements) {
        if (!hasAttribute(el, 'ref') || hasAncestor(el, isJayInstance)) continue;
        const key = refKey(el.getAttribute('ref') ?? '');
        byRef.set(key, [...(byRef.get(key) ?? []), el]);
    }
    return byRef;
}

/** The component `.ts` of a jay-html: `<name>.ts` next to it, else `page.ts` (as stack-cli `findComponentFile`). */
function readComponentSource(ctx: JayHtmlValidationContext): ComponentSource | undefined {
    const jayHtmlPath = path.resolve(ctx.projectRoot, ctx.filePath);
    const dir = path.dirname(jayHtmlPath);
    const name = path.basename(jayHtmlPath, '.jay-html');
    for (const candidate of [path.join(dir, `${name}.ts`), path.join(dir, 'page.ts')]) {
        if (!fs.existsSync(candidate)) continue;
        return { fileName: path.basename(candidate), text: fs.readFileSync(candidate, 'utf-8') };
    }
    return undefined;
}

function findFocusCalls(text: string): FocusCall[] {
    const masked = maskSource(text);
    const calls: FocusCall[] = [];
    for (const match of masked.matchAll(REF_CALL)) {
        let open = match.index! + match[0].length - 1;
        if (/find/.test(match[2])) {
            const findClose = closingParen(masked, open);
            if (findClose < 0) continue;
            EXEC_AFTER_FIND.lastIndex = findClose + 1;
            const exec = EXEC_AFTER_FIND.exec(masked);
            if (!exec) continue;
            open = exec.index + exec[0].length - 1;
        }
        const close = closingParen(masked, open);
        if (close < 0) continue;
        if (!focusesElement(masked, text, open + 1, close)) continue;
        calls.push({
            refPath: match[1].replace(/\s+/g, '').slice(1),
            line: masked.slice(0, match.index).split('\n').length,
        });
    }
    return calls;
}

/** Whether the `exec$` callback in `[start, end)` focuses its element without making it focusable first. */
function focusesElement(masked: string, original: string, start: number, end: number): boolean {
    const callback = masked.slice(start, end);
    const param = CALLBACK_PARAM.exec(callback);
    const name = param?.[1] ?? param?.[2] ?? param?.[3];
    const focus = name
        ? new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}\\s*\\??\\.\\s*focus\\s*\\(`)
        : /\.\s*focus\s*\(/;
    if (!focus.test(callback)) return false;
    if (SETS_TAB_INDEX.test(callback)) return false;
    for (const call of callback.matchAll(SET_ATTRIBUTE_CALL)) {
        TABINDEX_ARGUMENT.lastIndex = start + call.index! + call[0].length;
        if (TABINDEX_ARGUMENT.test(original)) return false;
    }
    return true;
}

/** Index of the `)` that closes the `(` at `open`, or -1. Masked text has no parens in strings or comments. */
function closingParen(text: string, open: number): number {
    let depth = 0;
    for (let i = open; i < text.length; i++) {
        if (text[i] === '(') depth++;
        else if (text[i] === ')' && --depth === 0) return i;
    }
    return -1;
}
