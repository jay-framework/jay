import type {
    JayHtmlValidatorFn,
    JayHtmlValidationFinding,
    JayHtmlValidationContext,
} from '@jay-framework/compiler-shared';
import { walkElements } from '@jay-framework/compiler-shared';
import { checkFocusAndDialogs } from './focus-rules.js';
import { checkFormRules, placeholderAsLabelFinding } from './form-rules.js';
import { checkFormCssRules } from './form-css-rules.js';
import { checkSwipeGestures } from './swipe-rules.js';
import {
    elementChildren,
    hasAttribute,
    isComponentTag,
    isFormControl,
    isKeyboardReachable,
    isStaticallyDisabled,
    isStaticallyHidden,
    staticAttribute,
    tagOf,
} from '../dom.js';

const A11Y_GUIDE = '\nSee: agent-kit/designer/a11y-patterns.md';

/**
 * Rule-level suppression via <script type="application/jay-validations">, mirroring the
 * seo-validator / design-system-validator mechanism. Authors opt out per rule under the
 * `a11y:` namespace, e.g. `a11y: { allow-adjacent-duplicate-text: true }` (DL#185).
 */
function isSuppressed(ctx: JayHtmlValidationContext, rule: string): boolean {
    return ctx.validationOverrides?.a11y?.[rule] === true;
}

function pushFinding(
    findings: JayHtmlValidationFinding[],
    finding: JayHtmlValidationFinding,
): void {
    if (finding.suggestion) {
        finding.suggestion += A11Y_GUIDE;
    }
    findings.push(finding);
}

const INTERACTIVE_ELEMENTS = new Set(['a', 'button', 'input', 'select', 'textarea']);

const NON_INTERACTIVE_ELEMENTS = new Set([
    'div',
    'span',
    'p',
    'section',
    'article',
    'header',
    'footer',
    'main',
    'nav',
    'aside',
    'li',
    'ul',
    'ol',
]);

const VALID_ARIA_ROLES = new Set([
    'alert',
    'alertdialog',
    'application',
    'article',
    'banner',
    'button',
    'cell',
    'checkbox',
    'columnheader',
    'combobox',
    'complementary',
    'contentinfo',
    'definition',
    'dialog',
    'directory',
    'document',
    'feed',
    'figure',
    'form',
    'grid',
    'gridcell',
    'group',
    'heading',
    'img',
    'link',
    'list',
    'listbox',
    'listitem',
    'log',
    'main',
    'marquee',
    'math',
    'menu',
    'menubar',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'meter',
    'navigation',
    'none',
    'note',
    'option',
    'presentation',
    'progressbar',
    'radio',
    'radiogroup',
    'region',
    'row',
    'rowgroup',
    'rowheader',
    'scrollbar',
    'search',
    'searchbox',
    'separator',
    'slider',
    'spinbutton',
    'status',
    'switch',
    'tab',
    'table',
    'tablist',
    'tabpanel',
    'term',
    'textbox',
    'timer',
    'toolbar',
    'tooltip',
    'tree',
    'treegrid',
    'treeitem',
]);

/** Roles that make an element behave as a link or button container */
const INTERACTIVE_CONTAINER_ROLES = new Set(['button', 'link']);

/** Roles that make an element a focusable widget */
const WIDGET_ROLES = new Set([
    'button',
    'link',
    'checkbox',
    'radio',
    'switch',
    'tab',
    'menuitem',
    'option',
    'textbox',
]);

/** Elements that are focusable by default */
const FOCUSABLE_ELEMENTS = new Set(['button', 'select', 'textarea', 'summary']);

const LABELABLE_INPUTS = new Set([
    'text',
    'password',
    'email',
    'tel',
    'url',
    'number',
    'search',
    'date',
    'time',
    'datetime-local',
    'month',
    'week',
    'color',
    'file',
    'range',
    'checkbox',
    'radio',
]);

const IGNORED_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset']);

