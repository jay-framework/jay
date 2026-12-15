/**
 * Shared utilities for jay-html compilation targets.
 * Extracted from jay-html-compiler.ts (Design Log #118) to eliminate
 * cross-target duplication and ensure consistency.
 */
import {
    Imports,
    isArrayType,
    isHtmlContentType,
    isPromiseType,
    JayUnknown,
    mkRef,
    mkRefsTree,
    Ref,
    RefsTree,
    RenderFragment,
} from '@jay-framework/compiler-shared';
import { HTMLElement } from 'node-html-parser';
import { camelCase } from '../case-utils';
import { JayHeadlessImports } from './jay-html-source-file';
import { NodeType } from 'node-html-parser';
import Node from 'node-html-parser/dist/nodes/node';
import { AsyncDirectiveTypes } from './jay-html-helpers';
import {
    Accessor,
    parseAccessor,
    parseAttributeExpression,
    parseBooleanAttributeExpression,
    parseBooleanPropertyExpression,
    parseClassExpression,
    parsePropertyExpression,
    parseTextBindingPaths,
    parseTextExpression,
    Variables,
} from '../expressions/expression-compiler';
import {
    escapeForGrammar,
    GrammarEscapeOptions,
    protectBraceEntities,
    restoreBraceSentinelsInCode,
    restoreBraceSentinelsInText,
} from './string-literal-escaping';
import { decode as decodeEntities } from 'he';
import { SCOPE_ATTR } from './assign-coordinates';
import { textHasInteractiveBindings } from './jay-html-compiler-phase';
export {
    escapeForGrammar,
    escapeForJsString,
    escapeStaticAttrForJs,
} from './string-literal-escaping';

/**
 * Filter child nodes, removing whitespace-only text nodes.
 * Used when processing element children across all compilation targets.
 *
 * When `onlyIfMultiple` is true (default false), filtering is only applied
 * when there are multiple children. This preserves a single text child
 * as-is (e.g., `<span> </span>` keeps its whitespace content), which is
 * the correct behavior when rendering an element's direct content.
 */
export function filterContentNodes(childNodes: Node[], onlyIfMultiple: boolean = false): Node[] {
    if (onlyIfMultiple && childNodes.length <= 1) return childNodes;
    return childNodes.filter((_) => !isIgnorableWhitespace(_));
}

/**
 * A whitespace-only text node that adds nothing to the output. Inside `<pre>` whitespace is
 * content (DL#262), so there it is kept.
 */
export function isIgnorableWhitespace(node: Node): boolean {
    return (
        node.nodeType === NodeType.TEXT_NODE &&
        (node.innerText || '').trim() === '' &&
        !isPreformatted(node)
    );
}

/** DL#262: is the node inside a `<pre>`, where whitespace is content? */
export function isPreformatted(node: Node): boolean {
    for (let n: Node | null = node.parentNode; n; n = n.parentNode)
        if ((n as HTMLElement).tagName === 'PRE') return true;
    return false;
}

// ============================================================================
// Attribute rendering constants
// ============================================================================

export function decodeHtmlEntities(s: string): string {
    return decodeEntities(s);
}

export function findHtmlContentBindings(childNodes: Node[], variables: Variables): string[] {
    const found: string[] = [];
    for (const child of childNodes) {
        if (child.nodeType !== NodeType.TEXT_NODE) continue;
        const text = (child.innerText || '').trim();
        for (const m of text.matchAll(/\{([^}]+)\}/g)) {
            const accessor = parseAccessor(m[1], variables);
            if (isHtmlContentType(accessor.resolvedType)) found.push(m[1]);
        }
    }
    return found;
}

export const PROPERTY = 1;
export const BOOLEAN_ATTRIBUTE = 3;
/**
 * DL#235 — a boolean DOM property: condition-style value (like BOOLEAN_ATTRIBUTE), applied as a
 * property (dp) on the client because the attribute only sets the default, not the live state.
 * SSR renders it as a present/absent attribute.
 */
