import type {
    JayHtmlValidationContext,
    JayHtmlValidationFinding,
} from '@jay-framework/compiler-shared';
import { collectCssSources, locationPrefix } from '../css/css-sources.js';
import {
    flattenAll,
    lastDeclaration,
    parseInlineStyle,
    type CssDeclaration,
    type FlatRule,
} from '../css/flat-rules.js';
import {
    compoundKey,
    hasAnyPseudo,
    hasNegatedPseudo,
    hasPseudo,
    lastCompound,
    type Compound,
} from '../css/selectors.js';
import {
    allElements,
    hasAncestor,
    hasAttribute,
    isDynamicAttribute,
    staticAttribute,
    tagOf,
} from '../dom.js';

/**
 * DL#244 — keyboard focus, inert and dialogs. Five warnings; each is suppressible per page with
 * `a11y: { allow-<rule-id>: true }` in `<script type="application/jay-validations">`.
 */

export const FOCUS_GUIDE = '\nSee: agent-kit/designer/focus-and-dialogs.md';

type Report = (rule: string, finding: Omit<JayHtmlValidationFinding, 'severity'>) => void;

export function checkFocusAndDialogs(ctx: JayHtmlValidationContext): JayHtmlValidationFinding[] {
    const findings: JayHtmlValidationFinding[] = [];
    const report: Report = (rule, finding) => {
        if (ctx.validationOverrides?.a11y?.[`allow-${rule}`] === true) return;
        findings.push({
            severity: 'warning',
            ...finding,
            suggestion: `${finding.suggestion} Suppress with a11y: { allow-${rule}: true }.${FOCUS_GUIDE}`,
        });
    };
    const elements = allElements(ctx.body);
    checkCustomModals(elements, report);
    checkDialogNames(elements, report);
    checkAutofocus(elements, report);
    checkInlineOutline(elements, report);
    const rules = flattenAll(collectCssSources(ctx));
    checkOutlineWithoutFocusVisible(rules, report);
    checkOutlineNoneUnconditional(rules, report);
    return findings;
}

// --- custom-modal ---------------------------------------------------------------------------

const DIALOG_ROLES = new Set(['dialog', 'alertdialog']);

function checkCustomModals(elements: any[], report: Report): void {
    for (const el of elements) {
        const tag = tagOf(el);
        if (tag === 'dialog' || hasAttribute(el, 'popover')) continue;
        const ariaModal = staticAttribute(el, 'aria-modal')?.toLowerCase();
        const role = primaryRole(el);
        const hasModalFlag = ariaModal === 'true';
        const hasDialogRole = role !== undefined && DIALOG_ROLES.has(role);
        if (!hasModalFlag && !hasDialogRole) continue;
        const attr = hasModalFlag ? 'aria-modal="true"' : `role="${role}"`;
        const isModal = hasModalFlag || role === 'alertdialog';
        report('custom-modal', {
            message: isModal
                ? `<${tag} ${attr}> is a hand-rolled modal. Use <dialog> + showModal() for focus containment, Escape and an inert background.`
                : `<${tag} ${attr}> is a hand-rolled dialog. Use <dialog> + show(), or the popover attribute.`,
            suggestion: isModal
                ? 'Replace the element with <dialog aria-labelledby="…"> and open it with showModal() through a ref.'
                : 'Replace the element with <dialog> opened by show(), or use the popover attribute for a non-modal layer.',
            element: `<${tag}>`,
            attribute: hasModalFlag ? 'aria-modal' : 'role',
        });
    }
}

/** ARIA uses the first recognised token of `role`; the first token is taken here. */
function primaryRole(el: any): string | undefined {
    const tokens = (staticAttribute(el, 'role') ?? '').trim().toLowerCase().split(/\s+/);
    return tokens[0] || undefined;
}

// --- dialog-name ----------------------------------------------------------------------------

