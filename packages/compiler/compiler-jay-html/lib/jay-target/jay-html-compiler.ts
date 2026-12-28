import {
    Import,
    ImportName,
    Imports,
    ImportsFor,
    isEnumType,
    JayComponentType,
    JayPromiseType,
    JayErrorType,
    JayImportLink,
    JayType,
    JayTypeAlias,
    JayUnknown,
    FreeRefDecl,
    freeRefsAugmentedRefType,
    hoistFreeRefs,
    MainRuntimeModes,
    mergeRefsTrees,
    mkRef,
    mkRefsTree,
    nestRefs,
    RecursiveRegion,
    Ref,
    RefsTree,
    RenderFragment,
    RuntimeMode,
    WithValidations,
} from '@jay-framework/compiler-shared';
import { assignCoordinates, regionPageRef } from './assign-coordinates';
import { generateAllPhaseViewStateTypes } from '../contract/phase-type-generator';
import { ContractProp } from '../contract';
import { HTMLElement, NodeType } from 'node-html-parser';
import Node from 'node-html-parser/dist/nodes/node';
import {
    Accessor,
    parseAccessor,
    parseComponentPropExpression,
    parseCondition,
    parentParamList,
    parseStyleDeclarations,
    validationsOf,
    Variables,
} from '../expressions/expression-compiler';
import { camelCase } from '../case-utils';
import { pascalCase } from 'change-case';

import {
    JayHeadlessImports,
    JayHtmlHeadLink,
    JayHtmlNamespace,
    JayHtmlSourceFile,
} from './jay-html-source-file';
import {
    AsyncDirectiveType,
    AsyncDirectiveTypes,
    checkAsync,
    ensureSingleChildElement,
    isConditional,
    isForEach,
    isRecurse,
    isRecurseWithData,
    isWithData,
    getComponentName,
} from './jay-html-helpers';
import { generateTypes, typeImports } from './jay-html-compile-types';
import { Indent } from './indent';
import {
    elementNameToJayType,
    isComponentRef,
    optimizeRefs,
    ReferenceManagerTarget,
    RefNameGenerator,
    renderReferenceManager,
    renderRefsType,
} from './jay-html-compile-refs';
import { processImportedComponents, renderImports } from './jay-html-compile-imports';
import { tagToNamespace } from './tag-to-namespace';
import {
    attributesRequiresQuotes,
    BOOLEAN_ATTRIBUTE,
    BOOLEAN_PROPERTY,
    buildContractRefMap,
    expandContractType,
    filterContentNodes,
    isPreformatted,
    isBooleanMapping,
    isDirectiveAttribute,
    isValidationError,
    mergeContractStubRefs,
    parseAttributeBinding,
    parseTextBinding,
    PROPERTY,
    propertyMapping,
    resolveHeadlessImport,
    escapeForGrammar,
    escapeForJsString,
    findHtmlContentBindings,
    validateAsyncAccessor,
    validateForEachAccessor,
} from './jay-html-compiler-shared';
import { renderBridge, renderSandboxRoot } from './jay-html-compiler-bridge';
import { renderHydrate } from './jay-html-compiler-hydrate';
import { HoistedCreates } from './hoisted-creates';

export interface RecursiveRegionInfo {
    refName: string;
    hasRecurse: boolean;
    isInsideGuard: boolean; // true if inside forEach or conditional
}

/**
 * Represents a compiled headless component instance with inline template.
 * The render function and makeJayComponent call are emitted at module level,
 * and the page render function uses childComp to place it.
 */
export interface HeadlessInstanceDefinition {
    /** Symbol name for the component (e.g., "_HeadlessProductCard0") */
    componentSymbol: string;
    /** Render function name (e.g., "_headlessProductCard0Render") */
    renderFnName: string;
    /** The compiled render function body as a string */
    renderFnCode: string;
    /** The plugin component import name (e.g., "productCard"). Undefined for structural components (DL#162). */
    pluginComponentName?: string;
    /** Additional imports needed for the inline template */
    imports: Imports;
}

export interface RenderContext {
    variables: Variables;
    importedSymbols: Set<string>;
    indent: Indent;
    dynamicRef: boolean;
    importedSandboxedSymbols: Set<string>;
    refNameGenerator: RefNameGenerator;
    importerMode: RuntimeMode;
    namespaces: JayHtmlNamespace[];
    importedRefNameToRef: Map<string, Ref>;
    recursiveRegions: RecursiveRegionInfo[]; // Stack of recursive regions we're currently inside
    isInsideGuard: boolean; // Are we currently inside a forEach or conditional?
    insideFastForEach: boolean; // Are we inside a fast-phase (client-side) forEach?
    usedComponentImports: Set<string>; // Tracks which component/contract types are actually used
    headlessContractNames: Set<string>; // Contract names from headless imports (for <jay:contract-name> detection)
    headlessImports: JayHeadlessImports[]; // Full headless imports (for headless instance compilation)
    headlessInstanceDefs: HeadlessInstanceDefinition[]; // Accumulator for inline template definitions
    headlessInstanceCounter: { count: number }; // Shared counter for unique naming
    coordinateCounters: Map<string, number>;
    /** DL#282: create callbacks declared in the function being emitted; hydrate target only. */
    hoistedCreates?: HoistedCreates;
}

function renderFunctionDeclaration(preRenderType: string): string {
    return `export declare function render(options?: RenderElementOptions): ${preRenderType}`;
}

function renderTextNode(variables: Variables, node: Node, indent: Indent): RenderFragment {
    return parseTextBinding(node.innerText, variables, {
        preserveWhitespace: isPreformatted(node),
    }).map((_) => indent.firstLine + _);
}

export function tryRenderHtmlContentChild(
    childNodes: Node[],
    variables: Variables,
    indent: Indent,
): RenderFragment | null {
    const htmlContentBindings = findHtmlContentBindings(childNodes, variables);
    if (htmlContentBindings.length === 0) return null;

    if (childNodes.length !== 1 || childNodes[0].nodeType !== NodeType.TEXT_NODE) {
        return new RenderFragment('', Imports.none(), [
            `html-content binding {${htmlContentBindings[0]}} must be the sole child of its parent element, not mixed with sibling elements`,
        ]);
    }

    const text = (childNodes[0].innerText || '').trim();
    if (text !== `{${htmlContentBindings[0]}}`) {
        return new RenderFragment('', Imports.none(), [
            `html-content binding {${htmlContentBindings[0]}} must be the sole child of its parent element, not mixed with other content`,
        ]);
    }

    const accessor = parseAccessor(htmlContentBindings[0], variables);
    const accessorCode = accessor.render();
    return new RenderFragment(
        `${indent.firstLine}dh(${variables.currentVar} => ${accessorCode.rendered})`,
        Imports.for(Import.dynamicHtml).plus(accessorCode.imports),
        [...accessor.validations, ...accessorCode.validations],
    );
}

/**
 * Parse style attribute and return either cssText (for fully static) or style object (with dynamic bindings)
 */
function renderStyleAttribute(styleString: string, variables: Variables): RenderFragment {
    const parsed = parseStyleDeclarations(styleString, variables);
    // An invalid binding emits no style; the file fails compilation on its validations.
    const parseValidations = validationsOf(parsed);
    if (parseValidations.length > 0)
        return new RenderFragment('', Imports.none(), parseValidations);
    const { declarations, hasDynamic } = parsed;

    // If fully static, use cssText for optimization
    if (!hasDynamic) {
        return new RenderFragment(`style: {cssText: '${escapeForJsString(styleString)}'}`);
    }

    // Generate style object with dynamic and static properties
    const styleProps = declarations.map((decl) => {
        const propKey = decl.property.match(attributesRequiresQuotes)
            ? `"${decl.property}"`
            : decl.property;
        return decl.valueFragment.map((_) => `${propKey}: ${_}`);
    });

    // Combine all style properties into a single style object
    return styleProps
        .reduce(
            (prev, current) => RenderFragment.merge(prev, current, ', '),
            RenderFragment.empty(),
        )
        .map((_: string) => `style: {${_}}`);
}

export function renderAttributes(
    element: HTMLElement,
    { variables }: RenderContext,
): RenderFragment {
    let attributes = element.attributes;
    let renderedAttributes = [];
    Object.keys(attributes).forEach((attrName) => {
        const attrCanonical = attrName.toLowerCase();
        const attrKey = attrName.match(attributesRequiresQuotes) ? `"${attrName}"` : attrName;
        if (isDirectiveAttribute(attrCanonical)) return;
        if (attrCanonical === 'style') {
            renderedAttributes.push(renderStyleAttribute(attributes[attrName], variables));
        } else if (attrCanonical === 'class') {
            const classExpression = parseAttributeBinding(
                attrCanonical,
                attributes[attrName],
                variables,
            );
            renderedAttributes.push(classExpression.map((_) => `class: ${_}`));
        } else if (isBooleanMapping(attrCanonical) && attributes[attrName] === '') {
            renderedAttributes.push(new RenderFragment(`${attrKey}: ''`, Imports.none()));
        } else {
            const attributeExpression = parseAttributeBinding(
                attrCanonical,
                attributes[attrName],
                variables,
            );
            renderedAttributes.push(attributeExpression.map((_) => `${attrKey}: ${_}`));
        }
    });

    return renderedAttributes
        .reduce(
            (prev, current) => RenderFragment.merge(prev, current, ', '),
            RenderFragment.empty(),
        )
        .map((_: string) => `{${_}}`);
}

/** An attribute fragment the hydrate target keeps: it binds dynamically or reports an error (DL#296). */
function hasValidationsOrImport(fragment: RenderFragment, dynamicImport: ImportName): boolean {
    return fragment.validations.length > 0 || fragment.imports.has(dynamicImport);
}

/**
 * Render only dynamic attributes for the hydrate target.
 * Static attributes are already in the DOM from SSR — no need to set them again.
 * Only emits da(), dp(), ba() bindings, plus the validations of invalid bindings.
 */