export const BOOLEAN_PROPERTY = 4;
export const propertyMapping: Record<string, { type: number }> = {
    // DOM properties (use template-style parsing with dp())
    value: { type: PROPERTY },
    checked: { type: BOOLEAN_PROPERTY },

    // Boolean attributes (use condition-style parsing with ba())
    // The presence/absence of these attributes is controlled by a condition expression
    disabled: { type: BOOLEAN_ATTRIBUTE },
    selected: { type: BOOLEAN_ATTRIBUTE },
    readonly: { type: BOOLEAN_ATTRIBUTE },
    required: { type: BOOLEAN_ATTRIBUTE },
    hidden: { type: BOOLEAN_ATTRIBUTE },
    autofocus: { type: BOOLEAN_ATTRIBUTE },
    multiple: { type: BOOLEAN_ATTRIBUTE },
    open: { type: BOOLEAN_ATTRIBUTE },
    novalidate: { type: BOOLEAN_ATTRIBUTE },
    formnovalidate: { type: BOOLEAN_ATTRIBUTE },
    // Media attributes
    autoplay: { type: BOOLEAN_ATTRIBUTE },
    controls: { type: BOOLEAN_ATTRIBUTE },
    loop: { type: BOOLEAN_ATTRIBUTE },
    muted: { type: BOOLEAN_ATTRIBUTE },
    playsinline: { type: BOOLEAN_ATTRIBUTE },
    // Other
    reversed: { type: BOOLEAN_ATTRIBUTE },
    ismap: { type: BOOLEAN_ATTRIBUTE },
    defer: { type: BOOLEAN_ATTRIBUTE },
    async: { type: BOOLEAN_ATTRIBUTE },
    default: { type: BOOLEAN_ATTRIBUTE },
    inert: { type: BOOLEAN_ATTRIBUTE },
};

/**
 * DL#253 — the one parse of a text node's bindings. The element target renders from it and the
 * server target takes its validations from it, so both report the same error for the same text.
 */
export function parseTextBinding(
    text: string,
    variables: Variables,
    options: GrammarEscapeOptions = {},
): RenderFragment {
    return restoreBraceSentinels(
        parseTextExpression(decodedGrammarInput(text, options), variables),
    );
}

/**
 * Text as plain text for the grammar (DL#262): entities decoded, except that `&#123;` / `&#125;`
 * become sentinels first — they are literal braces, and the grammar must not see them as a binding.
 * The caller restores the sentinels with {@link restoreBraceSentinels}.
 */
export function decodedGrammarInput(text: string, options: GrammarEscapeOptions = {}): string {
    return escapeForGrammar(decodeHtmlEntities(protectBraceEntities(text)), options);
}

/** DL#262: put the protected braces back, as `{` / `}` in code and `{` / `}` in messages. */
export function restoreBraceSentinels(fragment: RenderFragment): RenderFragment {
    const restored = fragment.map(restoreBraceSentinelsInCode);
    restored.validations = fragment.validations.map(restoreBraceSentinelsInText);
    return restored;
}

/**
 * DL#253 — the one parse of an attribute value per attribute kind (all but `style`, which every
 * target parses with `parseStyleDeclarations`). Pre-processing (`escapeForGrammar`) lives here only.
 * A valueless boolean attribute or property (`''`) is static and is not parsed by its callers.
 */
export function parseAttributeBinding(
    attrCanonical: string,
    attrValue: string,
    variables: Variables,
): RenderFragment {
    if (attrCanonical === 'class') return parseClassExpression(attrValue, variables);
    const type = propertyMapping[attrCanonical]?.type;
    if (type === PROPERTY) return parsePropertyExpression(escapeForGrammar(attrValue), variables);
    if (type === BOOLEAN_PROPERTY) return parseBooleanPropertyExpression(attrValue, variables);
    if (type === BOOLEAN_ATTRIBUTE) return parseBooleanAttributeExpression(attrValue, variables);
    return parseAttributeExpression(escapeForGrammar(attrValue), variables);
}

