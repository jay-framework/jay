/**
 * Hydrate compilation target.
 * Extracted from jay-html-compiler.ts (Design Log #118).
 */
import {
    FreeRefDecl,
    freeRefsAugmentedRefType,
    hoistFreeRefs,
    Import,
    Imports,
    JayImportLink,
    JayType,
    JayTypeAlias,
    JayUnknown,
    mergeRefsTrees,
    mkRef,
    mkRefsTree,
    nestRefs,
    Ref,
    RefsTree,
    RenderFragment,
    RuntimeMode,
} from '@jay-framework/compiler-shared';
import { HTMLElement, NodeType } from 'node-html-parser';
import Node from 'node-html-parser/dist/nodes/node';
import {
    parentParamList,
    parseCondition,
    parseServerCondition,
    parseTextExpression,
    Variables,
} from '../expressions/expression-compiler';
import { camelCase } from '../case-utils';
import { pascalCase } from 'change-case';
import { Contract } from '../contract';
import { JayHeadlessImports } from './jay-html-source-file';
import {
    AsyncDirectiveTypes,
    checkAsync,
    ensureSingleChildElement,
    getComponentName,
    isConditional,
    isForEach,
} from './jay-html-helpers';
import { Indent } from './indent';
import {
    isComponentRef,
    optimizeRefs,
    ReferenceManagerTarget,
    RefNameGenerator,
    renderReferenceManager,
} from './jay-html-compile-refs';
import { processImportedComponents } from './jay-html-compile-imports';
import { assignCoordinates, regionPageRef } from './assign-coordinates';
import {
    buildContractRefMap,
    COORD_ATTR,
    extractHeadlessCoordinate,
    filterContentNodes,
    isPreformatted,
    parseTextBinding,
    textCoordinate,
    isValidationError,
    mergeContractStubRefs,
    resolveHeadlessImport,
    escapeForGrammar,
    validateForEachAccessor,
    findHtmlContentBindings,
} from './jay-html-compiler-shared';
import {
    buildInteractivePaths,
    buildPageInteractivePaths,
    conditionIsInteractive,
    simplifyConditionForHydrate,
    textHasInteractiveBindings,
} from './jay-html-compiler-phase';
import {
    type HeadlessInstanceDefinition,
    type RenderContext,
    processImportedHeadless,
    renderAttributes,
    regionParentDepthValidations,
    renderChildCompProps,
    renderChildCompRef,
    renderDynamicAttributes,
    renderElementRef,
    renderNode,
    tryRenderHtmlContentChild,
} from './jay-html-compiler';

interface HydrateContext {
    variables: Variables;
    indent: Indent;
    dynamicRef: boolean;
    refNameGenerator: RefNameGenerator;
    importedRefNameToRef: Map<string, Ref>;
    importedSymbols: Set<string>;
    headlessContractNames: Set<string>;
    /** Full headless imports (for headless instance compilation) */
    headlessImports: JayHeadlessImports[];
    /** Accumulated headless instance definitions (emitted at module level) */
    headlessInstanceDefs: HeadlessInstanceDefinition[];
    /** Counter for unique headless instance names */
    headlessInstanceCounter: { count: number };
    /** Whether we're inside a forEach (affects coordinate key format) */
    insideFastForEach: boolean;
    /** Property paths whose phase is 'fast+interactive' — only these need client adoption */
    interactivePaths: Set<string>;
    /**
     * DL#243: set only for a non-interactive conditional that is a direct child of an
     * adoptDynamicElement parent. Its false-at-SSR coordinate comment then needs a STATIC entry.
     */
    positionalChild?: boolean;
}

/**
 * Recursive tree walker for the hydrate compilation target.
 * Emits adoptText/adoptElement calls for dynamic nodes, skips static ones.
 */
/** Merge multiple hydrate fragments, filtering out empty ones to avoid stray commas. */
function mergeHydrateFragments(fragments: RenderFragment[], combinator: string): RenderFragment {
    return fragments
        .filter((f) => f.rendered.trim().length > 0)
        .reduce(
            (prev, curr) => RenderFragment.merge(prev, curr, combinator),
            RenderFragment.empty(),
        );
}

function renderHydrateNode(node: Node, context: HydrateContext): RenderFragment {
    if (node.nodeType === NodeType.ELEMENT_NODE) {
        if ((node as HTMLElement).tagName === 'STYLE') return RenderFragment.empty();
        return renderHydrateElement(node as HTMLElement, context);
    }
    // Text nodes are handled by their parent element
    return RenderFragment.empty();
}

function buildRenderContext(context: HydrateContext): RenderContext {
    return {
        variables: context.variables,
        importedSymbols: context.importedSymbols,
        indent: context.indent,
        dynamicRef: context.dynamicRef,
        importedSandboxedSymbols: new Set(),
        refNameGenerator: context.refNameGenerator,
        importerMode: RuntimeMode.MainTrusted,
        namespaces: [],
        importedRefNameToRef: context.importedRefNameToRef,
        recursiveRegions: [],
        isInsideGuard: false,
        insideFastForEach: context.insideFastForEach,
        usedComponentImports: new Set(),
        headlessContractNames: context.headlessContractNames,
        headlessImports: context.headlessImports,
        headlessInstanceDefs: context.headlessInstanceDefs,
        headlessInstanceCounter: context.headlessInstanceCounter,
        // Element target still uses its own coordinate logic (DL#103: out of scope)
        coordinateCounters: new Map(),
    };
}

