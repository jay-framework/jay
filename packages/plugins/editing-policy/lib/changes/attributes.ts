import { HTMLElement } from 'node-html-parser';

// Attributes that are `content` and not `design` (DL#291 Q14, Q18).

const MEDIA_TAGS = new Set(['img', 'source', 'video', 'audio']);
const MEDIA_ATTRIBUTES = new Set(['src', 'srcset', 'alt', 'poster']);

/** Is this attribute `content` on this element? `tag` and `name` in lower case. */
export function isContentAttribute(tag: string, name: string): boolean {
    return MEDIA_TAGS.has(tag) ? MEDIA_ATTRIBUTES.has(name) : tag === 'a' && name === 'href';
}

/** The content attributes of an element, as a comparable string. */
export function contentAttributes(el: HTMLElement): string {
    const tag = el.rawTagName?.toLowerCase() ?? '';
    return Object.entries(el.attributes)
        .map(([name, value]) => [name.toLowerCase(), value])
        .filter(([name]) => isContentAttribute(tag, name))
        .map(([name, value]) => `${name}=${value}`)
        .sort()
        .join('\u0001');
}