/** DL#235 — boolean attributes and boolean properties (`checked`) both SSR as present/absent. */
export function isBooleanMapping(attrCanonical: string): boolean {
    const type = propertyMapping[attrCanonical]?.type;
    return type === BOOLEAN_ATTRIBUTE || type === BOOLEAN_PROPERTY;
}
export const attributesRequiresQuotes = /[- ]/;

// ============================================================================
// Directive attribute detection
// ============================================================================

/**
 * Set of attribute names that are directives (not rendered as HTML attributes).
 * Shared across all compilation targets to prevent drift when new directives are added.
 */
const DIRECTIVE_ATTRIBUTES = new Set([
    'if',
    'foreach',
    'trackby',
    'ref',
    'slow',
    'jay-coordinate-base',
    'jay-scope',
    // Component provenance marker stamped by the parser on `<jay:Name>` usage tags (DL#123 discovery).
    // Read by the coordinate/discovery pipeline, never a component prop or a rendered attribute.
    'jc',
    // DL#202 — template-side content-slot marker. A pure build-time authoring directive read by the
    // drift/sync differ; it rides into the flattened page copy (verbatim flatten) but must never render.
    'jay-content',
    // DL#231 — editing-policy marker (`jay-policy="<name>"`) on a plain element or region tag. Read only
    // by the editing-policy engine; never a component prop or a rendered attribute.
    'jay-policy',
    // DL#257 — markdown landmark selection (`jay-markdown="include|exclude"`). Read only by the
    // markdown target; never a rendered attribute.
    'jay-markdown',
    AsyncDirectiveTypes.loading.directive,
    AsyncDirectiveTypes.resolved.directive,
    AsyncDirectiveTypes.rejected.directive,
]);

/**
 * Check whether an attribute name (already lowercased) is a directive that should
 * be skipped during attribute rendering. Pass extra names for target-specific
 * additions (e.g. 'data-jay-dynamic' in the server target).
 */
export function isDirectiveAttribute(attrCanonical: string, ...extra: string[]): boolean {
    if (DIRECTIVE_ATTRIBUTES.has(attrCanonical)) return true;
    for (const e of extra) {
        if (attrCanonical === e) return true;
    }
    return false;
}

// ============================================================================
// Accessor validation helpers
// ============================================================================

export interface ValidatedArrayAccessor {
    accessor: Accessor;
    childVariables: Variables;
}

/**
 * Parse and validate a forEach accessor expression. Returns the parsed accessor
 * and child variables, or a RenderFragment error if validation fails.
 */
export function validateForEachAccessor(
    forEach: string,
    variables: Variables,
): ValidatedArrayAccessor | RenderFragment {
    const accessor = parseAccessor(forEach, variables);
    if (accessor.resolvedType === JayUnknown)
        return new RenderFragment('', Imports.none(), [
            `forEach directive - failed to resolve forEach type [forEach=${forEach}]${variables.enclosingScopeHint(forEach.split('.'))}`,
        ]);
    if (!isArrayType(accessor.resolvedType))
        return new RenderFragment('', Imports.none(), [
            `forEach directive - resolved forEach type is not an array [forEach=${forEach}]`,
        ]);
    return { accessor, childVariables: variables.childVariableFor(accessor) };
}

/**
 * Parse and validate an async accessor expression. Returns the parsed accessor,
 * or a RenderFragment error if validation fails.
 */
export function validateAsyncAccessor(
    property: string,
    directive: string,
    variables: Variables,
): Accessor | RenderFragment {
    const accessor = parseAccessor(property, variables);
    if (accessor.resolvedType === JayUnknown)
        return new RenderFragment('', Imports.none(), [
            `async directive - failed to resolve type for ${directive}=${property}`,
        ]);
    if (!isPromiseType(accessor.resolvedType))
        return new RenderFragment('', Imports.none(), [
            `async directive - resolved type for ${directive}=${property} is not a promise, found ${accessor.resolvedType.name}`,
        ]);
    return accessor;
}

