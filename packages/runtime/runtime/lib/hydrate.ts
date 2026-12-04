import { ITEM_ADDED, ITEM_REMOVED, listCompare, MatchResult } from '@jay-framework/list-compare';
import { RandomAccessLinkedList as List } from '@jay-framework/list-compare';
import { Kindergarten, KindergartenGroup } from './kindergarden';
import {
    CONSTRUCTION_CONTEXT_MARKER,
    currentConstructionContext,
    parentDataChain,
    restoreContext,
    saveContext,
    withContext,
    wrapWithModifiedCheck,
} from './context';
import {
    BaseJayElement,
    JayComponent,
    JayComponentConstructor,
    MountFunc,
    updateFunc,
    noopMount,
    noopUpdate,
} from './element-types';
import {
    normalizeMount,
    normalizeUpdates,
    isHtmlContent,
    applyHtmlContent,
    setStyleProperty,
    type Attributes,
    type HtmlContent,
    type FreeRefDriver,
} from './element';
import type { PrivateRef } from './node-reference';

const STYLE = 'style';

/**
 * Sentinel value for static children in adoptDynamicElement.
 * Represents a child position occupied by a pre-existing DOM node
 * that has no hydration code (no dynamic text, no dynamic attributes, no refs).
 */
export const STATIC = Symbol('STATIC');

/** Element returned by hydrateForEach/hydrateConditional that needs a group assigned later. */
export type DynamicChild<ViewState> = BaseJayElement<ViewState> & {
    _setGroup: (group: KindergartenGroup) => void;
};

type TextAccessor<ViewState> = (vs: ViewState, ...parents: any[]) => string | number | boolean;

/**
 * DL#242: a child of adoptDynamicElement that receives its DOM text node from the parent's positional
 * walk (a compile-time index breaks when an earlier `if` was false at SSR or a forEach rendered any
 * number of items). `_claim` gets the SSR text node, or `undefined` when SSR rendered an empty string,
 * and returns the node it adopted (then a fresh empty text node, which the parent inserts).
 */
export type ClaimingChild<ViewState> = BaseJayElement<ViewState> & {
    _claim: (node: Text | undefined) => ChildNode;
};

// ============================================================================
// adoptText
// ============================================================================

/**
 * Adopt a dynamic text node (DL#242: one binder for every text case).
 *
 * - `adoptText(accessor)` — a positional child of {@link adoptDynamicElement} (text among siblings,
 *   e.g. `{label} <i if="flag">`); the parent's walk hands it its text node.
 * - `adoptText(coordinate, accessor, ref?)` — the element at `coordinate` holds only this text
 *   (`<p>{label}</p>`); stands for that element in its parent and carries the element's ref.
 *
 * Content initializes from the DOM text (not the accessor), so the first update detects a ViewState
 * that differs from SSR. When SSR rendered an empty string there is no text node — one is created.
 */