export function renderDynamicAttributes(
    element: HTMLElement,
    { variables }: RenderContext,
): RenderFragment {
    const attributes = element.attributes;
    const renderedAttributes: RenderFragment[] = [];
    Object.keys(attributes).forEach((attrName) => {
        const attrCanonical = attrName.toLowerCase();
        const attrKey = attrName.match(attributesRequiresQuotes) ? `"${attrName}"` : attrName;
        if (isDirectiveAttribute(attrCanonical)) return;
        if (attrCanonical === 'style') {
            const styleFragment = renderStyleAttribute(attributes[attrName], variables);
            // Style property bindings compile to dynamic properties (dp), not dynamic attributes
            if (
                styleFragment.validations.length > 0 ||
                styleFragment.imports.has(Import.dynamicAttribute) ||
                styleFragment.imports.has(Import.dynamicProperty)
            ) {
                renderedAttributes.push(styleFragment);
            }
        } else if (attrCanonical === 'class') {
            const classExpression = parseAttributeBinding(
                attrCanonical,
                attributes[attrName],
                variables,
            );
            if (hasValidationsOrImport(classExpression, Import.dynamicAttribute)) {
                renderedAttributes.push(classExpression.map((_) => `class: ${_}`));
            }
        } else if (propertyMapping[attrCanonical]?.type === PROPERTY) {
            const attributeExpression = parseAttributeBinding(
                attrCanonical,
                attributes[attrName],
                variables,
            );
            if (hasValidationsOrImport(attributeExpression, Import.dynamicProperty)) {
                renderedAttributes.push(attributeExpression.map((_) => `${attrKey}: ${_}`));
            }
        } else if (propertyMapping[attrCanonical]?.type === BOOLEAN_PROPERTY) {
            const attrValue = attributes[attrName];
            if (attrValue !== '') {
                const attributeExpression = parseAttributeBinding(
                    attrCanonical,
                    attrValue,
                    variables,
                );
                if (hasValidationsOrImport(attributeExpression, Import.dynamicProperty)) {
                    renderedAttributes.push(attributeExpression.map((_) => `${attrKey}: ${_}`));
                }
            }
        } else if (propertyMapping[attrCanonical]?.type === BOOLEAN_ATTRIBUTE) {
            const attrValue = attributes[attrName];
            if (attrValue === '') {
                // Static boolean attribute — skip for hydration
            } else {
                const attributeExpression = parseAttributeBinding(
                    attrCanonical,
                    attrValue,
                    variables,
                );
                if (hasValidationsOrImport(attributeExpression, Import.booleanAttribute)) {
                    renderedAttributes.push(attributeExpression.map((_) => `${attrKey}: ${_}`));
                }
            }
        } else {
            const attributeExpression = parseAttributeBinding(
                attrCanonical,
                attributes[attrName],
                variables,
            );
            if (hasValidationsOrImport(attributeExpression, Import.dynamicAttribute)) {
                renderedAttributes.push(attributeExpression.map((_) => `${attrKey}: ${_}`));
            }
        }
    });

    return renderedAttributes
        .reduce(
            (prev, current) => RenderFragment.merge(prev, current, ', '),
            RenderFragment.empty(),
        )
        .map((_: string) => `{${_}}`);
}

export function renderElementRef(
    element: HTMLElement,
    { dynamicRef, variables, importedRefNameToRef, refNameGenerator }: RenderContext,
): RenderFragment {
    if (element.attributes.ref) {
        if (importedRefNameToRef.has(element.attributes.ref)) {
            const importedRef = importedRefNameToRef.get(element.attributes.ref);
            // Generate a unique constName for this imported ref using the ref name generator.
            // This ensures that refs with the same base name (e.g., "removeButton" in different
            // branches like lineItems.removeButton and coupon.removeButton) get unique variable
            // names. The full template path is the ref's identity so that distinct sibling refs
            // sharing a leaf tag name (e.g. form.firstName.input / form.email.input) in one scope
            // are not mistaken for the same ref and collapsed to one const name (DL#226).
            const uniqueConstName = refNameGenerator.newConstantName(
                importedRef.ref,
                variables,
                element.attributes.ref,
            );
            // Create a new ref with the unique constName so the declaration matches the usage
            // Set autoRef to false since this ref is explicitly used in the template
            // Use the full ref path from the template attribute as originalName for matching
            const refWithUniqueConstName = mkRef(
                importedRef.ref,
                element.attributes.ref, // Full path from template, e.g., "filters.filter2.categories.isSelected"
                uniqueConstName,
                importedRef.repeated,
                false, // Not autoRef - it's explicitly used in template
                importedRef.viewStateType,
                importedRef.elementType,
            );
            // Nest the ref based on its path (e.g., "cartPage.lineItems.removeButton" -> nested under cartPage.lineItems)
            const refPath = element.attributes.ref.split('.');
            // Remove the last element (the ref name itself) to get the nesting path
            const nestingPath = refPath.slice(0, -1);
            const nestedRefs = nestRefs(
                nestingPath,
                new RenderFragment(
                    '',
                    Imports.none(),
                    [],
                    mkRefsTree([refWithUniqueConstName], {}),
                ),
            );
            return new RenderFragment(
                `${uniqueConstName}()`,
                nestedRefs.imports,
                nestedRefs.validations,
                nestedRefs.refs,
            );
        }
        let originalName = element.attributes.ref;
        let refName = camelCase(originalName);
        let constName = refNameGenerator.newConstantName(refName, variables);
        let refs = mkRefsTree(
            [
                mkRef(
                    refName,
                    originalName,
                    constName,
                    dynamicRef,
                    false,
                    variables.currentType,
                    elementNameToJayType(element),
                ),
            ],
            {},
        );
        return new RenderFragment(`${constName}()`, Imports.none(), [], refs);
    } else return RenderFragment.empty();
}

/**
 * Coerce a static (non-`{expr}`) component-prop attribute value to its declared contract dataType
 * (DL#196). A static attribute is plain text, so the expression grammar always yields a quoted
 * string (or a bare number for all-digit text) — which is wrong for enum/number/boolean props.
 * Returns the coerced TypeScript source, or `undefined` to leave the parsed value as-is (string
 * props, unknown types, or a value that isn't a valid member/literal of the declared type — the
 * latter is left for value-level validation, a separate concern).
 */
function coerceStaticComponentProp(value: string, expectedType?: JayType): string | undefined {
    if (!expectedType) return undefined;
    if (isEnumType(expectedType)) {
        return expectedType.values.includes(value)
            ? `${expectedType.alias ?? expectedType.name}.${value}`
            : undefined;
    }
    if (expectedType.name === 'number') {
        return /^-?\d+(\.\d+)?$/.test(value) ? value : undefined;
    }
    if (expectedType.name === 'boolean') {
        if (value === 'true') return 'true';
        if (value === 'false') return 'false';
        return undefined;
    }
    return undefined;
}

/**
 * DL#241: reserved prop carrying the enclosing scope's ViewState into a headless region whose
 * body binds `$parent`. Mirrors `PARENT_CONTEXT_PROP` in `@jay-framework/component`.
 */
export const PARENT_CONTEXT_PROP = '__parentContext';

/**
 * DL#241: a region body may climb one scope (`$parent.x` → the scope enclosing the `<jay:X>` tag).
 * Climbing past it is not supported — the synthetic parent the runtime builds has no chain.
 */
export function regionParentDepthValidations(contractName: string, parentDepth: number): string[] {
    return parentDepth > 1
        ? [
              `<jay:${contractName}> body uses $parent ${parentDepth} levels up; a region body can only reach the scope enclosing the <jay:${contractName}> tag ($parent.x)`,
          ]
        : [];
}

export function renderChildCompProps(
    element: HTMLElement,
    { variables }: RenderContext,
    contractProps?: ContractProp[],
    parentContextVar?: string,
): RenderFragment {
    let attributes = element.attributes;
    let props = [];
    let isPropsDirectAssignment: boolean = false;
    let imports = Imports.none();
    // Build a lookup map for contract prop types (if available)
    const propTypeMap = contractProps
        ? new Map(contractProps.map((p) => [p.name, p.dataType]))
        : undefined;
    Object.keys(attributes).forEach((attrName) => {
        let attrCanonical = attrName.toLowerCase();
        let attrKey = attrName.match(attributesRequiresQuotes) ? `"${attrName}"` : attrName;
        if (
            attrCanonical === 'if' ||
            attrCanonical === 'foreach' ||
            attrCanonical === 'trackby' ||
            attrCanonical === 'jay-coordinate-base' ||
            attrCanonical === 'jay-scope' ||
            // DL#231 — editing-policy marker on a region tag is a bare directive, never a component prop.
            attrCanonical === 'jay-policy'
        )
            return;
        if (attrCanonical === 'props') {
            isPropsDirectAssignment = true;
        }
        if (attrCanonical === 'ref') {
            return;
        } else {
            const rawValue = attributes[attrName];
            const isStatic = !rawValue.includes('{');
            let prop = parseComponentPropExpression(escapeForGrammar(rawValue), variables);
            // Use contract prop name when available (case-insensitive match) so that
            // HTML-parser lowercased attributes (e.g. productid) map to contract names (e.g. productId)
            const outputKey =
                contractProps?.find((p) => p.name.toLowerCase() === attrCanonical)?.name ?? attrKey;
            const expectedType = propTypeMap?.get(attrName) ?? propTypeMap?.get(outputKey);
            // Static-value coercion (DL#196): a static attribute is plain text, so the grammar
            // produces a quoted string (or bare number) regardless of the prop's declared type.
            // Coerce it to the declared dataType — enum member, number, or boolean literal — so
            // the value lands as the right TypeScript type (e.g. `Status.success`, not `'success'`;
            // `true`, not `'true'`). Dynamic `{expr}` bindings already carry their source's type and
            // are left untouched.
            const coerced = isStatic
                ? coerceStaticComponentProp(rawValue.trim(), expectedType)
                : undefined;
            if (coerced !== undefined) {
                prop = prop.map(() => coerced);
            } else if (
                expectedType &&
                expectedType.name === 'string' &&
                /^\d+$/.test(prop.rendered)
            ) {
                // declared string but the number heuristic already produced a bare literal — re-quote
                prop = prop.map((_) => `'${_}'`);
            }
            props.push(prop.map((_) => `${outputKey}: ${_}`));
        }
    });

    // DL#241: hand the enclosing scope to a region whose body binds `$parent`.
    if (parentContextVar)
        props.push(
            new RenderFragment(`${PARENT_CONTEXT_PROP}: ${parentContextVar}`, Imports.none()),
        );

    if (isPropsDirectAssignment) {
        let prop = parseComponentPropExpression(escapeForGrammar(attributes.props), variables);
        return RenderFragment.merge(prop, new RenderFragment('', imports, []));
    } else {
        return props
            .reduce(
                (prev, current) => RenderFragment.merge(prev, current, ', '),
                RenderFragment.empty(),
            )
            .map((_: string) => `({${_}})`);
    }
}

