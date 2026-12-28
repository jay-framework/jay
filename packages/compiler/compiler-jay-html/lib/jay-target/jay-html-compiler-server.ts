/** Server element compilation target. Extracted from jay-html-compiler.ts (Design Log #118). */

import {
    Import,
    Imports,
    isEnumType,
    JayErrorType,
    JayPromiseType,
    RenderFragment,
    typeUsesHtmlContent,
    WithValidations,
} from '@jay-framework/compiler-shared';
import { buildStructuralCoercions } from './structural-coercions';
import { HTMLElement, NodeType } from 'node-html-parser';
import Node from 'node-html-parser/dist/nodes/node';
import {
    ElementParse,
    parseCondition,
    parseServerClassExpression,
    parseServerTargetCondition,
    parseServerTemplateExpression,
    parseStyleDeclarations,
    parseTextExpression,
    ServerValidations,
    toBooleanCondition,
    validationsOf,
    Variables,
} from '../expressions/expression-compiler';
import { camelCase } from '../case-utils';
import { JayHeadlessImports, JayHtmlSourceFile } from './jay-html-source-file';
import {
    AsyncDirectiveTypes,
    checkAsync,
    ensureSingleChildElement,
    getComponentName,
    isConditional,
    isForEach,
} from './jay-html-helpers';
import { generateTypes } from './jay-html-compile-types';
import {
    generateToClientViewState,
    type HeadlessInstanceProjection,
} from './client-view-state-projection';
import { Indent } from './indent';
import { assignCoordinates } from './assign-coordinates';
import {
    COORD_ATTR,
    extractHeadlessCoordinate,
    filterContentNodes,
    decodedGrammarInput,
    isIgnorableWhitespace,
    isPreformatted,
    restoreBraceSentinels,
    textCoordinate,
    isBooleanMapping,
    isDirectiveAttribute,
    isValidationError,
    parseAttributeBinding,
    parseTextBinding,
    PROPERTY,
    propertyMapping,
    resolveHeadlessImport,
    escapeForGrammar,
    escapeForJsString,
    escapeStaticAttrForJs,
    validateAsyncAccessor,
    validateForEachAccessor,
    findHtmlContentBindings,
} from './jay-html-compiler-shared';
import {
    buildInteractivePaths,
    buildPageInteractivePaths,
    textHasInteractiveBindings,
} from './jay-html-compiler-phase';

interface ServerContext {
    variables: Variables;
    indent: Indent;
    /** Contract names from headless imports (for <jay:contract-name> detection) */
    headlessContractNames: Set<string>;
    /** Full headless imports (for headless instance compilation) */
    headlessImports: JayHeadlessImports[];
    /** Counter for unique headless instance variable names */
    headlessInstanceCounter: { count: number };
    /** Variable mappings for forEach trackBy expressions.
     *  Used for __headlessInstances key computation inside forEach. */
    varMappings: Record<string, string>;
    /** Whether we're inside a forEach (affects instance key computation) */
    insideForEach: boolean;
    /** Property paths whose phase is 'fast+interactive' — only these need client adoption */
    interactivePaths: Set<string>;
    /** Parent has interactive children (conditionals/forEach) — siblings need jay-coordinate for Kindergarten */
    parentHasInteractiveChildren: boolean;
    /** Headless instances rendered so far, for the generated `toClientViewState` (DL#261). */
    instanceProjections: HeadlessInstanceProjection[];
    /** Invalid-binding validations of the whole file, one per source location (DL#296). */
    validations: ServerValidations;
}

/** Helper: create a single-line w() statement as a RenderFragment */
function w(indent: Indent, code: string, imports: Imports = Imports.none()): RenderFragment {
    return new RenderFragment(`${indent.firstLine}w(${code});`, imports);
}

/**
 * DL#243: a child that renders nothing (false `if`, empty `forEach`) leaves a coordinate comment in
 * its place, so hydration can find it and the texts around it do not merge.
 */
function coordinateComment(coordinate: string | null): string {
    return `'<!--jc:${coordinate}-->'`;
}

function renderServerNode(node: Node, context: ServerContext): RenderFragment {
    if (node.nodeType === NodeType.ELEMENT_NODE && (node as HTMLElement).tagName === 'STYLE') {
        const css = escapeForJsString((node as HTMLElement).text);
        return w(context.indent, `'<style>${css}</style>'`);
    }
    if (node.nodeType === NodeType.TEXT_NODE) {
        if (isIgnorableWhitespace(node)) return RenderFragment.empty();
        // Use template PEG rule to get raw accessor (no dt() wrapping)
        const [fragment, isDynamic] = parseServerText(node, context.variables, context.validations);
        if (isDynamic) {
            const text = w(
                context.indent,
                `escapeHtml(String(${fragment.rendered}))`,
                Imports.for(Import.escapeHtml),
            );
            // DL#243: text that hydration adopts by coordinate is preceded by its coordinate comment.
            const coordinate = textCoordinate(node, context.interactivePaths);
            return coordinate
                ? mergeServerFragments([w(context.indent, coordinateComment(coordinate)), text])
                : text;
        }
        // Static text — fragment.rendered is already single-quoted
        return w(context.indent, fragment.rendered);
    }
    if (node.nodeType === NodeType.ELEMENT_NODE) {
        return renderServerElement(node as HTMLElement, context);
    }
    return RenderFragment.empty();
}