export function adoptText<ViewState>(accessor: TextAccessor<ViewState>): ClaimingChild<ViewState>;
export function adoptText<ViewState>(
    coordinate: string,
    accessor: TextAccessor<ViewState>,
    ref?: PrivateRef<ViewState, BaseJayElement<ViewState>>,
): BaseJayElement<ViewState>;
export function adoptText<ViewState>(
    coordinateOrAccessor: string | TextAccessor<ViewState>,
    elementAccessor?: TextAccessor<ViewState>,
    ref?: PrivateRef<ViewState, BaseJayElement<ViewState>>,
): BaseJayElement<ViewState> {
    const context = currentConstructionContext();
    const accessor =
        typeof coordinateOrAccessor === 'function' ? coordinateOrAccessor : elementAccessor;
    let textNode: ChildNode | undefined;
    let content: string | number | boolean = '';
    const claim = (node: Text | undefined): ChildNode => {
        textNode = node ?? document.createTextNode('');
        content = textNode.textContent ?? '';
        return textNode;
    };
    const updateText = (newData: ViewState) => {
        // DL#193 Capability A: supply the live parent data chain so `{$parent.…}` leaves
        // (compiled to `(vs, _p1, …) => …`) resolve against ancestor scopes.
        const newContent = accessor(newData, ...parentDataChain(context));
        if (textNode && newContent !== content) textNode.textContent = String(newContent);
        content = newContent;
    };

    if (typeof coordinateOrAccessor === 'function') {
        const child: ClaimingChild<ViewState> = {
            dom: undefined as any,
            update: updateText,
            mount: noopMount,
            unmount: noopMount,
            _claim: (node) => (child.dom = claim(node) as any),
        };
        return child;
    }

    // Use peekCoordinate so we don't consume — adoptElement (parent) may need the same coordinate
    const element = context.peekCoordinate(coordinateOrAccessor);
    if (!element) {
        console.warn(
            `[jay hydration] adoptText coordinate "${coordinateOrAccessor}" not found in DOM`,
        );
        return NOOP_ELEMENT;
    }
    const first = element.firstChild;
    const node = claim(first?.nodeType === Node.TEXT_NODE ? (first as Text) : undefined);
    if (node !== first) element.insertBefore(node, first);

    const updates: updateFunc<ViewState>[] = [updateText];
    const mounts: MountFunc[] = [];
    const unmounts: MountFunc[] = [];
    if (ref) {
        ref.set(element);
        updates.push(ref.update);
        mounts.push(ref.mount);
        unmounts.push(ref.unmount);
    }
    return {
        dom: element,
        update: normalizeUpdates(updates),
        mount: normalizeMount(mounts),
        unmount: normalizeMount(unmounts),
    };
}

// ============================================================================
// adoptElement / adoptDynamicElement — shared core
// ============================================================================

const NOOP_ELEMENT: BaseJayElement<any> = {
    dom: undefined as any,
    update: noopUpdate,
    mount: noopMount,
    unmount: noopMount,
};

/** Resolve coordinate, wire ref + dynamic attributes. Returns null if coordinate missing. */
function adoptBase<ViewState>(
    coordinate: string,
    attributes: Attributes<ViewState>,
    ref: PrivateRef<ViewState, BaseJayElement<ViewState>> | undefined,
): {
    element: Element;
    updates: updateFunc<ViewState>[];
    mounts: MountFunc[];
    unmounts: MountFunc[];
} | null {
    const context = currentConstructionContext();
    const element = context.resolveCoordinate(coordinate);

    if (!element) {
        console.warn(`[jay hydration] adoptBase coordinate "${coordinate}" not found in DOM`);
        return null;
    }

    const updates: updateFunc<ViewState>[] = [];
    const mounts: MountFunc[] = [];
    const unmounts: MountFunc[] = [];

    if (ref) {
        ref.set(element);
        updates.push(ref.update);
        mounts.push(ref.mount);
        unmounts.push(ref.unmount);
    }

    Object.entries(attributes).forEach(([key, value]) => {
        if (
            key === STYLE &&
            element instanceof HTMLElement &&
            typeof value === 'object' &&
            value !== null &&
            !('valueFunc' in value)
        ) {
            // `style` is compiled to a map of per-property values (as in createBaseElement). Static
            // properties are already in the server-rendered markup; connect the dynamic ones.
            Object.entries(value as Record<string, unknown>).forEach(([styleKey, styleValue]) => {
                if (
                    typeof styleValue !== 'object' ||
                    styleValue === null ||
                    !('valueFunc' in styleValue)
                )
                    return;
                const dynStyle = styleValue as { valueFunc: (vs: ViewState) => any };
                let current = dynStyle.valueFunc(context.currData as ViewState);
                updates.push((newData: ViewState) => {
                    const next = dynStyle.valueFunc(newData);
                    if (next !== current) setStyleProperty(element.style, styleKey, next);
                    current = next;
                });
            });
            return;
        }
        if (typeof value === 'object' && value !== null && 'valueFunc' in value) {
            const dynAttr = value as {
                valueFunc: (vs: ViewState, ...parents: any[]) => any;
                style: number;
            };
            // DL#193 Capability A: supply the live parent data chain so `{$parent.…}`
            // attribute bindings resolve against ancestor scopes (mirrors dynamicAttribute).
            let attrValue = dynAttr.valueFunc(
                context.currData as ViewState,
                ...parentDataChain(context),
            );
            const isBooleanAttr = dynAttr.style === 3; // BOOLEAN_ATTRIBUTE

            if (!(key === STYLE && element instanceof HTMLElement)) {
                updates.push((newData: ViewState) => {
                    const newAttrValue = dynAttr.valueFunc(newData, ...parentDataChain(context));
                    if (newAttrValue !== attrValue) {
                        if (isBooleanAttr) {
                            if (newAttrValue) element.setAttribute(key, '');
                            else element.removeAttribute(key);
                        } else {
                            element.setAttribute(key, newAttrValue as string);
                        }
                    }
                    attrValue = newAttrValue;
                });
            }
        }
    });

    return { element, updates, mounts, unmounts };
}