/** Type guard: check if a validation result is an error (RenderFragment). */
export function isValidationError<T>(result: T | RenderFragment): result is RenderFragment {
    return result instanceof RenderFragment;
}

// ============================================================================
// Headless instance helpers
// ============================================================================

/**
 * Resolve a headless import by contract name, returning an error RenderFragment if not found.
 */
export function resolveHeadlessImport(
    contractName: string,
    headlessImports: JayHeadlessImports[],
): JayHeadlessImports | RenderFragment {
    // Lowercase: contract names are stored lowercase, but contractName may come
    // from rawTagName preserving original case.
    const lowerName = contractName.toLowerCase();
    const headlessImport = headlessImports.find((h) => h.contractName === lowerName);
    if (!headlessImport) {
        return new RenderFragment('', Imports.none(), [
            `No headless import found for contract "${contractName}"`,
        ]);
    }
    return headlessImport;
}

/**
 * Extract coordinate info from a headless instance element.
 * Reads jay-coordinate-base and jay-scope, extracts the scope ID and suffix.
 *
 * In scoped coordinates (DL#126), the instance coordinate is `S<n>/contractName:ref`
 * and the jay-scope attribute holds the child scope ID.
 */
export function extractHeadlessCoordinate(
    element: HTMLElement,
    contractName: string,
):
    | {
          instanceCoord: string;
          coordSegments: string[];
          coordinateSuffix: string;
          childScopeId: string | undefined;
      }
    | RenderFragment {
    const instanceCoord = element.getAttribute(COORD_ATTR);
    if (!instanceCoord) {
        return new RenderFragment('', Imports.none(), [
            `Headless instance <jay:${contractName}> missing jay-coordinate-base — run assignCoordinates first`,
        ]);
    }
    const coordSegments = instanceCoord.split('/');
    // Lowercase: coordinates use lowercase contract names, but contractName
    // may come from rawTagName preserving original case.
    const lowerName = contractName.toLowerCase();
    const coordinateSuffix =
        coordSegments.find((s) => s.startsWith(lowerName + ':')) || `${lowerName}:0`;
    const childScopeId = element.getAttribute('jay-scope') || undefined;
    return { instanceCoord, coordSegments, coordinateSuffix, childScopeId };
}

/**
 * Build a map from camelCase ref names to Ref objects from a contract's RefsTree.
 * Used by element and hydrate targets when compiling headless instance inline templates.
 */
export function buildContractRefMap(refsTree: RefsTree): Map<string, Ref> {
    const result = new Map<string, Ref>();
    const walk = (tree: RefsTree) => {
        for (const ref of tree.refs) {
            const refWithOriginalName = mkRef(
                ref.originalName,
                ref.originalName,
                ref.constName,
                ref.repeated,
                ref.autoRef,
                ref.viewStateType,
                ref.elementType,
            );
            result.set(camelCase(ref.originalName), refWithOriginalName);
        }
        for (const child of Object.values(tree.children)) {
            walk(child);
        }
    };
    walk(refsTree);
    return result;
}

/**
 * Merge contract-declared refs into the template's RefsTree as autoRef stubs (DL#138).
 * Refs already present in the template are kept as-is. Missing contract refs are added
 * as autoRef entries so the runtime creates managed ref entries for them — identical to
 * how keyed headless components handle unused refs via optimizeRefs().
 */
