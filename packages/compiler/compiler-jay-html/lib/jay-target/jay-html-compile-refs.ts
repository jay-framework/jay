import {
    equalJayTypes,
    FreeRefDecl,
    GenerateTarget,
    Import,
    Imports,
    JayComponentType,
    JayHTMLType,
    JayType,
    JayTypeAlias,
    JayUnionType,
    mkRefsTree,
    mergeRefsTrees,
    Ref,
    RefsTree,
    RenderFragment,
    hasRefs,
    mkRef,
} from '@jay-framework/compiler-shared';
import { HTMLElement } from 'node-html-parser';
import { htmlElementTagNameMap } from './html-element-tag-name-map';
import { camelCase } from '../case-utils';
import { Indent } from './indent';
import { JayHeadlessImports } from './jay-html-source-file';
import { Variables } from '../expressions/expression-compiler';

const isComponentType = (type: JayType): boolean =>
    type instanceof JayComponentType ||
    type instanceof JayTypeAlias ||
    (type instanceof JayUnionType && type.ofTypes.every(isComponentType));
// DL#268 — the single comp-vs-element ref predicate (region refs are JayTypeAlias); the region free-ref
// collectors must use this too, not compiler-shared's narrower `isComponentType`.
export const isComponentRef = (ref: Ref) => isComponentType(ref.elementType);
const isCollectionRef = (ref: Ref) => ref.repeated;
const isComponentCollectionRef = (ref: Ref) => isCollectionRef(ref) && isComponentRef(ref);

/**
 * DL#193 Phase 3: mark every ref in a tree as repeated, producing the collection shape. Used to
 * derive the page-side "RepeatedRefs" type for a forwarded structural instance placed in a forEach
 * (mirrors the contract compiler's `refsToRepeated`).
 */
export function refsToRepeated(refsTreeNode: RefsTree): RefsTree {
    const { refs, children, imported } = refsTreeNode;
    return mkRefsTree(
        refs.map((ref) => ({ ...ref, repeated: true })),
        Object.fromEntries(
            Object.entries(children).map(([key, value]) => [key, refsToRepeated(value)]),
        ),
        true,
        imported?.refsTypeName,
        imported?.repeatedRefsTypeName,
    );
}

/**
 * DL#193 Phase 3 (Q2 = (a) implicit): forwarding a structural passthrough component's inner refs is
 * scoped to NAMED child-component refs. Auto (unnamed) refs and plain element refs stay private.
 */
export function hasNamedComponentRefs(tree: RefsTree): boolean {
    return (
        tree.refs.some((r) => !r.autoRef && isComponentRef(r)) ||
        Object.values(tree.children).some(hasNamedComponentRefs)
    );
}

/**
 * DL#193 Phase 3: prune a refs tree to only its component refs (dropping element refs), so the
 * synthetic forwarded-refs type exposes just the forwarded child-component refs. `renderRefsType`
 * additionally drops auto (unnamed) refs when generating the interface.
 */
export function filterToComponentRefs(tree: RefsTree): RefsTree {
    const refs = tree.refs.filter((r) => isComponentRef(r));
    const children: Record<string, RefsTree> = {};
    for (const [key, child] of Object.entries(tree.children)) {
        const filtered = filterToComponentRefs(child);
        if (hasRefs(filtered, false)) children[key] = filtered;
    }
    return mkRefsTree(
        refs,
        children,
        tree.repeated,
        tree.imported?.refsTypeName,
        tree.imported?.repeatedRefsTypeName,
    );
}