function renderServerElement(element: HTMLElement, context: ServerContext): RenderFragment {
    const { variables, indent } = context;

    // --- Headless component instance (<jay:contract-name>) ---
    // Must be checked BEFORE conditional, since a headless instance may have if= attribute
    // and renderServerHeadlessInstance handles the if= internally.
    const componentMatch = getComponentName(
        element.rawTagName,
        new Set(), // No headful component imports in server-element target
        context.headlessContractNames,
    );
    if (componentMatch !== null && componentMatch.kind === 'headless-instance') {
        return renderServerHeadlessInstance(element, context, componentMatch.name);
    }

    if (isConditional(element) && isForEach(element)) {
        return new RenderFragment('', Imports.none(), [
            `"if" and "forEach" cannot be on the same element. Wrap the forEach in a separate element: <div if="..."><div forEach="...">...</div></div>`,
        ]);
    }

    // --- Conditional (if=) ---
    if (isConditional(element)) {
        const condition = element.getAttribute('if');
        // Use condition PEG rule (raw expression, no arrow function wrapping)
        const renderedCondition = parseServerTargetCondition(
            condition,
            variables,
            () => parseCondition(condition, variables).validations,
            context.validations.at(element, 'if'),
        );
        // Force coordinate assignment on conditional elements to keep the coordinate
        // counter aligned with the hydrate target (which always assigns coordinates
        // to conditionals). Without this, coordinates diverge after the first
        // conditional and hydration fails to adopt the correct elements.
        const body = renderServerElementContent(element, {
            ...context,
            indent: new Indent(indent.curr + '    '),
        });
        const absent = w(
            new Indent(indent.curr + '    '),
            coordinateComment(element.getAttribute(COORD_ATTR)),
        );
        return new RenderFragment(
            `${indent.firstLine}if (${renderedCondition.rendered}) {\n${body.rendered}\n${indent.firstLine}} else {\n${absent.rendered}\n${indent.firstLine}}`,
            body.imports,
            [...renderedCondition.validations, ...body.validations],
        );
    }

    // --- forEach ---
    if (isForEach(element)) {
        const forEach = element.getAttribute('forEach');
        const trackBy = element.getAttribute('trackBy');

        const validated = validateForEachAccessor(forEach, variables);
        if (isValidationError(validated)) return validated;
        const { accessor: forEachAccessor, childVariables: forEachVariables } = validated;

        const arrayExpr = forEachAccessor.render().rendered;
        const itemIndent = new Indent(indent.curr + '    ');
        const trackByExpr = `${forEachVariables.currentVar}.${trackBy}`;
        const itemContext: ServerContext = {
            ...context,
            variables: forEachVariables,
            indent: itemIndent,
            varMappings: { ...context.varMappings, [trackBy]: trackByExpr },
            insideForEach: true,
        };
        const openTag = renderServerOpenTag(element, itemContext, null);
        // Static coordinate from jay-coordinate-base (same for every iteration)
        const itemCoord = element.getAttribute(COORD_ATTR);
        const itemTagEnd = openTagEnd(element, false);
        const coordinateW = itemCoord
            ? w(itemIndent, `' jay-coordinate="${itemCoord}"${itemTagEnd}'`)
            : w(itemIndent, `'${itemTagEnd}'`);

        // Render children. DL#261: an html-content sole child is emitted raw (`htmlOf`), as in
        // renderServerElementContent — renderServerNode would escape it as text.
        const childNodes = filterContentNodes(element.childNodes);
        const itemHtmlContent = findHtmlContentBindings(childNodes, forEachVariables);
        const htmlContentChild =
            itemHtmlContent.length > 0
                ? soleHtmlContentFragment(childNodes, forEachVariables, context.validations)
                : null;
        if (itemHtmlContent.length > 0 && !htmlContentChild)
            return new RenderFragment('', Imports.none(), [
                `html-content binding {${itemHtmlContent[0]}} must be the sole child of its parent element, not mixed with sibling elements`,
            ]);
        const children = htmlContentChild
            ? w(
                  itemIndent,
                  `htmlOf(${htmlContentChild.rendered})`,
                  Imports.for(Import.htmlOfServer),
              )
            : mergeServerFragments(childNodes.map((child) => renderServerNode(child, itemContext)));
        const closeTag = w(itemIndent, `'</${element.rawTagName}>'`);

        const itemBody = mergeServerFragments([openTag, coordinateW, children, closeTag]);

        const safeArrayExpr = arrayExpr.includes('?.') ? `(${arrayExpr} ?? [])` : arrayExpr;
        const absent = w(itemIndent, coordinateComment(itemCoord));
        return new RenderFragment(
            `${indent.firstLine}for (const ${forEachVariables.currentVar} of ${safeArrayExpr}) {\n${itemBody.rendered}\n${indent.firstLine}}\n` +
                `${indent.firstLine}if (${safeArrayExpr}.length === 0) {\n${absent.rendered}\n${indent.firstLine}}`,
            itemBody.imports,
            itemBody.validations,
        );
    }

    // --- Async directives are handled by the parent's child processing ---
    // when-loading, when-resolved, when-rejected are never reached here
    // because renderServerElementContent groups them and handles them directly.

    // --- Regular element ---
    return renderServerElementContent(element, context);
}

/**
 * Render a headless component instance for the server-element target.
 * The inline template children are rendered directly (no wrapper element for <jay:xxx>)
 * using the instance's ViewState from `vs.__headlessInstances[coordinateKey]`.
 */