export const validate: JayHtmlValidatorFn = (ctx) => {
    const findings: JayHtmlValidationFinding[] = [];
    const labelForIds = new Set<string>();
    const allIds = new Set<string>();
    const idCounts = new Map<string, number>();

    collectDomIndex(ctx.body, labelForIds, allIds, idCounts);
    const unlabelledFinding = (el: any) =>
        isSuppressed(ctx, 'allow-placeholder-as-label')
            ? undefined
            : placeholderAsLabelFinding(el, ctx.body);

    for (const [id, count] of idCounts) {
        if (count > 1) {
            pushFinding(findings, {
                severity: 'error',
                message: `Duplicate id="${id}" used ${count} times (WCAG 4.1.1)`,
                suggestion:
                    'Give each element a unique id. Duplicate ids break label associations and ARIA references.',
                attribute: 'id',
            });
        }
    }

    checkLabelsStructure(ctx.body, allIds, findings);

    walkElements(ctx.body, ctx, (el) => {
        const tag: string | undefined = el.rawTagName?.toLowerCase();
        if (!tag) return;

        // --- Rule: img must have alt ---
        if (tag === 'img') {
            const alt = el.getAttribute?.('alt');
            if (alt === undefined || alt === null) {
                pushFinding(findings, {
                    severity: 'error',
                    message: 'Image missing alt attribute (WCAG 1.1.1)',
                    suggestion:
                        'Add an alt attribute. Use descriptive text for informative images, ' +
                        'or alt="" for purely decorative images.',
                    element: '<img>',
                    attribute: 'alt',
                });
            }
        }

        // --- Rule: input/select/textarea must have label ---
        if (tag === 'input') {
            const type = (el.getAttribute?.('type') || 'text').toLowerCase();
            if (IGNORED_INPUT_TYPES.has(type)) {
                return;
            }
            if (!LABELABLE_INPUTS.has(type)) return;
            checkLabel(el, tag, findings, labelForIds, allIds, unlabelledFinding);
        }
        if (tag === 'select' || tag === 'textarea') {
            checkLabel(el, tag, findings, labelForIds, allIds, unlabelledFinding);
        }

        // --- Rule: button must have accessible name ---
        if (tag === 'button') {
            const text = el.textContent?.trim();
            const ariaLabel = el.getAttribute?.('aria-label');
            const ariaLabelledBy = el.getAttribute?.('aria-labelledby');
            const hasImg = el.querySelector?.('img[alt]');
            if (!text && !ariaLabel && !ariaLabelledBy && !hasImg) {
                pushFinding(findings, {
                    severity: 'error',
                    message: 'Button has no accessible name (WCAG 4.1.2)',
                    suggestion:
                        'Add text content, an aria-label, or an aria-labelledby attribute to the button.',
                    element: '<button>',
                });
            }
        }

        // --- Rule: interactive elements must not use positive tabindex ---
        if (INTERACTIVE_ELEMENTS.has(tag) || el.getAttribute?.('role')) {
            const tabindex = el.getAttribute?.('tabindex');
            if (tabindex !== undefined && tabindex !== null) {
                const val = parseInt(tabindex, 10);
                if (!isNaN(val) && val > 0) {
                    pushFinding(findings, {
                        severity: 'warning',
                        message: `Positive tabindex="${tabindex}" disrupts natural tab order (WCAG 2.4.3)`,
                        suggestion:
                            'Use tabindex="0" to add to natural tab order, or tabindex="-1" for programmatic focus. ' +
                            'Avoid positive values — they override the DOM order and confuse keyboard users.',
                        element: `<${tag}>`,
                        attribute: 'tabindex',
                    });
                }
            }
        }

        // --- Rule: no autoplay on media ---
        if (tag === 'video' || tag === 'audio') {
            const autoplay = el.getAttribute?.('autoplay');
            if (autoplay !== undefined && autoplay !== null) {
                const muted = el.getAttribute?.('muted');
                if (muted === undefined || muted === null) {
                    pushFinding(findings, {
                        severity: 'error',
                        message: `<${tag}> has autoplay without muted (WCAG 1.4.2)`,
                        suggestion:
                            `Add the muted attribute to <${tag} autoplay>, or remove autoplay. ` +
                            'Autoplaying audio is disruptive to screen reader users.',
                        element: `<${tag}>`,
                        attribute: 'autoplay',
                    });
                }
            }
        }

        // --- Rule: invalid ARIA role ---
        const role = el.getAttribute?.('role');
        if (role !== undefined && role !== null) {
            if (!VALID_ARIA_ROLES.has(role)) {
                pushFinding(findings, {
                    severity: 'error',
                    message: `Invalid ARIA role="${role}" (WCAG 4.1.2)`,
                    suggestion:
                        `"${role}" is not a valid WAI-ARIA role. ` +
                        'Use a valid role such as "button", "link", "navigation", "dialog", etc.',
                    element: `<${tag}>`,
                    attribute: 'role',
                });
            }
        }

        // --- Rule: non-interactive element made focusable without role ---
        if (NON_INTERACTIVE_ELEMENTS.has(tag)) {
            const tabindex = el.getAttribute?.('tabindex');
            if (tabindex !== undefined && tabindex !== null) {
                const val = parseInt(tabindex, 10);
                if (!isNaN(val) && val >= 0 && !role) {
                    pushFinding(findings, {
                        severity: 'warning',
                        message: `<${tag}> is focusable via tabindex but has no role (WCAG 4.1.2)`,
                        suggestion:
                            `Add a role attribute to indicate the element's purpose to screen readers. ` +
                            'Example: <div tabindex="0" role="button"> or <span tabindex="0" role="link">.',
                        element: `<${tag}>`,
                        attribute: 'role',
                    });
                }
            }
        }
    });

    // --- Rule: adjacent elements with duplicate text content ---
    checkDuplicateAdjacentText(
        ctx.body,
        findings,
        isSuppressed(ctx, 'allow-adjacent-duplicate-text'),
    );

    // --- Rule: interactive elements must not be nested ---
    checkNestedInteractive(ctx.body, findings);

    // --- Rule: aria-hidden must not hide a keyboard-reachable element (DL#267) ---
    if (!isSuppressed(ctx, 'allow-aria-hidden-focusable')) {
        checkAriaHiddenFocusable(ctx.body, findings);
    }

    // --- Head metadata checks ---
    if (ctx.head) {
        const viewport = ctx.head.meta.find((m) => m.name?.toLowerCase() === 'viewport');
        if (viewport) {
            const content = viewport.content
                .map((p) => p.value)
                .join('')
                .toLowerCase();
            if (/user-scalable\s*=\s*no/.test(content)) {
                pushFinding(findings, {
                    severity: 'error',
                    message: 'Viewport meta disables user scaling (WCAG 1.4.4)',
                    suggestion:
                        'Remove user-scalable=no from the viewport meta tag. ' +
                        'Users must be able to zoom to at least 200%.',
                    element: '<meta>',
                    attribute: 'content',
                });
            }
            const maxScaleMatch = content.match(/maximum-scale\s*=\s*([\d.]+)/);
            if (maxScaleMatch && parseFloat(maxScaleMatch[1]) < 2) {
                pushFinding(findings, {
                    severity: 'error',
                    message: `Viewport meta restricts zoom to ${maxScaleMatch[1]}x (WCAG 1.4.4)`,
                    suggestion:
                        'Set maximum-scale to at least 2, or remove it entirely. ' +
                        'Users must be able to zoom to at least 200%.',
                    element: '<meta>',
                    attribute: 'content',
                });
            }
        }
    }

    findings.push(...checkFocusAndDialogs(ctx));
    findings.push(...checkFormRules(ctx));
    findings.push(...checkFormCssRules(ctx));
    findings.push(...checkSwipeGestures(ctx));

    return findings;
};

