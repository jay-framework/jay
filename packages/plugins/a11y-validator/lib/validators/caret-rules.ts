import { locationPrefix } from '../css/css-sources.js';
import {
    lastDeclaration,
    parseInlineStyle,
    type CssDeclaration,
    type FlatRule,
} from '../css/flat-rules.js';
import { lastCompound, type Compound } from '../css/selectors.js';
import { allElements, hasAttribute, isDynamicAttribute, staticAttribute, tagOf } from '../dom.js';
import type { Report } from './focus-rules.js';

/**
 * DL#271 — `caret-hidden`: a fully transparent caret colour (`caret-color` or the `caret` shorthand)
 * hides the text insertion caret, often the only focus indicator of a text field.
 */

const SUGGESTION =
    'The caret shows where typing goes and is often the only focus indicator in a text field. ' +
    'Remove it, or keep a visible :focus-visible ring if the widget draws its own caret.';

const CARET_PROPERTIES = ['caret-color', 'caret'];

export function checkCaretHidden(rules: FlatRule[], elements: any[], report: Report): void {
    const variables = customProperties(rules);
    for (const rule of rules) {
        const hidden = hiddenCaret(rule.declarations, variables);
        if (!hidden) continue;
        for (const selector of rule.selectors) {
            if (!canReachCaret(lastCompound(selector))) continue;
            report('caret-hidden', {
                message: `${locationPrefix(rule.source, rule.line)} ${selector} { ${hidden.declaration} } hides the text caret.`,
                suggestion: SUGGESTION,
            });
        }
    }
    for (const el of elements) {
        const style = staticAttribute(el, 'style');
        if (!style || !hiddenCaret(parseInlineStyle(style), variables)) continue;
        if (!isTextField(el) && !allElements(el).some(isTextField)) continue;
        const tag = tagOf(el);
        report('caret-hidden', {
            message: `<${tag} style="${style}"> hides the text caret.`,
            suggestion: SUGGESTION,
            element: `<${tag}>`,
            attribute: 'style',
        });
    }
}

/** The winning caret declaration as written (plus `(= value)` for a `var()`), when it is transparent. */
function hiddenCaret(
    declarations: CssDeclaration[],
    variables: Map<string, string[]>,
): { declaration: string } | undefined {
    const decl = lastDeclaration(declarations, CARET_PROPERTIES);
    if (!decl) return undefined;
    const colour = decl.property === 'caret' ? shorthandColour(decl.value) : decl.value;
    if (colour === undefined) return undefined;
    const transparent = resolveValues(colour, variables, new Set()).find(isFullyTransparent);
    if (transparent === undefined) return undefined;
    const resolved = /var\(/i.test(colour) ? ` (= ${transparent})` : '';
    return { declaration: `${decl.property}: ${decl.value}${resolved}` };
}

// --- caret shorthand ------------------------------------------------------------------------

/** `caret: <caret-color> || <caret-animation> || <caret-shape>`; keywords that are not a colour. */
const NON_COLOUR_KEYWORDS = new Set([
    'auto',
    'manual',
    'bar',
    'block',
    'underscore',
    'inherit',
    'initial',
    'unset',
    'revert',
    'revert-layer',
]);

/** The colour token of the shorthand; undefined when it has none (the colour resets to `auto`). */
function shorthandColour(value: string): string | undefined {
    return splitTopLevel(value.trim(), /\s/).find(
        (token) => !NON_COLOUR_KEYWORDS.has(token.toLowerCase()),
    );
}

// --- var() ----------------------------------------------------------------------------------

/** Every value each custom property is given anywhere in the page CSS (one per theme or scope). */
function customProperties(rules: FlatRule[]): Map<string, string[]> {
    const variables = new Map<string, string[]>();
    for (const rule of rules) {
        for (const decl of rule.declarations) {
            if (!decl.property.startsWith('--')) continue;
            variables.set(decl.property, [...(variables.get(decl.property) ?? []), decl.value]);
        }
    }
    return variables;
}

const VAR = /^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]*))?\)$/i;

/**
 * The concrete values `value` can take: a whole-value `var()` expands to every definition of the
 * property (the fallback only when it has none), following nested `var()`; a cycle yields nothing.
 */
function resolveValues(
    value: string,
    variables: Map<string, string[]>,
    seen: Set<string>,
): string[] {
    const match = VAR.exec(value.trim());
    if (!match) return [value];
    const [, name, fallback] = match;
    if (seen.has(name)) return [];
    const definitions = variables.get(name.toLowerCase()) ?? variables.get(name);
    const next = new Set([...seen, name]);
    if (definitions) return definitions.flatMap((d) => resolveValues(d, variables, next));
    return fallback === undefined ? [] : resolveValues(fallback, variables, next);
}

// --- colour transparency --------------------------------------------------------------------