function renderHydrateElement(element: HTMLElement, context: HydrateContext): RenderFragment {
    const renderContext = buildRenderContext(context);

    // --- Headless component instance (<jay:contract-name>) ---
    // Must be checked BEFORE conditional, since a headless instance may have if= attribute.
    const componentMatch = getComponentName(
        element.rawTagName,
        context.importedSymbols,
        context.headlessContractNames,
    );
    if (componentMatch !== null && componentMatch.kind === 'headless-instance') {
        // Keyed headless components merge into the page — they cannot be used as inline <jay:> elements.
        // Detect: contract is in headlessContractNames (all) but not in context.headlessImports (instance-only).
        const contractNameLower = componentMatch.name.toLowerCase();
        const isInstanceImport = context.headlessImports.some(
            (h) => h.contractName === contractNameLower,
        );
        if (!isInstanceImport) {
            return new RenderFragment('', Imports.none(), [
                `<jay:${componentMatch.name}> cannot be used as an inline element because it was imported with a key. ` +
                    `Keyed headless components merge their ViewState into the page — ` +
                    `remove the key to use it as an inline instance.`,
            ]);
        }
        return renderHydrateHeadlessInstance(element, context, renderContext, componentMatch.name);
    }

    // --- Conditional (if=) ---
    // Skip hydrateConditional for non-interactive conditions (slow/fast-only).
    // These are resolved at SSR and static on the client — treat as regular element.
    if (
        isConditional(element) &&
        conditionIsInteractive(element.getAttribute('if'), context.interactivePaths)
    ) {
        const condition = simplifyConditionForHydrate(
            element.getAttribute('if'),
            context.interactivePaths,
        );
        const renderedCondition = parseCondition(condition, context.variables);
        // Read coordinate from jay-coordinate-base (DL#103)
        const coordinate = element.getAttribute(COORD_ATTR) || '0';
        // Render the element content as the adopt callback.
        // forceAdopt=true ensures the element is always adopted even if its
        // content is purely static (e.g., <div if="cond">static text</div>).
        // Without this, renderHydrateElementContent would skip adoption and
        // the callback would return undefined, crashing hydrateConditional.
        const childContent = renderHydrateElementContent(
            element,
            context,
            renderContext,
            coordinate,
            true,
        );
        const adoptBody = childContent.rendered.trim()
            ? `() => ${childContent.rendered.trim()}`
            : '() => {}';

        // Generate creation callback for false-at-SSR fallback (Level 3).
        // Uses the standard element target (e(), dt(), da()) — same pattern
        // as hydrateForEach's createItem callback.
        const createRenderContext: RenderContext = {
            ...renderContext,
            indent: new Indent('    ').child().noFirstLineBreak(),
            isInsideGuard: true,
        };
        const createChildNodes = filterContentNodes(element.childNodes);
        // DL#261: an html-content sole child renders through dh(), as in the element target.
        const createHtmlContentChild = tryRenderHtmlContentChild(
            createChildNodes,
            createRenderContext.variables,
            createRenderContext.indent.child(),
        );
        let createChildren = createHtmlContentChild
            ? createHtmlContentChild
            : createChildNodes.length === 0
              ? RenderFragment.empty()
              : createChildNodes
                    .map((_) =>
                        renderNode(_, {
                            ...createRenderContext,
                            indent: createRenderContext.indent.child(),
                        }),
                    )
                    .reduce(
                        (prev, current) => RenderFragment.merge(prev, current, ',\n'),
                        RenderFragment.empty(),
                    );
        const createAttributes = renderAttributes(element, createRenderContext);
        // Use de() (dynamicElement) when children include conditionals/forEach,
        // matching the standard element target's e() vs de() decision.
        const needDynamicElement = createChildNodes.some(
            (_) =>
                _.nodeType === NodeType.ELEMENT_NODE &&
                (isConditional(_ as HTMLElement) ||
                    isForEach(_ as HTMLElement) ||
                    checkAsync(_ as HTMLElement).isAsync),
        );
        const createElementFunc = needDynamicElement ? 'de' : 'e';
        const createElementImport = needDynamicElement ? Import.dynamicElement : Import.element;
        // Include ref in the create callback so newly created elements get the ref wired
        const createRef = renderElementRef(element, createRenderContext);
        const createRefSuffix = createRef.rendered ? `, ${createRef.rendered}` : '';
        const createBody = `() => ${createElementFunc}('${element.rawTagName}', ${createAttributes.rendered}, [${createChildren.rendered}]${createRefSuffix})`;

        return new RenderFragment(
            `${context.indent.firstLine}hydrateConditional(${renderedCondition.rendered}, ${adoptBody},\n${context.indent.firstLine}    ${createBody}, '${coordinate}')`,
            Imports.for(Import.hydrateConditional)
                .plus(createElementImport)
                .plus(renderedCondition.imports)
                .plus(childContent.imports)
                .plus(createChildren.imports)
                .plus(createAttributes.imports)
                .plus(createRef.imports),
            [
                ...renderedCondition.validations,
                ...childContent.validations,
                ...createChildren.validations,
            ],
            childContent.refs,
        );
    }

    if (isConditional(element) && isForEach(element)) {
        return new RenderFragment('', Imports.none(), [
            `"if" and "forEach" cannot be on the same element. Wrap the forEach in a separate element: <div if="..."><div forEach="...">...</div></div>`,
        ]);
    }

    // --- Non-interactive conditional (DL#144) ---
    // With per-route hydrate scripts, non-interactive conditions (slow/fast) are present
    // in the original jay-html. Guard the adoption with a ViewState check — the element
    // may not be in the DOM if the condition was false at SSR time.
    if (isConditional(element) && context.interactivePaths.size > 0) {
        const condition = element.getAttribute('if');
        // The guard must evaluate against the ViewState that is actually in scope where the
        // adoption runs. At the top level that is the hydrate render function parameter
        // (`viewState`), not `vs` (the accessor variable used in condition callbacks).
        // Inside a forEach item, however, the adoption runs inside the item adopt callback,
        // whose parameter is the item variable (e.g. `vs1`). Using `viewState` there would
        // read the page ViewState instead of the item ViewState, so an item-level condition
        // (e.g. per-product `quickAddType`) would be mis-evaluated and adoptElement would
        // target a coordinate that isn't in the DOM.
        const guardVariables = context.insideFastForEach
            ? context.variables
            : new Variables(context.variables.currentType, undefined, 0, 'viewState');
        const renderedCondition = parseServerCondition(condition, guardVariables);
        const coordinate = element.getAttribute(COORD_ATTR) || '0';
        const childContent = renderHydrateElementContent(
            element,
            { ...context, positionalChild: false },
            renderContext,
            coordinate,
            true,
        );
        const adoption = childContent.rendered.trim();
        if (adoption) {
            // DL#243: under adoptDynamicElement the position always has one entry — when false at SSR,
            // a STATIC that owns the coordinate comment. Elsewhere (adoptElement), no entry.
            const rendered = context.positionalChild
                ? `${context.indent.firstLine}${renderedCondition.rendered} ? ${adoption} : STATIC`
                : `${context.indent.firstLine}...(${renderedCondition.rendered} ? [${adoption}] : [])`;
            return new RenderFragment(
                rendered,
                childContent.imports
                    .plus(Import.adoptElement)
                    .plus(context.positionalChild ? Import.STATIC : Imports.none()),
                [...renderedCondition.validations, ...childContent.validations],
                childContent.refs,
            );
        }
    }

    // --- forEach ---
    if (isForEach(element)) {
        const { variables, indent } = context;
        const forEach = element.getAttribute('forEach');
        const trackBy = element.getAttribute('trackBy');

        const validated = validateForEachAccessor(forEach, variables);
        if (isValidationError(validated)) return validated;
        const { accessor: forEachAccessor, childVariables: forEachVariables } = validated;

        // DL#241: a `$parent` accessor's rootVar is the ancestor's var; the getter's own param is
        // this scope's var (the climb is supplied by the trailing `_pN` params).
        const paramName = variables.currentVar;
        const paramType = variables.currentType.name;
        const forEachFragment = forEachAccessor
            .render()
            .map(
                (_) =>
                    `(${paramName}: ${paramType}${parentParamList(variables, forEachAccessor.parentLevel)}) => ${_}`,
            );

        // The adopt callback receives the item ViewState so that per-item guards for
        // non-interactive (slow/fast) conditionals evaluate against the item — not the
        // page ViewState. hydrateForEach passes the item into adoptItem.
        const adoptItemParam = `${forEachVariables.currentVar}: ${forEachVariables.currentType.name}`;

        // Snapshot ref name generator state BEFORE the adopt callback runs.
        // The create callback needs the same starting state so it generates
        // the same ref names as the adopt callback for this forEach.
        const preAdoptRefNameGenerator = context.refNameGenerator.clone();

        // Adopt callback: render item children and return as an array.
        // hydrateForEach combines them into a single BaseJayElement internally.
        const itemChildNodes = filterContentNodes(element.childNodes);
        const itemContext: HydrateContext = {
            ...context,
            variables: forEachVariables,
            indent: indent.child().child(),
            dynamicRef: true, // Refs inside forEach are collection refs
            insideFastForEach: true,
        };
        // Check if forEach item element itself needs adoption (dynamic attrs or ref)
        const itemRenderCtx = buildRenderContext(itemContext);
        const itemAttrs = renderDynamicAttributes(element, itemRenderCtx);
        const itemHasDynamicAttrs =
            itemAttrs.imports.has(Import.dynamicAttribute) ||
            itemAttrs.imports.has(Import.dynamicProperty) ||
            itemAttrs.imports.has(Import.booleanAttribute);
        const itemRefFragment = renderElementRef(element, itemRenderCtx);
        const needsItemAdoption = itemHasDynamicAttrs || !!itemRefFragment.rendered.trim();

        // Check if forEach item children contain interactive conditionals or forEach (DL#121).
        // When true, wrap in adoptDynamicElement to create a Kindergarten with groups for
        // dynamic children, enabling condition toggling after hydration.
        const itemHasInteractiveChildren = itemChildNodes.some(
            (child) =>
                child.nodeType === NodeType.ELEMENT_NODE &&
                ((isConditional(child as HTMLElement) &&
                    conditionIsInteractive(
                        (child as HTMLElement).getAttribute('if'),
                        context.interactivePaths,
                    )) ||
                    isForEach(child as HTMLElement)),
        );

        let adoptBody: string;
        let itemContent: RenderFragment;

        if (itemHasInteractiveChildren) {
            // Build children with STATIC/dynamic classification — same pattern as
            // adoptDynamicElement for regular elements.
            const childParts: string[] = [];
            let childImports = Imports.none();
            const childValidations: string[] = [];
            const childRefs: RefsTree[] = [];

            for (const child of itemChildNodes) {
                if (child.nodeType === NodeType.TEXT_NODE) {
                    // DL#242: every text child takes a position (STATIC or positional adoptText).
                    const frag = renderDynamicElementTextChild(child, itemContext);
                    childParts.push(frag.rendered);
                    childImports = childImports.plus(frag.imports);
                    childValidations.push(...frag.validations);
                    continue;
                }
                if (child.nodeType !== NodeType.ELEMENT_NODE) continue;
                const htmlChild = child as HTMLElement;
                const asyncPosition = renderAsyncGroupPosition(htmlChild, itemContext.indent);
                if (asyncPosition) {
                    if (asyncPosition.rendered) {
                        childParts.push(asyncPosition.rendered);
                        childImports = childImports.plus(asyncPosition.imports);
                    }
                    continue;
                }
                if (
                    (isConditional(htmlChild) &&
                        conditionIsInteractive(
                            htmlChild.getAttribute('if'),
                            context.interactivePaths,
                        )) ||
                    isForEach(htmlChild)
                ) {
                    // Dynamic child: render normally (hydrateConditional/hydrateForEach)
                    const frag = renderHydrateNode(child, itemContext);
                    if (frag.rendered.trim()) {
                        childParts.push(frag.rendered);
                        childImports = childImports.plus(frag.imports);
                        childValidations.push(...frag.validations);
                        if (frag.refs) childRefs.push(frag.refs);
                    }
                } else {
                    // Static or adopted child: check if it produces hydrate code
                    const frag = renderHydrateNode(
                        child,
                        isConditional(htmlChild)
                            ? { ...itemContext, positionalChild: true }
                            : itemContext,
                    );
                    if (frag.rendered.trim()) {
                        childParts.push(frag.rendered);
                        childImports = childImports.plus(frag.imports);
                        childValidations.push(...frag.validations);
                        if (frag.refs) childRefs.push(frag.refs);
                    } else {
                        // No hydrate code — emit STATIC sentinel
                        childParts.push(`${itemContext.indent.firstLine}STATIC`);
                        childImports = childImports.plus(Import.STATIC);
                    }
                }
            }

            // Item root coordinate for the local scope map
            const itemRootCoord2 = element.getAttribute(COORD_ATTR) || '';
            const refSuffix = itemRefFragment.rendered ? `, ${itemRefFragment.rendered}` : '';
            const childrenArr = childParts.length
                ? `[\n${childParts.join(',\n')},\n${indent.firstLine}        ]`
                : '[]';
            adoptBody = `(${adoptItemParam}) => [\n${indent.firstLine}        adoptDynamicElement("${itemRootCoord2}", ${itemAttrs.rendered}, ${childrenArr}${refSuffix}),\n${indent.firstLine}    ]`;

            itemContent = new RenderFragment(
                '',
                Imports.for(Import.adoptDynamicElement).plus(childImports),
                childValidations,
                mergeRefsTrees(...childRefs),
            );
        } else if (itemChildNodes.some(isTextWithBinding)) {
            // The item root holds dynamic text directly (`<span forEach="tags">{label}</span>`, or
            // text mixed with elements). Text is adopted at element level, not per child node, so
            // render the item root itself through the regular element path (adoptText /
            // adoptElement by position) — per-child rendering would emit nothing for the text.
            const itemRootCoord = element.getAttribute(COORD_ATTR) || '';
            itemContent = renderHydrateElementContent(
                element,
                itemContext,
                itemRenderCtx,
                itemRootCoord,
            );
            adoptBody = itemContent.rendered.trim()
                ? `(${adoptItemParam}) => [\n${itemContent.rendered},\n${indent.firstLine}    ]`
                : `(${adoptItemParam}) => []`;
        } else {
            itemContent = mergeHydrateFragments(
                itemChildNodes.map((child) => renderHydrateNode(child, itemContext)),
                ',\n',
            );

            // With scoped coordinates (DL#126), the item root is consumed by hydrateForEach
            // (via resolveCoordinate on the parent map). The adopt callback runs within a
            // LOCAL scope map built from the item's DOM subtree, which also contains the
            // item root under its jay-coordinate value.
            if (needsItemAdoption) {
                const itemRootCoord = element.getAttribute(COORD_ATTR) || '';
                const refSuffix = itemRefFragment.rendered ? `, ${itemRefFragment.rendered}` : '';
                const childrenArr = itemContent.rendered.trim()
                    ? `[\n${itemContent.rendered},\n${indent.firstLine}        ]`
                    : '[]';
                adoptBody = `(${adoptItemParam}) => [\n${indent.firstLine}        adoptElement("${itemRootCoord}", ${itemAttrs.rendered}, ${childrenArr}${refSuffix}),\n${indent.firstLine}    ]`;
            } else {
                adoptBody = itemContent.rendered.trim()
                    ? `(${adoptItemParam}) => [\n${itemContent.rendered},\n${indent.firstLine}    ]`
                    : `(${adoptItemParam}) => []`;
            }
        }

        // Create callback: render the item element using the standard element target.
        // Use the pre-adopt snapshot of the RefNameGenerator so the create callback
        // generates the same ref names as the adopt callback. A fresh generator would
        // restart naming (e.g., refIncrement instead of refIncrement2 for the second
        // forEach). Cloning BEFORE the adopt callback captures the right starting state
        // so both paths independently arrive at the same names.
        // Keep headlessInstanceCounter shared (not reset) so the element target's
        // renderHeadlessInstance generates unique names (counter=1+) that don't conflict
        // with the adopt path's definitions (counter=0).
        const createRenderContext: RenderContext = {
            ...renderContext,
            variables: forEachVariables,
            indent: new Indent('    ').child().noFirstLineBreak(),
            dynamicRef: true,
            isInsideGuard: true,
            insideFastForEach: true,
            refNameGenerator: preAdoptRefNameGenerator,
            coordinateCounters: new Map(),
        };
        const createChildNodes = filterContentNodes(element.childNodes);
        // DL#261: an html-content sole child renders through dh(), as in the element target.
        const createHtmlContentChild = tryRenderHtmlContentChild(
            createChildNodes,
            createRenderContext.variables,
            createRenderContext.indent.child(),
        );
        let createChildren = createHtmlContentChild
            ? createHtmlContentChild
            : createChildNodes.length === 0
              ? RenderFragment.empty()
              : createChildNodes
                    .map((_) =>
                        renderNode(_, {
                            ...createRenderContext,
                            indent: createRenderContext.indent.child(),
                        }),
                    )
                    .reduce(
                        (prev, current) => RenderFragment.merge(prev, current, ',\n'),
                        RenderFragment.empty(),
                    );
        const createAttributes = renderAttributes(element, createRenderContext);
        // Use de() when children include conditionals/forEach, matching standard target
        const forEachNeedsDynamic = createChildNodes.some(
            (_) =>
                _.nodeType === NodeType.ELEMENT_NODE &&
                (isConditional(_ as HTMLElement) ||
                    isForEach(_ as HTMLElement) ||
                    checkAsync(_ as HTMLElement).isAsync),
        );
        const forEachElementFunc = forEachNeedsDynamic ? 'de' : 'e';
        const forEachElementImport = forEachNeedsDynamic ? Import.dynamicElement : Import.element;
        // Render ref on the forEach item element for the create callback
        const createItemRef = renderElementRef(element, createRenderContext);
        const createRefSuffix = createItemRef.rendered ? `, ${createItemRef.rendered}` : '';
        const createBody = `(${forEachVariables.currentVar}: ${forEachVariables.currentType.name}) => {\n${indent.firstLine}    return ${forEachElementFunc}('${element.rawTagName}', ${createAttributes.rendered}, [${createChildren.rendered}]${createRefSuffix});\n${indent.firstLine}    }`;

        let allImports = Imports.for(Import.hydrateForEach)
            .plus(forEachElementImport)
            .plus(forEachFragment.imports)
            .plus(itemContent.imports)
            .plus(createChildren.imports)
            .plus(createAttributes.imports)
            .plus(itemAttrs.imports)
            .plus(itemRefFragment.imports)
            .plus(createItemRef.imports);
        if (needsItemAdoption && !itemHasInteractiveChildren) {
            allImports = allImports.plus(Import.adoptElement);
        }
        // Pass the item root coordinate so hydrateForEach can resolve each item's
        // root DOM element and build a local scope map for its subtree (DL#126).
        const itemRootCoordForEach = element.getAttribute(COORD_ATTR) || '0';
        // DL#193 Capability A: force item re-runs when the body binds `{$parent.…}`. The
        // item body carries the deepest `$parent` climb via parentDepth (widened closures
        // are produced by the shared expression compiler); a climb > 0 means this forEach
        // is the scope the binding climbs out of. The residual depth (for enclosing scopes)
        // drops by one, since this forEach consumes one climb.
        const bodyParentDepth = Math.max(itemContent.parentDepth, createChildren.parentDepth);
        const dependsOnParent = bodyParentDepth > 0;
        const hydrateForEachFragment = new RenderFragment(
            `${indent.firstLine}hydrateForEach(${forEachFragment.rendered}, '${trackBy}', '${itemRootCoordForEach}',\n${indent.firstLine}    ${adoptBody},\n${indent.firstLine}    ${createBody},${dependsOnParent ? `\n${indent.firstLine}    true,` : ''}\n${indent.firstLine})`,
            allImports,
            [
                ...forEachFragment.validations,
                ...itemContent.validations,
                ...createChildren.validations,
            ],
            mergeRefsTrees(itemContent.refs, itemRefFragment.refs),
            [],
            Math.max(forEachFragment.parentDepth, Math.max(0, bodyParentDepth - 1)),
        );
        // Nest refs under the forEach access path, matching the standard element target
        return nestRefs(forEachAccessor.terms, hydrateForEachFragment);
    }

    // --- Async directives (when-loading, when-resolved, when-rejected) ---
    // Async elements are handled by SSR swap scripts which replace the pending
    // placeholder with resolved/rejected content before hydration runs.
    // The resolved content is static after SSR — skip adoption entirely.
    if (checkAsync(element).isAsync) {
        return RenderFragment.empty();
    }

    // --- Headful component (childComp) ---
    // componentMatch was already computed above (headless-instance check).
    // Only headful components reach here.
    if (componentMatch !== null) {
        const componentName = componentMatch.name;
        // In hydrate mode, child components handle their own hydration.
        // Emit the same childComp() call as the standard element target.
        const propsGetterAndRefs = renderChildCompProps(element, renderContext);
        const renderedRef = renderChildCompRef(element, renderContext, componentName);
        const refSuffix = renderedRef.rendered !== '' ? `, ${renderedRef.rendered}` : '';
        const getProps = `(${context.variables.currentVar}: ${context.variables.currentType.name}) => ${propsGetterAndRefs.rendered}`;
        return new RenderFragment(
            `${context.indent.firstLine}childComp(${componentName}, ${getProps}${refSuffix})`,
            Imports.for(Import.childComp)
                .plus(propsGetterAndRefs.imports)
                .plus(renderedRef.imports),
            propsGetterAndRefs.validations,
            renderedRef.refs,
        );
    }

    // --- Regular element (text, attributes, refs) ---
    return renderHydrateElementContent(element, context, renderContext, null);
}