function checkLabel(
    el: any,
    tag: string,
    findings: JayHtmlValidationFinding[],
    labelForIds: Set<string>,
    allIds: Set<string>,
    unlabelledFinding: (el: any) => JayHtmlValidationFinding | undefined,
): void {
    const id = el.getAttribute?.('id');
    const ariaLabel = el.getAttribute?.('aria-label');
    const ariaLabelledBy = el.getAttribute?.('aria-labelledby');

    let hasAccessibleName = false;

    if (ariaLabel !== undefined && ariaLabel !== null) {
        if (!String(ariaLabel).trim()) {
            pushFinding(findings, {
                severity: 'error',
                message: `<${tag}> has empty aria-label (WCAG 4.1.2)`,
                suggestion:
                    'Provide a non-empty aria-label, use aria-labelledby with an existing id, ' +
                    'or associate a <label>.',
                element: `<${tag}>`,
                attribute: 'aria-label',
            });
        } else {
            hasAccessibleName = true;
        }
    }

    if (ariaLabelledBy !== undefined && ariaLabelledBy !== null) {
        const tokens = String(ariaLabelledBy).trim().split(/\s+/).filter(Boolean);
        if (tokens.length === 0) {
            pushFinding(findings, {
                severity: 'error',
                message: `<${tag}> has empty aria-labelledby (WCAG 4.1.2)`,
                suggestion:
                    'Set aria-labelledby to one or more element ids that exist in this file, ' +
                    'or use a non-empty aria-label / <label>.',
                element: `<${tag}>`,
                attribute: 'aria-labelledby',
            });
        } else {
            const missing = tokens.filter((token) => !allIds.has(token));
            if (missing.length > 0) {
                pushFinding(findings, {
                    severity: 'error',
                    message: `<${tag}> aria-labelledby references missing id(s): ${missing.join(', ')} (WCAG 1.3.1)`,
                    suggestion:
                        `Add element(s) with id="${missing[0]}" (or fix the aria-labelledby tokens), ` +
                        'or use a <label for="..."> / non-empty aria-label instead.',
                    element: `<${tag}>`,
                    attribute: 'aria-labelledby',
                });
            } else {
                hasAccessibleName = true;
            }
        }
    }

    if (hasAccessibleName) return;
    if (id && labelForIds.has(id)) return;

    // Check if wrapped in a <label>
    let parent = el.parentNode;
    while (parent) {
        if (parent.rawTagName?.toLowerCase() === 'label') return;
        parent = parent.parentNode;
    }

    // DL#245 R1: a placeholder-only field gets the placeholder-specific finding instead.
    const replacement = unlabelledFinding(el);
    if (replacement) {
        findings.push(replacement);
        return;
    }

    pushFinding(findings, {
        severity: 'error',
        message: `<${tag}> has no associated label (WCAG 1.3.1)`,
        suggestion:
            `Add a <label for="${id || 'inputId'}"> that references this ${tag}'s id, ` +
            `wrap it in a <label>, or add an aria-label attribute.`,
        element: `<${tag}>`,
        attribute: 'id',
    });
}