const ZERO_ALPHA = /^(0+(\.0*)?|\.0+)%?$/;
const ALPHA_FUNCTIONS = new Set([
    'rgb',
    'rgba',
    'hsl',
    'hsla',
    'hwb',
    'lab',
    'lch',
    'oklab',
    'oklch',
    'color',
]);
const LEGACY_COMMA_FUNCTIONS = new Set(['rgb', 'rgba', 'hsl', 'hsla']);

/** A literal colour whose alpha is zero, in any CSS colour syntax. Anything unknown is not. */
export function isFullyTransparent(colour: string): boolean {
    const value = colour
        .replace(/!important/i, '')
        .trim()
        .toLowerCase();
    if (value === 'transparent') return true;
    const hex = /^#([0-9a-f]{4}|[0-9a-f]{8})$/.exec(value);
    if (hex) return /^0+$/.test(hex[1].length === 4 ? hex[1][3] : hex[1].slice(6));
    const fn = /^([a-z-]+)\(([\s\S]*)\)$/.exec(value);
    if (!fn) return false;
    const [, name, args] = fn;
    if (name === 'color-mix') return isTransparentMix(args);
    if (!ALPHA_FUNCTIONS.has(name)) return false;
    const slash = splitTopLevel(args, /\//);
    if (slash.length === 2) return ZERO_ALPHA.test(slash[1].trim());
    const commas = splitTopLevel(args, /,/);
    return (
        LEGACY_COMMA_FUNCTIONS.has(name) && commas.length === 4 && ZERO_ALPHA.test(commas[3].trim())
    );
}

const PERCENTAGE = /^(\d*\.?\d+)%$/;

/**
 * `color-mix(in <space>, <c1> [p1], <c2> [p2])` is transparent when every component that is not
 * itself transparent has weight 0%. Missing weights: both → 50/50, one → 100% minus the other.
 */
function isTransparentMix(args: string): boolean {
    const [space, ...components] = splitTopLevel(args, /,/).map((part) => part.trim());
    if (!/^in\s/.test(space ?? '') || components.length !== 2) return false;
    const parsed = components.map((component) => {
        const tokens = splitTopLevel(component, /\s/);
        const weight = tokens.find((t) => PERCENTAGE.test(t));
        return {
            colour: tokens.filter((t) => t !== weight).join(' '),
            weight: weight === undefined ? undefined : parseFloat(weight),
        };
    });
    const [a, b] = parsed;
    const weights =
        a.weight === undefined && b.weight === undefined
            ? [50, 50]
            : [a.weight ?? 100 - (b.weight as number), b.weight ?? 100 - (a.weight as number)];
    return parsed.every((p, i) => weights[i] === 0 || isFullyTransparent(p.colour));
}

/** Splits at `separator` outside parentheses, dropping empty pieces. */
function splitTopLevel(value: string, separator: RegExp): string[] {
    const parts: string[] = [];
    let depth = 0;
    let current = '';
    for (const char of value) {
        if (char === '(') depth++;
        if (char === ')') depth--;
        if (depth === 0 && separator.test(char)) {
            parts.push(current);
            current = '';
        } else {
            current += char;
        }
    }
    parts.push(current);
    return parts.map((p) => p.trim()).filter((p) => p !== '');
}

// --- where a caret can show -----------------------------------------------------------------

const NO_CARET_TAGS = new Set(['button', 'select', 'img', 'a', 'option']);
const NO_CARET_INPUT_TYPES = new Set([
    'checkbox',
    'radio',
    'range',
    'color',
    'file',
    'submit',
    'button',
    'reset',
    'image',
    'hidden',
]);
const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number']);

/**
 * A selector whose last compound may match an element that shows a caret, or contains one
 * (`caret-color` is inherited). Only tags that never show a caret are excluded.
 */
function canReachCaret(compound: Compound | undefined): boolean {
    if (!compound) return true;
    const tag = compound.find((n) => n.type === 'tag')?.value.toLowerCase();
    if (tag !== undefined && NO_CARET_TAGS.has(tag)) return false;
    if (tag !== 'input') return true;
    const type = compound.find(
        (n) => n.type === 'attribute' && n.attribute.toLowerCase() === 'type',
    ) as { value?: string } | undefined;
    return !NO_CARET_INPUT_TYPES.has((type?.value ?? '').toLowerCase());
}

/** A field with an insertion caret: text-like `input`, `textarea`, editable `contenteditable`. */
function isTextField(el: any): boolean {
    const tag = tagOf(el);
    if (tag === 'textarea') return true;
    if (tag === 'input') {
        if (isDynamicAttribute(el, 'type')) return true;
        const type = (staticAttribute(el, 'type') ?? 'text').trim().toLowerCase();
        return TEXT_INPUT_TYPES.has(type);
    }
    if (!hasAttribute(el, 'contenteditable')) return false;
    return staticAttribute(el, 'contenteditable')?.trim().toLowerCase() !== 'false';
}
