import type * as ts from 'typescript';
import {
    flattenVariable,
    type FlattenedAccessChain,
    type Variable,
} from '../binding/name-binding-resolver';
import type { ParsedSource } from '../sources/parsed-source';
import { analyzingNode } from '../sources/code-analysis-error';

/**
 * What `expression` refers to, or `undefined` when that is not known for certain: no value, or a
 * variable on the way was reassigned.
 */
export function resolveKnown(
    source: ParsedSource,
    expression: ts.Expression,
): FlattenedAccessChain | undefined {
    return analyzingNode(expression, () => {
        const variable = source.resolver.explain(expression);
        if (isReassigned(variable)) return undefined;
        const chain = flattenVariable(variable);
        return chain.root && chain.path.every((name) => name !== undefined) ? chain : undefined;
    });
}

function isReassigned(variable: Variable | undefined): boolean {
    if (!variable) return false;
    return (
        !!variable.reassigned ||
        isReassigned(variable.assignedFrom) ||
        isReassigned(variable.accessedFrom) ||
        !!variable.properties?.some(isReassigned)
    );
}