export function renderChildCompRef(
    element: HTMLElement,
    { dynamicRef, variables, refNameGenerator, importedRefNameToRef }: RenderContext,
    componentName: string,
): RenderFragment {
    if (importedRefNameToRef.has(element.attributes.ref)) {
        const importedRef = importedRefNameToRef.get(element.attributes.ref);
        // Generate a unique constName for this imported ref using the ref name generator.
        // This ensures that refs with the same base name get unique variable names. The full
        // template path is the ref's identity so that distinct sibling refs sharing a leaf tag
        // name in one scope are not collapsed to one const name (DL#226).
        const uniqueConstName = refNameGenerator.newConstantName(
            importedRef.ref,
            variables,
            element.attributes.ref,
        );
        // Create a new ref with the unique constName so the declaration matches the usage
        // Set autoRef to false since this ref is explicitly used in the template
        // Use the full ref path from the template attribute as originalName for matching
        const refWithUniqueConstName = mkRef(
            importedRef.ref,
            element.attributes.ref, // Full path from template, e.g., "filters.filter2.categories.isSelected"
            uniqueConstName,
            importedRef.repeated,
            false, // Not autoRef - it's explicitly used in template
            importedRef.viewStateType,
            importedRef.elementType,
        );
        // Nest the ref based on its path (e.g., "cartPage.lineItems.removeButton" -> nested under cartPage.lineItems)
        const refPath = element.attributes.ref.split('.');
        // Remove the last element (the ref name itself) to get the nesting path
        const nestingPath = refPath.slice(0, -1);
        const nestedRefs = nestRefs(
            nestingPath,
            new RenderFragment('', Imports.none(), [], mkRefsTree([refWithUniqueConstName], {})),
        );
        return new RenderFragment(
            `${uniqueConstName}()`,
            nestedRefs.imports,
            nestedRefs.validations,
            nestedRefs.refs,
        );
    }
    let originalName = element.attributes.ref || refNameGenerator.newAutoRefNameGenerator();
    let refName = camelCase(originalName);
    let constName = refNameGenerator.newConstantName(refName, variables);
    let refs = mkRefsTree(
        [
            mkRef(
                refName,
                originalName,
                constName,
                dynamicRef,
                !element.attributes.ref,
                variables.currentType,
                new JayComponentType(componentName, []),
            ),
        ],
        {},
    );
    return new RenderFragment(`${constName}()`, Imports.for(), [], refs);
}

/**
 * DL#282: render an element ignoring its own `if` / `forEach` directive — the body of a create
 * callback, exactly as the enclosing `c(...)` / `forEach(...)` would render it.
 */
export function renderElementBody(element: HTMLElement, context: RenderContext): RenderFragment {
    return renderNode(element, context, true);
}