/**
 * Render a headless component instance for the hydrate target.
 * Generates adopt-based inline template preRender using withHydrationChildContext,
 * plus makeHeadlessInstanceComponent definition and childCompHydrate call.
 *
 * For forEach context, generates TWO separate definitions (adopt + create).
 */
function renderHydrateHeadlessInstance(
    element: HTMLElement,
    context: HydrateContext,
    renderContext: RenderContext,
    contractName: string,
): RenderFragment {
    const headlessResult = resolveHeadlessImport(contractName, context.headlessImports);
    if (isValidationError(headlessResult)) return headlessResult;
    const headlessImport = headlessResult;

    // Generate unique names
    const idx = context.headlessInstanceCounter.count++;
    const pascal = pascalCase(contractName);
    const renderFnName = `_headless${pascal}${idx}HydrateRender`;
    // A coded region imports its logic; a no-code (structural) region is backed by the passthrough,
    // so it has no imported component symbol (DL#196).
    const pluginComponentName = headlessImport.codeLink.names[0].name;

    // Type names
    const interactiveViewStateType = `${pascal}InteractiveViewState`;
    const refsTypeName = `${pascal}Refs`;
    const elementType = `_Headless${pascal}${idx}Element`;
    const renderType = `_Headless${pascal}${idx}ElementRender`;
    const preRenderType = `_Headless${pascal}${idx}ElementPreRender`;

    // Ensure InteractiveViewState is imported
    for (const link of headlessImport.contractLinks) {
        if (!link.names.some((n) => n.name === interactiveViewStateType)) {
            link.names.push({ name: interactiveViewStateType, type: JayUnknown });
        }
    }

    // Read instance coordinate from pre-assigned jay-coordinate-base (DL#103)
    const coordResult = extractHeadlessCoordinate(element, contractName);
    if (isValidationError(coordResult)) return coordResult;
    const { instanceCoord, coordinateSuffix, childScopeId } = coordResult;
    const isInsideForEach = context.insideFastForEach;

    // Compute instance key for __headlessInstances lookup.
    // With scoped coordinates (DL#126), the key is the full jay-coordinate-base value
    // for static instances. For forEach, the key is computed at runtime.
    let coordinateKey: string | undefined;
    if (isInsideForEach) {
        coordinateKey = undefined; // forEach: key computed at runtime
    } else {
        // Static: use the full instance coordinate as key
        coordinateKey = instanceCoord;
    }

    // --- Compile adopt inline template (hydrate APIs) ---
    const componentVariables = new Variables(headlessImport.rootType, renderContext.variables);
    const childNodes = filterContentNodes(element.childNodes);
    if (childNodes.length === 0) {
        return new RenderFragment('', Imports.none(), [
            `Headless component instance <jay:${contractName}> must have inline template content`,
        ]);
    }

    // Build ref map from contract refs
    const instanceRefMap = buildContractRefMap(headlessImport.refs);

    // Compile adopt inline template using HydrateContext with component's ViewState.
    // With scoped coordinates (DL#126), no instanceCoordPrefix or stripping needed —
    // coordinates are fully qualified within their scope.
    const adoptChildIndent = new Indent('            ');
    const adoptItemContext: HydrateContext = {
        ...context,
        variables: componentVariables,
        indent: adoptChildIndent,
        importedRefNameToRef: instanceRefMap,
        dynamicRef: false,
        insideFastForEach: false,
        // Pass headless contract names and imports through so nested headless instances
        // inside headfull FS component templates can be detected (DL#123)
        headlessContractNames: context.headlessContractNames,
        headlessImports: context.headlessImports,
        interactivePaths: buildInteractivePaths(headlessImport.contract),
    };
    const adoptRenderContext = buildRenderContext(adoptItemContext);

    // Render adopt inline template children
    let adoptInlineBody: RenderFragment;
    if (childNodes.length === 1 && !isForEach(childNodes[0]) && !isConditional(childNodes[0])) {
        adoptInlineBody = renderHydrateElementContent(
            childNodes[0] as HTMLElement,
            adoptItemContext,
            adoptRenderContext,
            null,
            true, // forceAdopt
        );
    } else if (childNodes.length === 1) {
        // Single child with directives (forEach, if) — must go through renderHydrateNode
        // so the directive is handled before element content rendering.
        adoptInlineBody = renderHydrateNode(childNodes[0], adoptItemContext);
    } else {
        // Multiple children — wrap in adoptElement with the wrapper's scoped coordinate
        // so the callback returns a single element (comma expression would return only the last).
        // The wrapper is the first child in the instance's child scope.
        const wrapperCoord = childScopeId ? `${childScopeId}/0` : '0';
        const adoptChildContext: HydrateContext = {
            ...adoptItemContext,
        };
        const adoptChildren = mergeHydrateFragments(
            childNodes.map((child) => renderHydrateNode(child, adoptChildContext)),
            ',\n',
        );
        adoptInlineBody = new RenderFragment(
            `${adoptChildIndent.firstLine}adoptElement("${wrapperCoord}", {}, [\n${adoptChildren.rendered}\n${adoptChildIndent.firstLine}])`,
            adoptChildren.imports.plus(Import.adoptElement),
            adoptChildren.validations,
            adoptChildren.refs,
            adoptChildren.recursiveRegions,
            // DL#193 Capability A: preserve the deepest `$parent` climb so the usage site
            // still weakens gates when instance content spans multiple root children.
            adoptChildren.parentDepth,
        );
    }

    // DL#198 (D-4 hydrate parity) — free refs: region-body element refs NOT declared by the region's
    // contract. Collected recursively (so a free ref nested inside the region's own forEach, Case 2, is
    // captured too); `repeated` marks those so the page exposes them as an elementCollection. Mirrors the
    // element target in jay-html-compiler.ts.
    const contractRefNames = new Set<string>();
    const collectContractRefNames = (tree: RefsTree) => {
        for (const r of tree.refs) contractRefNames.add(camelCase(r.ref));
        for (const child of Object.values(tree.children)) collectContractRefNames(child);
    };
    collectContractRefNames(headlessImport.refs);
    const freeRefDecls: FreeRefDecl[] = [];
    const seenFreeRefNames = new Set<string>();
    const collectFreeRefs = (tree: RefsTree) => {
        for (const r of tree.refs) {
            // DL#268: also skips a nested region's ref (JayTypeAlias) — it is not a free ref.
            if (isComponentRef(r)) continue;
            if (contractRefNames.has(camelCase(r.ref))) continue;
            if (seenFreeRefNames.has(r.ref)) continue;
            seenFreeRefNames.add(r.ref);
            freeRefDecls.push({
                name: r.ref,
                repeated: r.repeated,
                viewStateType: r.viewStateType.name,
                elementType: r.elementType.name,
            });
        }
        for (const child of Object.values(tree.children)) collectFreeRefs(child);
    };
    collectFreeRefs(adoptInlineBody.refs);
    const freeRefNames = freeRefDecls.map((f) => f.name);
    const freeRefsArg =
        freeRefNames.length > 0 ? `\n    [${freeRefNames.map((r) => `'${r}'`).join(', ')}],` : '';

    // Merge contract ref stubs into adopt inline template refs (DL#138), then hoist any free refs living
    // in the region's own forEach up to the top level so the region's public API exposes them flat — the
    // page-side driver reads `freeRefs[name]` by name (DL#198 Case 2).
    const adoptMergedRefs = hoistFreeRefs(
        mergeContractStubRefs(adoptInlineBody.refs, headlessImport.refs),
        new Set(freeRefNames),
    );
    const { renderedRefsManager, refsManagerImport } = renderReferenceManager(
        adoptMergedRefs,
        ReferenceManagerTarget.element,
    );

    const { originalName: refOriginalName, autoRef: isAutoRef } = regionPageRef(
        element.attributes.ref,
        contractName,
        () => context.refNameGenerator.newAutoRefNameGenerator(),
    );
    const refRefName = camelCase(refOriginalName);

    // Adopt render function code
    // The viewState parameter already has the correct instance data — makeHeadlessInstanceComponent's
    // wrapped constructor resolves fastVS from HEADLESS_INSTANCES and merges it into compCore.render().
    // No need to look up instanceVs separately.
    const adoptRenderFnCode = `
// Hydrate inline template for headless component: ${contractName} #${idx}
type ${elementType} = JayElement<${interactiveViewStateType}, ${refsTypeName}>;
type ${renderType} = RenderElement<${interactiveViewStateType}, ${refsTypeName}, ${elementType}>;
type ${preRenderType} = [${refsTypeName}, ${renderType}];

function ${renderFnName}(options?: RenderElementOptions): ${preRenderType} {
    ${renderedRefsManager}
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
${adoptInlineBody.rendered}
        ) as ${elementType};
    return [refManager.getPublicAPI() as ${refsTypeName}, render];
}`;

    // Component symbol and definition
    let adoptComponentSymbol: string;
    let adoptComponentDef: string;
    const coordinateArg = isInsideForEach
        ? `(dataIds) => [...dataIds, '${coordinateSuffix}'].toString()`
        : `'${coordinateKey}'`;
    if (headlessImport.structural) {
        // DL#196: no-code region — passthrough backing, no imported logic. `makePassthrough…` takes
        // (render, coord) only. DL#198 — pass free-ref names so the factory exposes them on the boundary.
        adoptComponentSymbol = `_Headless${pascal}${idx}`;
        adoptComponentDef = `const ${adoptComponentSymbol} = makePassthroughHeadlessInstanceComponent(\n    ${renderFnName},\n    ${coordinateArg},${freeRefsArg}\n);`;
    } else if (isInsideForEach) {
        adoptComponentSymbol = `_Headless${pascal}${idx}Adopt`;
        adoptComponentDef = `const ${adoptComponentSymbol} = makeHeadlessInstanceComponent(\n    ${renderFnName},\n    ${pluginComponentName},\n    (dataIds) => [...dataIds, '${coordinateSuffix}'].toString(),${freeRefsArg}\n);`;
    } else {
        adoptComponentSymbol = `_Headless${pascal}${idx}`;
        // Use the __headlessInstances key (not full DOM coordinate) for data lookup.
        // Static: 'widget:0'
        adoptComponentDef = `const ${adoptComponentSymbol} = makeHeadlessInstanceComponent(\n    ${renderFnName},\n    ${pluginComponentName},\n    '${coordinateKey}',${freeRefsArg}\n);`;
    }

    let adoptImports = adoptInlineBody.imports
        .plus(refsManagerImport)
        .plus(Import.ConstructContext)
        .plus(
            headlessImport.structural
                ? Import.makePassthroughHeadlessInstanceComponent
                : Import.makeHeadlessInstanceComponent,
        );

    // --- For fast conditionals: also generate create inline template (element APIs) ---
    // forEach doesn't need a create version here — the forEach handler's create callback
    // generates it naturally via renderNode() → renderHeadlessInstance() (element target).
    const ifCondition = element.attributes.if;
    const needsCreateVersion = !!ifCondition;
    let createComponentSymbol: string | undefined;
    let createRenderFnCode = '';
    let createImports = Imports.none();
    // DL#241: the create body may climb via `$parent` even where the adopt body has nothing to adopt.
    let createBodyParentDepth = 0;
    if (needsCreateVersion) {
        const createRenderFnName = `_headless${pascal}${idx}Render`;
        createComponentSymbol = `_Headless${pascal}${idx}Create`;

        // Use the element target's renderHeadlessInstance to compile the create version.
        // Build a RenderContext for the create inline template.
        const createChildIndent = new Indent('            ');
        const createRenderContext: RenderContext = {
            ...renderContext,
            variables: componentVariables,
            indent: createChildIndent,
            importedRefNameToRef: instanceRefMap,
            dynamicRef: false,
            isInsideGuard: true,
            insideFastForEach: false,
            // Pass headless contract names and imports through so nested headless instances
            // inside headfull FS component templates can be detected (DL#123)
            headlessContractNames: renderContext.headlessContractNames,
            headlessImports: renderContext.headlessImports,
            coordinateCounters: new Map(),
        };

        const createRenderedChildren = childNodes
            .map((_) => renderNode(_, createRenderContext))
            .reduce(
                (prev, current) => RenderFragment.merge(prev, current, ',\n'),
                RenderFragment.empty(),
            );

        createBodyParentDepth = createRenderedChildren.parentDepth;
        let createInlineBody: RenderFragment;
        if (childNodes.length > 1) {
            createInlineBody = new RenderFragment(
                `${createChildIndent.firstLine}de('div', {}, [\n${createRenderedChildren.rendered}\n])`,
                createRenderedChildren.imports.plus(Import.dynamicElement),
                createRenderedChildren.validations,
                createRenderedChildren.refs,
            );
        } else {
            createInlineBody = createRenderedChildren;
        }

        const createMergedRefs = hoistFreeRefs(
            mergeContractStubRefs(createInlineBody.refs, headlessImport.refs),
            new Set(freeRefNames),
        );
        const { renderedRefsManager: createRefsManager, refsManagerImport: createRefsImport } =
            renderReferenceManager(createMergedRefs, ReferenceManagerTarget.element);

        createRenderFnCode = `
function ${createRenderFnName}(options?: RenderElementOptions): ${preRenderType} {
    ${createRefsManager}
    const render = (viewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
${createInlineBody.rendered}
        ) as ${elementType};
    return [refManager.getPublicAPI() as ${refsTypeName}, render];
}

const ${createComponentSymbol} = ${headlessImport.structural ? 'makePassthroughHeadlessInstanceComponent' : 'makeHeadlessInstanceComponent'}(
    ${createRenderFnName},${headlessImport.structural ? '' : `\n    ${pluginComponentName},`}
    ${isInsideForEach ? `(dataIds) => [...dataIds, '${coordinateSuffix}'].toString()` : `'${coordinateKey}'`},${freeRefsArg}
);`;
        createImports = createInlineBody.imports.plus(createRefsImport);
    }

    // Accumulate the definition(s)
    context.headlessInstanceDefs.push({
        componentSymbol: adoptComponentSymbol,
        renderFnName,
        renderFnCode:
            adoptRenderFnCode +
            '\n' +
            adoptComponentDef +
            (createRenderFnCode ? '\n' + createRenderFnCode : ''),
        pluginComponentName: headlessImport.structural ? undefined : pluginComponentName,
        imports: adoptImports.plus(createImports),
    });

    // --- Generate props getter ---
    // DL#241: a region body that binds `$parent` receives the enclosing scope as `__parentContext`.
    const bodyParentDepth = Math.max(adoptInlineBody.parentDepth, createBodyParentDepth);
    const propsGetterAndRefs = renderChildCompProps(
        element,
        renderContext,
        headlessImport.contract?.props,
        bodyParentDepth > 0 ? context.variables.currentVar : undefined,
    );
    const getProps = `(${context.variables.currentVar}: ${context.variables.currentType.name}) => ${propsGetterAndRefs.rendered}`;

    // --- Generate ref ---
    const refConstName = context.refNameGenerator.newConstantName(refRefName, context.variables);
    const isRepeated = context.dynamicRef;
    const contractRefType = isRepeated ? `${pascal}RepeatedRefs` : `${pascal}Refs`;
    for (const link of headlessImport.contractLinks) {
        if (!link.names.some((n) => n.name === contractRefType)) {
            link.names.push({ name: contractRefType, type: JayUnknown });
        }
    }
    // DL#198 (design point 3) — augment the page-side region ref type with its free refs so
    // `refs.<regionRef>.<freeRef>` is typed as an element proxy. Import the proxies' viewState types.
    const augmented = freeRefsAugmentedRefType(contractRefType, freeRefDecls, isRepeated);
    if (freeRefDecls.length > 0) {
        for (const f of freeRefDecls) {
            if (!f.viewStateType) continue;
            for (const link of headlessImport.contractLinks) {
                if (!link.names.some((n) => n.name === f.viewStateType)) {
                    link.names.push({ name: f.viewStateType, type: JayUnknown });
                }
            }
        }
    }
    let freeRefProxyImports = Imports.for();
    if (augmented.needsElementProxy)
        freeRefProxyImports = freeRefProxyImports.plus(Import.HTMLElementProxy);
    if (augmented.needsCollectionProxy)
        freeRefProxyImports = freeRefProxyImports.plus(Import.HTMLElementCollectionProxy);
    const instanceRef = mkRef(
        refRefName,
        refOriginalName,
        refConstName,
        isRepeated,
        isAutoRef,
        context.variables.currentType,
        new JayTypeAlias(augmented.type),
        // DL#198 — declare free refs on the page-side region ref so the page-level renderReferenceManager
        // emits the per-region FreeReferenceManager (`${refConstName}FreeRefManager`) + setFreeRefManager.
        freeRefDecls.length > 0 ? freeRefDecls : undefined,
    );
    const instanceRefsTree = mkRefsTree([instanceRef], {});
    let renderedRef = new RenderFragment(`${refConstName}()`, Imports.for(), [], instanceRefsTree);
    if (renderedRef.rendered !== '') renderedRef = renderedRef.map((_) => ', ' + _);

    // DL#198 Design D (D-4) — hand the page-side FreeReferenceManager to childCompHydrate/childComp so it
    // drives the region's free refs at mount. The const is emitted by the page-level ref manager block.
    const freeRefManagerArg = freeRefNames.length > 0 ? `, ${refConstName}FreeRefManager` : '';

    // --- Build the call expression ---
    // With scoped coordinates (DL#126), no coordinate stripping needed.
    // childCompHydrate no longer takes a coordinate argument — the child's
    // adopt calls use fully-qualified scoped coordinates directly.

    // Build the scope root coordinate for the inline template root element.
    // The child scope ID comes from jay-scope on the <jay:xxx> tag.
    // The inline template root is the first child, with coordinate S<n>/0.
    const scopeRootCoord = childScopeId ? `'${childScopeId}/0'` : 'undefined';

    if (ifCondition) {
        // Fast conditional: wrap in hydrateConditional with adopt and create callbacks.
        // createComponentSymbol is guaranteed to exist here (needsCreateVersion was true).
        const renderedCondition = parseCondition(ifCondition, context.variables);
        const adoptCall = `() => childCompHydrate(${adoptComponentSymbol}, ${getProps}, ${scopeRootCoord}${renderedRef.rendered}${freeRefManagerArg})`;
        const createCall = `() => childComp(${createComponentSymbol}, ${getProps}${renderedRef.rendered}${freeRefManagerArg})`;
        // DL#243: a false-at-SSR instance is marked by a coordinate comment carrying the <jay:x> coordinate.
        const instanceCoordinate = element.getAttribute(COORD_ATTR);
        const callExpr = `${context.indent.firstLine}hydrateConditional(${renderedCondition.rendered}, ${adoptCall},\n${context.indent.firstLine}    ${createCall}, '${instanceCoordinate}')`;

        return new RenderFragment(
            callExpr,
            Imports.for(Import.childCompHydrate, Import.hydrateConditional, Import.childComp)
                .plus(propsGetterAndRefs.imports)
                .plus(renderedRef.imports)
                .plus(renderedCondition.imports)
                .plus(freeRefProxyImports),
            [
                ...propsGetterAndRefs.validations,
                ...adoptInlineBody.validations,
                ...regionParentDepthValidations(contractName, bodyParentDepth),
                ...renderedRef.validations,
            ],
            renderedRef.refs,
        );
    }

    return new RenderFragment(
        `${context.indent.firstLine}childCompHydrate(${adoptComponentSymbol}, ${getProps}, ${scopeRootCoord}${renderedRef.rendered}${freeRefManagerArg})`,
        Imports.for(Import.childCompHydrate)
            .plus(propsGetterAndRefs.imports)
            .plus(renderedRef.imports)
            .plus(freeRefProxyImports),
        [
            ...propsGetterAndRefs.validations,
            ...adoptInlineBody.validations,
            ...regionParentDepthValidations(contractName, bodyParentDepth),
            ...renderedRef.validations,
        ],
        renderedRef.refs,
    );
}