function collectDomIndex(
    el: any,
    labelForIds: Set<string>,
    allIds: Set<string>,
    idCounts: Map<string, number>,
): void {
    const id = el.getAttribute?.('id');
    if (id) {
        allIds.add(id);
        idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
    }

    if (el.rawTagName?.toLowerCase() === 'label') {
        const forId = el.getAttribute?.('for');
        if (forId) labelForIds.add(forId);
    }

    for (const child of el.childNodes ?? []) {
        if (child.nodeType === 1) collectDomIndex(child, labelForIds, allIds, idCounts);
    }
}

function isLabelableControl(el: any): boolean {
    const tag = el.rawTagName?.toLowerCase();
    if (tag === 'select' || tag === 'textarea') return true;
    if (tag !== 'input') return false;
    const type = (el.getAttribute?.('type') || 'text').toLowerCase();
    if (IGNORED_INPUT_TYPES.has(type)) return false;
    return LABELABLE_INPUTS.has(type);
}

function countLabelableDescendants(el: any): number {
    let count = 0;
    for (const child of el.childNodes ?? []) {
        if (child.nodeType !== 1) continue;
        if (isLabelableControl(child)) count += 1;
        count += countLabelableDescendants(child);
    }
    return count;
}

function checkLabelsStructure(
    root: any,
    allIds: Set<string>,
    findings: JayHtmlValidationFinding[],
): void {
    function walk(el: any): void {
        if (el.rawTagName?.toLowerCase() === 'label') {
            const forId = el.getAttribute?.('for');
            if (forId && !allIds.has(forId)) {
                pushFinding(findings, {
                    severity: 'warning',
                    message: `<label for="${forId}"> has no matching id in this file (WCAG 1.3.1)`,
                    suggestion: `Add id="${forId}" to the related form control, or fix the for attribute.`,
                    element: '<label>',
                    attribute: 'for',
                });
            }

            const controlCount = countLabelableDescendants(el);
            if (controlCount > 1) {
                pushFinding(findings, {
                    severity: 'warning',
                    message: `<label> contains ${controlCount} form controls — screen readers only associate the first (WCAG 1.3.1)`,
                    suggestion:
                        'Use a separate <label for="id"> for each input (or one wrapping label per control). ' +
                        'multiple form controls inside one label is not reliable.',
                    element: '<label>',
                });
            }
        }

        for (const child of el.childNodes ?? []) {
            if (child.nodeType === 1) walk(child);
        }
    }
    walk(root);
}

