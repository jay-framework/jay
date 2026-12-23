/** INP responsiveness checks on a component's interactive constructor (Design Log #249). */
import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';
import {
    interactiveConstructors,
    isGlobalAccess,
    type ParsedSource,
} from '@jay-framework/compiler-shared-typescript';
import type { CodeFinding } from './code-findings';
import { visitNodes } from './component-code-checks';

const { isCallExpression } = tsBridge;

const GUIDE_POINTER = 'See agent-kit/developer/responsiveness-guide.md.';
const BLOCKING_DIALOGS = ['alert', 'confirm', 'prompt'];

/** INP warnings in the constructors of `source`, in source order. */
export function findInpWarnings(source: ParsedSource): CodeFinding[] {
    const calls = new Set<ts.CallExpression>();
    for (const constructor of interactiveConstructors(source))
        visitNodes(constructor, (node) => {
            if (isCallExpression(node)) calls.add(node);
        });
    return [...calls]
        .sort((a, b) => a.getStart() - b.getStart())
        .flatMap((call) => {
            const problem = blockingDialog(source, call) ?? zeroTimeout(source, call);
            return problem
                ? [
                      {
                          severity: 'warning' as const,
                          rule: problem.rule,
                          location: source.locate(call),
                          message: `${problem.message} ${GUIDE_POINTER}`,
                      },
                  ]
                : [];
        });
}

function blockingDialog(source: ParsedSource, { expression: callee }: ts.CallExpression) {
    const dialog = BLOCKING_DIALOGS.find((name) => isGlobalAccess(source, callee, name));
    return (
        dialog && {
            rule: 'inp/blocking-dialog',
            message:
                `"${dialog}(" blocks the main thread and hurts INP; ` +
                'use an in-app dialog driven by ViewState.',
        }
    );
}

function zeroTimeout(
    source: ParsedSource,
    { expression: callee, arguments: args }: ts.CallExpression,
) {
    // The literal `0` as written: `0.0` and a variable are deliberate delays.
    if (args[1]?.getText() !== '0' || !isGlobalAccess(source, callee, 'setTimeout'))
        return undefined;
    return {
        rule: 'inp/settimeout-zero-yield',
        message:
            'setTimeout(…, 0) queues behind all other tasks; ' +
            'yield with scheduler.yield() (with fallback).',
    };
}
