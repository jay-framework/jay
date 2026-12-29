const HTML_ESCAPE_MAP: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

const HTML_ESCAPE_RE = /[&<>"']/g;

/**
 * HTML-escape a string for safe embedding in HTML content.
 * Escapes: & < > " '
 */
export function escapeHtml(str: string): string {
    return String(str).replace(HTML_ESCAPE_RE, (char) => HTML_ESCAPE_MAP[char]);
}

/**
 * HTML-escape a string for safe embedding in attribute values.
 * Same escaping as escapeHtml — covers all characters that could break
 * out of single-quoted, double-quoted, or unquoted attribute values.
 */
export function escapeAttr(str: string): string {
    return String(str).replace(HTML_ESCAPE_RE, (char) => HTML_ESCAPE_MAP[char]);
}

const SCRIPT_ESCAPE_MAP: Record<string, string> = {
    '<': '\\u003c',
    '\u2028': '\\u2028',
    '\u2029': '\\u2029',
};

const SCRIPT_ESCAPE_RE = /[<\u2028\u2029]/g;

/**
 * A value as a literal for an inline `<script>`: JSON that cannot end the script or open a comment
 * in it (DL#300). Use it instead of `JSON.stringify` for anything written into a script tag.
 * `undefined` becomes the text `undefined`, so the result is not always JSON.
 */
export function inlineScriptJson(value: unknown): string {
    const json = JSON.stringify(value) ?? 'undefined';
    return json.replace(SCRIPT_ESCAPE_RE, (char) => SCRIPT_ESCAPE_MAP[char]);
}