export function renderNode(
    node: Node,
    context: RenderContext,
    ignoreDirectives: boolean = false,
): RenderFragment {
    let { variables, importedSandboxedSymbols, indent, importerMode } = context;

    function de(
        tagName: string,
        attributes: RenderFragment,
        children: RenderFragment,
        ref: RenderFragment,
        currIndent: Indent = indent,
    ): RenderFragment {
        const refWithPrefixComma = ref.rendered.length ? `, ${ref.rendered}` : '';
        const tagFunc = tagToNamespace(tagName, true, context.namespaces);
        return new RenderFragment(
            `${currIndent.firstLine}${tagFunc.elementFunction}('${tagFunc.tag}', ${attributes.rendered}, [${children.rendered}${currIndent.lastLine}]${refWithPrefixComma})`,
            children.imports
                .plus(Import.dynamicElement)
                .plus(attributes.imports)
                .plus(ref.imports)
                .plus(tagFunc.import),
            [...attributes.validations, ...children.validations, ...ref.validations],
            mergeRefsTrees(attributes.refs, children.refs, ref.refs),
            [...attributes.recursiveRegions, ...children.recursiveRegions, ...ref.recursiveRegions],
            // DL#193: carry the deepest `$parent` climb up so scope-switch rules can force it.
            Math.max(attributes.parentDepth, children.parentDepth, ref.parentDepth),
        );
    }

    function e(
        tagName: string,
        attributes: RenderFragment,
        children: RenderFragment,
        ref: RenderFragment,
        currIndent: Indent = indent,
    ): RenderFragment {
        const refWithPrefixComma = ref.rendered.length ? `, ${ref.rendered}` : '';
        const tagFunc = tagToNamespace(tagName, false, context.namespaces);
        return new RenderFragment(
            `${currIndent.firstLine}${tagFunc.elementFunction}('${tagFunc.tag}', ${attributes.rendered}, [${children.rendered}${currIndent.lastLine}]${refWithPrefixComma})`,
            children.imports
                .plus(Import.element)
                .plus(attributes.imports)
                .plus(ref.imports)
                .plus(tagFunc.import),
            [...attributes.validations, ...children.validations, ...ref.validations],
            mergeRefsTrees(attributes.refs, children.refs, ref.refs),
            [...attributes.recursiveRegions, ...children.recursiveRegions, ...ref.recursiveRegions],
            // DL#193: carry the deepest `$parent` climb up so scope-switch rules can force it.
            Math.max(attributes.parentDepth, children.parentDepth, ref.parentDepth),
        );
    }

    function renderHtmlElement(htmlElement: HTMLElement, newContext: RenderContext) {
        // Check for component (jay:ComponentName or legacy ComponentName syntax)
        const componentMatch = getComponentName(
            htmlElement.rawTagName,
            newContext.importedSymbols,
            newContext.headlessContractNames,
        );
        if (componentMatch !== null) {
            if (componentMatch.kind === 'headless-instance') {
                // Keyed headless components merge into the page — they cannot be used as inline <jay:> elements
                const keyedImport = newContext.headlessImports.find(
                    (h) => h.key && h.contractName === componentMatch!.name.toLowerCase(),
                );
                if (keyedImport) {
                    return new RenderFragment('', Imports.none(), [
                        `<jay:${componentMatch.name}> cannot be used as an inline element because it was imported with key="${keyedImport.key}". ` +
                            `Keyed headless components merge their ViewState into the page — use {${keyedImport.key}.fieldName} bindings instead, ` +
                            `or remove the key to use it as an inline instance.`,
                    ]);
                }
                return renderHeadlessInstance(htmlElement, newContext, componentMatch.name);
            }

            // Check if the tag name matches a keyed headless import's key (agent mistake: using key as tag)
            const keyedByName = newContext.headlessImports.find(
                (h) => h.key && h.key === componentMatch!.name,
            );
            if (keyedByName) {
                return new RenderFragment('', Imports.none(), [
                    `<jay:${componentMatch.name}> cannot be used as an inline element because it was imported with key="${keyedByName.key}". ` +
                        `Keyed headless components merge their ViewState into the page — use {${keyedByName.key}.fieldName} bindings instead. ` +
                        `For inline usage, remove the key and use <jay:${keyedByName.contractName}>.`,
                ]);
            }

            if (componentMatch.kind === 'unknown') {
                return new RenderFragment('', Imports.none(), [
                    `<jay:${componentMatch.name}> does not match any imported headless contract or headful component.`,
                ]);
            }

            return renderNestedComponent(htmlElement, newContext, componentMatch.name);
        }

        // Check if this element defines a recursive region
        let contextForChildren = newContext;
        let currentRegion: RecursiveRegionInfo | null = null;
        if (htmlElement.hasAttribute('ref')) {
            const refName = htmlElement.getAttribute('ref');
            currentRegion = {
                refName,
                hasRecurse: false,
                isInsideGuard: newContext.isInsideGuard,
            };
            contextForChildren = {
                ...newContext,
                recursiveRegions: [...newContext.recursiveRegions, currentRegion],
            };
        }

        let childNodes = filterContentNodes(node.childNodes, true);

        const htmlContentChild = tryRenderHtmlContentChild(
            childNodes,
            contextForChildren.variables,
            contextForChildren.indent.child().noFirstLineBreak(),
        );
        if (htmlContentChild) {
            let attributes = renderAttributes(htmlElement, contextForChildren);
            let renderedRef = renderElementRef(htmlElement, contextForChildren);
            return e(
                htmlElement.rawTagName,
                attributes,
                htmlContentChild,
                renderedRef,
                newContext.indent,
            );
        }

        let childIndent = contextForChildren.indent.child();
        if (childNodes.length === 1 && childNodes[0].nodeType === NodeType.TEXT_NODE)
            childIndent = childIndent.noFirstLineBreak();

        let needDynamicElement = childNodes
            .map(
                (_) =>
                    isConditional(_) ||
                    isForEach(_) ||
                    isRecurseWithData(_) ||
                    isWithData(_) ||
                    checkAsync(_).isAsync,
            )
            .reduce((prev, current) => prev || current, false);

        let childRenders =
            childNodes.length === 0
                ? RenderFragment.empty()
                : childNodes
                      .map((_) => renderNode(_, contextForChildren))
                      .reduce(
                          (prev, current) => RenderFragment.merge(prev, current, ',\n'),
                          RenderFragment.empty(),
                      )
                      .map((children) =>
                          childIndent.firstLineBreak
                              ? `\n${children}\n${contextForChildren.indent.firstLine}`
                              : children,
                      );

        let attributes = renderAttributes(htmlElement, contextForChildren);
        let renderedRef = renderElementRef(htmlElement, contextForChildren);

        let result: RenderFragment;
        if (needDynamicElement)
            result = de(
                htmlElement.rawTagName,
                attributes,
                childRenders,
                renderedRef,
                newContext.indent,
            );
        else
            result = e(
                htmlElement.rawTagName,
                attributes,
                childRenders,
                renderedRef,
                newContext.indent,
            );

        // If this element has a ref that contains recursion, extract it to a function
        if (currentRegion && currentRegion.hasRecurse) {
            const functionName = `renderRecursiveRegion_${currentRegion.refName}`;
            const recursiveRegion: RecursiveRegion = {
                refName: currentRegion.refName,
                renderedContent: result.rendered,
                viewStateType: contextForChildren.variables.currentType.name,
            };

            // Replace the inline element with a function call (no parameters)
            const functionCall = `${newContext.indent.firstLine}${functionName}()`;

            result = new RenderFragment(
                functionCall,
                result.imports.plus(Import.baseJayElement),
                result.validations,
                result.refs,
                [...result.recursiveRegions, recursiveRegion],
                result.parentDepth,
            );
        }

        return result;
    }

    function c(
        renderedCondition: RenderFragment,
        childElement: RenderFragment,
        hoistedCreate?: string,
    ) {
        const create = hoistedCreate ?? `\n() => ${childElement.rendered}\n${indent.firstLine}`;
        return new RenderFragment(
            `${indent.firstLine}c(${renderedCondition.rendered}, ${create})`,
            Imports.merge(childElement.imports, renderedCondition.imports).plus(Import.conditional),
            [...renderedCondition.validations, ...childElement.validations],
            mergeRefsTrees(renderedCondition.refs, childElement.refs),
            [...renderedCondition.recursiveRegions, ...childElement.recursiveRegions],
            // DL#193: `if` is not a data-scope switch — it re-runs its body on every parent
            // update at runtime, so the residual `$parent` depth passes through unchanged.
            Math.max(renderedCondition.parentDepth, childElement.parentDepth),
        );
    }

    function renderForEach(
        renderedForEach: RenderFragment,
        collectionVariables: Variables,
        trackBy: string,
        childElement: RenderFragment,
        hoistedCreate?: string,
    ) {
        // DL#193 Capability A: if the item body binds `{$parent.…}` (parentDepth > 0), this
        // forEach is the scope it climbs *out of* — emit `dependsOnParent: true` so the runtime
        // weakens its keyed gates and re-runs item leaves when the parent changes. The residual
        // depth for enclosing scopes drops by one (this forEach consumed one climb); the
        // collection getter runs in the enclosing scope, so its own depth passes through.
        const dependsOnParent = childElement.parentDepth > 0;
        const residualParentDepth = Math.max(
            renderedForEach.parentDepth,
            Math.max(0, childElement.parentDepth - 1),
        );
        const create =
            hoistedCreate ??
            `(${collectionVariables.currentVar}: ${collectionVariables.currentType.name}) => {
${indent.curr}return ${childElement.rendered}}`;
        return new RenderFragment(
            `${indent.firstLine}forEach(${renderedForEach.rendered}, ${create}, '${trackBy}'${dependsOnParent ? ', true' : ''})`,
            childElement.imports.plus(Import.forEach),
            [...renderedForEach.validations, ...childElement.validations],
            childElement.refs,
            [...renderedForEach.recursiveRegions, ...childElement.recursiveRegions],
            residualParentDepth,
        );
    }

    function renderAsync(
        asyncType: AsyncDirectiveType,
        getPromiseFragment: RenderFragment,
        childElement: RenderFragment,
        resolvedGenericTypes: string,
    ) {
        return new RenderFragment(
            `${indent.firstLine}${asyncType.name}${resolvedGenericTypes}(${getPromiseFragment.rendered}, () => ${childElement.rendered.trim()})`,
            childElement.imports.plus(asyncType.import),
            [...getPromiseFragment.validations, ...childElement.validations],
            childElement.refs,
            [...getPromiseFragment.recursiveRegions, ...childElement.recursiveRegions],
            // DL#193: `when`/async is a data-scope switch; it re-runs its body on every parent
            // update at runtime (no flag needed), and the residual `$parent` depth drops by one.
            Math.max(getPromiseFragment.parentDepth, Math.max(0, childElement.parentDepth - 1)),
        );
    }

    function renderNestedComponent(
        htmlElement: HTMLElement,
        newContext: RenderContext,
        componentName: string,
    ): RenderFragment {
        let propsGetterAndRefs = renderChildCompProps(htmlElement, newContext);
        let renderedRef = renderChildCompRef(htmlElement, newContext, componentName);
        if (renderedRef.rendered !== '') renderedRef = renderedRef.map((_) => ', ' + _);
        let getProps = `(${newContext.variables.currentVar}: ${newContext.variables.currentType.name}) => ${propsGetterAndRefs.rendered}`;
        if (importedSandboxedSymbols.has(componentName) || importerMode === RuntimeMode.MainSandbox)
            return new RenderFragment(
                `${newContext.indent.firstLine}secureChildComp(${componentName}, ${getProps}${renderedRef.rendered})`,
                Imports.for(Import.secureChildComp)
                    .plus(propsGetterAndRefs.imports)
                    .plus(renderedRef.imports),
                propsGetterAndRefs.validations,
                renderedRef.refs,
            );
        else
            return new RenderFragment(
                `${newContext.indent.firstLine}childComp(${componentName}, ${getProps}${renderedRef.rendered})`,
                Imports.for(Import.childComp)
                    .plus(propsGetterAndRefs.imports)
                    .plus(renderedRef.imports),
                propsGetterAndRefs.validations,
                renderedRef.refs,
            );
    }

    function renderHeadlessInstance(
        htmlElement: HTMLElement,
        newContext: RenderContext,
        contractName: string,
    ): RenderFragment {
        // Find the matching headless import
        const headlessResult = resolveHeadlessImport(contractName, newContext.headlessImports);
        if (isValidationError(headlessResult)) return headlessResult;
        const headlessImport = headlessResult;

        // Generate unique names for this instance
        const idx = newContext.headlessInstanceCounter.count++;
        const pascal = pascalCase(contractName);
        const componentSymbol = `_Headless${pascal}${idx}`;
        const renderFnName = `_headless${pascal}${idx}Render`;
        const pluginComponentName = headlessImport.codeLink.names[0].name;

        // Type names for the inline component
        const interactiveViewStateType = `${pascal}InteractiveViewState`;
        const refsTypeName = `${pascal}Refs`;
        const elementType = `_Headless${pascal}${idx}Element`;
        const renderType = `_Headless${pascal}${idx}ElementRender`;
        const preRenderType = `_Headless${pascal}${idx}ElementPreRender`;

        // Track that InteractiveViewState is used (so it gets imported)
        newContext.usedComponentImports.add(interactiveViewStateType);

        // Add InteractiveViewState to the contract link's names if not already present
        // (needed so the import filtering keeps it)
        for (const link of headlessImport.contractLinks) {
            if (!link.names.some((n) => n.name === interactiveViewStateType)) {
                link.names.push({ name: interactiveViewStateType, type: JayUnknown });
            }
        }

        // Compile inline template children against the component's ViewState.
        const componentVariables = new Variables(headlessImport.rootType, newContext.variables);
        const childIndent = newContext.indent.child(false);

        const childNodes = filterContentNodes(htmlElement.childNodes);

        let inlineBody: RenderFragment;
        if (childNodes.length === 0) {
            inlineBody = new RenderFragment(
                '',
                Imports.none(),
                [
                    `Headless component instance <jay:${contractName}> must have inline template content`,
                ],
                mkRefsTree([], {}),
            );
        } else {
            // Build ref map from contract refs for inline template compilation
            const instanceRefMap = buildContractRefMap(headlessImport.refs);

            // Compile each child against the component's ViewState
            // Exclude the component's own code link name from importedSymbols to prevent
            // HTML tags like <header> from being mistaken for the component import "header".
            const childImportedSymbols = new Set(newContext.importedSymbols);
            childImportedSymbols.delete(pluginComponentName);
            const childContext: RenderContext = {
                ...newContext,
                variables: componentVariables,
                importedSymbols: childImportedSymbols,
                indent: childIndent,
                importedRefNameToRef: instanceRefMap,
                recursiveRegions: [],
                isInsideGuard: false,
                insideFastForEach: false,
                // Each inline template compiles into its OWN `_headless…Render` function, so its ref
                // const names (`refCardAction`) are function-local. Give it a fresh generator so two
                // instances of the same contract don't dedup across the boundary (`refCardAction` in
                // both, not `refCardAction` / `refCardAction2`).
                refNameGenerator: new RefNameGenerator(),
                // DL#193 Phase 3: an instance's OWN template refs are always single — the instance is
                // one unit. When the instance is repeated at the usage site (inside a forEach), that
                // collection-ness is captured by the page-level ref manager collecting the instances,
                // not by the instance's inner refs. Reset `dynamicRef` so forwarded inner refs (e.g.
                // `<jay:Counter ref="cta">`) stay single here; contract-declared refs already use the
                // stub's `repeated` flag via importedRefNameToRef, so they are unaffected.
                dynamicRef: false,
                // Pass headless contract names through so nested headless instances
                // inside headfull FS component templates can be detected (DL#123)
                headlessContractNames: newContext.headlessContractNames,
                // DL#282: this template is its own function; the page's hoisted consts are out of scope.
                hoistedCreates: undefined,
            };

            const renderedChildren = childNodes
                .map((_) => renderNode(_, childContext))
                .reduce(
                    (prev, current) => RenderFragment.merge(prev, current, ',\n'),
                    RenderFragment.empty(),
                );

            // When the inline template has multiple children, wrap them in a div
            // so the arrow function returns a single element expression
            if (childNodes.length > 1) {
                inlineBody = new RenderFragment(
                    `${childIndent.firstLine}de('div', {}, [\n${renderedChildren.rendered}\n])`,
                    renderedChildren.imports.plus(Import.dynamicElement),
                    renderedChildren.validations,
                    renderedChildren.refs,
                    renderedChildren.recursiveRegions,
                    // DL#193 Capability A: preserve the deepest `$parent` climb so the usage site
                    // still weakens gates when instance content spans multiple root children.
                    renderedChildren.parentDepth,
                );
            } else {
                inlineBody = renderedChildren;
            }
        }

        const { originalName: refOriginalName, autoRef: isAutoRef } = regionPageRef(
            htmlElement.attributes.ref,
            contractName,
            () => newContext.refNameGenerator.newAutoRefNameGenerator(),
        );
        const refRefName = camelCase(refOriginalName);

        // DL#198 — free refs: region-body element refs NOT declared by the region's contract. They are
        // re-emitted on the region boundary as typed event sources (`refs.<regionRef>.<freeRef>.<domEvent>`).
        // Collected recursively so a free ref nested inside the region's own forEach (Case 2) is captured too;
        // `repeated` marks those so the page exposes them as an elementCollection.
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
        collectFreeRefs(inlineBody.refs);
        const freeRefNames = freeRefDecls.map((f) => f.name);

        // Merge contract ref stubs into inline template refs (DL#138), then hoist any free refs that live in
        // the region's own forEach up to the top level so the region's public API exposes them flat — the
        // page-side driver reads `freeRefs[name]` by name (DL#198 Case 2).
        const mergedRefs = hoistFreeRefs(
            mergeContractStubRefs(inlineBody.refs, headlessImport.refs),
            new Set(freeRefNames),
        );
        const { renderedRefsManager, refsManagerImport } = renderReferenceManager(
            mergedRefs,
            ReferenceManagerTarget.element,
        );

        // Build coordinate key: use explicit ref if present, otherwise auto-generate with AR prefix.
        // Must match assignCoordinates' naming (AR0, AR1, ...) so the element target's
        // __headlessInstances keys align with the dev server's discovery pipeline.
        const explicitRef = htmlElement.attributes.ref;
        let coordinateRef: string;
        if (explicitRef) {
            coordinateRef = explicitRef;
        } else {
            const counterKey = contractName;
            const localIndex = newContext.coordinateCounters.get(counterKey) ?? 0;
            newContext.coordinateCounters.set(counterKey, localIndex + 1);
            coordinateRef = `AR${localIndex}`;
        }

        // For static instances: string key from jay-coordinate-base (DL#126).
        // For forEach instances: factory function using dataIds.
        const isInsideForEach = newContext.insideFastForEach;
        const coordinateSuffix = `${contractName}:${coordinateRef}`;
        const instanceCoordBase = htmlElement.getAttribute('jay-coordinate-base');
        const coordinateKey = isInsideForEach
            ? undefined // will use factory
            : instanceCoordBase || coordinateSuffix;

        const coordinateArg = isInsideForEach
            ? `(dataIds) => [...dataIds, '${coordinateSuffix}'].toString()`
            : `'${coordinateKey}'`;
        // DL#196: a no-code (structural) region is backed by the synthesized passthrough — no imported
        // logic module, so it uses `makePassthroughHeadlessInstanceComponent(render, coord)` (2 args).
        // A coded region uses `makeHeadlessInstanceComponent(render, logic, coord)`.
        // DL#198 — pass the region's free-ref names so the factory exposes them as boundary event sources.
        const freeRefsArg =
            freeRefNames.length > 0
                ? `\n    [${freeRefNames.map((r) => `'${r}'`).join(', ')}],`
                : '';
        const componentDefCode = headlessImport.structural
            ? `const ${componentSymbol} = makePassthroughHeadlessInstanceComponent(
    ${renderFnName},
    ${coordinateArg},${freeRefsArg}
);`
            : `const ${componentSymbol} = makeHeadlessInstanceComponent(
    ${renderFnName},
    ${pluginComponentName},
    ${coordinateArg},${freeRefsArg}
);`;

        // Generate type aliases and render function code
        const renderFnCode = `
// Inline template for headless component: ${contractName} #${idx}
type ${elementType} = JayElement<${interactiveViewStateType}, ${refsTypeName}>;
type ${renderType} = RenderElement<${interactiveViewStateType}, ${refsTypeName}, ${elementType}>;
type ${preRenderType} = [${refsTypeName}, ${renderType}];

function ${renderFnName}(options?: RenderElementOptions): ${preRenderType} {
    ${renderedRefsManager}
    const render = (viewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
${inlineBody.rendered}
        ) as ${elementType};
    return [refManager.getPublicAPI() as ${refsTypeName}, render];
}

${componentDefCode}`;

        // Accumulate the definition.
        newContext.headlessInstanceDefs.push({
            componentSymbol,
            renderFnName,
            renderFnCode,
            pluginComponentName: headlessImport.structural ? undefined : pluginComponentName,
            imports: inlineBody.imports.plus(refsManagerImport),
        });

        // Generate props getter (from parent ViewState to component props)
        const outerVar = newContext.variables.currentVar;
        let propsGetterAndRefs = renderChildCompProps(
            htmlElement,
            newContext,
            headlessImport.contract?.props,
            inlineBody.parentDepth > 0 ? outerVar : undefined,
        );
        let getProps = `(${outerVar}: ${newContext.variables.currentType.name}) => ${propsGetterAndRefs.rendered}`;

        // Generate ref for the headless instance using contract types directly.
        const refConstName = newContext.refNameGenerator.newConstantName(
            refRefName,
            newContext.variables,
        );
        const isRepeated = newContext.dynamicRef;
        const contractRefType = isRepeated ? `${pascal}RepeatedRefs` : `${pascal}Refs`;
        // Ensure contract ref type is imported
        for (const link of headlessImport.contractLinks) {
            if (!link.names.some((n) => n.name === contractRefType)) {
                link.names.push({ name: contractRefType, type: JayUnknown });
            }
        }
        newContext.usedComponentImports.add(contractRefType);
        // DL#198 (design point 3) — augment the page-side region ref type with its free refs so
        // `refs.<regionRef>.<freeRef>` is typed as an element proxy. The proxies' viewState types are
        // imported from the contract module alongside the contract ref type.
        const augmented = freeRefsAugmentedRefType(contractRefType, freeRefDecls, isRepeated);
        if (freeRefDecls.length > 0) {
            for (const f of freeRefDecls) {
                if (!f.viewStateType) continue;
                for (const link of headlessImport.contractLinks) {
                    if (!link.names.some((n) => n.name === f.viewStateType)) {
                        link.names.push({ name: f.viewStateType, type: JayUnknown });
                    }
                }
                newContext.usedComponentImports.add(f.viewStateType);
            }
        }
        const instanceRef = mkRef(
            refRefName,
            refOriginalName,
            refConstName,
            isRepeated,
            isAutoRef,
            newContext.variables.currentType,
            new JayTypeAlias(augmented.type),
            // DL#198 — declare free refs on the page-side region ref so renderReferenceManager emits the
            // per-region FreeReferenceManager (with per-free-ref `repeated` driving element vs collection).
            freeRefDecls.length > 0 ? freeRefDecls : undefined,
        );
        const instanceRefsTree = mkRefsTree([instanceRef], {});
        let renderedRef = new RenderFragment(
            `${refConstName}()`,
            Imports.for(),
            [],
            instanceRefsTree,
        );
        if (renderedRef.rendered !== '') renderedRef = renderedRef.map((_) => ', ' + _);

        // DL#198 Design D — hand the page-side FreeReferenceManager (declared in the ref manager block as
        // `${refConstName}FreeRefManager` and registered via setFreeRefManager) to childComp so it drives
        // the region's free refs at mount. Only when the region carries free refs.
        const freeRefManagerArg = freeRefNames.length > 0 ? `, ${refConstName}FreeRefManager` : '';

        // Return childComp call for the page render function
        let childCompImports = Imports.for(Import.childComp)
            .plus(propsGetterAndRefs.imports)
            .plus(renderedRef.imports)
            .plus(Import.ConstructContext)
            .plus(
                headlessImport.structural
                    ? Import.makePassthroughHeadlessInstanceComponent
                    : Import.makeHeadlessInstanceComponent,
            );
        // DL#198 (design point 3) — the augmented region ref type uses element proxies in the ElementRefs
        // interface; ensure they are imported (renderRefsType skips them on the type-alias branch).
        if (augmented.needsElementProxy)
            childCompImports = childCompImports.plus(Import.HTMLElementProxy);
        if (augmented.needsCollectionProxy)
            childCompImports = childCompImports.plus(Import.HTMLElementCollectionProxy);
        return new RenderFragment(
            `${newContext.indent.firstLine}childComp(${componentSymbol}, ${getProps}${renderedRef.rendered}${freeRefManagerArg})`,
            childCompImports,
            [
                ...propsGetterAndRefs.validations,
                ...inlineBody.validations,
                ...regionParentDepthValidations(contractName, inlineBody.parentDepth),
                ...renderedRef.validations,
            ],
            renderedRef.refs,
        );
    }

    if (ignoreDirectives) return renderHtmlElement(node as HTMLElement, context);

    if (node.nodeType === NodeType.ELEMENT_NODE && (node as HTMLElement).tagName === 'STYLE') {
        const css = escapeForJsString((node as HTMLElement).text);
        return new RenderFragment(
            `${indent.firstLine}e('style', {}, ['${css}'])`,
            Imports.for(Import.element),
        );
    }

    switch (node.nodeType) {
        case NodeType.TEXT_NODE:
            return renderTextNode(variables, node, indent);
        case NodeType.ELEMENT_NODE:
            let htmlElement = node as HTMLElement;
            // if (isForEach(htmlElement)) dynamicRef = true;

            if (isWithData(htmlElement)) {
                // Handle <with-data accessor="expression"> element
                const accessor = htmlElement.getAttribute('accessor');

                if (!accessor) {
                    return new RenderFragment('', Imports.none(), [
                        '<with-data> element must have an "accessor" attribute',
                    ]);
                }

                // Parse the accessor to get the new context type
                const accessorExpr = parseAccessor(accessor, variables);

                // Use cached child variables for the accessor path
                // This ensures that multiple with-data blocks with the same accessor
                // share the same Variables instance and thus share ref names
                const newVariables = variables.childVariableForWithData(accessorExpr);

                // Render children (not the with-data element itself) with new context
                const childNodes = filterContentNodes(htmlElement.childNodes);

                if (childNodes.length !== 1) {
                    return new RenderFragment('', Imports.none(), [
                        `<with-data> element must have exactly one child element, but found ${childNodes.length}`,
                    ]);
                }

                const childElement = renderNode(childNodes[0], {
                    ...context,
                    variables: newVariables,
                    indent: indent,
                });

                // Generate accessor function for withData
                const accessorFunction = `(${variables.currentVar}: ${variables.currentType.name}) => ${accessorExpr.render().rendered}`;

                // Nest refs under the accessor path (e.g., refs inside <with-data accessor="tree">
                // should be nested under the "tree" key)
                const nestedChildElement = nestRefs(accessorExpr.terms, childElement);

                // Wrap in withData call
                return new RenderFragment(
                    `${indent.firstLine}withData(${accessorFunction}, () => ${nestedChildElement.rendered})`,
                    nestedChildElement.imports
                        .plus(Import.withData)
                        .plus(accessorExpr.render().imports),
                    [...accessorExpr.validations, ...nestedChildElement.validations],
                    nestedChildElement.refs,
                    nestedChildElement.recursiveRegions,
                    // DL#193: `with-data` is a data-scope switch; it re-runs its body on every
                    // parent update at runtime (no flag needed), and the residual `$parent`
                    // depth drops by one.
                    Math.max(0, nestedChildElement.parentDepth - 1),
                );
            } else if (isRecurse(htmlElement)) {
                // Handle <recurse ref="name" accessor="path" /> element
                const refAttr = htmlElement.getAttribute('ref');
                const accessorAttr = htmlElement.getAttribute('accessor');

                if (!refAttr) {
                    return new RenderFragment('', Imports.none(), [
                        '<recurse> element must have a "ref" attribute',
                    ]);
                }

                // Find the recursive region with matching ref
                const region = context.recursiveRegions.find((r) => r.refName === refAttr);

                if (!region) {
                    return new RenderFragment('', Imports.none(), [
                        `<recurse ref="${refAttr}"> references unknown ref - no element with ref="${refAttr}" found as ancestor`,
                    ]);
                }

                // Validate recursion guard
                // Recursion with accessor uses withData which has built-in null check (self-guarding)
                // Recursion without accessor (or with ".") relies on forEach context, so needs explicit guard
                if ((!accessorAttr || accessorAttr === '.') && !context.isInsideGuard) {
                    return new RenderFragment('', Imports.none(), [
                        `<recurse ref="${refAttr}"> without accessor must be inside a forEach loop or conditional (if="...") to provide context and prevent infinite recursion. ` +
                            `Suggestions: ` +
                            `1) Wrap in a forEach loop if iterating over an array (e.g., <li forEach="children" trackBy="id"><recurse ref="${refAttr}"/></li>), ` +
                            `2) Add an accessor attribute if accessing a nested property (e.g., <recurse ref="${refAttr}" accessor="child"/>), or ` +
                            `3) Wrap in a conditional to guard the recursion (e.g., <div if="hasChild"><recurse ref="${refAttr}" accessor="child"/></div>).`,
                    ]);
                }

                // Mark that this region has recursion
                region.hasRecurse = true;

                // Generate the recursive function call
                const functionName = `renderRecursiveRegion_${refAttr}`;

                // If accessor is provided and not ".", we need to use withData to switch context
                if (accessorAttr && accessorAttr !== '.') {
                    const accessor = parseAccessor(accessorAttr, variables);
                    const accessorCode = accessor.render();

                    // withData expects a function: (data) => data.child
                    const accessorFunction = `(${variables.currentVar}) => ${accessorCode.rendered}`;
                    return new RenderFragment(
                        `${indent.firstLine}withData(${accessorFunction}, () => ${functionName}())`,
                        Imports.for(Import.withData).plus(accessorCode.imports),
                        [...accessor.validations, ...accessorCode.validations],
                        mkRefsTree([], {}),
                    );
                } else {
                    // No accessor or "." means use current context (forEach case)
                    return new RenderFragment(
                        `${indent.firstLine}${functionName}()`,
                        Imports.none(),
                        [],
                        mkRefsTree([], {}),
                    );
                }
            } else if (isConditional(htmlElement) && isForEach(htmlElement)) {
                return new RenderFragment('', Imports.none(), [
                    `"if" and "forEach" cannot be on the same element. Wrap the forEach in a separate element: <div if="..."><div forEach="...">...</div></div>`,
                ]);
            } else if (isConditional(htmlElement)) {
                let condition = htmlElement.getAttribute('if');
                let childElement = renderHtmlElement(htmlElement, {
                    ...context,
                    indent: indent.child(),
                    isInsideGuard: true, // Mark that we're inside a guard
                });
                let renderedCondition = parseCondition(condition, variables);
                return c(
                    renderedCondition,
                    childElement,
                    context.hoistedCreates?.find(htmlElement, childElement.rendered),
                );
            } else if (isForEach(htmlElement)) {
                const forEach = htmlElement.getAttribute('forEach');
                const trackBy = htmlElement.getAttribute('trackBy');

                const validated = validateForEachAccessor(forEach, variables);
                if (isValidationError(validated)) return validated;
                const { accessor: forEachAccessor, childVariables: forEachVariables } = validated;
                const forEachAccessPath = forEachAccessor.terms;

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

                // Track the forEach iteration type as a used component import
                context.usedComponentImports.add(forEachVariables.currentType.name);

                let newContext = {
                    ...context,
                    variables: forEachVariables,
                    indent: indent.child().noFirstLineBreak().withLastLineBreak(),
                    dynamicRef: true,
                    isInsideGuard: true, // Mark that we're inside a guard
                    insideFastForEach: true,
                };

                let childElement = renderHtmlElement(htmlElement, newContext);
                return nestRefs(
                    forEachAccessPath,
                    renderForEach(
                        forEachFragment,
                        forEachVariables,
                        trackBy,
                        childElement,
                        context.hoistedCreates?.find(htmlElement, childElement.rendered),
                    ),
                );
            } else if (checkAsync(htmlElement).isAsync) {
                const asyncDirective = checkAsync(htmlElement);
                const asyncProperty = htmlElement.getAttribute(asyncDirective.directive);
                const asyncResult = validateAsyncAccessor(
                    asyncProperty,
                    asyncDirective.directive,
                    variables,
                );
                if (isValidationError(asyncResult)) return asyncResult;
                const asyncAccessor = asyncResult;
                const asyncAccessPath = asyncAccessor.terms;

                const getPromiseFragment: RenderFragment = asyncAccessor
                    .render()
                    .map((_) => `vs => ${_}`);

                if (asyncDirective === AsyncDirectiveTypes.resolved) {
                    const promiseResolvedType = (asyncAccessor.resolvedType as JayPromiseType)
                        .itemType;
                    const childVariables = new Variables(promiseResolvedType, variables, 1);

                    let newContext = {
                        ...context,
                        variables: childVariables,
                        indent: indent.child().noFirstLineBreak().withLastLineBreak(),
                    };

                    let childElement = renderHtmlElement(htmlElement, newContext);
                    return nestRefs(
                        asyncAccessPath,
                        renderAsync(
                            asyncDirective,
                            getPromiseFragment,
                            childElement,
                            `<${variables.currentType.name}, ${childVariables.currentType.name}>`,
                        ),
                    );
                } else if (asyncDirective === AsyncDirectiveTypes.loading) {
                    let childElement = renderHtmlElement(htmlElement, context);
                    return nestRefs(
                        asyncAccessPath,
                        renderAsync(asyncDirective, getPromiseFragment, childElement, ''),
                    );
                } else if (asyncDirective === AsyncDirectiveTypes.rejected) {
                    const childVariables = new Variables(JayErrorType, variables, 1);

                    let newContext = {
                        ...context,
                        variables: childVariables,
                        indent: indent.child().noFirstLineBreak().withLastLineBreak(),
                    };

                    let childElement = renderHtmlElement(htmlElement, newContext);
                    return nestRefs(
                        asyncAccessPath,
                        renderAsync(asyncDirective, getPromiseFragment, childElement, ''),
                    );
                }
            } else {
                return renderHtmlElement(htmlElement, context);
            }
        case NodeType.COMMENT_NODE:
            break;
    }
}