/**
 * DL#242: the adoptDynamicElement entry for a significant text child — every DOM child needs an entry
 * so the runtime walk stays aligned. Dynamic (interactive) text is adopted positionally by
 * `adoptText(accessor)`; anything else is a `STATIC` placeholder.
 */
/**
 * DL#244 P2: the position of an async `when-*` element among adoptDynamicElement children. The server
 * renders a group's `when-loading` inline as one `<div jay-async="p:pending">`, which the swap script
 * later replaces 1:1, so the group is one `STATIC`; `when-resolved` / `when-rejected` have no SSR node.
 * `null` for a non-async element.
 */
function renderAsyncGroupPosition(element: HTMLElement, indent: Indent): RenderFragment | null {
    const asyncDirective = checkAsync(element);
    if (!asyncDirective.isAsync) return null;
    if (asyncDirective !== AsyncDirectiveTypes.loading) return RenderFragment.empty();
    return new RenderFragment(`${indent.firstLine}STATIC`, Imports.for(Import.STATIC));
}

function renderDynamicElementTextChild(child: Node, context: HydrateContext): RenderFragment {
    const text = (child as Node & { innerText?: string }).innerText || '';
    const interactive =
        /\{[^}]+\}/.test(text) &&
        (context.interactivePaths.size === 0 ||
            textHasInteractiveBindings(text, context.interactivePaths));
    if (interactive) {
        // DL#262: the element target's parse (entities decoded, `&#123;` a literal brace), so the
        // accessor's updates write the text the server rendered.
        const rendered = parseTextBinding(text, context.variables, {
            preserveWhitespace: isPreformatted(child),
        });
        if (rendered.imports.has(Import.dynamicText)) {
            const accessor = rendered.rendered.replace(/^dt\(/, '').replace(/\)$/, '');
            // DL#243: found by its text coordinate (the server writes `<!--jc:COORD-->` before it).
            const coordinate = textCoordinate(child, context.interactivePaths);
            return new RenderFragment(
                `${context.indent.firstLine}adoptText(${accessor}, '${coordinate}')`,
                Imports.for(Import.adoptText).plus(rendered.imports.minus(Import.dynamicText)),
                rendered.validations,
                undefined,
                [],
                rendered.parentDepth,
            );
        }
    }
    return new RenderFragment(`${context.indent.firstLine}STATIC`, Imports.for(Import.STATIC));
}