function renderServerHeadlessInstance(
    element: HTMLElement,
    context: ServerContext,
    contractName: string,
): RenderFragment {
    const { indent } = context;

    // Find the matching headless import
    const headlessResult = resolveHeadlessImport(contractName, context.headlessImports);
    if (isValidationError(headlessResult)) return headlessResult;
    const headlessImport = headlessResult;

    // Generate unique variable name for this instance's ViewState
    const idx = context.headlessInstanceCounter.count++;
    const varName = `vs_${contractName.replace(/-/g, '_')}${idx}`;
    const viewStateTypeName = headlessImport.rootType.name;

    // Read instance coordinate from pre-assigned jay-coordinate-base (DL#103)
    const coordResult = extractHeadlessCoordinate(element, contractName);
    if (isValidationError(coordResult)) return coordResult;
    const { instanceCoord, coordinateSuffix } = coordResult;

    // Compute __headlessInstances lookup key (DL#126).
    // With scoped coordinates, the key is the full jay-coordinate-base value
    // for static instances. For forEach, the key includes the
    // runtime trackBy value.
    let instanceKeyExpr: string;

    if (context.insideForEach) {
        // forEach: need trackBy expression from varMappings for comma-separated key.
        const trackByKeys = Object.keys(context.varMappings);
        const trackByExpr =
            trackByKeys.length > 0
                ? context.varMappings[trackByKeys[trackByKeys.length - 1]]
                : 'undefined';
        instanceKeyExpr = `String(${trackByExpr}) + ',${coordinateSuffix}'`;
    } else {
        // Static: use the full instance coordinate as key
        instanceKeyExpr = `'${instanceCoord}'`;
    }
    context.instanceProjections.push(
        context.insideForEach
            ? { keySuffix: coordinateSuffix, rootType: headlessImport.rootType }
            : { staticKey: instanceCoord, rootType: headlessImport.rootType },
    );

    // Handle `if` condition on the <jay:xxx> tag — uses page ViewState (not instance's)
    const ifCondition = element.attributes.if;

    // Compile inline template children against the component's ViewState,
    // using the instance variable name so expressions resolve to vs_product_card0.name etc.
    // DL#193 Phase 2c: parent the instance scope to the enclosing (page) scope and mark it lexical,
    // so an override binding spliced into the instance body (authored in the page scope, carried as a
    // `$parent` shift) climbs to the page scope and emits its `vs` directly — the server renders the
    // whole tree in one function, so `vs` is lexically in scope inside the instance template too.
    const componentVariables = new Variables(
        headlessImport.rootType,
        context.variables,
        0,
        varName,
    ).asLexical();
    const childNodes = filterContentNodes(element.childNodes);

    if (childNodes.length === 0) {
        return new RenderFragment('', Imports.none(), [
            `Headless component instance <jay:${contractName}> must have inline template content`,
        ]);
    }

    // Create a context for the inline template with the instance's ViewState.

    // Use the headless component's contract for interactivePaths — the widget's bindings
    // are resolved against the widget's contract, not the page's contract.
    const bodyIndent = ifCondition
        ? new Indent(indent.curr + '        ') // Inside if + if guard
        : new Indent(indent.curr + '    '); // Inside if guard only
    const instanceContext: ServerContext = {
        ...context,
        variables: componentVariables,
        indent: bodyIndent,
        // Pass headless contract names through so nested headless instances
        // inside headfull FS component templates can be detected (DL#123)
        headlessContractNames: context.headlessContractNames,
        interactivePaths: buildInteractivePaths(headlessImport.contract),
    };

    // Render inline template children.
    // Children have pre-assigned jay-coordinate-base from the pre-processor.
    // Multi-child wrapping was done by slow rendering or assignCoordinates.
    // The root child element must always emit jay-coordinate so the hydrate
    // target's adoptElement can find it and wire children (including refs).
    const renderedChildren = mergeServerFragments(
        childNodes.map((child) => {
            if (child.nodeType === NodeType.ELEMENT_NODE) {
                const el = child as HTMLElement;
                // Use renderServerElement for children with directives (forEach, if)
                // so they're handled before element content rendering.
                if (isForEach(el) || isConditional(el)) {
                    return renderServerElement(el, instanceContext);
                }
                return renderServerElementContent(el, instanceContext, {
                    isRoot: true,
                });
            }
            return renderServerNode(child, instanceContext);
        }),
    );

    // Build the guarded block:
    //   const vs_pc0 = (vs as any).__headlessInstances?.[key] as Type | undefined;
    //   if (vs_pc0) { ... rendered children ... }
    const guardIndent = ifCondition ? new Indent(indent.curr + '    ') : indent;
    // Structural passthrough instances echo raw string props; coerce them to
    // their declared contract types so the SSR HTML matches the compiled template and
    // the client's coerced prop getter (DL#196).
    const coercions = headlessImport.structural
        ? buildStructuralCoercions(`${varName}_raw`, headlessImport.contract?.tags ?? [])
        : [];
    const extractionLines =
        coercions.length > 0
            ? [
                  `${guardIndent.firstLine}const ${varName}_raw = (vs as any).__headlessInstances?.[${instanceKeyExpr}] as any;`,
                  `${guardIndent.firstLine}const ${varName} = ${varName}_raw ? ({ ...${varName}_raw, ${coercions.join(', ')} } as ${viewStateTypeName}) : undefined;`,
              ]
            : [
                  `${guardIndent.firstLine}const ${varName} = (vs as any).__headlessInstances?.[${instanceKeyExpr}] as ${viewStateTypeName} | undefined;`,
              ];
    const guardedBlock = [
        ...extractionLines,
        `${guardIndent.firstLine}if (${varName}) {`,
        renderedChildren.rendered,
        `${guardIndent.firstLine}}`,
    ].join('\n');

    // If there's an `if` condition, wrap in the page-level condition first
    let result: string;
    let conditionValidations: string[] = [];
    if (ifCondition) {
        const renderedCondition = parseServerTargetCondition(
            ifCondition,
            context.variables,
            () => parseCondition(ifCondition, context.variables).validations,
            context.validations.at(element, 'if'),
        );
        conditionValidations = renderedCondition.validations;
        result = [
            `${indent.firstLine}if (${renderedCondition.rendered}) {`,
            guardedBlock,
            `${indent.firstLine}} else {`,
            w(new Indent(indent.curr + '    '), coordinateComment(instanceCoord)).rendered,
            `${indent.firstLine}}`,
        ].join('\n');
    } else {
        result = guardedBlock;
    }

    return new RenderFragment(result, renderedChildren.imports, [
        ...conditionValidations,
        ...renderedChildren.validations,
    ]);
}

/** Merge multiple server fragments, filtering out empty ones. */
function mergeServerFragments(fragments: RenderFragment[]): RenderFragment {
    return fragments
        .filter((f) => f.rendered.trim().length > 0)
        .reduce((prev, curr) => RenderFragment.merge(prev, curr, '\n'), RenderFragment.empty());
}

/**
 * Build the opening tag w() calls (tag name + attributes) as a RenderFragment.
 * coordinateClose: if non-null, append jay-coordinate and '>'; if null, just '>'.
 */
function renderServerOpenTag(
    element: HTMLElement,
    context: ServerContext,
    coordinateClose: string | null,
): RenderFragment {
    const parts: RenderFragment[] = [];
    parts.push(w(context.indent, `'<${element.rawTagName}'`));

    const attrs = renderServerAttributes(element, context);
    if (attrs.rendered.trim()) {
        parts.push(attrs);
    }

    // coordinateClose is appended by the caller for forEach (dynamic coordinate)
    // For regular elements, it's included here
    if (coordinateClose !== null) {
        parts.push(w(context.indent, `' jay-coordinate="${coordinateClose}">'`));
    }
    // If coordinateClose is null, caller handles closing the tag

    return mergeServerFragments(parts);
}

function renderServerAttributes(element: HTMLElement, context: ServerContext): RenderFragment {
    const { variables, indent } = context;
    const attributes = element.attributes;
    const parts: RenderFragment[] = [];

    Object.keys(attributes).forEach((attrName) => {
        const attrCanonical = attrName.toLowerCase();
        if (isDirectiveAttribute(attrCanonical, 'data-jay-dynamic')) return;

        const attrValue = attributes[attrName];

        if (isBooleanMapping(attrCanonical)) {
            if (attrValue === '') {
                parts.push(w(indent, `' ${attrName}'`));
            } else {
                const condExpr = parseServerTargetCondition(
                    toBooleanCondition(attrValue),
                    variables,
                    elementParseForAttribute(attrCanonical, attrValue, variables),
                    context.validations.at(element, attrCanonical),
                );
                parts.push(
                    new RenderFragment(
                        `${indent.firstLine}if (${condExpr.rendered}) { w(' ${attrName}'); }`,
                    ),
                );
            }
        } else if (propertyMapping[attrCanonical]?.type === PROPERTY) {
            const [fragment, isDynamic] = parseServerTemplateExpression(
                escapeForGrammar(attrValue),
                variables,
                elementParseForAttribute(attrCanonical, attrValue, variables),
                context.validations.at(element, attrCanonical),
            );
            if (isDynamic) {
                parts.push(
                    w(
                        indent,
                        `' ${attrName}="' + escapeAttr(String(${fragment.rendered})) + '"'`,
                        Imports.for(Import.escapeAttr),
                    ),
                );
            } else {
                const escaped = escapeStaticAttrForJs(attrValue);
                parts.push(w(indent, `' ${attrName}="${escaped}"'`));
            }
        } else if (attrCanonical === 'class') {
            const classExpr = parseServerClassExpression(
                attrValue,
                variables,
                context.validations.at(element, attrCanonical),
            );
            if (classExpr.imports.has(Import.dynamicAttribute)) {
                const rawExpr = classExpr.rendered.replace(/^da\(\w+ => /, '').replace(/\)$/, '');
                const classImports = classExpr.imports.has(Import.classNames)
                    ? Imports.for(Import.escapeAttr, Import.classNamesServer)
                    : Imports.for(Import.escapeAttr);
                parts.push(
                    w(indent, `' class="' + escapeAttr(String(${rawExpr})) + '"'`, classImports),
                );
            } else {
                const escaped = escapeStaticAttrForJs(attrValue);
                parts.push(w(indent, `' class="${escaped}"'`));
            }
        } else if (attrCanonical === 'style') {
            const [fragment, isDynamic] = parseServerTemplateExpression(
                escapeForGrammar(attrValue),
                variables,
                elementParseForAttribute(attrCanonical, attrValue, variables),
                context.validations.at(element, attrCanonical),
            );
            if (isDynamic) {
                parts.push(
                    w(
                        indent,
                        `' style="' + escapeAttr(String(${fragment.rendered})) + '"'`,
                        Imports.for(Import.escapeAttr),
                    ),
                );
            } else {
                const escaped = escapeStaticAttrForJs(attrValue);
                parts.push(w(indent, `' style="${escaped}"'`));
            }
        } else {
            const [fragment, isDynamic] = parseServerTemplateExpression(
                escapeForGrammar(attrValue),
                variables,
                elementParseForAttribute(attrCanonical, attrValue, variables),
                context.validations.at(element, attrCanonical),
            );
            if (isDynamic) {
                parts.push(
                    w(
                        indent,
                        `' ${attrName}="' + escapeAttr(String(${fragment.rendered})) + '"'`,
                        Imports.for(Import.escapeAttr),
                    ),
                );
            } else {
                const escaped = escapeStaticAttrForJs(attrValue);
                parts.push(w(indent, `' ${attrName}="${escaped}"'`));
            }
        }
    });

    return mergeServerFragments(parts);
}