export function mergeContractStubRefs(templateRefs: RefsTree, contractRefs: RefsTree): RefsTree {
    const templateRefNames = new Set(templateRefs.refs.map((r) => camelCase(r.ref)));
    const stubRefs: Ref[] = [];
    for (const contractRef of contractRefs.refs) {
        if (!templateRefNames.has(camelCase(contractRef.ref))) {
            stubRefs.push(
                mkRef(
                    contractRef.originalName,
                    contractRef.originalName,
                    camelCase(`ref ${contractRef.originalName}`),
                    contractRef.repeated,
                    true,
                    contractRef.viewStateType,
                    contractRef.elementType,
                ),
            );
        }
    }

    const mergedChildren: Record<string, RefsTree> = { ...templateRefs.children };
    for (const [childName, contractChild] of Object.entries(contractRefs.children)) {
        if (mergedChildren[childName]) {
            mergedChildren[childName] = mergeContractStubRefs(
                mergedChildren[childName],
                contractChild,
            );
        } else {
            mergedChildren[childName] = markAllRefsAsStubs(contractChild);
        }
    }

    const childrenChanged =
        Object.keys(mergedChildren).length !== Object.keys(templateRefs.children).length ||
        Object.keys(mergedChildren).some((k) => mergedChildren[k] !== templateRefs.children[k]);
    if (stubRefs.length === 0 && !childrenChanged) return templateRefs;
    return mkRefsTree(
        [...templateRefs.refs, ...stubRefs],
        mergedChildren,
        templateRefs.repeated,
        templateRefs.imported?.refsTypeName,
        templateRefs.imported?.repeatedRefsTypeName,
    );
}

function markAllRefsAsStubs(tree: RefsTree): RefsTree {
    const stubbedRefs = tree.refs.map((ref) =>
        mkRef(
            ref.originalName,
            ref.originalName,
            camelCase(`ref ${ref.originalName}`),
            ref.repeated,
            true,
            ref.viewStateType,
            ref.elementType,
        ),
    );
    const stubbedChildren: Record<string, RefsTree> = {};
    for (const [name, child] of Object.entries(tree.children)) {
        stubbedChildren[name] = markAllRefsAsStubs(child);
    }
    return mkRefsTree(
        stubbedRefs,
        stubbedChildren,
        tree.repeated,
        tree.imported?.refsTypeName,
        tree.imported?.repeatedRefsTypeName,
    );
}

export const COORD_ATTR = 'jay-coordinate-base';

/**
 * DL#243: the coordinate of a dynamic text that hydration adopts by coordinate inside
 * adoptDynamicElement — an interactive text among element siblings (mixed content). `null` for any
 * other text. The server writes `<!--jc:COORD-->` right before the text; the hydrate target emits
 * `adoptText(accessor, 'COORD')`.
 *
 * `<base>/t<n>` (Q10): `base` is the prefix of the parent's element children (the item scope for a
 * forEach item root); `n` counts the parent's non-whitespace text children in template order.
 */
export function textCoordinate(text: Node, interactivePaths: Set<string>): string | null {
    const content = (text as Node & { innerText?: string }).innerText || '';
    if (parseTextBindingPaths(content).length === 0) return null;
    if (interactivePaths.size > 0 && !textHasInteractiveBindings(content, interactivePaths))
        return null;
    const parent = text.parentNode as HTMLElement;
    if (!parent || parent.rawTagName?.startsWith('jay:')) return null;
    const siblings = filterContentNodes(parent.childNodes);
    if (!siblings.some((node) => node.nodeType === NodeType.ELEMENT_NODE)) return null;
    const base = parent.getAttribute('forEach')
        ? parent.getAttribute(SCOPE_ATTR)
        : parent.getAttribute(COORD_ATTR);
    const index = siblings.filter((node) => node.nodeType === NodeType.TEXT_NODE).indexOf(text);
    return `${base}/t${index}`;
}

// ============================================================================
// Contract type helpers
// ============================================================================

/**
 * Replace 2-parameter JayContract type with 5-parameter version including phase types.
 * Used by generateElementFile, generateElementBridgeFile, and generateElementHydrateFile.
 */
export function expandContractType(renderedElement: string, baseName: string): string {
    const contractPattern = new RegExp(
        `export type ${baseName}Contract = JayContract<([^,]+), ${baseName}ElementRefs>;`,
        'g',
    );
    return renderedElement.replace(contractPattern, (_, viewStateType) => {
        return `export type ${baseName}Contract = JayContract<
    ${viewStateType},
    ${baseName}ElementRefs,
    ${baseName}SlowViewState,
    ${baseName}FastViewState,
    ${baseName}InteractiveViewState
>;`;
    });
}