export function processImportedHeadless(headlessImports: JayHeadlessImports[]): Map<string, Ref> {
    const result = new Map<string, Ref>();
    function processTreeNode(key: string, refsTree: RefsTree) {
        refsTree.refs.forEach((ref) => result.set(`${key}.${ref.ref}`, ref));
        Object.entries(refsTree.children).forEach(([key2, childTree]) => {
            processTreeNode(`${key}.${key2}`, childTree);
        });
    }
    // Only page-level headless imports (with key) contribute to the page's ref map
    headlessImports
        .filter(({ key }) => key)
        .forEach(({ key, refs }) => {
            processTreeNode(key!, refs);
        });
    return result;
}

function renderHeadLinksArray(headLinks: JayHtmlHeadLink[]): string {
    if (headLinks.length === 0) {
        return '[]';
    }

    const linksCode = headLinks
        .map((link) => {
            const attributesCode =
                Object.keys(link.attributes).length > 0
                    ? `, attributes: ${JSON.stringify(link.attributes)}`
                    : '';
            return `{ rel: ${JSON.stringify(link.rel)}, href: ${JSON.stringify(link.href)}${attributesCode} }`;
        })
        .join(', ');

    return `[${linksCode}]`;
}

function generateCssImport(jayFile: JayHtmlSourceFile): string {
    if (!jayFile.css || !jayFile.filename) {
        return '';
    }
    return `import './${jayFile.filename}.css';`;
}