enum RefsNeeded {
    REF,
    REF_AND_REFS,
}
export function renderRefsType(
    refs: RefsTree,
    refsType: string,
    generateTarget: GenerateTarget = GenerateTarget.jay,
    /**
     * DL#193 Phase 3: when false, skip emitting the component-ref helper `export type` declarations
     * (`XRef<ParentVS>` / `XRefs<ParentVS>`) and emit only the `export interface`. Used when two
     * interfaces (single + repeated) share the same helpers — the helpers are emitted once by the
     * companion call and re-emitting them would be a duplicate-identifier error.
     */
    emitComponentRefHelpers: boolean = true,
    /**
     * DL#193 Phase 3: shared set of helper identifiers (`CounterRef`, `CounterRefs`) already emitted
     * elsewhere in the file. When provided, a helper whose identifier is already present is skipped
     * and newly-emitted identifiers are added. This deduplicates the shared helpers across BOTH a
     * single/repeated pair AND across multiple structural instances that embed the same inner
     * component (each would otherwise re-declare `CounterRef` → duplicate-identifier error).
     */
    emittedHelpers?: Set<string>,
) {
    let renderedRefs: string;
    let imports = Imports.none();

    const componentRefs = new Map<string, RefsNeeded>();

    if (hasRefs(refs, false)) {
        const generateTypeForPath = (refsTree: RefsTree, indent: Indent): string => {
            const renderedRefs = refsTree.refs
                .filter((_) => !_.autoRef)
                .map((ref) => {
                    let referenceType: string;
                    if (ref.elementType instanceof JayTypeAlias) {
                        // Contract type (headless instance) — use directly
                        referenceType = ref.elementType.name;
                    } else if (isComponentCollectionRef(ref)) {
                        if (ref.elementType instanceof JayUnionType) {
                            for (const t of ref.elementType.ofTypes) {
                                componentRefs.set(t.name, RefsNeeded.REF_AND_REFS);
                            }
                            referenceType = ref.elementType.ofTypes
                                .map((t) => `${t.name}Refs<${ref.viewStateType.name}>`)
                                .join(' | ');
                        } else {
                            referenceType = `${ref.elementType.name}Refs<${ref.viewStateType.name}>`;
                            componentRefs.set(ref.elementType.name, RefsNeeded.REF_AND_REFS);
                        }
                    } else if (isCollectionRef(ref)) {
                        referenceType = `HTMLElementCollectionProxy<${ref.viewStateType.name}, ${ref.elementType.name}>`;
                        imports = imports.plus(Import.HTMLElementCollectionProxy);
                    } else if (isComponentRef(ref)) {
                        if (ref.elementType instanceof JayUnionType) {
                            for (const t of ref.elementType.ofTypes) {
                                if (!componentRefs.has(t.name))
                                    componentRefs.set(t.name, RefsNeeded.REF);
                            }
                            referenceType = ref.elementType.ofTypes
                                .map((t) => `${t.name}Ref<${ref.viewStateType.name}>`)
                                .join(' | ');
                        } else {
                            referenceType = `${ref.elementType.name}Ref<${ref.viewStateType.name}>`;
                            if (!componentRefs.has(ref.elementType.name))
                                componentRefs.set(ref.elementType.name, RefsNeeded.REF);
                        }
                    } else {
                        referenceType = `HTMLElementProxy<${ref.viewStateType.name}, ${ref.elementType.name}>`;
                        imports = imports.plus(Import.HTMLElementProxy);
                    }
                    return `${indent.curr}${ref.ref}: ${referenceType}`;
                })
                .join(',\n');

            const childTypes = Object.entries(refsTree.children)
                .filter(([, childRefNode]) => {
                    return childRefNode.imported || hasRefs(childRefNode, false);
                })
                .map(([childName, childRefNode]) => {
                    if (childRefNode.imported) {
                        const importedTypeName = childRefNode.repeated
                            ? childRefNode.imported.repeatedRefsTypeName
                            : childRefNode.imported.refsTypeName;
                        return `${indent.curr}${childName}: ${importedTypeName}`;
                    } else if (hasRefs(childRefNode, false)) {
                        const childType = generateTypeForPath(
                            childRefNode,
                            indent.child(true, true),
                        );
                        return `${indent.curr}${childName}: ${childType}`;
                    }
                })
                .join(',\n');

            // Combine refs and child types
            const allTypes = [renderedRefs, childTypes].filter(Boolean).join(',\n');

            return `{
${allTypes}
${indent.lastLine}}`;
        };

        const mainType = generateTypeForPath(refs, new Indent('', true, true));

        const renderedComponentRefs = emitComponentRefHelpers
            ? [...componentRefs]
                  .map(([componentName, refsNeeded]) => {
                      const elementType =
                          generateTarget === GenerateTarget.jay
                              ? `ReturnType<typeof ${componentName}>`
                              : 'any';
                      const refId = `${componentName}Ref`;
                      const refsId = `${componentName}Refs`;
                      const parts: string[] = [];
                      if (!emittedHelpers?.has(refId)) {
                          parts.push(
                              `export type ${refId}<ParentVS> = MapEventEmitterViewState<ParentVS, ${elementType}>;`,
                          );
                          imports = imports.plus(Import.MapEventEmitterViewState);
                          emittedHelpers?.add(refId);
                      }
                      if (refsNeeded === RefsNeeded.REF_AND_REFS && !emittedHelpers?.has(refsId)) {
                          parts.push(`export type ${refsId}<ParentVS> =
    ComponentCollectionProxy<ParentVS, ${refId}<ParentVS>> &
    OnlyEventEmitters<${refId}<ParentVS>>
`);
                          imports = imports
                              .plus(Import.ComponentCollectionProxy)
                              .plus(Import.OnlyEventEmitters);
                          emittedHelpers?.add(refsId);
                      }
                      return parts.join('\n');
                  })
                  .filter(Boolean)
            : [];

        renderedRefs = `${renderedComponentRefs.join('\n')}
export interface ${refsType} ${mainType}`;
    } else renderedRefs = `export interface ${refsType} {}`;
    return { imports, renderedRefs };
}