function isTextWithBinding(node: Node): boolean {
    return (
        node.nodeType === NodeType.TEXT_NODE &&
        /\{[^}]+\}/.test((node as Node & { innerText?: string }).innerText || '')
    );
}

/**
 * Render the content of an element for hydration (text, attributes, refs).
 * If coordinateOverride is provided, use it; otherwise assign automatically.
 * If forceAdopt is true, always emit an adoptElement even if the element is static
 * (used for the root body element to provide a single composition point).
 */
function renderHydrateElementContent(
    element: HTMLElement,
    context: HydrateContext,
    renderContext: RenderContext,
    coordinateOverride: string | null,
    forceAdopt: boolean = false,
): RenderFragment {
    const { variables, indent } = context;
    const refAttr = element.attributes.ref;
    const refName = refAttr ? camelCase(refAttr) : null;

    // Parse only dynamic attributes (static ones already in DOM from SSR)
    const attributes = renderDynamicAttributes(element, renderContext);
    const hasDynamicAttrs =
        attributes.imports.has(Import.dynamicAttribute) ||
        attributes.imports.has(Import.dynamicProperty) ||
        attributes.imports.has(Import.booleanAttribute);

    // Filter child nodes (remove whitespace-only text nodes if there are multiple children)
    const childNodes = filterContentNodes(element.childNodes, true);

    // Check if this element has a single dynamic text child, or data-jay-dynamic (from wrap in slow render)
    let textFragment: RenderFragment | null = null;
    const dataJayDynamic = element.getAttribute('data-jay-dynamic');
    if (dataJayDynamic) {
        const rendered = parseTextExpression(escapeForGrammar(dataJayDynamic), variables);
        if (rendered.imports.has(Import.dynamicText)) {
            textFragment = rendered;
        }
        // Skip adoption if bindings are all non-interactive (slow/fast-only)
        if (
            textFragment &&
            context.interactivePaths.size > 0 &&
            !textHasInteractiveBindings(dataJayDynamic, context.interactivePaths)
        ) {
            textFragment = null;
        }
    } else if (childNodes.length === 1 && childNodes[0].nodeType === NodeType.TEXT_NODE) {
        const text = childNodes[0].innerText || '';
        const rendered = parseTextBinding(text, variables, {
            preserveWhitespace: isPreformatted(childNodes[0]),
        });
        if (rendered.imports.has(Import.dynamicText)) {
            textFragment = rendered;
        }
        // Skip adoption if bindings are all non-interactive (slow/fast-only)
        if (
            textFragment &&
            context.interactivePaths.size > 0 &&
            !textHasInteractiveBindings(text, context.interactivePaths)
        ) {
            textFragment = null;
        }
    }

    // Check for html-content binding (sole child is {htmlContentBinding})
    const htmlContentBindings = findHtmlContentBindings(childNodes, variables);
    const isHtmlContentChild = htmlContentBindings.length > 0;
    if (
        isHtmlContentChild &&
        (childNodes.length !== 1 || childNodes[0].nodeType !== NodeType.TEXT_NODE)
    ) {
        return new RenderFragment('', Imports.none(), [
            `html-content binding {${htmlContentBindings[0]}} must be the sole child of its parent element, not mixed with sibling elements`,
        ]);
    }
    if (isHtmlContentChild) {
        const text = (childNodes[0].innerText || '').trim();
        if (text !== `{${htmlContentBindings[0]}}`) {
            return new RenderFragment('', Imports.none(), [
                `html-content binding {${htmlContentBindings[0]}} must be the sole child of its parent element, not mixed with other content`,
            ]);
        }
    }

    // Check if children contain interactive conditionals or forEach (makes parent a container).
    // Non-interactive conditionals (slow/fast-only) are resolved at SSR and don't need adoption.
    const hasInteractiveChildren = childNodes.some(
        (child) =>
            child.nodeType === NodeType.ELEMENT_NODE &&
            ((isConditional(child as HTMLElement) &&
                conditionIsInteractive(
                    (child as HTMLElement).getAttribute('if'),
                    context.interactivePaths,
                )) ||
                isForEach(child as HTMLElement)),
    );

    // Mixed content: text with binding + element siblings (DL#102 — adoptText by position)
    const hasTextWithInteractiveBinding = (n: Node) =>
        n.nodeType === NodeType.TEXT_NODE &&
        /\{[^}]+\}/.test((n as Node & { innerText?: string }).innerText || '') &&
        (context.interactivePaths.size === 0 ||
            textHasInteractiveBindings(
                (n as Node & { innerText?: string }).innerText || '',
                context.interactivePaths,
            ));
    const hasMixedContentDynamicText =
        childNodes.some(hasTextWithInteractiveBinding) &&
        childNodes.some((n) => n.nodeType === NodeType.ELEMENT_NODE);

    // Determine if this element itself needs adoption
    const needsAdoption =
        hasDynamicAttrs ||
        textFragment !== null ||
        refName !== null ||
        hasInteractiveChildren ||
        hasMixedContentDynamicText ||
        forceAdopt;

    if (!needsAdoption) {
        // Static element — recurse into children to find nested dynamic nodes
        return mergeHydrateFragments(
            childNodes.map((child) => renderHydrateNode(child, context)),
            ',\n',
        );
    }

    // Read pre-assigned coordinate from jay-coordinate-base (DL#103, #126).
    // With scoped coordinates, coordinates are fully qualified (e.g., "S2/0") —
    // no stripping or prefix manipulation needed.
    const coordinate = element.getAttribute(COORD_ATTR) || coordinateOverride || '0';

    // Build the ref argument if present
    const renderedRef = renderElementRef(element, renderContext);

    // If this element has interactive children (conditionals/forEach) or dynamic text among element
    // siblings (mixed content), use adoptDynamicElement: one Kindergarten group per child position,
    // dynamic text adopted positionally (DL#242), STATIC for children with no hydrate code.
    if (hasInteractiveChildren || hasMixedContentDynamicText) {
        const childParts: string[] = [];
        let childImports = Imports.none();
        const childValidations: string[] = [];
        const childRefs: RefsTree[] = [];
        let childParentDepth = 0;

        for (const child of childNodes) {
            if (child.nodeType === NodeType.TEXT_NODE) {
                const frag = renderDynamicElementTextChild(child, context);
                childParts.push(frag.rendered);
                childImports = childImports.plus(frag.imports);
                childValidations.push(...frag.validations);
                childParentDepth = Math.max(childParentDepth, frag.parentDepth);
                continue;
            }
            if (child.nodeType !== NodeType.ELEMENT_NODE) continue;
            const htmlChild = child as HTMLElement;
            const asyncPosition = renderAsyncGroupPosition(htmlChild, indent);
            if (asyncPosition) {
                if (asyncPosition.rendered) {
                    childParts.push(asyncPosition.rendered);
                    childImports = childImports.plus(asyncPosition.imports);
                }
                continue;
            }
            if (
                (isConditional(htmlChild) &&
                    conditionIsInteractive(
                        htmlChild.getAttribute('if'),
                        context.interactivePaths,
                    )) ||
                isForEach(htmlChild)
            ) {
                // Dynamic child: render normally (produces hydrateForEach/hydrateConditional)
                const frag = renderHydrateNode(child, context);
                if (frag.rendered.trim()) {
                    childParts.push(frag.rendered);
                    childImports = childImports.plus(frag.imports);
                    childValidations.push(...frag.validations);
                    if (frag.refs) childRefs.push(frag.refs);
                    childParentDepth = Math.max(childParentDepth, frag.parentDepth);
                }
            } else {
                const htmlChild = child as HTMLElement;
                const isComponent =
                    getComponentName(
                        htmlChild.rawTagName,
                        context.importedSymbols,
                        context.headlessContractNames,
                    ) !== null;
                const isNonInteractiveConditional =
                    isConditional(htmlChild) &&
                    !conditionIsInteractive(htmlChild.getAttribute('if'), context.interactivePaths);
                // Plain static elements with dynamic descendants get flattened
                // by renderHydrateNode — wrap in adoptElement so they occupy
                // exactly one Kindergarten group matching their one DOM child.
                // Components and non-interactive conditionals already produce
                // properly scoped output and must not be wrapped.
                const needsWrap = !isComponent && !isNonInteractiveConditional;
                const frag = needsWrap
                    ? renderHydrateElementContent(
                          htmlChild,
                          context,
                          buildRenderContext(context),
                          null,
                          true,
                      )
                    : renderHydrateNode(
                          child,
                          isNonInteractiveConditional
                              ? { ...context, positionalChild: true }
                              : context,
                      );
                if (frag.rendered.trim()) {
                    childParts.push(frag.rendered);
                    childImports = childImports.plus(frag.imports);
                    childValidations.push(...frag.validations);
                    if (frag.refs) childRefs.push(frag.refs);
                    childParentDepth = Math.max(childParentDepth, frag.parentDepth);
                } else {
                    // No hydrate code — emit STATIC sentinel
                    childParts.push(`${indent.firstLine}STATIC`);
                    childImports = childImports.plus(Import.STATIC);
                }
            }
        }

        const refSuffix = renderedRef.rendered ? `, ${renderedRef.rendered}` : '';
        const childrenArr = childParts.length
            ? `[\n${childParts.join(',\n')}\n${indent.firstLine}]`
            : '[]';
        return new RenderFragment(
            `${indent.firstLine}adoptDynamicElement("${coordinate}", ${attributes.rendered}, ${childrenArr}${refSuffix})`,
            Imports.for(Import.adoptDynamicElement)
                .plus(attributes.imports)
                .plus(childImports)
                .plus(renderedRef.imports),
            [...attributes.validations, ...childValidations, ...renderedRef.validations],
            mergeRefsTrees(...childRefs, renderedRef.refs),
            [],
            Math.max(childParentDepth, attributes.parentDepth),
        );
    }

    if (isHtmlContentChild && textFragment && !hasDynamicAttrs) {
        const accessor = textFragment.rendered.replace(/^dt\(/, '').replace(/\)$/, '');
        const refSuffix = renderedRef.rendered ? `, ${renderedRef.rendered}` : '';
        return new RenderFragment(
            `${indent.firstLine}adoptElement("${coordinate}", ${attributes.rendered}, [dh(${accessor})]${refSuffix})`,
            Imports.for(Import.adoptElement)
                .plus(Import.dynamicHtml)
                .plus(textFragment.imports.minus(Import.dynamicText))
                .plus(renderedRef.imports)
                .plus(attributes.imports),
            [...textFragment.validations, ...renderedRef.validations, ...attributes.validations],
            renderedRef.refs,
            [],
            textFragment.parentDepth,
        );
    }

    if (textFragment && !hasDynamicAttrs) {
        const accessor = textFragment.rendered.replace(/^dt\(/, '').replace(/\)$/, '');
        if (refName) {
            // Element has both dynamic text and a ref — adopt the element with adoptElement
            // and use adoptText for the text child. adoptText alone would not properly
            // adopt the element (e.g., <button ref="x">{name}</button>).
            const refSuffix = renderedRef.rendered ? `, ${renderedRef.rendered}` : '';
            return new RenderFragment(
                `${indent.firstLine}adoptElement("${coordinate}", ${attributes.rendered}, [adoptText(${accessor}, "${coordinate}")]${refSuffix})`,
                Imports.for(Import.adoptElement)
                    .plus(Import.adoptText)
                    .plus(textFragment.imports.minus(Import.dynamicText))
                    .plus(renderedRef.imports)
                    .plus(attributes.imports),
                [
                    ...textFragment.validations,
                    ...renderedRef.validations,
                    ...attributes.validations,
                ],
                renderedRef.refs,
                [],
                // DL#193 Capability A: carry the `$parent` climb up so enclosing forEach gates weaken.
                textFragment.parentDepth,
            );
        }
        // Simple text adoption: adoptText(accessor, "coord")
        return new RenderFragment(
            `${indent.firstLine}adoptText(${accessor}, "${coordinate}")`,
            Imports.for(Import.adoptText).plus(textFragment.imports.minus(Import.dynamicText)),
            [...textFragment.validations],
            mkRefsTree([], {}),
            [],
            textFragment.parentDepth,
        );
    }

    if (hasDynamicAttrs) {
        // Element adoption with dynamic attributes
        let childrenRendered = '[]';
        let childImports = Imports.none();
        let childValidations: string[] = [];
        let childRefs: RefsTree | undefined;
        let childParentDepth = 0;

        if (textFragment) {
            const accessor = textFragment.rendered.replace(/^dt\(/, '').replace(/\)$/, '');
            childrenRendered = `[adoptText(${accessor}, "${coordinate}")]`;
            childImports = Imports.for(Import.adoptText).plus(
                textFragment.imports.minus(Import.dynamicText),
            );
            childValidations = textFragment.validations;
            childParentDepth = textFragment.parentDepth;
        } else {
            // Recurse into child elements (e.g., <input ref="..."> inside a dynamic-attr parent)
            const children = mergeHydrateFragments(
                childNodes.map((child) => renderHydrateNode(child, context)),
                ',\n',
            );
            if (children.rendered.trim()) {
                childrenRendered = `[${children.rendered}]`;
                childImports = children.imports;
                childValidations = children.validations;
                childRefs = children.refs;
                childParentDepth = children.parentDepth;
            }
        }

        const refSuffix = renderedRef.rendered ? `, ${renderedRef.rendered}` : '';

        return new RenderFragment(
            `${indent.firstLine}adoptElement("${coordinate}", ${attributes.rendered}, ${childrenRendered}${refSuffix})`,
            Imports.for(Import.adoptElement)
                .plus(attributes.imports)
                .plus(childImports)
                .plus(renderedRef.imports),
            [...attributes.validations, ...childValidations, ...renderedRef.validations],
            mergeRefsTrees(...[childRefs, renderedRef.refs].filter(Boolean)),
            [],
            // DL#193 Phase 2a: carry the override binding's `$parent` climb up (attributes may
            // themselves be `$parent`-bound; a wrapping element adds no scope).
            Math.max(childParentDepth, attributes.parentDepth),
        );
    }

    // Has ref (or forceAdopt) but no dynamic text and no dynamic attrs
    // Recurse into children to find nested dynamic nodes
    const childFragments = mergeHydrateFragments(
        childNodes.map((child) => renderHydrateNode(child, context)),
        ',\n',
    );
    const refSuffix = renderedRef.rendered ? `, ${renderedRef.rendered}` : '';
    const childrenArr = childFragments.rendered.trim() ? `[${childFragments.rendered}]` : '[]';
    return new RenderFragment(
        `${indent.firstLine}adoptElement("${coordinate}", {}, ${childrenArr}${refSuffix})`,
        Imports.for(Import.adoptElement).plus(childFragments.imports).plus(renderedRef.imports),
        [...childFragments.validations, ...renderedRef.validations],
        mergeRefsTrees(childFragments.refs, renderedRef.refs),
        [],
        // DL#193 Capability A: a wrapping element adds no scope, so carry children's `$parent`
        // climb up unchanged so enclosing forEach gates weaken.
        childFragments.parentDepth,
    );
}