function checkDialogNames(elements: any[], report: Report): void {
    for (const el of elements) {
        if (tagOf(el) !== 'dialog') continue;
        if (hasNameAttribute(el, 'aria-label') || hasNameAttribute(el, 'aria-labelledby')) continue;
        report('dialog-name', {
            message:
                '<dialog> has no accessible name. Add aria-labelledby pointing at its heading.',
            suggestion:
                'A heading inside a <dialog> does not name it. Give the heading an id and add aria-labelledby="<id>" to the <dialog>.',
            element: '<dialog>',
        });
    }
}

/** Present and not blank; a bound value (`{…}`) counts, as it cannot be checked statically. */
function hasNameAttribute(el: any, name: string): boolean {
    if (isDynamicAttribute(el, name)) return true;
    return (staticAttribute(el, name) ?? '').trim() !== '';
}

// --- autofocus-outside-dialog ---------------------------------------------------------------

function isFormElement(el: any): boolean {
    const tag = tagOf(el);
    if (tag === 'input') return (staticAttribute(el, 'type') ?? '').toLowerCase() !== 'hidden';
    return tag === 'select' || tag === 'textarea' || tag === 'button';
}

function isDialogOrPopover(el: any): boolean {
    return tagOf(el) === 'dialog' || hasAttribute(el, 'popover');
}

function checkAutofocus(elements: any[], report: Report): void {
    const counted = elements.filter(
        (el) =>
            hasAttribute(el, 'autofocus') &&
            !isDynamicAttribute(el, 'autofocus') &&
            !hasAncestor(el, isDialogOrPopover),
    );
    for (const el of counted) {
        if (counted.length === 1 && isFormElement(el)) continue;
        report('autofocus-outside-dialog', {
            message:
                'autofocus outside a dialog moves focus on page load and skips content for screen-reader users.',
            suggestion:
                'Remove autofocus, or keep a single autofocus on the form field the page exists for. Inside a <dialog> or [popover] it applies when the layer opens.',
            element: `<${tagOf(el)}>`,
            attribute: 'autofocus',
        });
    }
}

// --- outline-none-unconditional (b): inline style ------------------------------------------

function isFocusableByDefault(el: any): boolean {
    const tag = tagOf(el);
    if (hasAttribute(el, 'tabindex')) return true;
    if (tag === 'a') return hasAttribute(el, 'href');
    return isFormElement(el);
}

function checkInlineOutline(elements: any[], report: Report): void {
    for (const el of elements) {
        const style = staticAttribute(el, 'style');
        if (!style || !isFocusableByDefault(el)) continue;
        if (!removesOutline(parseInlineStyle(style))) continue;
        const tag = tagOf(el);
        report('outline-none-unconditional', {
            message: `<${tag} style="${style}"> removes the focus outline. Move the style to CSS and add a :focus-visible outline.`,
            suggestion:
                'An inline style cannot be overridden by a :focus-visible rule. Remove it and style :focus-visible in CSS.',
            element: `<${tag}>`,
            attribute: 'style',
        });
    }
}

// --- CSS declaration predicates --------------------------------------------------------------

const OUTLINE_PROPERTIES = ['outline', 'outline-style', 'outline-width'];

/** `0`, `0px`, `-0.0em`, `0%` … */
const ZERO_LENGTH = /^[+-]?(0+\.?0*|\.0+)([a-z]+|%)?$/;

const INNERMOST_PARENTHESES = /\([^()]*\)/g;

/**
 * Top-level tokens of a declaration value. Function arguments are dropped (`rgb(0 0 0)` → `rgb`):
 * the lone zeros inside a space-separated colour are not zero widths.
 */
function valueTokens(value: string): string[] {
    let topLevel = value.replace(/!important/i, '').toLowerCase();
    while (INNERMOST_PARENTHESES.test(topLevel)) {
        topLevel = topLevel.replace(INNERMOST_PARENTHESES, '');
    }
    return topLevel.trim().split(/\s+/);
}