function generateRecursiveFunctions(recursiveRegions: RecursiveRegion[]): string {
    if (recursiveRegions.length === 0) {
        return '';
    }

    return recursiveRegions
        .map((region) => {
            const functionName = `renderRecursiveRegion_${region.refName}`;
            const returnType = `BaseJayElement<${region.viewStateType}>`;

            return `    function ${functionName}(): ${returnType} {
        return ${region.renderedContent};
    }`;
        })
        .join('\n\n');
}

function renderFunctionImplementation(
    types: JayType,
    rootBodyElement: HTMLElement,
    importStatements: JayImportLink[],
    baseElementName: string,
    namespaces: JayHtmlNamespace[],
    headlessImports: JayHeadlessImports[],
    importerMode: RuntimeMode,
    headLinks: JayHtmlHeadLink[] = [],
): {
    renderedRefs: string;
    renderedElement: string;
    elementType: string;
    preRenderType: string;
    refsType: string;
    renderedImplementation: RenderFragment;
    usedComponentImports: Set<string>;
} {
    const variables = new Variables(types);
    const { importedSymbols, importedSandboxedSymbols } =
        processImportedComponents(importStatements);
    const importedRefNameToRef = processImportedHeadless(headlessImports);
    // Build set of headless contract names for detecting <jay:contract-name> instances.
    // no-code structural passthrough regions (DL#196, `structural`) are real instances too — the
    // compiler inlines an identity passthrough definition for them (see line ~917), so they
    // must be recognized here to receive coordinates and be treated as component instances.
    const headlessContractNames = new Set(headlessImports.map((h) => h.contractName));

    // Pre-process: assign scoped coordinates (DL#126) so headless instance keys
    // match the server/hydrate targets. Must run before element rendering.
    assignCoordinates(rootBodyElement, { headlessContractNames });

    const rootElement = ensureSingleChildElement(rootBodyElement);
    let renderedRoot: RenderFragment;
    const usedComponentImports = new Set<string>(); // Track used component types
    const headlessInstanceDefs: HeadlessInstanceDefinition[] = [];
    const headlessInstanceCounter = { count: 0 };
    if (rootElement.val) {
        // Check if the root element is a directive that needs wrapping
        const needsWrapper =
            isWithData(rootElement.val) ||
            isForEach(rootElement.val) ||
            isConditional(rootElement.val) ||
            isRecurse(rootElement.val) ||
            checkAsync(rootElement.val).isAsync;

        const indent = needsWrapper ? new Indent('        ') : new Indent('    ');

        renderedRoot = renderNode(rootElement.val, {
            variables,
            importedSymbols,
            indent: indent,
            dynamicRef: false,
            importedSandboxedSymbols,
            refNameGenerator: new RefNameGenerator(),
            importerMode,
            namespaces,
            importedRefNameToRef,
            recursiveRegions: [], // Initialize empty recursive regions stack
            isInsideGuard: false, // Not inside any guard initially
            insideFastForEach: false, // Not inside any fast forEach initially
            usedComponentImports, // Track which component types are used
            headlessContractNames, // For detecting <jay:contract-name> instances
            headlessImports, // Full headless imports for instance compilation
            headlessInstanceDefs, // Accumulator for inline template definitions
            headlessInstanceCounter, // Counter for unique naming
            coordinateCounters: new Map(), // Scope-level counter for unique coordinates
        });

        if (needsWrapper) {
            // Wrap the directive in a dynamic element

            // Wrap in a dynamic element
            renderedRoot = new RenderFragment(
                `de('div', {}, [\n${renderedRoot.rendered}\n    ])`,
                renderedRoot.imports.plus(Import.dynamicElement),
                renderedRoot.validations,
                renderedRoot.refs,
                renderedRoot.recursiveRegions,
            );
        }
        renderedRoot = optimizeRefs(renderedRoot, headlessImports);
    } else renderedRoot = new RenderFragment('', Imports.none(), rootElement.validations);
    const elementType = baseElementName + 'Element';
    const refsType = baseElementName + 'ElementRefs';
    const viewStateType = types.name;
    const renderType = `${elementType}Render`;
    const preRenderType = `${elementType}PreRender`;
    const contractType = `${baseElementName}Contract`;
    let imports = renderedRoot.imports
        .plus(Import.ConstructContext)
        .plus(Import.RenderElementOptions)
        .plus(Import.RenderElement)
        .plus(Import.ReferencesManager)
        .plus(Import.jayContract);

    if (headLinks.length > 0) {
        imports = imports.plus(Import.injectHeadLinks);
    }

    const { imports: refImports, renderedRefs: renderedPageRefs } = renderRefsType(
        renderedRoot.refs,
        refsType,
    );
    imports = imports.plus(refImports);

    const renderedRefs = renderedPageRefs;

    let renderedElement = `export type ${elementType} = JayElement<${viewStateType}, ${refsType}>
export type ${renderType} = RenderElement<${viewStateType}, ${refsType}, ${elementType}>
export type ${preRenderType} = [${refsType}, ${renderType}]
export type ${contractType} = JayContract<${viewStateType}, ${refsType}>;
`;

    if (importedSandboxedSymbols.size > 0) {
        imports = imports.plus(Import.secureMainRoot).plus(Import.functionRepository);

        renderedRoot = renderedRoot.map(
            (code) =>
                `      mr(viewState, () =>
${Indent.forceIndent(code, 4)},
        funcRepository)`,
        );
    }

    const { renderedRefsManager, refsManagerImport } = renderReferenceManager(
        renderedRoot.refs,
        ReferenceManagerTarget.element,
    );
    // DL#198 Design D — the ref manager block may add `ComponentRefsImpl` (setFreeRefManager casts).
    imports = imports.plus(refsManagerImport);

    // Generate head links injection code
    const headLinksInjection =
        headLinks.length > 0
            ? `    injectHeadLinks(${renderHeadLinksArray(headLinks)});
    `
            : '';

    // Generate recursive render functions
    const recursiveFunctions = generateRecursiveFunctions(renderedRoot.recursiveRegions);
    const recursiveFunctionsSection = recursiveFunctions ? `\n${recursiveFunctions}\n\n` : '';

    // Generate headless component instance definitions (if any)
    const headlessDefsCode =
        headlessInstanceDefs.length > 0
            ? headlessInstanceDefs.map((def) => def.renderFnCode).join('\n') + '\n\n'
            : '';

    // Merge imports from headless instance definitions
    for (const def of headlessInstanceDefs) {
        imports = imports.plus(def.imports);
    }

    const rootCallback = `() => ${renderedRoot.rendered.trim()}`;

    const body = `${headlessDefsCode}export function render(options?: RenderElementOptions): ${preRenderType} {
${renderedRefsManager}
${headLinksInjection}${recursiveFunctionsSection}    const render = (viewState: ${viewStateType}) => ConstructContext.withRootContext(
        viewState, refManager,
        ${rootCallback}
    ) as ${elementType};
    return [refManager.getPublicAPI() as ${refsType}, render];
}`;

    return {
        renderedRefs,
        renderedElement,
        elementType,
        preRenderType,
        refsType,
        renderedImplementation: new RenderFragment(body, imports, renderedRoot.validations),
        usedComponentImports, // Track which component types were used
    };
}