/** Void elements that don't have closing tags */
const voidElements = new Set([
    'area',
    'base',
    'br',
    'col',
    'embed',
    'hr',
    'img',
    'input',
    'link',
    'meta',
    'param',
    'source',
    'track',
    'wbr',
]);

/**
 * Render a server node as a string concatenation expression (for async template functions).
 * Instead of w() calls, returns string expressions like `'<span>' + escapeHtml(String(val)) + '</span>'`.
 */
function renderServerNodeAsString(node: Node, context: ServerContext): RenderFragment {
    if (node.nodeType === NodeType.TEXT_NODE) {
        if (isIgnorableWhitespace(node)) return RenderFragment.empty();
        const [fragment, isDynamic] = parseServerText(node, context.variables, context.validations);
        if (isDynamic) {
            return new RenderFragment(
                `escapeHtml(String(${fragment.rendered}))`,
                Imports.for(Import.escapeHtml),
            );
        }
        return new RenderFragment(fragment.rendered);
    }
    if (node.nodeType === NodeType.ELEMENT_NODE) {
        const el = node as HTMLElement;
        // Handle forEach inside template strings — use .map().join('')
        if (isForEach(el)) {
            return renderServerForEachAsString(el, context);
        }
        return renderServerElementAsString(el, context);
    }
    return RenderFragment.empty();
}

/**
 * Render a forEach element as a string expression using .map().join('').
 */
function renderServerForEachAsString(element: HTMLElement, context: ServerContext): RenderFragment {
    const { variables } = context;
    const forEach = element.getAttribute('forEach');

    const validated = validateForEachAccessor(forEach, variables);
    if (isValidationError(validated)) return validated;
    const { accessor: forEachAccessor, childVariables: forEachVariables } = validated;

    const arrayExpr = forEachAccessor.render().rendered;
    const itemContext: ServerContext = {
        ...context,
        variables: forEachVariables,
    };

    // Render the element content (not the forEach wrapper) as a string
    const itemContent = renderServerElementAsString(element, itemContext);

    const safeArrayExpr = arrayExpr.includes('?.') ? `(${arrayExpr} ?? [])` : arrayExpr;
    return new RenderFragment(
        `${safeArrayExpr}.map((${forEachVariables.currentVar}) => ${itemContent.rendered}).join('')`,
        itemContent.imports,
        itemContent.validations,
    );
}

/**
 * Render a server element as a string concatenation expression (for async template functions).
 * Handles conditionals and forEach within resolved/rejected templates.
 */
function renderServerElementAsString(
    element: HTMLElement,
    context: ServerContext,
    overrideCoordinate?: string,
): RenderFragment {
    const { variables } = context;
    const refAttr = element.attributes.ref;
    const refName = refAttr ? camelCase(refAttr) : null;

    const childNodes = filterContentNodes(element.childNodes, true);

    // Determine coordinate
    let dynamicTextFragment: RenderFragment | null = null;
    if (childNodes.length === 1 && childNodes[0].nodeType === NodeType.TEXT_NODE) {
        const [fragment, isDynamic] = parseServerText(
            childNodes[0],
            variables,
            context.validations,
        );
        if (isDynamic) {
            dynamicTextFragment = fragment;
        }
    }

    const needsCoordinate =
        overrideCoordinate !== undefined ||
        dynamicTextFragment !== null ||
        refName !== null ||
        hasDynamicAttributeBindings(element, variables, context.validations) ||
        hasInteractiveChildElements(childNodes) ||
        hasMixedContentDynamicText(childNodes);

    // Read pre-assigned coordinate from jay-coordinate-base
    const coordTemplate = element.getAttribute(COORD_ATTR);
    const coordinate = coordTemplate || (needsCoordinate ? overrideCoordinate || null : null);

    const isVoid = voidElements.has(element.rawTagName.toLowerCase());
    const closeTag = openTagEnd(element, isVoid);
    const stringParts: RenderFragment[] = [];

    // Opening tag
    stringParts.push(new RenderFragment(`'<${element.rawTagName}'`));

    // Attributes (rendered as string parts)
    const attrs = renderServerAttributesAsString(element, context);
    if (attrs.rendered.trim()) {
        stringParts.push(attrs);
    }

    if (coordinate !== null) {
        stringParts.push(new RenderFragment(`' jay-coordinate="${coordinate}"${closeTag}'`));
    } else {
        stringParts.push(new RenderFragment(`'${closeTag}'`));
    }

    if (!isVoid) {
        // Children
        if (dynamicTextFragment) {
            stringParts.push(
                new RenderFragment(
                    `escapeHtml(String(${dynamicTextFragment.rendered}))`,
                    Imports.for(Import.escapeHtml),
                ),
            );
        } else {
            for (const child of childNodes) {
                const childFragment = renderServerNodeAsString(child, context);
                if (childFragment.rendered.trim()) {
                    stringParts.push(childFragment);
                }
            }
        }

        // Closing tag
        stringParts.push(new RenderFragment(`'</${element.rawTagName}>'`));
    }

    // Join all parts with ' + '
    const filtered = stringParts.filter((f) => f.rendered.trim().length > 0);
    if (filtered.length === 0) return RenderFragment.empty();
    return filtered.reduce(
        (prev, curr) =>
            new RenderFragment(
                prev.rendered + ' + ' + curr.rendered,
                prev.imports.plus(curr.imports),
                [...prev.validations, ...curr.validations],
            ),
    );
}