/** Collect update/mount/unmount from a child element. */
function collectChild<ViewState>(
    child: BaseJayElement<ViewState>,
    updates: updateFunc<ViewState>[],
    mounts: MountFunc[],
    unmounts: MountFunc[],
) {
    if (child.update !== noopUpdate) updates.push(child.update);
    if (child.mount !== noopMount) mounts.push(child.mount);
    if (child.unmount !== noopMount) unmounts.push(child.unmount);
}

/**
 * Adopt an existing element at the given coordinate, connecting dynamic
 * attributes and adopted children to it.
 *
 * Hydration counterpart to element() — adopts server-rendered HTML and wires
 * up dynamic attribute bindings and children.
 */
export function adoptElement<ViewState>(
    coordinate: string,
    attributes: Attributes<ViewState>,
    children: (BaseJayElement<ViewState> | HtmlContent<ViewState>)[] = [],
    ref?: PrivateRef<ViewState, BaseJayElement<ViewState>>,
): BaseJayElement<ViewState> {
    const base = adoptBase(coordinate, attributes, ref);
    if (!base) return NOOP_ELEMENT;
    const { element, updates, mounts, unmounts } = base;

    for (const child of children) {
        if (isHtmlContent(child)) {
            applyHtmlContent(child, element, updates, true);
            continue;
        }
        collectChild(child, updates, mounts, unmounts);
    }

    return {
        dom: element,
        update: normalizeUpdates(updates),
        mount: normalizeMount(mounts),
        unmount: normalizeMount(unmounts),
    };
}

/**
 * Adopt an existing element that has interactive children (forEach/conditional).
 *
 * Creates one Kindergarten per parent, one group per child position.
 * STATIC sentinels represent children with no hydrate code.
 * Children with `_setGroup` (forEach/conditional) receive their group via callback.
 */