export function elementNameToJayType(element: HTMLElement): JayType {
    return htmlElementTagNameMap[element.rawTagName]
        ? new JayHTMLType(htmlElementTagNameMap[element.rawTagName])
        : new JayHTMLType('HTMLElement');
}

export class RefNameGenerator {
    private nextId: number = 1;
    private constNameOwners: Map<string, { variables: Variables; identity: string }> = new Map();

    newAutoRefNameGenerator() {
        return 'aR' + this.nextId++;
    }

    /**
     * Allocate a unique local const name for a ref.
     *
     * A const name is reused (returned unchanged) only when the SAME ref is requested again in the
     * same render scope — "same ref" being identified by `identity`, not by `refName`. `refName` is
     * only the base used to build the const (e.g. `input` → `refInput`); `identity` is the ref's
     * stable key, which for an imported/headless ref is its full template path (e.g.
     * `form.firstName.input`). This distinguishes "one ref used by several elements" (reuse) from
     * "two distinct refs that happen to share a leaf tag name" (DL#226) — the latter get distinct
     * consts (`refInput`, `refInput2`, …) instead of colliding.
     *
     * `identity` defaults to `refName`, which preserves prior behavior for page-own refs where
     * `refName` is already the full, unique ref path.
     */
    newConstantName(refName: string, variables: Variables, identity: string = refName): string {
        let suffix = 2;
        let constName = camelCase(`ref ${refName}`);
        while (this.constNameOwners.has(constName)) {
            const owner = this.constNameOwners.get(constName)!;
            if (owner.variables === variables && owner.identity === identity) {
                return constName;
            }
            constName = camelCase(`ref ${refName}${suffix++}`);
        }
        this.constNameOwners.set(constName, { variables, identity });
        return constName;
    }

    /** Create a snapshot of the current state for use in parallel code generation paths. */
    clone(): RefNameGenerator {
        const copy = new RefNameGenerator();
        copy.nextId = this.nextId;
        copy.constNameOwners = new Map(this.constNameOwners);
        return copy;
    }
}

function markAutoOnImportedRefs(
    deDuplicated: RefsTree,
    headlessImports: JayHeadlessImports[],
): RefsTree {
    // Only page-level headless imports (with key) are in the page's ref namespace
    const importKeys = headlessImports.filter((_) => _.key).map((_) => _.key!);
    const mappedRefs = deDuplicated.refs.map((ref) => {
        // Only mark as autoRef if the ref is from a headless contract path
        // AND it's not already explicitly non-autoRef (explicitly used in template)
        const isRefOfImportedHeadlessContract = !!importKeys.find((key) =>
            ref.originalName.startsWith(`${key}.`),
        );
        // If already explicitly non-autoRef, don't override it
        if (isRefOfImportedHeadlessContract && ref.autoRef !== false)
            return mkRef(
                ref.ref,
                ref.originalName,
                ref.constName,
                ref.repeated,
                true,
                ref.viewStateType,
                ref.elementType,
            );
        else return ref;
    });
    const mappedChildren = Object.fromEntries(
        Object.entries(deDuplicated.children).map(([key, value]) => [
            key,
            markAutoOnImportedRefs(value, headlessImports),
        ]),
    );
    return mkRefsTree(
        mappedRefs,
        mappedChildren,
        deDuplicated.repeated,
        deDuplicated?.imported?.refsTypeName,
        deDuplicated?.imported?.repeatedRefsTypeName,
    );
}