/**
 * Render attributes as string parts for template string mode.
 * Returns a fragment like `' class="foo"' + ' href="' + escapeAttr(...) + '"'`
 */
function renderServerAttributesAsString(
    element: HTMLElement,
    context: ServerContext,
): RenderFragment {
    const { variables } = context;
    const attributes = element.attributes;
    const parts: RenderFragment[] = [];

    Object.keys(attributes).forEach((attrName) => {
        const attrCanonical = attrName.toLowerCase();
        if (isDirectiveAttribute(attrCanonical, 'data-jay-dynamic')) return;

        const attrValue = attributes[attrName];

        if (isBooleanMapping(attrCanonical)) {
            if (attrValue === '') {
                parts.push(new RenderFragment(`' ${attrName}'`));
            }
        } else if (propertyMapping[attrCanonical]?.type === PROPERTY) {
            const [fragment, isDynamic] = parseServerTemplateExpression(
                escapeForGrammar(attrValue),
                variables,
                elementParseForAttribute(attrCanonical, attrValue, variables),
                context.validations.at(element, attrCanonical),
            );
            if (isDynamic) {
                parts.push(
                    new RenderFragment(
                        `' ${attrName}="' + escapeAttr(String(${fragment.rendered})) + '"'`,
                        Imports.for(Import.escapeAttr),
                    ),
                );
            } else {
                const escaped = escapeStaticAttrForJs(attrValue);
                parts.push(new RenderFragment(`' ${attrName}="${escaped}"'`));
            }
        } else if (attrCanonical === 'class') {
            const classExpr = parseServerClassExpression(
                attrValue,
                variables,
                context.validations.at(element, attrCanonical),
            );
            if (classExpr.imports.has(Import.dynamicAttribute)) {
                const rawExpr = classExpr.rendered.replace(/^da\(\w+ => /, '').replace(/\)$/, '');
                const classImports = classExpr.imports.has(Import.classNames)
                    ? Imports.for(Import.escapeAttr, Import.classNamesServer)
                    : Imports.for(Import.escapeAttr);
                parts.push(
                    new RenderFragment(
                        `' class="' + escapeAttr(String(${rawExpr})) + '"'`,
                        classImports,
                    ),
                );
            } else {
                const escaped = escapeStaticAttrForJs(attrValue);
                parts.push(new RenderFragment(`' class="${escaped}"'`));
            }
        } else if (attrCanonical === 'style') {
            const [fragment, isDynamic] = parseServerTemplateExpression(
                escapeForGrammar(attrValue),
                variables,
                elementParseForAttribute(attrCanonical, attrValue, variables),
                context.validations.at(element, attrCanonical),
            );
            if (isDynamic) {
                parts.push(
                    new RenderFragment(
                        `' style="' + escapeAttr(String(${fragment.rendered})) + '"'`,
                        Imports.for(Import.escapeAttr),
                    ),
                );
            } else {
                const escaped = escapeStaticAttrForJs(attrValue);
                parts.push(new RenderFragment(`' style="${escaped}"'`));
            }
        } else {
            const [fragment, isDynamic] = parseServerTemplateExpression(
                escapeForGrammar(attrValue),
                variables,
                elementParseForAttribute(attrCanonical, attrValue, variables),
                context.validations.at(element, attrCanonical),
            );
            if (isDynamic) {
                parts.push(
                    new RenderFragment(
                        `' ${attrName}="' + escapeAttr(String(${fragment.rendered})) + '"'`,
                        Imports.for(Import.escapeAttr),
                    ),
                );
            } else {
                const escaped = escapeStaticAttrForJs(attrValue);
                parts.push(new RenderFragment(`' ${attrName}="${escaped}"'`));
            }
        }
    });

    const filtered = parts.filter((f) => f.rendered.trim().length > 0);
    if (filtered.length === 0) return RenderFragment.empty();
    return filtered.reduce(
        (prev, curr) =>
            new RenderFragment(
                prev.rendered + ' + ' + curr.rendered,
                prev.imports.plus(curr.imports),
                [...prev.validations, ...curr.validations],
            ),
    );
}

/**
 * Collect async directive groups from child nodes.
 * Groups when-loading, when-resolved, when-rejected by property name.
 */
interface AsyncGroup {
    propertyName: string;
    loadingElement: HTMLElement | null;
    resolvedElement: HTMLElement | null;
    rejectedElement: HTMLElement | null;
}

function collectAsyncGroups(childNodes: Node[]): Map<string, AsyncGroup> {
    const groups = new Map<string, AsyncGroup>();
    for (const child of childNodes) {
        if (child.nodeType !== NodeType.ELEMENT_NODE) continue;
        const el = child as HTMLElement;
        const asyncDir = checkAsync(el);
        if (!asyncDir.isAsync) continue;
        const propName = el.getAttribute(asyncDir.directive);
        if (!groups.has(propName)) {
            groups.set(propName, {
                propertyName: propName,
                loadingElement: null,
                resolvedElement: null,
                rejectedElement: null,
            });
        }
        const group = groups.get(propName);
        if (asyncDir === AsyncDirectiveTypes.loading) group.loadingElement = el;
        else if (asyncDir === AsyncDirectiveTypes.resolved) group.resolvedElement = el;
        else if (asyncDir === AsyncDirectiveTypes.rejected) group.rejectedElement = el;
    }
    return groups;
}