export function adoptDynamicElement<ViewState>(
    coordinate: string,
    attributes: Attributes<ViewState>,
    children: (BaseJayElement<ViewState> | typeof STATIC)[] = [],
    ref?: PrivateRef<ViewState, BaseJayElement<ViewState>>,
): BaseJayElement<ViewState> {
    const base = adoptBase(coordinate, attributes, ref);
    if (!base) return NOOP_ELEMENT;
    const { element, updates, mounts, unmounts } = base;

    const kindergarten = new Kindergarten(element);

    // DL#242 pass 1: one group per child position; dynamic children (if/forEach) register the DOM
    // nodes they own (adopted at SSR) through _setGroup.
    const groups = children.map(() => kindergarten.newGroup());
    const ownerIndex = new Map<Node, number>();
    children.forEach((child, i) => {
        if (child !== STATIC && '_setGroup' in child) {
            (child as DynamicChild<ViewState>)._setGroup(groups[i]);
            groups[i].children.forEach((node) => ownerIndex.set(node, i));
            collectChild(child, updates, mounts, unmounts);
        }
    });

    // DL#242 pass 2: STATIC, text and adopted children take the next DOM child in order, skipping
    // nodes a dynamic group owns — so an `if`/`forEach` that rendered at SSR does not shift its
    // siblings onto each other's nodes. Whitespace-only text is template formatting (no entry) —
    // except for a text child: dynamic text that rendered as whitespace is never a separate node
    // from formatting whitespace (adjacent text merges), so the next text node is its own.
    const nodes = Array.from(element.childNodes);
    const skipFormatting = nodes.length > 1;
    let pos = 0;
    children.forEach((child, i) => {
        if (child !== STATIC && '_setGroup' in child) return;
        const isText = child !== STATIC && '_claim' in child;
        let passedLaterGroup = false;
        while (pos < nodes.length) {
            const node = nodes[pos];
            const owner = ownerIndex.get(node);
            if (owner !== undefined) {
                if (owner > i) passedLaterGroup = true;
            } else if (
                isText ||
                !skipFormatting ||
                node.nodeType !== Node.TEXT_NODE ||
                (node.textContent || '').trim() !== ''
            )
                break;
            pos++;
        }
        const domNode = nodes[pos];
        if (isText) {
            // The SSR text node is the next one — unless reaching it passed a later if/forEach node
            // (then that text belongs further along and this text was empty at SSR).
            const ssrText =
                !passedLaterGroup && domNode?.nodeType === Node.TEXT_NODE
                    ? (domNode as Text)
                    : undefined;
            const claimed = (child as ClaimingChild<ViewState>)._claim(ssrText);
            if (ssrText) {
                groups[i].children.add(claimed);
                pos++;
            } else groups[i].ensureNode(claimed);
            collectChild(child as BaseJayElement<ViewState>, updates, mounts, unmounts);
            return;
        }
        // Claim the actual direct child DOM node, not child.dom which may be a deeply nested
        // descendant — getOffsetFor counts group children when inserting conditionals/forEach items.
        if (domNode) groups[i].children.add(domNode);
        pos++;
        if (child !== STATIC) collectChild(child, updates, mounts, unmounts);
    });

    return {
        dom: element,
        update: normalizeUpdates(updates),
        mount: normalizeMount(mounts),
        unmount: normalizeMount(unmounts),
    };
}

// ============================================================================
// hydrateConditional
// ============================================================================

/**
 * Hydration-aware conditional.
 *
 * Returns an element with `_setGroup` callback. The parent `adoptDynamicElement`
 * calls `_setGroup` to assign a KindergartenGroup, which is used for DOM
 * positioning (ensureNode/removeNode) instead of anchor comments.
 *
 * Handles two cases:
 * - **True at SSR**: Element exists in DOM. Adopt it, register in group, wire toggle.
 * - **False at SSR**: Element absent. Use createFallback to lazily create when true.
 */
export function hydrateConditional<ViewState>(
    condition: (vs: ViewState, ...parents: any[]) => boolean,
    adoptExisting: () => BaseJayElement<ViewState>,
    createFallback?: () => BaseJayElement<ViewState>,
): DynamicChild<ViewState> {
    const context = currentConstructionContext();
    const savedContext = saveContext();

    // The hydration ViewState matches what SSR used, so the condition result
    // tells us whether the element exists in the DOM:
    //   true  → SSR rendered it → adopt
    //   false → SSR skipped it → don't adopt (use createFallback when condition becomes true)
    const currData = context.currData as ViewState;
    // DL#241: an `if="$parent.x"` condition reads the live parent chain like any leaf binding.
    const wasTrue = currData != null && condition(currData, ...parentDataChain(context));

    let adopted: BaseJayElement<ViewState> | undefined;
    if (wasTrue) {
        adopted = adoptExisting();
    }

    let group: KindergartenGroup | undefined;
    let created: BaseJayElement<ViewState> | undefined = wasTrue ? adopted : undefined;
    let visible = wasTrue;

    const update = (newData: ViewState) => {
        if (!group) return;
        const result = condition(newData, ...parentDataChain(context));

        // Lazy creation: build the element on first true
        if (!created && result) {
            if (wasTrue) {
                // This shouldn't happen — if wasTrue, created is set above
            } else if (createFallback) {
                restoreContext(savedContext, () => {
                    created = wrapWithModifiedCheck(
                        currentConstructionContext().currData,
                        createFallback(),
                    );
                });
            }
        }

        if (result && !visible && created) {
            group.ensureNode(created.dom);
            created.mount();
        } else if (!result && visible && created) {
            group.removeNode(created.dom);
            created.unmount();
        }
        if (result && created) {
            created.update(newData);
        }
        visible = result;
    };

    const result: DynamicChild<ViewState> = {
        dom: (wasTrue && adopted ? adopted.dom : undefined) as any,
        update,
        mount: () => {
            if (created && visible) created.mount();
        },
        unmount: () => {
            if (created && visible) created.unmount();
        },
        _setGroup: (g: KindergartenGroup) => {
            group = g;
            // Register existing DOM node in the group if condition was true at SSR
            if (wasTrue && adopted?.dom) {
                group.children.add(adopted.dom);
            }
            // If created immediately (false-at-SSR but condition now true), insert into DOM
            if (created && visible && !wasTrue) {
                group.ensureNode(created.dom);
            }
        },
    };

    return result;
}

