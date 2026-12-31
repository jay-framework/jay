import { HTMLElement } from 'node-html-parser';

// Addresses that run code when a visitor follows them, and `srcdoc`, a page of its own. They are `code`, as a
// `<script>` is (DL#291).

export const SCRIPT_URL = /(?:javascript|vbscript):/g;

const URL_ATTRIBUTES = new Set(['href', 'xlink:href', 'src', 'action', 'formaction', 'data']);
/** An animation can set the `href` of the link around it. `values` is a list. */
const ANIMATION_TAGS = new Set(['set', 'animate']);
const ANIMATED_VALUES = new Set(['to', 'from', 'by', 'values']);

/** The attributes of an element that run code, as comparable strings. */
export function codeAttributes(el: HTMLElement): string[] {
    const tag = el.rawTagName?.toLowerCase() ?? '';
    return Object.entries(el.attributes)
        .map(([name, value]) => [name.toLowerCase(), value])
        .filter(([name, value]) => {
            if (name === 'srcdoc') return value !== '';
            if (ANIMATION_TAGS.has(tag) && ANIMATED_VALUES.has(name))
                return asUrl(value).split(';').some(isScriptUrl);
            return URL_ATTRIBUTES.has(name) && isScriptUrl(value);
        })
        .map(([name, value]) => `${tag} ${name}=${value}`);
}

function isScriptUrl(value: string): boolean {
    // A binding can be empty, so `{x}javascript:` counts too.
    return (
        asUrl(value)
            .replace(/\{[^{}]*\}/g, '')
            .search(SCRIPT_URL) === 0
    );
}

/** As a browser reads an address: without spaces and control characters, and with entities decoded. */
export function asUrl(text: string): string {
    return text
        .replace(/&#x([0-9a-f]+);?/gi, (_, code) => character(parseInt(code, 16)))
        .replace(/&#(\d+);?/g, (_, code) => character(Number(code)))
        .replace(/&colon;/gi, ':')
        .replace(/&(?:tab|newline);/gi, '')
        .replace(/[\u0000-\u0020]/g, '')
        .toLowerCase();
}

function character(code: number): string {
    return code <= 0x10ffff ? String.fromCodePoint(code) : '';
}