function renderServerElementContent(
    element: HTMLElement,
    context: ServerContext,
    options?: { isRoot?: boolean },
): RenderFragment {
    const { variables, indent } = context;

    // Check if this element has a single dynamic text child
    const childNodes = filterContentNodes(element.childNodes, true);

    let dynamicTextFragment: RenderFragment | null = null;
    const dataJayDynamic = element.getAttribute('data-jay-dynamic');
    if (dataJayDynamic) {
        const [fragment, isDynamic] = parseServerTemplateExpression(
            escapeForGrammar(dataJayDynamic),
            variables,
            // Mirrors the hydrate target's data-jay-dynamic parse, which does not decode entities
            // (unlike parseServerText for text nodes) — keep the two in sync.
            () => parseTextExpression(escapeForGrammar(dataJayDynamic), variables).validations,
            dataJayDynamicSite(element, context.validations),
        );
        if (isDynamic) {
            dynamicTextFragment = fragment;
        }
        // Skip coordinate if bindings are all non-interactive (slow/fast-only)
        if (
            dynamicTextFragment &&
            context.interactivePaths.size > 0 &&
            !textHasInteractiveBindings(dataJayDynamic, context.interactivePaths)
        ) {
            dynamicTextFragment = null;
        }
    } else if (childNodes.length === 1 && childNodes[0].nodeType === NodeType.TEXT_NODE) {
        const text = childNodes[0].innerText || '';
        const [fragment, isDynamic] = parseServerText(
            childNodes[0],
            variables,
            context.validations,
        );
        if (isDynamic) {
            dynamicTextFragment = fragment;
        }
        // Skip coordinate if bindings are all non-interactive (slow/fast-only)
        if (
            dynamicTextFragment &&
            context.interactivePaths.size > 0 &&
            !textHasInteractiveBindings(text, context.interactivePaths)
        ) {
            dynamicTextFragment = null;
        }
    }

    // Determine if this element needs a jay-coordinate attribute.
    // Only emit for elements that the hydrate target needs to adopt.
    // Root must always emit: hydrate needs adoptElement("0", ...) to resolve.
    // Interactive conditional elements (if=) must emit: hydrate adoptElement fails otherwise,
    // causing createFallback to create duplicates (SSR content + client-created).
    // All conditionals need coordinates so the hydrate script can adopt them (DL#144).
    // Non-interactive conditionals use guarded adoption; interactive ones use hydrateConditional.
    const refName = element.attributes.ref ? camelCase(element.attributes.ref) : null;
    const needsCoordinate =
        options?.isRoot === true ||
        isConditional(element) ||
        dynamicTextFragment !== null ||
        refName !== null ||
        hasDynamicAttributeBindings(element, variables, context.validations) ||
        hasInteractiveChildElements(childNodes) ||
        hasMixedContentDynamicTextInteractive(childNodes, context.interactivePaths) ||
        context.parentHasInteractiveChildren;

    // Read pre-assigned coordinate value from jay-coordinate-base (DL#103)
    const coordTemplate = needsCoordinate ? element.getAttribute(COORD_ATTR) : null;

    const isVoid = voidElements.has(element.rawTagName.toLowerCase());
    const closeTag = openTagEnd(element, isVoid);
    const parts: RenderFragment[] = [];

    // Opening tag
    parts.push(w(indent, `'<${element.rawTagName}'`));
    const attrs = renderServerAttributes(element, context);
    if (attrs.rendered.trim()) {
        parts.push(attrs);
    }
    if (coordTemplate !== null) {
        parts.push(w(indent, `' jay-coordinate="${coordTemplate}"${closeTag}'`));
    } else {
        parts.push(w(indent, `'${closeTag}'`));
    }

    if (isVoid) return mergeServerFragments(parts);

    // Children
    const htmlContentBindings = findHtmlContentBindings(childNodes, variables);
    const htmlContentFragment =
        htmlContentBindings.length > 0
            ? (dynamicTextFragment ??
              soleHtmlContentFragment(childNodes, variables, context.validations))
            : null;
    if (htmlContentBindings.length > 0 && !htmlContentFragment) {
        return new RenderFragment('', Imports.none(), [
            `html-content binding {${htmlContentBindings[0]}} must be the sole child of its parent element, not mixed with sibling elements`,
        ]);
    }
    if (htmlContentFragment) {
        // DL#261: an html-content value is a string or `{ html, markdown? }` — HTML reads its html.
        parts.push(
            w(indent, `htmlOf(${htmlContentFragment.rendered})`, Imports.for(Import.htmlOfServer)),
        );
    } else if (dynamicTextFragment) {
        parts.push(
            w(
                indent,
                `escapeHtml(String(${dynamicTextFragment.rendered}))`,
                Imports.for(Import.escapeHtml),
            ),
        );
    } else {
        const childContext: ServerContext = {
            ...context,
            indent: new Indent(indent.curr + '    '),
            // DL#242: mixed content (dynamic text among element siblings) hydrates positionally through
            // adoptDynamicElement too — its element children need coordinates like interactive siblings.
            parentHasInteractiveChildren:
                hasInteractiveChildElements(childNodes) ||
                hasMixedContentDynamicTextInteractive(childNodes, context.interactivePaths),
        };
        // Collect async groups for this element's children
        const asyncGroups = collectAsyncGroups(childNodes);
        const processedAsyncProps = new Set<string>();

        for (const child of childNodes) {
            // Skip async resolved/rejected — they're handled when we encounter their loading sibling
            if (child.nodeType === NodeType.ELEMENT_NODE) {
                const asyncDir = checkAsync(child as HTMLElement);
                if (
                    asyncDir === AsyncDirectiveTypes.resolved ||
                    asyncDir === AsyncDirectiveTypes.rejected
                ) {
                    continue;
                }
                if (asyncDir === AsyncDirectiveTypes.loading) {
                    const propName = (child as HTMLElement).getAttribute(asyncDir.directive);
                    if (processedAsyncProps.has(propName)) continue;
                    processedAsyncProps.add(propName);

                    const group = asyncGroups.get(propName);
                    const asyncFragment = renderServerAsyncGroup(group, childContext);
                    if (asyncFragment.rendered.trim()) {
                        parts.push(asyncFragment);
                    }
                    continue;
                }
            }

            const childFragment = renderServerNode(child, childContext);
            if (childFragment.rendered.trim()) {
                parts.push(childFragment);
            }
        }
    }

    // Closing tag
    parts.push(w(indent, `'</${element.rawTagName}>'`));

    return mergeServerFragments(parts);
}

/**
 * Render an async group: when-loading inline + onAsync() call with resolved/rejected templates.
 */
function renderServerAsyncGroup(group: AsyncGroup, context: ServerContext): RenderFragment {
    const { variables, indent } = context;
    const propName = group.propertyName;
    const parts: RenderFragment[] = [];

    // Parse the async accessor from the parent's variables
    const asyncResult = validateAsyncAccessor(propName, 'when-loading', variables);
    if (isValidationError(asyncResult)) return asyncResult;
    const asyncAccessor = asyncResult;

    // 1. Render when-loading inline with jay-async wrapper
    if (group.loadingElement) {
        parts.push(w(indent, `'<div jay-async="${propName}:pending">'`));

        // Render the loading element's content (using parent variables — not resolved type)
        const loadingContent = renderServerElementContent(group.loadingElement, context);
        if (loadingContent.rendered.trim()) {
            parts.push(loadingContent);
        }

        parts.push(w(indent, `'</div>'`));
    }

    // 2. Build onAsync() call with resolved/rejected template functions
    const templateParts: string[] = [];
    let templateImports = Imports.none();
    const templateValidations: string[] = [];

    if (group.resolvedElement) {
        const promiseResolvedType = (asyncAccessor.resolvedType as JayPromiseType).itemType;
        // DL#193 Phase 2c: inherit the server's lexical-in-scope flag so a `$parent` climb out of an
        // async resolved template lands on an ancestor emitted by name (see generateServerElementFile).
        const resolvedVariables = new Variables(
            promiseResolvedType,
            variables,
            1,
            undefined,
            {},
            variables.lexicallyInScope,
        );
        const resolvedContext: ServerContext = {
            ...context,
            variables: resolvedVariables,
        };
        const resolvedString = renderServerElementAsString(
            group.resolvedElement,
            resolvedContext,
            propName,
        );
        templateParts.push(
            `resolved: (${resolvedVariables.currentVar}) => ${resolvedString.rendered}`,
        );
        templateImports = templateImports.plus(resolvedString.imports);
        templateValidations.push(...resolvedString.validations);
    }

    if (group.rejectedElement) {
        // DL#193 Phase 2c: inherit the server's lexical-in-scope flag (see resolvedVariables above).
        const rejectedVariables = new Variables(
            JayErrorType,
            variables,
            1,
            undefined,
            {},
            variables.lexicallyInScope,
        );
        const rejectedContext: ServerContext = {
            ...context,
            variables: rejectedVariables,
        };
        const rejectedString = renderServerElementAsString(
            group.rejectedElement,
            rejectedContext,
            propName,
        );
        templateParts.push(
            `rejected: (${rejectedVariables.currentVar}) => ${rejectedString.rendered}`,
        );
        templateImports = templateImports.plus(rejectedString.imports);
        templateValidations.push(...rejectedString.validations);
    }

    // Emit onAsync call
    const asyncExpr = asyncAccessor.render().rendered;
    const onAsyncCall = `${indent.firstLine}onAsync(${asyncExpr}, '${propName}', {${templateParts.join(', ')}});`;
    parts.push(new RenderFragment(onAsyncCall, templateImports, templateValidations));

    return mergeServerFragments(parts);
}