// ============================================================================
// hydrateForEach
// ============================================================================

/**
 * Hydration-aware forEach.
 *
 * Adopts existing items that were server-rendered, and creates new items via
 * the regular element creation path when the list changes.
 *
 * Returns an element with `_setGroup` callback. The parent `adoptDynamicElement`
 * calls `_setGroup` to assign a KindergartenGroup from the parent's Kindergarten,
 * ensuring correct DOM positioning relative to siblings.
 *
 * @param accessor - Function to get the array from the ViewState
 * @param trackBy - Property name used for item identity (reconciliation key)
 * @param itemCoordinate - Scoped coordinate of each forEach item root element (DL#126).
 *   All items share this coordinate; each resolveCoordinate call consumes the next one.
 * @param adoptItem - Called per existing item during hydration (should use adoptText/adoptElement).
 *   Receives the item ViewState so per-item guards for non-interactive conditionals can
 *   evaluate against the item rather than the page ViewState.
 * @param createItem - Called per new item (regular element()/dynamicText() from generated-element.ts)
 */
export function hydrateForEach<ViewState, Item>(
    accessor: (vs: ViewState, ...parents: any[]) => Item[],
    trackBy: string,
    itemCoordinate: string,
    // `Item` is inferred only from `accessor` (via NoInfer on the returns) so it flows *down*
    // into these callbacks. Otherwise the untyped element helpers inside them
    // (adoptElement/e/dt/...) would infer `Item` as `unknown` and break the item-typed
    // guards/accessors. The params are left inferable so the compiler-generated explicit
    // param annotations (`(vs1: ItemVS) => ...`) participate in inference and agree with `accessor`.
    adoptItem: (item: Item) => BaseJayElement<NoInfer<Item>>[],
    createItem: (item: Item, id: string) => BaseJayElement<NoInfer<Item>>,
    // DL#193 Capability A: set when an item body binds `{$parent.…}`. Mirrors
    // mkUpdateCollection — weakens the collection/per-item reference gates so a
    // parent-only change re-runs item leaves against the now-live parent context.
    dependsOnParent: boolean = false,
): DynamicChild<ViewState> {
    const context = currentConstructionContext();
    const savedContext = saveContext();
    const parentContext = context;

    // Get initial items from current ViewState
    // DL#241: a `forEach="$parent.x"` getter runs in the enclosing scope and climbs from it.
    const initialItems: Item[] =
        accessor(context.currData as ViewState, ...parentDataChain(parentContext)) || [];

    // Adopt existing items with scoped coordinate resolution (DL#126).
    // Each item shares the same coordinate in the parent scope. For each item:
    // 1. Resolve the item's root DOM element (consuming from parent scope map)
    // 2. Build a LOCAL coordinate map from the item's DOM subtree
    // 3. Create a scoped context so adopt calls resolve against the local map
    // 4. Call adoptItem within that context
    const adoptedItems: BaseJayElement<Item>[] = [];
    for (let i = 0; i < initialItems.length; i++) {
        const item = initialItems[i];
        const id = String(item[trackBy]);

        // Resolve item root from the PARENT scope (consuming in document order)
        const itemDom = context.resolveCoordinate(itemCoordinate);

        // Build a scoped context with a LOCAL map from this item's subtree
        const scopedContext = itemDom
            ? context.forScope(itemDom).forItem(item, id)
            : context.forItem(item, id);

        const adopted = withContext(CONSTRUCTION_CONTEXT_MARKER, scopedContext, () => {
            const elements = adoptItem(item);
            // Combine array of adopted elements into a single BaseJayElement
            const updates: updateFunc<Item>[] = [];
            const mounts: MountFunc[] = [];
            const unmounts: MountFunc[] = [];
            for (const el of elements) {
                if (el.update !== noopUpdate) updates.push(el.update);
                if (el.mount !== noopMount) mounts.push(el.mount);
                if (el.unmount !== noopMount) unmounts.push(el.unmount);
            }
            return {
                dom: itemDom || elements[0]?.dom,
                update: normalizeUpdates(updates),
                mount: normalizeMount(mounts),
                unmount: normalizeMount(unmounts),
            } as BaseJayElement<Item>;
        });
        adoptedItems.push(adopted);
    }

    // Group will be assigned by adoptDynamicElement via _setGroup
    let group: KindergartenGroup | undefined;

    // Build the initial list with adopted items as attachments for list-compare
    let lastItems: Item[] = initialItems;
    let lastItemsList = new List<Item, BaseJayElement<Item>>(initialItems, trackBy);

    for (let i = 0; i < initialItems.length; i++) {
        const id = String(initialItems[i][trackBy]);
        const node = lastItemsList.get(id);
        if (node) {
            node.attach = adoptedItems[i];
        }
    }

    const mount = () => {
        lastItemsList.forEach((_value, elem) => {
            if (elem && elem.mount !== noopMount) elem.mount();
        });
    };
    const unmount = () => {
        lastItemsList.forEach((_value, elem) => {
            if (elem && elem.unmount !== noopMount) elem.unmount();
        });
    };

    const update = (newData: ViewState) => {
        if (!group) return;
        // DL#193: make the captured parent context live *before* any item update reads it,
        // so item leaves binding `{$parent.…}` read fresh parent data.
        parentContext.update(newData);
        const items = accessor(newData, ...parentDataChain(parentContext)) || [];
        const isModified = items !== lastItems;
        lastItems = items;

        if (isModified) {
            const itemsList = new List<Item, BaseJayElement<Item>>(items, trackBy);
            const instructions = listCompare<Item, BaseJayElement<Item>>(
                lastItemsList,
                itemsList,
                (item: Item, id: string) => {
                    // Create new items via the regular creation path
                    const childContext = parentContext.forItem(item, id);
                    return restoreContext(savedContext, () =>
                        withContext(CONSTRUCTION_CONTEXT_MARKER, childContext, () =>
                            // Gate 2 weakened for `$parent` scopes: skip the per-item
                            // modified-check wrapper so an unchanged item still recomputes
                            // its leaves against the live parent.
                            dependsOnParent
                                ? createItem(item, id)
                                : wrapWithModifiedCheck(
                                      currentConstructionContext().currData,
                                      createItem(item, id),
                                  ),
                        ),
                    );
                },
            );
            lastItemsList = itemsList;
            applyListChanges(group, instructions);
            itemsList.forEach((value, elem) => elem.update(value));
        } else if (dependsOnParent) {
            // Gate 1 weakened for `$parent`-dependent scopes: items are structurally
            // unchanged, but an ancestor may have changed. Re-run every item so leaves
            // recompute against the live parent chain (leaf DOM-write gate still applies).
            lastItemsList.forEach((value, elem) => elem.update(value));
        }
    };

    const result: DynamicChild<ViewState> = {
        dom: undefined as any,
        update,
        mount,
        unmount,
        _setGroup: (g: KindergartenGroup) => {
            group = g;
            // Pre-register existing item DOM nodes in the group (so offset counting works)
            for (const adopted of adoptedItems) {
                if (adopted.dom) {
                    group.children.add(adopted.dom);
                }
            }
        },
    };

    return result;
}