/** An outline value that draws nothing: `none` (style) or a zero width, alone or in the shorthand. */
function isNoOutline(value: string): boolean {
    return valueTokens(value).some((token) => token === 'none' || ZERO_LENGTH.test(token));
}

function removingOutline(declarations: CssDeclaration[]): CssDeclaration | undefined {
    const decl = lastDeclaration(declarations, OUTLINE_PROPERTIES);
    return decl && isNoOutline(decl.value) ? decl : undefined;
}

function removesOutline(declarations: CssDeclaration[]): boolean {
    return removingOutline(declarations) !== undefined;
}

function hasBoxShadow(rule: FlatRule): boolean {
    const decl = lastDeclaration(rule.declarations, ['box-shadow']);
    if (decl === undefined) return false;
    const tokens = valueTokens(decl.value);
    return !(tokens.length === 1 && (tokens[0] === 'none' || ZERO_LENGTH.test(tokens[0])));
}

function hasVisibleIndicator(rule: FlatRule): boolean {
    return hasVisibleOutline(rule) || hasBoxShadow(rule);
}

/** An outline that draws something: not removed, and not coloured `transparent`. */
function hasVisibleOutline(rule: FlatRule): boolean {
    const outline = lastDeclaration(rule.declarations, OUTLINE_PROPERTIES);
    if (outline === undefined || isNoOutline(outline.value)) return false;
    const color = lastDeclaration(rule.declarations, ['outline', 'outline-color']);
    return !(color && valueTokens(color.value).includes('transparent'));
}

const INVISIBLE_BORDER_STYLES = ['none', 'hidden'];

function isInvisibleBorderValue(value: string): boolean {
    const tokens = valueTokens(value);
    return (
        tokens.length === 1 &&
        (INVISIBLE_BORDER_STYLES.includes(tokens[0]) || ZERO_LENGTH.test(tokens[0]))
    );
}

function isZeroBorderWidth(value: string): boolean {
    return valueTokens(value).every((token) => ZERO_LENGTH.test(token));
}

function hasVisibleBorder(rule: FlatRule): boolean {
    const border = lastDeclaration(rule.declarations, ['border']);
    const width = lastDeclaration(rule.declarations, ['border-width']);
    const style = lastDeclaration(rule.declarations, ['border-style']);
    if (border !== undefined && !isInvisibleBorderValue(border.value)) return true;
    if (width !== undefined && !isZeroBorderWidth(width.value)) return true;
    if (style !== undefined && !isInvisibleBorderValue(style.value)) return true;
    return (
        lastDeclaration(rule.declarations, ['border-color']) !== undefined && !removesBorder(rule)
    );
}

function removesBorder(rule: FlatRule): boolean {
    const border = lastDeclaration(rule.declarations, ['border']);
    const width = lastDeclaration(rule.declarations, ['border-width']);
    return (
        (border !== undefined && isInvisibleBorderValue(border.value)) ||
        (width !== undefined && isZeroBorderWidth(width.value))
    );
}

// --- :focus-visible replacements -------------------------------------------------------------

/** Keys of compounds that get a visible `:focus-visible` indicator somewhere in the page CSS. */
function focusVisibleKeys(rules: FlatRule[]): Set<string> {
    return focusVisibleKeysWhere(rules, hasVisibleIndicator);
}

/** Keys of compounds with any `:focus-visible` rule, visible or not. */
function anyFocusVisibleKeys(rules: FlatRule[]): Set<string> {
    return focusVisibleKeysWhere(rules, () => true);
}

function focusVisibleKeysWhere(
    rules: FlatRule[],
    accept: (rule: FlatRule) => boolean,
): Set<string> {
    const keys = new Set<string>();
    for (const rule of rules) {
        if (!accept(rule)) continue;
        for (const selector of rule.selectors) {
            const compound = lastCompound(selector);
            if (compound && hasPseudo(compound, ':focus-visible')) {
                keys.add(compoundKey(compound, ':focus-visible'));
            }
        }
    }
    return keys;
}