/**
 * Mark all refs in a RefsTree as autoRef.
 * This is used for refs from headless imports that weren't explicitly used in the template.
 */
function markAllRefsAsAutoRef(refsTree: RefsTree): RefsTree {
    const mappedRefs = refsTree.refs.map((ref) =>
        mkRef(
            ref.ref,
            ref.originalName,
            ref.constName,
            ref.repeated,
            true, // autoRef = true
            ref.viewStateType,
            ref.elementType,
        ),
    );
    const mappedChildren = Object.fromEntries(
        Object.entries(refsTree.children).map(([key, value]) => [key, markAllRefsAsAutoRef(value)]),
    );
    return mkRefsTree(
        mappedRefs,
        mappedChildren,
        refsTree.repeated,
        refsTree?.imported?.refsTypeName,
        refsTree?.imported?.repeatedRefsTypeName,
    );
}

/**
 * Collect all template refs into a map keyed by their originalName.
 * The originalName is the full ref path from the template (e.g., "filters.filter2.categories.isSelected").
 * This is used to find refs that were actually used in the template.
 */
function collectTemplateRefsByOriginalName(tree: RefsTree): Map<string, Ref> {
    const result = new Map<string, Ref>();

    // Add refs at this level
    for (const ref of tree.refs) {
        if (!ref.autoRef) {
            // Only collect non-autoRef refs (actually used in template)
            // Key by originalName which is the full path from the ref attribute
            result.set(ref.originalName, ref);
        }
    }

    // Recurse into children
    for (const childTree of Object.values(tree.children)) {
        const childRefs = collectTemplateRefsByOriginalName(childTree);
        for (const [key, ref] of childRefs) {
            result.set(key, ref);
        }
    }

    return result;
}

/**
 * Update refs in an import tree with constNames from matching template refs.
 * This preserves the import's structure but uses template's constNames for used refs.
 * Matches refs by their full path (e.g., "filters.filter2.categories.isSelected").
 */
function updateImportRefsWithTemplateConstNames(
    importTree: RefsTree,
    templateRefsByOriginalName: Map<string, Ref>,
    path: string[] = [],
): RefsTree {
    // Update refs at this level
    const updatedRefs = importTree.refs.map((ref) => {
        // Construct the full path for this ref (e.g., "filters.filter2.categories.isSelected")
        const fullPath = [...path, ref.ref].join('.');

        // Look up by the full path - this matches the template's ref originalName
        const templateRef = templateRefsByOriginalName.get(fullPath);

        if (templateRef) {
            // Found a matching template ref - use its constName and mark as non-autoRef
            return mkRef(
                ref.ref,
                ref.originalName,
                templateRef.constName,
                ref.repeated,
                false, // Not autoRef since it's used in template
                ref.viewStateType,
                ref.elementType,
            );
        }
        return ref; // Keep as-is (autoRef)
    });

    // Recurse into children
    const updatedChildren = Object.fromEntries(
        Object.entries(importTree.children).map(([childKey, childTree]) => [
            childKey,
            updateImportRefsWithTemplateConstNames(childTree, templateRefsByOriginalName, [
                ...path,
                childKey,
            ]),
        ]),
    );

    return mkRefsTree(
        updatedRefs,
        updatedChildren,
        importTree.repeated,
        importTree?.imported?.refsTypeName,
        importTree?.imported?.repeatedRefsTypeName,
    );
}