function generatePhaseSpecificTypes(jayFile: JayHtmlSourceFile): string {
    const baseName = jayFile.baseElementName;
    // Get the actual ViewState type name from the JayType (might be imported, like "Node")
    const actualViewStateTypeName = jayFile.types.name;
    // Page-level headless components (with key) affect the ViewState
    const pageLevelHeadless = jayFile.headlessImports?.filter((h) => h.key) ?? [];
    const hasHeadlessComponents = pageLevelHeadless.length > 0;

    // If we have a contract reference, generate phase types from contract
    if (jayFile.contract) {
        const basePhaseTypes = generateAllPhaseViewStateTypes(
            jayFile.contract,
            actualViewStateTypeName,
        );

        // If we have headless components, we need to extend the Interactive phase to include them
        if (hasHeadlessComponents) {
            // Only page-level headless imports (with key) extend the interactive ViewState
            const headlessProps = jayFile.headlessImports
                .filter((h) => h.key)
                .map((h) => `'${h.key}'`)
                .join(' | ');
            const interactiveTypeName = `${baseName}InteractiveViewState`;

            // Replace the Interactive phase type to include headless components
            const interactivePattern = new RegExp(
                `export type ${interactiveTypeName} = ([^;]+);`,
                'g',
            );

            return basePhaseTypes.replace(interactivePattern, (match, originalType) => {
                // If the original type is empty {}, just pick the headless properties
                if (originalType.trim() === '{}') {
                    return `export type ${interactiveTypeName} = Pick<${actualViewStateTypeName}, ${headlessProps}>;`;
                }
                // Otherwise, combine with the existing type
                return `export type ${interactiveTypeName} = ${originalType.trim()} & Pick<${actualViewStateTypeName}, ${headlessProps}>;`;
            });
        }

        return basePhaseTypes;
    }

    // If inline data (no contract), default to fast+interactive phase (DL#108).
    // All data is available at SSR and reactive on the client.
    if (jayFile.hasInlineData) {
        return [
            `export type ${baseName}SlowViewState = {};`,
            `export type ${baseName}FastViewState = ${actualViewStateTypeName};`,
            `export type ${baseName}InteractiveViewState = ${actualViewStateTypeName};`,
        ].join('\n');
    }

    // Fallback (shouldn't happen)
    return '';
}

export function generateElementDefinitionFile(
    parsedFile: WithValidations<JayHtmlSourceFile>,
): WithValidations<string> {
    return parsedFile.map((jayFile) => {
        const baseName = jayFile.baseElementName;
        const types = generateTypes(jayFile.types);
        let { renderedRefs, renderedElement, preRenderType, renderedImplementation } =
            renderFunctionImplementation(
                jayFile.types,
                jayFile.body,
                jayFile.imports,
                jayFile.baseElementName,
                jayFile.namespaces,
                jayFile.headlessImports,
                RuntimeMode.WorkerTrusted,
                jayFile.headLinks,
            );
        const cssImport = generateCssImport(jayFile);
        const phaseTypes = generatePhaseSpecificTypes(jayFile);

        // If we have contract or inline data, replace the 2-parameter JayContract with 5-parameter version
        if (jayFile.contract || jayFile.hasInlineData) {
            renderedElement = expandContractType(renderedElement, baseName);
        }

        return [
            renderImports(
                renderedImplementation.imports
                    .plus(Import.jayElement)
                    .plus(typeImports(jayFile.types)),
                ImportsFor.definition,
                jayFile.imports,
                RuntimeMode.MainTrusted,
            ),
            cssImport,
            types,
            renderedRefs,
            phaseTypes,
            renderedElement,
            renderFunctionDeclaration(preRenderType),
        ]
            .filter((_) => _ !== null && _ !== '')
            .join('\n\n');
    });
}