function hasReplacement(keys: Set<string>, key: string): boolean {
    return keys.has(key) || keys.has('*');
}

// --- outline-without-focus-visible ----------------------------------------------------------

function isOffendingFocusCompound(compound: Compound): boolean {
    return hasPseudo(compound, ':focus') && !hasNegatedPseudo(compound, ':focus-visible');
}

function checkOutlineWithoutFocusVisible(rules: FlatRule[], report: Report): void {
    const replacements = focusVisibleKeys(rules);
    const focusVisibleRules = anyFocusVisibleKeys(rules);
    for (const rule of rules) {
        if (!removesOutline(rule.declarations) || hasBoxShadow(rule) || hasVisibleBorder(rule))
            continue;
        for (const selector of rule.selectors) {
            const compound = lastCompound(selector);
            if (!compound || !isOffendingFocusCompound(compound)) continue;
            const key = compoundKey(compound, ':focus');
            if (hasReplacement(replacements, key)) continue;
            const problem = hasReplacement(focusVisibleRules, key)
                ? 'and its :focus-visible rule does not restore a visible indicator'
                : 'with no :focus-visible replacement';
            report('outline-without-focus-visible', {
                message: `${locationPrefix(rule.source, rule.line)} ${selector} removes the focus outline ${problem}. Keyboard users lose track of focus.`,
                suggestion: `Use ${selector.replace(/:focus\b(?!-)/, ':focus:not(:focus-visible)')} to hide the ring only for pointer focus, or add a matching :focus-visible rule with an outline of at least 3:1 contrast.`,
            });
        }
    }
}

// --- outline-none-unconditional (a): CSS ----------------------------------------------------

const ANCHOR_TAGS = new Set(['a', 'button', 'input', 'select', 'textarea']);

/** Exactly one anchor (focusable tag, `[tabindex]` or `*`), no other tag, no pseudo-class, not `[type=hidden]`. */
function isAnchoredCompound(compound: Compound): boolean {
    if (hasAnyPseudo(compound) || targetsHiddenInput(compound)) return false;
    let anchors = 0;
    for (const node of compound) {
        if (node.type === 'tag') {
            if (!ANCHOR_TAGS.has(node.value.toLowerCase())) return false;
            anchors++;
        } else if (node.type === 'universal') {
            anchors++;
        } else if (node.type === 'attribute' && node.attribute.toLowerCase() === 'tabindex') {
            anchors++;
        }
    }
    return anchors === 1;
}

/** `[type=hidden]` inputs never take focus. */
function targetsHiddenInput(compound: Compound): boolean {
    return compound.some(
        (node) =>
            node.type === 'attribute' &&
            node.attribute.toLowerCase() === 'type' &&
            (node.value ?? '').toLowerCase() === 'hidden',
    );
}

/**
 * A selector that styles a focus state (`:focus`, `:focus-visible`) belongs to the other rule.
 * `:focus-within` is not one: `form:focus-within button` removes the ring exactly when it shows.
 */
const FOCUS_STYLE = /:focus(?!-within)(?![\w-])|:focus-visible/;

function checkOutlineNoneUnconditional(rules: FlatRule[], report: Report): void {
    const replacements = focusVisibleKeys(rules);
    for (const rule of rules) {
        const decl = removingOutline(rule.declarations);
        if (!decl) continue;
        for (const selector of rule.selectors) {
            if (FOCUS_STYLE.test(selector)) continue;
            const compound = lastCompound(selector);
            if (!compound || !isAnchoredCompound(compound)) continue;
            if (hasReplacement(replacements, compoundKey(compound))) continue;
            report('outline-none-unconditional', {
                message: `${locationPrefix(rule.source, rule.line)} ${selector} { ${decl.property}: ${decl.value} } removes focus outlines everywhere.`,
                suggestion: `Remove the declaration, or scope it to ${selector}:focus:not(:focus-visible) and keep a visible :focus-visible outline.`,
            });
        }
    }
}
