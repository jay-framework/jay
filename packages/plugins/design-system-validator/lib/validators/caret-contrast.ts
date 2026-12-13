import type { JayHtmlValidationFinding } from '@jay-framework/compiler-shared';
import type { HTMLElement } from 'node-html-parser';
import type { ResolvedStyle } from '../css-cascade.js';
import { contrastRatio, relativeLuminance } from '../token-matcher.js';

/**
 * DL#272 — `caret-contrast`: a text field's own caret colour has less than 3:1 contrast against the
 * field background (WCAG 1.4.11). Runs inside `validateContrast`, on its cascade. The cascade does not
 * inherit, so the caret colour, the text colour and the background are looked up the ancestor chain.
 * Silent whenever a value cannot be known (unparsed colour, no opaque background, background image).
 */

type Cascade = Map<HTMLElement, Record<string, ResolvedStyle>>;
type Rgba = [number, number, number, number];

const SUGGESTION =
    'Use a caret colour with at least 3:1 against the field background, or leave caret-color as auto.';

const MIN_RATIO = 3;

export function checkCaretContrast(cascade: Cascade, findings: JayHtmlValidationFinding[]): void {
    for (const el of cascade.keys()) {
        if (!isTextField(el)) continue;
        const caretStyle = inherited(
            cascade,
            el,
            (styles) => styles['caret-color'] ?? caretShorthand(styles),
        );
        if (!caretStyle || caretStyle.allowed) continue;
        const caretValue = caretColourValue(caretStyle);
        if (caretValue === undefined || isTextColourKeyword(caretValue)) continue;
        const textStyle = inherited(cascade, el, (styles) => styles['color']);
        if (textStyle && sameColour(textStyle.value, caretValue)) continue;
        const caret = parseColour(caretValue);
        if (!caret || caret[3] === 0) continue;
        const background = backgroundOf(cascade, el);
        if (!background) continue;
        const ratio = contrastRatio(
            relativeLuminance(...blend(caret, background.rgba)),
            relativeLuminance(...(background.rgba.slice(0, 3) as [number, number, number])),
        );
        if (ratio >= MIN_RATIO) continue;
        findings.push({
            severity: 'warning',
            message: `Caret contrast ${ratio.toFixed(1)}:1 below 3:1 (WCAG 1.4.11) for caret-color "${caretValue}" on background "${background.value}"`,
            suggestion: SUGGESTION,
            element: `<${el.rawTagName?.toLowerCase() || 'element'}>`,
        });
    }
}

// --- lookups --------------------------------------------------------------------------------

/** The first style `pick` finds on the element or its nearest ancestor that has one. */
function inherited(
    cascade: Cascade,
    el: HTMLElement,
    pick: (styles: Record<string, ResolvedStyle>) => ResolvedStyle | undefined,
): ResolvedStyle | undefined {
    for (let node: HTMLElement | null = el; node; node = node.parentNode as HTMLElement | null) {
        const styles = cascade.get(node);
        const found = styles && pick(styles);
        if (found) return found;
    }
    return undefined;
}