export function renderHydrate(
    types: JayType,
    body: HTMLElement,
    importStatements: JayImportLink[],
    elementType: string,
    preRenderType: string,
    refsType: string,
    headlessImports: JayHeadlessImports[],
    contract?: Contract,
): { fragment: RenderFragment } {
    const variables = new Variables(types);
    const importedRefNameToRef = processImportedHeadless(headlessImports);
    const { importedSymbols } = processImportedComponents(importStatements);
    const instanceHeadlessImports = headlessImports.filter((h) => !h.key);
    // Include ALL headless names for tag detection (so keyed ones get a validation error, not silent fallthrough)
    const headlessContractNames = new Set(headlessImports.map((h) => h.contractName));

    // Pre-process: assign coordinates to all elements (DL#103)
    assignCoordinates(body, { headlessContractNames });

    const context: HydrateContext = {
        variables,
        indent: new Indent('        '),
        dynamicRef: false,
        refNameGenerator: new RefNameGenerator(),
        importedRefNameToRef,
        importedSymbols,
        headlessContractNames,
        headlessImports: instanceHeadlessImports,
        headlessInstanceDefs: [],
        headlessInstanceCounter: { count: 0 },
        insideFastForEach: false,
        interactivePaths: buildPageInteractivePaths(contract, headlessImports),
    };

    // Use ensureSingleChildElement to skip the <body> wrapper and get the
    // root content element — matching the server element target which does
    // the same. This ensures coordinate numbering is aligned between both targets.
    const rootElement = ensureSingleChildElement(body);
    if (!rootElement.val) {
        return {
            fragment: new RenderFragment('', Imports.none(), rootElement.validations),
        };
    }

    // Check if the root element is a headless instance (<jay:xxx>).
    // renderHydrateElementContent doesn't detect headless instances — that's done by
    // renderHydrateElement. When the root IS a headless instance, we must route through
    // renderHydrateElement so the component's Variables and interactivePaths are used.
    const rootComponentMatch = getComponentName(
        rootElement.val.rawTagName,
        context.importedSymbols,
        context.headlessContractNames,
    );
    let renderedHydrate: RenderFragment;
    if (rootComponentMatch !== null && rootComponentMatch.kind === 'headless-instance') {
        renderedHydrate = renderHydrateElement(rootElement.val, context);
    } else {
        // Always adopt the root element — it provides the single-expression
        // return value for the constructor, composing all children.
        renderedHydrate = renderHydrateElementContent(
            rootElement.val,
            context,
            buildRenderContext(context),
            null,
            true, // forceAdopt — root element always needs adoption
        );
    }
    renderedHydrate = optimizeRefs(renderedHydrate, headlessImports);

    const { renderedRefsManager, refsManagerImport } = renderReferenceManager(
        renderedHydrate.refs,
        ReferenceManagerTarget.element,
    );

    const hasAdoptCalls = renderedHydrate.rendered.trim().length > 0;
    const hydrateBody = !hasAdoptCalls
        ? `() => ({ dom: rootElement, update: () => {}, mount: () => {}, unmount: () => {} })`
        : `() =>\n${renderedHydrate.rendered}`;

    // Collect headless instance definitions and their imports
    const headlessDefsCode = context.headlessInstanceDefs.map((def) => def.renderFnCode).join('\n');
    let headlessImportsAll = Imports.none();
    for (const def of context.headlessInstanceDefs) {
        headlessImportsAll = headlessImportsAll.plus(def.imports);
    }

    const hydrateFunction = `export function hydrate(rootElement: Element, options?: RenderElementOptions): ${preRenderType} {
${renderedRefsManager}
    const render = (viewState: ${types.name}) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, ${hydrateBody}) as ${elementType};
    return [refManager.getPublicAPI() as ${refsType}, render];
}`;

    const fullOutput = headlessDefsCode
        ? `${headlessDefsCode}\n\n${hydrateFunction}`
        : hydrateFunction;

    return {
        fragment: new RenderFragment(
            fullOutput,
            Imports.for(Import.ConstructContext, Import.RenderElementOptions)
                .plus(renderedHydrate.imports)
                .plus(refsManagerImport)
                .plus(headlessImportsAll),
            renderedHydrate.validations,
            renderedHydrate.refs,
        ),
    };
}