// ============================================================================
// childCompHydrate
// ============================================================================

/**
 * Hydration-aware child component instantiation.
 *
 * With scoped coordinates (DL#126), the child component creates a LOCAL
 * coordinate map from its inline template root element's subtree.
 * This ensures the child's adopt calls resolve against the correct DOM
 * branch, not the global map.
 *
 * @param compCreator - Component factory (from makeHeadlessInstanceComponent)
 * @param getProps - Extracts component props from parent ViewState
 * @param scopeRootCoordinate - Coordinate of the inline template root element (e.g., "S2/0")
 * @param ref - Optional ref for the component instance
 */
export function childCompHydrate<
    ParentVS,
    Props,
    ChildT,
    ChildElement extends BaseJayElement<ChildT>,
    ChildComp extends JayComponent<Props, ChildT, ChildElement>,
>(
    compCreator: JayComponentConstructor<Props>,
    getProps: (t: ParentVS) => Props,
    scopeRootCoordinate?: string,
    ref?: PrivateRef<ParentVS, ChildComp>,
    freeRefManager?: FreeRefDriver,
): BaseJayElement<ParentVS> {
    const context = currentConstructionContext();

    // Build a scoped context for the child's inline template
    const scopeRoot = scopeRootCoordinate
        ? context.resolveCoordinate(scopeRootCoordinate)
        : undefined;
    const childContext = scopeRoot ? context.forScope(scopeRoot) : context;

    return withContext(CONSTRUCTION_CONTEXT_MARKER, childContext, () => {
        const childComp = compCreator(getProps(context.currData as ParentVS));
        const updates: updateFunc<ParentVS>[] = [(t: ParentVS) => childComp.update(getProps(t))];
        const mounts: MountFunc[] = [childComp.mount];
        const unmounts: MountFunc[] = [childComp.unmount];
        if (ref) {
            updates.push(ref.update);
            ref.set(childComp as any);
            mounts.push(ref.mount);
            unmounts.push(ref.unmount);
        }
        // DL#198 Design D (D-4 hydrate parity) — mirror childComp: if the page handed a
        // FreeReferenceManager for this region, drive it at mount so the page reaches the region's
        // free refs as `refs.<regionRef>.<freeRef>`. Guarded idempotent, torn down at unmount.
        if (freeRefManager && ref) {
            let teardown: (() => void) | undefined;
            mounts.push(() => {
                if (teardown) return;
                teardown = freeRefManager.driveFreeRefsFrom(
                    (childComp as any).freeRefs,
                    ref.coordinate,
                );
            });
            unmounts.push(() => {
                teardown?.();
                teardown = undefined;
            });
        }
        return {
            dom: childComp.element.dom,
            update: normalizeUpdates(updates),
            mount: normalizeMount(mounts),
            unmount: normalizeMount(unmounts),
        };
    });
}

/**
 * Apply list changes to the DOM via KindergartenGroup.
 * (Same logic as in element.ts but exported for hydration use.)
 */
function applyListChanges<Item>(
    group: KindergartenGroup,
    instructions: Array<MatchResult<Item, BaseJayElement<Item>>>,
) {
    instructions.forEach((instruction) => {
        if (instruction.action === ITEM_ADDED) {
            group.ensureNode(instruction.elem.dom, instruction.pos);
            instruction.elem.mount();
        } else if (instruction.action === ITEM_REMOVED) {
            group.removeNodeAt(instruction.pos);
            instruction.elem.unmount();
        } else {
            group.moveNode(instruction.fromPos, instruction.pos);
        }
    });
}