/** The nearest opaque background colour; undefined at an image, a translucent layer or an unparsed value. */
function backgroundOf(
    cascade: Cascade,
    el: HTMLElement,
): { value: string; rgba: Rgba } | undefined {
    for (let node: HTMLElement | null = el; node; node = node.parentNode as HTMLElement | null) {
        const styles = cascade.get(node);
        if (!styles) continue;
        if (
            styles['background-image'] &&
            !/^none$/i.test(styles['background-image'].value.trim())
        ) {
            return undefined;
        }
        const style = styles['background-color'] ?? styles['background'];
        if (!style) continue;
        if (style.allowed || /url\(|gradient\(/i.test(style.value)) return undefined;
        const value = style.property === 'background' ? shorthandColour(style.value) : style.value;
        if (value === undefined) continue;
        const rgba = parseColour(value);
        if (!rgba) return undefined;
        if (rgba[3] === 0) continue;
        if (rgba[3] < 1) return undefined;
        return { value: value.trim(), rgba };
    }
    return undefined;
}

const CARET_KEYWORDS =
    /^(auto|manual|bar|block|underscore|inherit|initial|unset|revert|revert-layer)$/i;

function caretShorthand(styles: Record<string, ResolvedStyle>): ResolvedStyle | undefined {
    const style = styles['caret'];
    return style && shorthandColour(style.value, CARET_KEYWORDS) !== undefined ? style : undefined;
}

function caretColourValue(style: ResolvedStyle): string | undefined {
    return style.property === 'caret'
        ? shorthandColour(style.value, CARET_KEYWORDS)
        : style.value.trim();
}

function isTextColourKeyword(value: string): boolean {
    return /^(auto|currentcolor|inherit|initial|unset|revert|revert-layer)$/i.test(value.trim());
}

function sameColour(a: string, b: string): boolean {
    if (a.trim().toLowerCase() === b.trim().toLowerCase()) return true;
    const [pa, pb] = [parseColour(a), parseColour(b)];
    return !!pa && !!pb && pa.every((channel, i) => Math.abs(channel - pb[i]) < 0.5);
}

/** The first top-level token of a shorthand that parses as a colour (or is not a keyword). */
function shorthandColour(value: string, keywords?: RegExp): string | undefined {
    const tokens = splitTopLevel(value);
    if (keywords) return tokens.find((t) => !keywords.test(t));
    return tokens.find((t) => parseColour(t) !== null);
}

function splitTopLevel(value: string): string[] {
    const tokens: string[] = [];
    let depth = 0;
    let current = '';
    for (const char of value.trim()) {
        if (char === '(') depth++;
        if (char === ')') depth--;
        if (depth === 0 && /\s/.test(char)) {
            if (current) tokens.push(current);
            current = '';
        } else {
            current += char;
        }
    }
    if (current) tokens.push(current);
    return tokens;
}

// --- where a caret shows --------------------------------------------------------------------

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number']);

function isTextField(el: HTMLElement): boolean {
    const tag = el.rawTagName?.toLowerCase();
    if (tag === 'textarea') return true;
    if (tag === 'input') {
        const type = el.getAttribute('type');
        if (type === undefined) return true;
        return type.includes('{') || TEXT_INPUT_TYPES.has(type.trim().toLowerCase());
    }
    const editable = el.getAttribute('contenteditable');
    return editable !== undefined && editable.trim().toLowerCase() !== 'false';
}

// --- colours --------------------------------------------------------------------------------

/** A caret drawn over an opaque background: alpha-composited, as the browser paints it. */
function blend(top: Rgba, bottom: Rgba): [number, number, number] {
    const a = top[3];
    return [0, 1, 2].map((i) => a * top[i] + (1 - a) * bottom[i]) as [number, number, number];
}

/** RGBA (0–255, alpha 0–1) for `transparent`, hex (3/4/6/8) and `rgb()`/`rgba()`/`hsl()`/`hsla()`. */
export function parseColour(value: string): Rgba | null {
    const v = value.trim().toLowerCase();
    if (v === 'transparent') return [0, 0, 0, 0];
    const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(v);
    if (hex) {
        const digits = hex[1].length <= 4 ? [...hex[1]].map((d) => d + d).join('') : hex[1];
        const channels = digits.match(/../g)!.map((pair) => parseInt(pair, 16));
        return [
            channels[0],
            channels[1],
            channels[2],
            channels.length === 4 ? channels[3] / 255 : 1,
        ];
    }
    const fn = /^(rgba?|hsla?)\(([^()]*)\)$/.exec(v);
    if (!fn) return null;
    const parts = fn[2].split(/[\s,/]+/).filter(Boolean);
    if (parts.length !== 3 && parts.length !== 4) return null;
    const alpha = parts.length === 4 ? parseAlpha(parts[3]) : 1;
    if (alpha === null) return null;
    if (fn[1].startsWith('rgb')) {
        const rgb = parts.slice(0, 3).map(parseRgbChannel);
        return rgb.some((c) => c === null) ? null : ([...(rgb as number[]), alpha] as Rgba);
    }
    const h = parseFloat(parts[0]);
    const s = parsePercent(parts[1]);
    const l = parsePercent(parts[2]);
    if (Number.isNaN(h) || s === null || l === null) return null;
    return [...hslToRgb(h, s, l), alpha];
}

function parseRgbChannel(part: string): number | null {
    if (part.endsWith('%')) {
        const p = parsePercent(part);
        return p === null ? null : p * 255;
    }
    const n = Number(part);
    return Number.isFinite(n) ? n : null;
}

function parsePercent(part: string): number | null {
    if (!part.endsWith('%')) return null;
    const n = Number(part.slice(0, -1));
    return Number.isFinite(n) ? n / 100 : null;
}

function parseAlpha(part: string): number | null {
    if (part.endsWith('%')) return parsePercent(part);
    const n = Number(part);
    return Number.isFinite(n) ? n : null;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
    const k = (n: number) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [f(0) * 255, f(8) * 255, f(4) * 255];
}