/**
 * Graft template-only auto-refs into the import tree. Adds auto-ref entries
 * (e.g., from headless instances nested inside forEach) that exist in the
 * template tree but not in the import tree, and recurses into shared children
 * so deeply nested template-only refs are preserved.
 */
function graftTemplateOnlyRefs(
    importTree: RefsTree,
    templateTree: RefsTree,
    allImportRefNames?: Set<string>,
): RefsTree {
    const knownNames = allImportRefNames ?? collectAllRefNames(importTree);
    const importRefNames = new Set(importTree.refs.map((r) => r.ref));
    const extraRefs = templateTree.refs.filter(
        (r) => !importRefNames.has(r.ref) && !knownNames.has(r.ref),
    );

    let childrenChanged = false;
    const children = { ...importTree.children };
    for (const [key, templateChild] of Object.entries(templateTree.children)) {
        if (!(key in children)) {
            if (hasRefsNotIn(templateChild, knownNames)) {
                children[key] = templateChild;
                childrenChanged = true;
            }
        } else {
            const grafted = graftTemplateOnlyRefs(children[key], templateChild, knownNames);
            if (grafted !== children[key]) {
                children[key] = grafted;
                childrenChanged = true;
            }
        }
    }

    if (extraRefs.length === 0 && !childrenChanged) return importTree;
    return mkRefsTree(
        [...importTree.refs, ...extraRefs],
        children,
        importTree.repeated,
        importTree?.imported?.refsTypeName,
        importTree?.imported?.repeatedRefsTypeName,
    );
}

function hasRefsNotIn(tree: RefsTree, knownNames: Set<string>): boolean {
    if (tree.refs.some((r) => !knownNames.has(r.ref))) return true;
    return Object.values(tree.children).some((c) => hasRefsNotIn(c, knownNames));
}

function collectAllRefNames(tree: RefsTree): Set<string> {
    const names = new Set<string>();
    for (const ref of tree.refs) names.add(ref.ref);
    for (const child of Object.values(tree.children)) {
        for (const name of collectAllRefNames(child)) names.add(name);
    }
    return names;
}

export function optimizeRefs(
    { rendered, imports, validations, refs, recursiveRegions }: RenderFragment,
    headlessImports: JayHeadlessImports[] = [],
): RenderFragment {
    const deDuplicateRefsTree = (refs: RefsTree): RefsTree => {
        // Deduplicate refs with the same name at the same tree level.
        // Same name + different `repeated` → keep both (forEach ref + single ref are separate slots).
        // Same name + same `repeated` → merge (keep first, union element types).
        const mergedRefs: Ref[] = [];
        const seen = new Map<string, Ref>();
        for (const ref of refs.refs) {
            const key = `${ref.ref}:${ref.repeated}`;
            const existing = seen.get(key);
            if (existing) {
                if (
                    existing.viewStateType &&
                    ref.viewStateType &&
                    !equalJayTypes(existing.viewStateType, ref.viewStateType)
                )
                    validations.push(
                        `invalid usage of refs: the ref [${ref.ref}] is used with two different view types [${existing.viewStateType.name}, ${ref.viewStateType.name}]`,
                    );
                else if (existing.elementType && ref.elementType) {
                    // Same name + same repeated — merge element types into a union
                    if (!equalJayTypes(existing.elementType, ref.elementType)) {
                        if (existing.elementType instanceof JayUnionType) {
                            if (!existing.elementType.hasType(ref.elementType))
                                existing.elementType = new JayUnionType([
                                    ...existing.elementType.ofTypes,
                                    ref.elementType,
                                ]);
                        } else
                            existing.elementType = new JayUnionType([
                                existing.elementType,
                                ref.elementType,
                            ]);
                    }
                }
            } else {
                seen.set(key, ref);
                mergedRefs.push(ref);
            }
        }
        const optimizedChildren = Object.fromEntries(
            Object.entries(refs.children).map(([key, child]) => [key, deDuplicateRefsTree(child)]),
        );

        return mkRefsTree(
            mergedRefs,
            optimizedChildren,
            refs.repeated,
            refs?.imported?.refsTypeName,
            refs?.imported?.repeatedRefsTypeName,
        );
    };

    const deDuplicated = deDuplicateRefsTree(refs);
    const markedAutoOnImported = markAutoOnImportedRefs(deDuplicated, headlessImports);

    // Collect all template refs by their originalName (full path from ref attribute)
    // These are refs that were actually used in the template (non-autoRef)
    const templateRefsByOriginalName = collectTemplateRefsByOriginalName(markedAutoOnImported);

    // For each headless import, use its refs structure but update constNames
    // from matching template refs
    // Only page-level headless imports (with key) are merged into the page's ref tree
    const pageLevelHeadless = headlessImports.filter((_) => _.key);
    const importedRefsUpdated = Object.fromEntries(
        pageLevelHeadless.map((_) => {
            // First mark all import refs as autoRef
            const markedAuto = markAllRefsAsAutoRef(_.refs);
            // Then update constNames for refs that were used in template
            // Start path with the import key (e.g., "filters") to match the template ref paths
            const updated = updateImportRefsWithTemplateConstNames(
                markedAuto,
                templateRefsByOriginalName,
                [_.key!],
            );
            return [_.key!, updated];
        }),
    );

    // Merge: use import's structure (canonical), which now has correct constNames.
    // For import keys, graft template-only children (e.g., auto-refs from headless
    // instances nested inside forEach) into the import tree so they aren't lost.
    const mergedChildren: Record<string, RefsTree> = {};

    const importKeys = new Set(pageLevelHeadless.map((_) => _.key!));
    for (const [key, child] of Object.entries(markedAutoOnImported.children)) {
        if (!importKeys.has(key)) {
            mergedChildren[key] = child;
        }
    }

    for (const [key, child] of Object.entries(importedRefsUpdated)) {
        const templateChild = markedAutoOnImported.children[key];
        mergedChildren[key] = templateChild ? graftTemplateOnlyRefs(child, templateChild) : child;
    }

    const combined = mkRefsTree(
        markedAutoOnImported.refs,
        mergedChildren,
        markedAutoOnImported.repeated,
    );
    return new RenderFragment(rendered, imports, validations, combined, recursiveRegions);
}

