// String-literal escaping for generated code (DL#250). A leaf module: imported by the
// expression compiler, so it must not import compiler modules.

export interface GrammarEscapeOptions {
    /** Text inside `<pre>` (DL#262): its whitespace is content, so the grammar must not collapse it. */
    preserveWhitespace?: boolean;
}

/**
 * Pre-escape static text that the expression grammar wraps in a '…' or `…` literal (DL#250).
 * Whitespace stays raw because the grammar collapses it, unless `preserveWhitespace` is set.
 */
export function escapeForGrammar(text: string, options: GrammarEscapeOptions = {}): string {
    const escaped = text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/`/g, '\\`');
    return options.preserveWhitespace ? escapeWhitespaceOutsideBindings(escaped) : escaped;
}

/**
 * DL#262: turn the whitespace the grammar would collapse into JS escapes, outside `{…}` bindings
 * (whitespace inside a binding is binding syntax). Newlines and tabs become `\n` / `\t`; in a run
 * of spaces, every space after the first becomes `\x20` (a single space survives the grammar).
 */
function escapeWhitespaceOutsideBindings(text: string): string {
    return text
        .split(/(\{[^{}]*\})/)
        .map((part, i) => (i % 2 === 1 ? part : escapeWhitespace(part)))
        .join('');
}

function escapeWhitespace(text: string): string {
    return text
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n')
        .replace(/\t/g, '\\t')
        .replace(/(?<= ) /g, '\\x20');
}

const OPEN_BRACE_ENTITY = /&(?:#0*123|#[xX]0*7[bB]|lbrace|lcub);/g;
const CLOSE_BRACE_ENTITY = /&(?:#0*125|#[xX]0*7[dD]|rbrace|rcub);/g;
const OPEN_BRACE_SENTINEL = '\uE000';
const CLOSE_BRACE_SENTINEL = '\uE001';

/**
 * DL#262: an entity-encoded brace is a literal brace, not a binding. Before entities are decoded for
 * the grammar, replace these entities with private-use sentinels the grammar does not read as braces.
 */
export function protectBraceEntities(text: string): string {
    return text
        .replace(OPEN_BRACE_ENTITY, OPEN_BRACE_SENTINEL)
        .replace(CLOSE_BRACE_ENTITY, CLOSE_BRACE_SENTINEL);
}

/**
 * DL#262: the sentinels in generated code become `\u007B` / `\u007D` escapes (they sit in a string
 * literal). An escape, not a raw brace, so a `$` before it cannot open `${` in a template literal.
 */
export function restoreBraceSentinelsInCode(code: string): string {
    return code.replace(/\uE000/g, '\\u007B').replace(/\uE001/g, '\\u007D');
}

/** DL#262: the sentinels in plain text (a validation message) become braces. */
export function restoreBraceSentinelsInText(text: string): string {
    return text.replace(/\uE000/g, '{').replace(/\uE001/g, '}');
}

/** Escape text written directly (without the grammar) into a JS single-quoted literal (DL#250). */
export function escapeForJsString(text: string): string {
    return text
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}

/** A static SSR attribute value: HTML-encoded for `attr="…"`, then escaped for a JS '…' literal. */
export function escapeStaticAttrForJs(value: string): string {
    return escapeForJsString(encodeHtmlAttributeValue(value));
}

function encodeHtmlAttributeValue(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}