/**
 * The accessor of an element's sole `{htmlContent}` text child, whatever its phase (DL#261). The
 * coordinate logic above drops non-interactive text fragments; html-content is emitted raw either way.
 */
function soleHtmlContentFragment(
    childNodes: Node[],
    variables: Variables,
    validations: ServerValidations,
): RenderFragment | null {
    if (childNodes.length !== 1 || childNodes[0].nodeType !== NodeType.TEXT_NODE) return null;
    const [fragment, isDynamic] = parseServerText(childNodes[0], variables, validations);
    return isDynamic ? fragment : null;
}

/**
 * The end of an open tag, as JS literal text. DL#262: the browser drops one newline right after
 * `<pre>`, so one is always written there; content that starts with a newline then keeps it.
 */
function openTagEnd(element: HTMLElement, isVoid: boolean): string {
    if (isVoid) return ' />';
    return element.tagName === 'PRE' ? '>\\n' : '>';
}

/**
 * A text node's server render through the `template` rule, with the element target's parse for
 * validation parity (DL#253). Inside `<pre>`, whitespace is kept (DL#262).
 * - Static text is written as HTML, so it keeps its entities.
 * - Dynamic text is written through `escapeHtml`, so its static parts are decoded first (DL#262),
 *   or `a &amp; {x}` would be encoded twice.
 */
function parseServerText(
    node: Node,
    variables: Variables,
    validations: ServerValidations,
): [RenderFragment, boolean] {
    const text = node.innerText || '';
    const options = { preserveWhitespace: isPreformatted(node) };
    const elementParse = () => parseTextBinding(text, variables, options).validations;
    const site = validations.at(node, 'text');
    const html = parseServerTemplateExpression(
        escapeForGrammar(text, options),
        variables,
        elementParse,
        site,
    );
    if (!html[1]) return html;
    const [fragment] = parseServerTemplateExpression(
        decodedGrammarInput(text, options),
        variables,
        elementParse,
        site,
    );
    return [restoreBraceSentinels(fragment), true];
}

/**
 * DL#253: the element target's parse of an attribute value, for validation parity — the same
 * `parseStyleDeclarations` / `parseAttributeBinding` calls the element target renders from.
 */
function elementParseForAttribute(
    attrCanonical: string,
    attrValue: string,
    variables: Variables,
): ElementParse {
    if (attrCanonical === 'style')
        return () => validationsOf(parseStyleDeclarations(attrValue, variables));
    return () => parseAttributeBinding(attrCanonical, attrValue, variables).validations;
}

export function hasDynamicAttributeBindings(
    element: HTMLElement,
    variables: Variables,
    validations: ServerValidations,
): boolean {
    const attributes = element.attributes;
    for (const attrName of Object.keys(attributes)) {
        const attrCanonical = attrName.toLowerCase();
        if (isDirectiveAttribute(attrCanonical)) continue;
        const attrValue = attributes[attrName];
        const site =
            attrCanonical === 'data-jay-dynamic'
                ? dataJayDynamicSite(element, validations)
                : validations.at(element, attrCanonical);
        if (isBooleanMapping(attrCanonical)) {
            if (attrValue !== '') return true; // Dynamic boolean is always dynamic
        } else if (attrCanonical === 'class') {
            const classExpr = parseServerClassExpression(attrValue, variables, site);
            if (classExpr.imports.has(Import.dynamicAttribute)) return true;
        } else {
            const [, isDynamic] = parseServerTemplateExpression(
                escapeForGrammar(attrValue),
                variables,
                elementParseForAttribute(attrCanonical, attrValue, variables),
                site,
            );
            if (isDynamic) return true;
        }
    }
    return false;
}

/**
 * DL#296: the source location of a `data-jay-dynamic` binding. The slow-render pass writes the
 * attribute with the same binding as the element's text, so when the sole text child carries the
 * same binding, both are one location (the text node's) and report once.
 */
function dataJayDynamicSite(element: HTMLElement, validations: ServerValidations) {
    const binding = element.getAttribute('data-jay-dynamic').trim();
    const childNodes = filterContentNodes(element.childNodes, true);
    const soleText =
        childNodes.length === 1 && childNodes[0].nodeType === NodeType.TEXT_NODE
            ? childNodes[0]
            : null;
    return soleText && (soleText.innerText || '').trim() === binding
        ? validations.at(soleText, 'text')
        : validations.at(element, 'data-jay-dynamic');
}

export function hasInteractiveChildElements(childNodes: Node[]): boolean {
    return childNodes.some(
        (child) =>
            child.nodeType === NodeType.ELEMENT_NODE &&
            (isConditional(child as HTMLElement) ||
                isForEach(child as HTMLElement) ||
                checkAsync(child as HTMLElement).isAsync),
    );
}

/** Mixed content: text with binding + element siblings (DL#102). Parent needs jay-coordinate for adoptText. */
export function hasMixedContentDynamicText(childNodes: Node[]): boolean {
    const hasTextWithBinding = (n: Node) =>
        n.nodeType === NodeType.TEXT_NODE &&
        /\{[^}]+\}/.test((n as Node & { innerText?: string }).innerText || '');
    return (
        childNodes.some(hasTextWithBinding) &&
        childNodes.some((n) => n.nodeType === NodeType.ELEMENT_NODE)
    );
}

/** Phase-aware variant: only counts bindings that are interactive. */
export function hasMixedContentDynamicTextInteractive(
    childNodes: Node[],
    interactivePaths: Set<string>,
): boolean {
    const hasTextWithInteractiveBinding = (n: Node) =>
        n.nodeType === NodeType.TEXT_NODE &&
        /\{[^}]+\}/.test((n as Node & { innerText?: string }).innerText || '') &&
        (interactivePaths.size === 0 ||
            textHasInteractiveBindings(
                (n as Node & { innerText?: string }).innerText || '',
                interactivePaths,
            ));
    return (
        childNodes.some(hasTextWithInteractiveBinding) &&
        childNodes.some((n) => n.nodeType === NodeType.ELEMENT_NODE)
    );
}