export enum ReferenceManagerTarget {
    element,
    elementBridge,
    sandboxRoot,
}

const REFERENCE_MANAGER_TYPES: Record<
    ReferenceManagerTarget,
    { referenceManagerInit: string; imports: Imports }
> = {
    [ReferenceManagerTarget.element]: {
        referenceManagerInit: 'ReferencesManager.for',
        imports: Imports.for(Import.ReferencesManager),
    },
    [ReferenceManagerTarget.elementBridge]: {
        referenceManagerInit: 'SecureReferencesManager.forElement',
        imports: Imports.for(Import.SecureReferencesManager),
    },
    [ReferenceManagerTarget.sandboxRoot]: {
        referenceManagerInit: 'SecureReferencesManager.forSandboxRoot',
        imports: Imports.for(Import.SecureReferencesManager),
    },
};

export function renderReferenceManager(
    refs: RefsTree,
    target: ReferenceManagerTarget,
): { renderedRefsManager: string; refsManagerImport: Imports } {
    const { referenceManagerInit, imports } = REFERENCE_MANAGER_TYPES[target];
    const options = target === ReferenceManagerTarget.element ? 'options, ' : '';
    // DL#198 Design D — set when a region ref carries free refs; adds the `ComponentRefsImpl` /
    // `ComponentCollectionRefImpl` imports for the `setFreeRefManager` casts emitted below.
    let usesComponentRefsImpl = false;
    let usesComponentCollectionRefsImpl = false;

    // Track used ref manager names to avoid duplicates
    const usedRefManagerNames = new Set<string>();

    // Track used ref const names to avoid duplicates across different branches
    const usedRefConstNames = new Set<string>();

    // IMPORTANT: First, collect all constNames from non-autoRef refs.
    // These refs are actually used in the render code, so their constNames
    // MUST be preserved exactly as-is to match the render code.
    const collectReservedConstNames = (refsTree: RefsTree): void => {
        for (const ref of refsTree.refs) {
            if (!ref.autoRef) {
                // This ref is used in render code - reserve its constName
                usedRefConstNames.add(ref.constName);
            }
        }
        for (const child of Object.values(refsTree.children)) {
            collectReservedConstNames(child);
        }
    };
    collectReservedConstNames(refs);

    const getUniqueRefManagerName = (baseName: string): string => {
        const baseCamelCase = camelCase(`${baseName}RefManager`);

        if (!usedRefManagerNames.has(baseCamelCase)) {
            usedRefManagerNames.add(baseCamelCase);
            return baseCamelCase;
        }

        // If name is already used, append a suffix
        let suffix = 2;
        let uniqueName = `${baseCamelCase}${suffix}`;
        while (usedRefManagerNames.has(uniqueName)) {
            suffix++;
            uniqueName = `${baseCamelCase}${suffix}`;
        }
        usedRefManagerNames.add(uniqueName);
        return uniqueName;
    };

    const getUniqueRefConstName = (ref: Ref): string => {
        const constName = ref.constName;

        // Non-autoRef refs are used in render code - must keep their original constName
        if (!ref.autoRef) {
            return constName;
        }

        // AutoRef refs (from unused imports) can be renamed to avoid conflicts
        if (!usedRefConstNames.has(constName)) {
            usedRefConstNames.add(constName);
            return constName;
        }

        // If name is already used, append a suffix
        let suffix = 2;
        let uniqueName = `${constName}${suffix}`;
        while (usedRefConstNames.has(uniqueName)) {
            suffix++;
            uniqueName = `${constName}${suffix}`;
        }
        usedRefConstNames.add(uniqueName);
        return uniqueName;
    };

    const renderRefManagerNode = (name: string, refsTree: RefsTree) => {
        const elemRefs = refsTree.refs.filter((_) => !isComponentRef(_) && !isCollectionRef(_));
        const elemCollectionRefs = refsTree.refs.filter(
            (_) => !isComponentRef(_) && isCollectionRef(_),
        );
        const compRefs = refsTree.refs.filter((_) => isComponentRef(_) && !isCollectionRef(_));
        const compCollectionRefs = refsTree.refs.filter(
            (_) => isComponentRef(_) && isCollectionRef(_),
        );

        const elemRefsDeclarations = elemRefs.map((ref) => `'${ref.ref}'`).join(', ');
        const elemCollectionRefsDeclarations = elemCollectionRefs
            .map((ref) => `'${ref.ref}'`)
            .join(', ');
        // DL#198 Design D — the page ref tree stays clean: a region ref is a bare string even when it
        // carries free refs. The free refs are wired via a separate per-region FreeReferenceManager
        // (emitted below) rather than baked into the component ref declaration.
        const compRefsDeclarations = compRefs.map((ref) => `'${ref.ref}'`).join(', ');
        const compCollectionRefsDeclarations = compCollectionRefs
            .map((ref) => `'${ref.ref}'`)
            .join(', ');
        // Use unique const names to avoid duplicate variable declarations across branches.
        // Resolve in declaration order (getUniqueRefConstName mutates the used-names set), keeping the
        // compRef names so the free-ref managers below can reference them by their resolved const name.
        const elemRefVars = elemRefs.map((ref) => getUniqueRefConstName(ref));
        const elemCollectionRefVars = elemCollectionRefs.map((ref) => getUniqueRefConstName(ref));
        const compRefVars = compRefs.map((ref) => getUniqueRefConstName(ref));
        const compCollectionRefVars = compCollectionRefs.map((ref) => getUniqueRefConstName(ref));
        const refVariables = [
            ...elemRefVars,
            ...elemCollectionRefVars,
            ...compRefVars,
            ...compCollectionRefVars,
        ].join(', ');

        const childRenderedRefManagers: string[] = [];
        const childRefManagerMembers: string[] = [];
        Object.entries(refsTree.children).forEach(([childName, childRefNode]) => {
            const name = getUniqueRefManagerName(childName);
            const rendered = renderRefManagerNode(name, childRefNode);
            childRefManagerMembers.push(`    ${childName}: ${name}`);
            childRenderedRefManagers.push(rendered);
        });

        const childRefManager =
            childRefManagerMembers.length > 0
                ? `, {
  ${childRefManagerMembers.join(',\n')}
}`
                : '';

        const renderedRefManager = `    const [${name}, [${refVariables}]] =
        ${referenceManagerInit}(${options}[${elemRefsDeclarations}], [${elemCollectionRefsDeclarations}], [${compRefsDeclarations}], [${compCollectionRefsDeclarations}]${childRefManager});`;

        // DL#198 Design D — for each region ref that carries free refs, emit a page-scoped
        // FreeReferenceManager (page eventWrapper) declaring the free-ref names, and register it as the
        // region ref's overlay. childComp hands it the region at mount to drive: it mints a page-context
        // RefImpl over each free-ref DOM node so the page reaches `refs.<region>.<freeRef>`.
        //
        // Multiplicity of the free ref on the page side:
        // - a single region (compRef): the free ref is an `element` (1st .for arg), cast ComponentRefsImpl.
        // - a collection of regions (compCollectionRef, Case 1): the free ref is one-per-region, so it is an
        //   `elementCollection` (2nd .for arg), cast ComponentCollectionRefImpl.
        // - a free ref repeated inside the region's own forEach (Case 2) is an `elementCollection` even for a
        //   single region — driven by the per-free-ref `repeated` flag.
        const emitFreeRefManager = (
            ref: Ref,
            constName: string,
            regionIsCollection: boolean,
        ): string => {
            const freeMgrName = `${constName}FreeRefManager`;
            // A free ref is exposed on the page as an elementCollection when there is more than one instance
            // of it: either the region itself is a collection (Case 1) or the free ref lives inside the
            // region's own forEach (Case 2, `repeated`). Otherwise it is a plain element.
            const asCollection = (free: FreeRefDecl) => regionIsCollection || free.repeated;
            const elementNames = ref.freeRefs
                .filter((free) => !asCollection(free))
                .map((free) => `'${free.name}'`)
                .join(', ');
            const collectionNames = ref.freeRefs
                .filter((free) => asCollection(free))
                .map((free) => `'${free.name}'`)
                .join(', ');
            const forCall = `${referenceManagerInit}(${options}[${elementNames}], [${collectionNames}], [], [])`;
            if (regionIsCollection) {
                usesComponentCollectionRefsImpl = true;
                return `    const [${freeMgrName}] = ${forCall};
    (${name}.get('${ref.ref}') as ComponentCollectionRefImpl<any, any>).setFreeRefManager(${freeMgrName});`;
            } else {
                usesComponentRefsImpl = true;
                return `    const [${freeMgrName}] = ${forCall};
    (${name}.get('${ref.ref}') as ComponentRefsImpl<any, any>).setFreeRefManager(${freeMgrName});`;
            }
        };
        const freeRefManagerLines =
            target === ReferenceManagerTarget.element
                ? [
                      ...compRefs
                          .map((ref, i) => ({ ref, constName: compRefVars[i] }))
                          .filter(({ ref }) => ref.freeRefs && ref.freeRefs.length > 0)
                          .map(({ ref, constName }) => emitFreeRefManager(ref, constName, false)),
                      ...compCollectionRefs
                          .map((ref, i) => ({ ref, constName: compCollectionRefVars[i] }))
                          .filter(({ ref }) => ref.freeRefs && ref.freeRefs.length > 0)
                          .map(({ ref, constName }) => emitFreeRefManager(ref, constName, true)),
                  ]
                : [];

        return [...childRenderedRefManagers, renderedRefManager, ...freeRefManagerLines].join('\n');
    };

    if (hasRefs(refs, true)) {
        const renderedRefsManager = renderRefManagerNode('refManager', refs);
        let refsManagerImport = imports;
        if (usesComponentRefsImpl)
            refsManagerImport = refsManagerImport.plus(Imports.for(Import.ComponentRefsImpl));
        if (usesComponentCollectionRefsImpl)
            refsManagerImport = refsManagerImport.plus(
                Imports.for(Import.ComponentCollectionRefImpl),
            );
        return { renderedRefsManager, refsManagerImport };
    } else {
        const renderedRefsManager = `const [refManager, []] = ${referenceManagerInit}(${options}[], [], [], []);`;
        return { renderedRefsManager, refsManagerImport: imports };
    }
}