export function generateElementFile(
    jayFile: JayHtmlSourceFile,
    importerMode: MainRuntimeModes,
): WithValidations<string> {
    const types = generateTypes(jayFile.types);
    let { renderedRefs, renderedElement, renderedImplementation, usedComponentImports } =
        renderFunctionImplementation(
            jayFile.types,
            jayFile.body,
            jayFile.imports,
            jayFile.baseElementName,
            jayFile.namespaces,
            jayFile.headlessImports,
            importerMode,
            jayFile.headLinks,
        );
    const cssImport = generateCssImport(jayFile);
    const phaseTypes = generatePhaseSpecificTypes(jayFile);

    // If we have contract or inline data, replace the 2-parameter JayContract with 5-parameter version
    if (jayFile.contract || jayFile.hasInlineData) {
        renderedElement = expandContractType(renderedElement, jayFile.baseElementName);
    }

    // Build the set of used component type names from headless imports
    // Start with types tracked during rendering (forEach iteration types)
    const usedHeadlessTypeNames = new Set(usedComponentImports);

    // Add types that are used in the generated type definitions
    // These come from headless imports and are used in ViewState/Refs interfaces
    const headlessModules = new Set<string>();
    for (const headless of jayFile.headlessImports) {
        // DL#196: a no-code (structural) region is a childComp that references the contract Refs
        // (force-kept via usedComponentImports) and InteractiveViewState — but never its bare rootType
        // ViewState, which the passthrough replaces with InteractiveViewState. So don't force-keep the
        // bare ViewState/Refs for structural (mirrors the hydrate-target drop below). Enum types from the
        // contract may still be referenced by bindings (the grammar doesn't self-import enums), so keep
        // those unconditionally.
        if (!headless.structural) {
            // The main ViewState and Refs types are always used when a real headless import exists
            usedHeadlessTypeNames.add(headless.rootType.name);
        }
        for (const link of headless.contractLinks) {
            headlessModules.add(link.module);
            for (const name of link.names) {
                if (isEnumType(name.type)) {
                    usedHeadlessTypeNames.add(name.name);
                } else if (!headless.structural && name.name.endsWith('Refs')) {
                    usedHeadlessTypeNames.add(name.name);
                }
            }
        }
    }

    // Filter imports: only filter headless contract imports (to remove unused nested types)
    // Keep all regular component imports unchanged
    const filteredImports = jayFile.imports
        .map((importLink) => {
            // Only filter imports from headless contracts
            if (!headlessModules.has(importLink.module)) {
                return importLink; // Keep non-headless imports unchanged
            }
            // Filter to only include used names
            const filteredNames = importLink.names.filter((name) =>
                usedHeadlessTypeNames.has(name.as || name.name),
            );
            if (filteredNames.length === 0) {
                return null;
            }
            return { ...importLink, names: filteredNames };
        })
        .filter((imp): imp is JayImportLink => imp !== null);

    const renderedFile = [
        renderImports(
            renderedImplementation.imports
                .plus(Import.element)
                .plus(Import.jayElement)
                .plus(typeImports(jayFile.types)),
            ImportsFor.implementation,
            filteredImports,
            importerMode,
        ),
        cssImport,
        types,
        renderedRefs,
        phaseTypes,
        renderedElement,
        renderedImplementation.rendered,
    ]
        .filter((_) => _ !== null && _ !== '')
        .join('\n\n');
    return new WithValidations(renderedFile, renderedImplementation.validations);
}

export function generateElementBridgeFile(jayFile: JayHtmlSourceFile): string {
    let types = generateTypes(jayFile.types);
    let {
        renderedRefs,
        renderedElement,
        elementType,
        preRenderType,
        refsType,
        renderedImplementation,
    } = renderFunctionImplementation(
        jayFile.types,
        jayFile.body,
        jayFile.imports,
        jayFile.baseElementName,
        jayFile.namespaces,
        jayFile.headlessImports,
        RuntimeMode.WorkerSandbox,
        jayFile.headLinks,
    );
    let renderedBridge = renderBridge(
        jayFile.types,
        jayFile.body,
        jayFile.imports,
        elementType,
        preRenderType,
        refsType,
        jayFile.headlessImports,
    );
    const phaseTypes = generatePhaseSpecificTypes(jayFile);

    // If we have contract or inline data, replace the 2-parameter JayContract with 5-parameter version
    if (jayFile.contract || jayFile.hasInlineData) {
        renderedElement = expandContractType(renderedElement, jayFile.baseElementName);
    }

    return [
        renderImports(
            renderedImplementation.imports
                .plus(Import.element)
                .plus(Import.jayElement)
                .plus(renderedBridge.imports)
                .plus(typeImports(jayFile.types)),
            ImportsFor.elementSandbox,
            jayFile.imports,
            RuntimeMode.WorkerSandbox,
        ),
        types,
        renderedRefs,
        phaseTypes,
        renderedElement,
        renderedBridge.rendered,
    ]
        .filter((_) => _ !== null && _ !== '')
        .join('\n\n');
}

const isReferenced = (identifier: string, code: string) =>
    new RegExp(`\\b${identifier}\\b`).test(code);

export function generateElementHydrateFile(
    jayFile: JayHtmlSourceFile,
    importerMode: MainRuntimeModes,
): WithValidations<string> {
    const types = generateTypes(jayFile.types);

    // Pre-assign coordinates and refs before element compilation so the element
    // compiler reads the same refs that the hydrate and server-element compilers use.
    // no-code structural passthrough regions (DL#196, `structural`) are instances here too, so
    // their coordinates must match the element file — include them (only skip keyed ones).
    const headlessImports = jayFile.headlessImports?.filter((h) => !h.key) ?? [];
    const headlessContractNames = new Set(headlessImports.map((h) => h.contractName));
    assignCoordinates(jayFile.body, { headlessContractNames });

    const {
        renderedRefs,
        renderedElement,
        elementType,
        preRenderType,
        refsType,
        renderedImplementation,
    } = renderFunctionImplementation(
        jayFile.types,
        jayFile.body,
        jayFile.imports,
        jayFile.baseElementName,
        jayFile.namespaces,
        jayFile.headlessImports,
        importerMode,
        jayFile.headLinks,
    );
    const phaseTypes = generatePhaseSpecificTypes(jayFile);
    const { fragment: renderedHydrate } = renderHydrate(
        jayFile.types,
        jayFile.body,
        jayFile.imports,
        elementType,
        preRenderType,
        refsType,
        jayFile.headlessImports,
        jayFile.contract,
    );
    const allRenderedRefs = renderedRefs;

    // If we have contract or inline data, replace the 2-parameter JayContract with 5-parameter version
    let finalRenderedElement = renderedElement;
    if (jayFile.contract || jayFile.hasInlineData) {
        finalRenderedElement = expandContractType(finalRenderedElement, jayFile.baseElementName);
    }

    // Combine imports: type definitions (from renderedImplementation) + hydrate function.
    // Strip element creation imports that come from the type definitions but aren't
    // actually used in the hydrate code. Keep them if the hydrate code itself needs them
    // (e.g., forEach create callback uses e() and dt()).
    const typeOnlyImports = renderedImplementation.imports
        .minus(renderedHydrate.imports)
        .minus(Import.element)
        .minus(Import.dynamicText)
        .minus(Import.dynamicElement)
        .minus(Import.conditional)
        .minus(Import.forEach);
    const hydrateImports = typeOnlyImports.plus(Import.jayElement).plus(renderedHydrate.imports);

    // DL#196: a no-code (structural) region is a childComp that DOES reference the contract Refs
    // (`<instance>: <Contract>Refs`) and InteractiveViewState — keep those; only its bare rootType
    // ViewState (`<Contract>ViewState`) stays unused in the hydrate output, so drop it.
    const structuralHeadless = (jayFile.headlessImports ?? []).filter((h) => h.structural);
    let filteredHydrateImports = jayFile.imports;
    if (structuralHeadless.length > 0) {
        const structuralModules = new Set(
            structuralHeadless.flatMap((h) => h.contractLinks.map((l) => l.module)),
        );
        const dropNames = new Set<string>();
        for (const headless of structuralHeadless) {
            // The childComp uses InteractiveViewState, so the bare contract ViewState is usually not
            // referenced in the hydrate output. A hoisted create const is typed by it (DL#282).
            if (!isReferenced(headless.rootType.name, renderedHydrate.rendered))
                dropNames.add(headless.rootType.name);
        }
        // Never drop a name a non-structural headless import still relies on.
        for (const headless of (jayFile.headlessImports ?? []).filter((h) => !h.structural)) {
            dropNames.delete(headless.rootType.name);
            for (const link of headless.contractLinks)
                for (const name of link.names) dropNames.delete(name.name);
        }
        filteredHydrateImports = jayFile.imports
            .map((importLink) => {
                if (!structuralModules.has(importLink.module)) return importLink;
                const names = importLink.names.filter((n) => !dropNames.has(n.as || n.name));
                return names.length === 0 ? null : { ...importLink, names };
            })
            .filter((imp): imp is JayImportLink => imp !== null);
    }

    const renderedFile = [
        renderImports(
            hydrateImports.plus(typeImports(jayFile.types)),
            ImportsFor.implementation,
            filteredHydrateImports,
            importerMode,
        ),
        types,
        allRenderedRefs,
        phaseTypes,
        finalRenderedElement,
        renderedHydrate.rendered,
    ]
        .filter((_) => _ !== null && _ !== '')
        .join('\n\n');
    // A forEach/conditional region compiles both an adopt (hydrate) and a create (element) body;
    // a body diagnostic would otherwise be reported once per path (DL#241).
    return new WithValidations(renderedFile, [...new Set(renderedHydrate.validations)]);
}

const CALL_INITIALIZE_WORKER = `setWorkerPort(new JayPort(new HandshakeMessageJayChannel(self)));
initializeWorker();`;

export function generateSandboxRootFile(jayFile: JayHtmlSourceFile): string {
    let types = generateTypes(jayFile.types);
    let renderedSandboxRoot = renderSandboxRoot(
        jayFile.types,
        jayFile.body,
        jayFile.imports,
        jayFile.headlessImports,
    );
    let renderedImports = renderImports(
        Imports.for(
            Import.sandboxRoot,
            Import.sandboxChildComp,
            Import.handshakeMessageJayChannel,
            Import.jayPort,
            Import.setWorkerPort,
        )
            .plus(renderedSandboxRoot.imports)
            .plus(typeImports(jayFile.types)),
        ImportsFor.elementSandbox,
        jayFile.imports,
        RuntimeMode.WorkerSandbox,
    );

    let initializeWorker = `export function initializeWorker() {
  sandboxRoot(${renderedSandboxRoot.rendered});
}`;
    return [renderedImports, types, initializeWorker, CALL_INITIALIZE_WORKER]
        .filter((_) => _ !== null && _ !== '')
        .join('\n\n');
}