export interface ServerElementOptions {
    /** Path to write debug coordinate pre-process output. When provided, the
     *  serialized DOM with jay-coordinate-base attributes is returned via result. */
    debugCoordinatePreprocessPath?: string;
}

export function generateServerElementFile(
    jayFile: JayHtmlSourceFile,
    _options?: ServerElementOptions,
): WithValidations<string> {
    const types = generateTypes(jayFile.types);
    // DL#193 Phase 2c: the server inlines the whole tree into one `renderToStream`, so every scope's
    // variable (`vs`, forEach item vars, instance vars) is lexically in scope at every binding site.
    // Marking the root lexical lets a `$parent` override binding emit the ancestor's `currentVar`
    // directly (and the flag flows to every child scope), instead of a client-only `_pN` param.
    const variables = new Variables(jayFile.types).asLexical();
    const rootElement = ensureSingleChildElement(jayFile.body);

    if (!rootElement.val) {
        return new WithValidations('', rootElement.validations);
    }

    const headlessImports = jayFile.headlessImports?.filter((h) => !h.key) ?? [];
    const headlessContractNames = new Set(headlessImports.map((h) => h.contractName));

    // Pre-process: assign coordinates to all elements (DL#103)
    assignCoordinates(jayFile.body, { headlessContractNames });

    const context: ServerContext = {
        variables,
        indent: new Indent('    '),
        headlessContractNames,
        headlessImports,
        headlessInstanceCounter: { count: 0 },
        varMappings: {},
        insideForEach: false,
        interactivePaths: buildPageInteractivePaths(
            jayFile.contract,
            jayFile.headlessImports ?? [],
        ),
        parentHasInteractiveChildren: false,
        instanceProjections: [],
        validations: new ServerValidations(),
    };

    // Render root element — coordinate comes from jay-coordinate-base.
    // Root must emit jay-coordinate="S0/0" so hydrate can resolve adoptElement("S0/0", ...).
    //
    // Check if the root element is a headless instance (<jay:xxx>) (DL#183).
    // renderServerElementContent doesn't detect headless instances — that's done by
    // renderServerElement. When the root IS a headless instance, route through it so the
    // instance's ViewState (vs.__headlessInstances[...]) and interactivePaths are used,
    // instead of binding the inline template against the (empty) page ViewState.
    // Mirrors the hydrate target (jay-html-compiler-hydrate.ts). Coordinates align by
    // construction: both targets read the same pre-assigned jay-coordinate-base.
    const rootComponentMatch = getComponentName(
        (rootElement.val as HTMLElement).rawTagName,
        new Set(), // No headful component imports in server-element target
        headlessContractNames,
    );
    const rendered =
        rootComponentMatch !== null && rootComponentMatch.kind === 'headless-instance'
            ? renderServerElement(rootElement.val as HTMLElement, context)
            : renderServerElementContent(rootElement.val as HTMLElement, context, {
                  isRoot: true,
              });
    // DL#253 / DL#296: invalid bindings were reported to the collector; the file gets no output.
    if (context.validations.messages.length > 0)
        return new WithValidations('', [...rendered.validations, ...context.validations.messages]);

    const viewStateType = jayFile.types.name;

    // Detect if async is used (onAsync call was emitted)
    const hasAsync = rendered.rendered.includes('onAsync(');

    // Build import statement for ssr-runtime
    const importParts: string[] = [];
    if (rendered.imports.has(Import.escapeHtml)) importParts.push('escapeHtml');
    if (rendered.imports.has(Import.escapeAttr)) importParts.push('escapeAttr');
    if (rendered.imports.has(Import.classNamesServer)) importParts.push('classNames as cx');
    const toClient = generateToClientViewState(jayFile.types, context.instanceProjections);
    if (rendered.imports.has(Import.htmlOfServer) || toClient.usesHtmlOf)
        importParts.push('htmlOf');
    if (typeUsesHtmlContent(jayFile.types)) importParts.push('type HtmlContent');
    importParts.push('type ServerRenderContext');

    const importStatement = `import {${importParts.join(', ')}} from "@jay-framework/ssr-runtime";`;

    // Collect type names used from headless imports (ViewState types, enum types,
    // forEach iteration types) so we can generate import statements for them.
    // Refs types are excluded since SSR doesn't handle refs.
    const usedTypeNames = new Set<string>();
    const headlessModules = new Set<string>();
    for (const headless of jayFile.headlessImports) {
        // DL#196: a no-code (structural) region reads its ViewState from `vs.__headlessInstances[...]`
        // and casts `as <Contract>ViewState`, so keep the rootType. Refs types are excluded (SSR has no
        // refs); enum types are kept (bindings reference them).
        usedTypeNames.add(headless.rootType.name);
        for (const link of headless.contractLinks) {
            headlessModules.add(link.module);
            for (const name of link.names) {
                if (isEnumType(name.type)) {
                    usedTypeNames.add(name.name);
                } else if (!name.name.endsWith('Refs')) {
                    usedTypeNames.add(name.name);
                }
            }
        }
    }

    // Generate import statements for headless types (ViewState, enums, iteration types).
    // DL#205: two headless imports can back the same contract module (two design variants of one contract,
    // one aliased with `as=`), so group import links by module and dedup symbols — otherwise the same type
    // name is imported twice from one module, a `Duplicate identifier` TypeScript error.
    const typeNamesByModule = new Map<string, string[]>();
    const typeNamesSeen = new Map<string, Set<string>>();
    for (const imp of jayFile.imports) {
        if (!headlessModules.has(imp.module)) continue;
        let names = typeNamesByModule.get(imp.module);
        let seen = typeNamesSeen.get(imp.module);
        if (!names) {
            names = [];
            seen = new Set<string>();
            typeNamesByModule.set(imp.module, names);
            typeNamesSeen.set(imp.module, seen);
        }
        for (const n of imp.names) {
            if (!usedTypeNames.has(n.as || n.name)) continue;
            const rendered = n.as ? `${n.name} as ${n.as}` : n.name;
            if (seen!.has(rendered)) continue;
            seen!.add(rendered);
            names.push(rendered);
        }
    }
    const contractImports = [...typeNamesByModule.entries()]
        .filter(([, typeNames]) => typeNames.length > 0)
        .map(([module, typeNames]) => `import {${typeNames.join(', ')}} from "${module}";`);

    // Destructure onAsync from ctx when async directives are present
    const ctxDestructure = hasAsync
        ? 'const { write: w, onAsync } = ctx;'
        : 'const { write: w } = ctx;';

    const renderedFile = [
        importStatement,
        ...contractImports,
        types,
        `export function renderToStream(vs: ${viewStateType}, ctx: ServerRenderContext): void {
    ${ctxDestructure}
${rendered.rendered}
}`,
        toClient.code,
    ]
        .filter((_) => _ !== null && _ !== '')
        .join('\n\n');

    return new WithValidations(renderedFile, rendered.validations);
}