function hasHref(el: any): boolean {
    const href = el.getAttribute?.('href');
    return href !== undefined && href !== null;
}

/** Elements that wrap their content in a single activation target */
function isInteractiveContainer(el: any): boolean {
    const role = el.getAttribute?.('role')?.toLowerCase();
    if (role) return INTERACTIVE_CONTAINER_ROLES.has(role);

    const tag = el.rawTagName?.toLowerCase();
    if (tag === 'button') return true;
    if (tag === 'a') return hasHref(el);
    return false;
}

function isFocusable(el: any): boolean {
    const role = el.getAttribute?.('role')?.toLowerCase();
    if (role && WIDGET_ROLES.has(role)) return true;

    const tag = el.rawTagName?.toLowerCase();
    if (tag === 'a') return hasHref(el);
    if (tag === 'input') return (el.getAttribute?.('type') || 'text').toLowerCase() !== 'hidden';
    if (tag && FOCUSABLE_ELEMENTS.has(tag)) return true;

    const tabindex = el.getAttribute?.('tabindex');
    if (tabindex !== undefined && tabindex !== null) {
        const val = parseInt(tabindex, 10);
        if (!isNaN(val) && val >= 0) return true;
    }
    return false;
}

function isAriaHiddenTrue(el: any): boolean {
    return (staticAttribute(el, 'aria-hidden') ?? '').trim().toLowerCase() === 'true';
}

/**
 * DL#267 — a keyboard-reachable element inside `aria-hidden="true"` (WCAG 4.1.2; axe
 * aria-hidden-focus, ACT 6cfa84). One pass carrying down from the ancestors: the outermost
 * `aria-hidden="true"` element, whether an `inert` (any value) or static `hidden` ancestor takes the
 * subtree out of the tab order, and whether a static `<fieldset disabled>` disables its form controls
 * (except inside its first `<legend>`). Component tags are transparent: their attributes are props.
 */
function checkAriaHiddenFocusable(root: any, findings: JayHtmlValidationFinding[]): void {
    function walk(el: any, hiddenRoot: any, exempt: boolean, controlsDisabled: boolean): void {
        const isComponent = isComponentTag(el);
        const outermost = hiddenRoot ?? (!isComponent && isAriaHiddenTrue(el) ? el : undefined);
        const isExempt =
            exempt || (!isComponent && (hasAttribute(el, 'inert') || isStaticallyHidden(el)));

        if (
            outermost &&
            !isExempt &&
            !isComponent &&
            isKeyboardReachable(el) &&
            !(controlsDisabled && isFormControl(el))
        ) {
            const tag = tagOf(el);
            pushFinding(findings, {
                severity: 'error',
                message:
                    outermost === el
                        ? `Focusable <${tag}> has aria-hidden="true" (WCAG 4.1.2)`
                        : `Focusable <${tag}> is inside aria-hidden="true" <${tagOf(outermost)}> (WCAG 4.1.2)`,
                suggestion:
                    'aria-hidden hides the element from screen readers but not from the keyboard. ' +
                    'Remove aria-hidden, move it to the decorative child, or use inert to hide the whole region. ' +
                    'Suppress with a11y: { allow-aria-hidden-focusable: true }.',
                element: `<${tag}>`,
                attribute: 'aria-hidden',
            });
        }

        const children = elementChildren(el);
        const disablesControls = tagOf(el) === 'fieldset' && isStaticallyDisabled(el);
        const firstLegend = disablesControls
            ? children.find((child) => tagOf(child) === 'legend')
            : undefined;
        for (const child of children) {
            const childControlsDisabled =
                child === firstLegend ? controlsDisabled : controlsDisabled || disablesControls;
            walk(child, outermost, isExempt, childControlsDisabled);
        }
    }
    walk(root, undefined, false, false);
}

