// String-literal escaping for generated code (DL#250). A leaf module: imported by the
// expression compiler, so it must not import compiler modules.

/**
 * Pre-escape static text that the expression grammar wraps in a '…' or `…` literal (DL#250).
 * Whitespace stays raw because the grammar collapses it.
 */
export function escapeForGrammar(text: string): string {
    return text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/`/g, '\\`');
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
