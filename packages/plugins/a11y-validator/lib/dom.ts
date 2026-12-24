/** Small node-html-parser helpers shared by the a11y rule modules. */

export function tagOf(el: any): string {
    return (el?.rawTagName ?? '').toLowerCase();
}

/** Every element under `root` in document order (including `<style>`, which `walkElements` treats as text). */
export function allElements(root: any): any[] {
    const result: any[] = [];
    const visit = (node: any) => {
        for (const child of node?.childNodes ?? []) {
            if (child.nodeType !== 1) continue;
            result.push(child);
            visit(child);
        }
    };
    visit(root);
    return result;
}

/** HTML attribute names are case-insensitive (`AutoComplete` is `autocomplete`). */
export function hasAttribute(el: any, name: string): boolean {
    if (!el?.attributes) return false;
    const wanted = name.toLowerCase();
    return Object.keys(el.attributes).some((key) => key.toLowerCase() === wanted);
}

/** The static attribute value, or undefined when absent or bound to an expression (`{…}`). */
export function staticAttribute(el: any, name: string): string | undefined {
    if (!hasAttribute(el, name)) return undefined;
    const value: string = el.getAttribute(name) ?? '';
    return value.includes('{') ? undefined : value;
}

/** A static `aria-hidden` that is `true` (trimmed, case-insensitive); a binding (`{…}`) may be false and does not count. */
export function isAriaHiddenTrue(el: any): boolean {
    return (staticAttribute(el, 'aria-hidden') ?? '').trim().toLowerCase() === 'true';
}

export function isDynamicAttribute(el: any, name: string): boolean {
    return hasAttribute(el, name) && (el.getAttribute(name) ?? '').includes('{');
}

export function hasAncestor(el: any, matches: (ancestor: any) => boolean): boolean {
    for (let node = el?.parentNode; node; node = node.parentNode) {
        if (matches(node)) return true;
    }
    return false;
}

/**
 * A component tag (`<jay:Field>`, `<my-widget>`, `<Counter>`): its attributes are props, and what it
 * renders is not in this file. Native custom elements (a `-` in the name) are deliberately treated as
 * components too: skipping a check is the safe direction, since their markup is not in this file either.
 */
export function isComponentTag(el: any): boolean {
    const raw: string = el?.rawTagName ?? '';
    return raw.includes(':') || raw.includes('-') || /^[A-Z]/.test(raw);
}

export function elementChildren(el: any): any[] {
    return (el?.childNodes ?? []).filter((child: any) => child.nodeType === 1);
}

/**
 * A static boolean attribute in Jay syntax (DL#267): valueless, `""` or the attribute's own name.
 * Any other value is a Jay condition (`disabled="atStart"`, `hidden="!isOpen"`) or a binding
 * (`{…}`), so it may be false at runtime.
 */
function isStaticBooleanAttribute(el: any, name: string): boolean {
    if (!hasAttribute(el, name)) return false;
    const value = (el.getAttribute(name) ?? '').trim().toLowerCase();
    return value === '' || value === name;
}

export function isStaticallyDisabled(el: any): boolean {
    return isStaticBooleanAttribute(el, 'disabled');
}

export function isStaticallyHidden(el: any): boolean {
    return isStaticBooleanAttribute(el, 'hidden');
}

const FORM_CONTROL_TAGS = new Set(['button', 'input', 'select', 'textarea']);

/** A control that `disabled` (its own or a `<fieldset>`'s) can take out of the tab order. */
export function isFormControl(el: any): boolean {
    const tag = tagOf(el);
    if (tag === 'input') return (staticAttribute(el, 'type') ?? '').toLowerCase() !== 'hidden';
    return FORM_CONTROL_TAGS.has(tag);
}

/** The `<summary>` that a `<details>` uses: its first `summary` element child (HTML). */
function isDetailsSummary(el: any): boolean {
    const parent = el?.parentNode;
    if (tagOf(parent) !== 'details') return false;
    return elementChildren(parent).find((child) => tagOf(child) === 'summary') === el;
}

/**
 * In the sequential (Tab) focus order, judged on the element alone (DL#267; shared with the swipe
 * rules, DL#248). Ancestors (`inert`, hidden containers, a disabled `<fieldset>`) are the caller's
 * job. `aria-hidden` does not count: it hides from assistive technology, not from the keyboard.
 * Conditions and bindings read as the reachable state.
 */
export function isKeyboardReachable(el: any): boolean {
    if (isStaticallyHidden(el)) return false;
    const tag = tagOf(el);
    if (isFormControl(el) && isStaticallyDisabled(el)) return false;
    // A bound `tabindex="{t}"` cannot be judged statically, so it counts as reachable.
    if (isDynamicAttribute(el, 'tabindex')) return true;
    const tabindex = staticAttribute(el, 'tabindex');
    if (tabindex !== undefined && /^\s*-\d+\s*$/.test(tabindex)) return false;
    if (tabindex !== undefined && /^\s*\d+\s*$/.test(tabindex)) return true;
    return isNativelyFocusable(el, tag);
}

/**
 * Can take focus from code (`el.focus()`), in the Tab order or not, judged on the element alone
 * (DL#279). Unlike {@link isKeyboardReachable}, `tabindex="-1"` counts: it is the usual way to make a
 * heading a focus target. A bound `tabindex` counts too; an invalid one (`"abc"`) does not.
 */
export function canTakeFocus(el: any): boolean {
    if (isFormControl(el) && isStaticallyDisabled(el)) return false;
    if (isDynamicAttribute(el, 'tabindex')) return true;
    const tabindex = staticAttribute(el, 'tabindex');
    if (tabindex !== undefined && /^\s*-?\d+\s*$/.test(tabindex)) return true;
    return isNativelyFocusable(el, tagOf(el));
}

/** Focusable without a `tabindex`: links, enabled controls, `summary`, editing hosts, media controls, `iframe`. */
function isNativelyFocusable(el: any, tag: string): boolean {
    if ((tag === 'a' || tag === 'area') && hasAttribute(el, 'href')) return true;
    if (isFormControl(el)) return true;
    if (tag === 'summary') return isDetailsSummary(el);
    if (hasAttribute(el, 'contenteditable'))
        return staticAttribute(el, 'contenteditable')?.toLowerCase() !== 'false';
    if (tag === 'video' || tag === 'audio') return hasAttribute(el, 'controls');
    return tag === 'iframe';
}