function checkNestedInteractive(root: any, findings: JayHtmlValidationFinding[]): void {
    function walk(el: any, ancestorTag: string | undefined): void {
        const tag: string | undefined = el.rawTagName?.toLowerCase();

        if (tag && ancestorTag && isFocusable(el)) {
            pushFinding(findings, {
                severity: 'error',
                message: `Interactive <${tag}> is nested inside <${ancestorTag}> (WCAG 4.1.2)`,
                suggestion:
                    `Interactive elements cannot be nested — browsers restructure the DOM and ` +
                    `screen readers announce an ambiguous control. Move the <${tag}> outside the ` +
                    `<${ancestorTag}>, or make the outer element a non-interactive container such as <div>.`,
                element: `<${tag}>`,
            });
        }

        const childAncestor = isInteractiveContainer(el) ? (tag ?? ancestorTag) : ancestorTag;
        for (const child of el.childNodes ?? []) {
            if (child.nodeType === 1) walk(child, childAncestor);
        }
    }
    walk(root, undefined);
}

/**
 * Directives that make an element's rendered content dynamic: the flattened static
 * template text is no longer representative of the runtime DOM (DL#184 / DL#185).
 * - forEach / slowForEach: repeats into N distinct, per-item-scoped records
 * - if / when-*: may not render at all, or renders per-item-scoped {binding} text
 */
const DYNAMIC_DIRECTIVES = [
    'forEach',
    'slowForEach',
    'if',
    'when-resolved',
    'when-loading',
    'when-rejected',
];

/**
 * True when `el` or any descendant carries a dynamic directive, so its collapsed
 * text cannot be meaningfully compared as a static duplicate (DL#184). Scoped to the
 * subtree (self + descendants) only — NOT ancestors: two simple, same-scope siblings
 * under a shared forEach ancestor render identical text each iteration and must still warn.
 */
function isDynamicSubtree(el: any): boolean {
    if (DYNAMIC_DIRECTIVES.some((d) => el.getAttribute?.(d) != null)) return true;
    return (el.childNodes ?? [])
        .filter((n: any) => n.nodeType === 1)
        .some((child: any) => isDynamicSubtree(child));
}

/**
 * Aggregate the visible text of a subtree, excluding any element marked
 * aria-hidden="true" (self or descendant), matching how assistive tech computes the
 * accessible name (DL#185). Whitespace is normalized by the caller.
 */
function collectVisibleText(node: any): string {
    if (node.nodeType === 3) return node.textContent ?? '';
    if (node.nodeType !== 1) return '';
    if (node.getAttribute?.('aria-hidden') === 'true') return '';
    let text = '';
    for (const child of node.childNodes ?? []) {
        text += collectVisibleText(child);
    }
    return text;
}

function getVisibleText(el: any): string {
    if (el.getAttribute?.('aria-hidden') === 'true') return '';
    return collectVisibleText(el).trim().replace(/\s+/g, ' ');
}

function checkDuplicateAdjacentText(
    root: any,
    findings: JayHtmlValidationFinding[],
    suppressed: boolean,
): void {
    if (suppressed) return;
    function walk(el: any): void {
        const children = (el.childNodes ?? []).filter((n: any) => n.nodeType === 1);
        for (let i = 0; i < children.length - 1; i++) {
            const current = children[i];
            const next = children[i + 1];

            // Only compare simple, fully-static subtrees. If either element (or a
            // descendant) is dynamic, the flattened template text is unreliable (DL#184).
            if (isDynamicSubtree(current) || isDynamicSubtree(next)) continue;

            const currentText = getVisibleText(current);
            const nextText = getVisibleText(next);

            if (
                currentText &&
                nextText &&
                currentText === nextText &&
                current.getAttribute?.('aria-hidden') !== 'true' &&
                next.getAttribute?.('aria-hidden') !== 'true'
            ) {
                const tag = next.rawTagName?.toLowerCase() || 'element';
                pushFinding(findings, {
                    severity: 'warning',
                    message: `Adjacent <${current.rawTagName?.toLowerCase()}> and <${tag}> have identical text "${currentText.slice(0, 40)}${currentText.length > 40 ? '...' : ''}" — screen readers will announce it twice`,
                    suggestion:
                        'Add aria-hidden="true" to the decorative duplicate. ' +
                        'If both are meaningful, differentiate their text content.',
                    element: `<${tag}>`,
                });
            }
        }
        for (const child of children) {
            walk(child);
        }
    }
    walk(root);
}
