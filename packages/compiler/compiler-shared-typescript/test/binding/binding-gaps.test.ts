import tsBridge from '@jay-framework/typescript-bridge';
import type * as ts from 'typescript';
import {
    flattenVariable,
    isGlobalVariableRoot,
    isParamVariableRoot,
    SourceFileBindingResolver,
    Variable,
    VariableRootType,
} from '../../lib';
import { createTsSourceFile } from '../test-utils/ts-source-utils';

const { isCallExpression, isIdentifier, forEachChild } = tsBridge;

/** Explains the only argument of the `probe(…)` call in the code. */
function explainProbe(code: string): Variable {
    const sourceFile = createTsSourceFile(code);
    let argument: ts.Expression | undefined;
    const visit = (node: ts.Node) => {
        if (
            isCallExpression(node) &&
            isIdentifier(node.expression) &&
            node.expression.text === 'probe'
        )
            argument = node.arguments[0];
        forEachChild(node, visit);
    };
    visit(sourceFile);
    return new SourceFileBindingResolver(sourceFile).explain(argument!);
}

function resolve(code: string) {
    const { path, root } = flattenVariable(explainProbe(code));
    if (!root) return { path, root: undefined };
    if (isParamVariableRoot(root)) return { path, root: `param#${root.paramIndex}` };
    if (isGlobalVariableRoot(root)) return { path, root: `global:${root.name}` };
    return { path, root: VariableRootType[root.kind] };
}

const inConstructor = (body: string) => `const page = (props, refs) => { ${body} };`;

describe('SourceFileBindingResolver expressions', () => {
    it.each([
        ["refs['h']", { path: ['h'], root: 'param#1' }],
        ['refs.h!', { path: ['h'], root: 'param#1' }],
        ['refs!.h', { path: ['h'], root: 'param#1' }],
        ['(refs satisfies Refs).h', { path: ['h'], root: 'param#1' }],
        ['(refs as Refs).h', { path: ['h'], root: 'param#1' }],
        ['refs?.h', { path: ['h'], root: 'param#1' }],
    ])('resolves %s', (expression, expected) => {
        expect(resolve(inConstructor(`probe(${expression})`))).toEqual(expected);
    });
});

describe('SourceFileBindingResolver object literals', () => {
    it.each([
        ['a method', 'const o = { load() {} }; probe(o.load);', ['load']],
        ['a spread', 'const o = { ...props }; probe(o.save);', ['save']],
        ['a getter', 'const o = { get x() { return 1; } }; probe(o.x);', ['x']],
        ['a computed key', 'const o = { [key]: 1 }; probe(o.x);', ['x']],
        ['the object itself', 'const o = { load() {} }; probe(o);', []],
        [
            'a property before a spread',
            'const o = { r: refs, ...props }; probe(o.r.h);',
            ['r', 'h'],
        ],
        [
            'a property before a computed key',
            'const o = { r: refs, [key]: 1 }; probe(o.r.h);',
            ['r', 'h'],
        ],
        [
            'a property replaced by a method',
            'const o = { r: refs, r() {} }; probe(o.r.h);',
            ['r', 'h'],
        ],
        [
            'a property replaced by a getter',
            'const o = { r: refs, get r() { return 1; } }; probe(o.r.h);',
            ['r', 'h'],
        ],
    ])('does not know the value of %s', (_, body, path) => {
        expect(resolve(inConstructor(body))).toEqual({ path, root: undefined });
    });

    it('resolves a named property next to a method and a spread', () => {
        expect(
            resolve(inConstructor('const o = { ...props, load() {}, r: refs }; probe(o.r.h);')),
        ).toEqual({ path: ['h'], root: 'param#1' });
    });

    it.each([
        ['a duplicate key', 'const o = { r: props, r: refs }; probe(o.r.h);'],
        ['a numeric key', "const o = { 0: refs }; probe(o['0'].h);"],
        ['a property after a method of its name', 'const o = { r() {}, r: refs }; probe(o.r.h);'],
    ])('resolves %s to its last value', (_, body) => {
        expect(resolve(inConstructor(body))).toEqual({ path: ['h'], root: 'param#1' });
    });
});

describe('SourceFileBindingResolver scopes', () => {
    it('binds a catch variable', () => {
        expect(resolve('try {} catch (document) { probe(document) }')).toEqual({
            path: [],
            root: 'Other',
        });
    });

    it('binds a destructured catch variable', () => {
        expect(resolve('try {} catch ({ document }) { probe(document) }')).toEqual({
            path: ['document'],
            root: 'Other',
        });
    });

    it('a catch variable does not leak out of the catch clause', () => {
        expect(resolve('try {} catch (document) {} probe(document)')).toEqual({
            path: [],
            root: 'global:document',
        });
    });

    it('a catch clause without a variable keeps the outer binding', () => {
        expect(resolve(inConstructor('try {} catch { probe(refs.h) }'))).toEqual({
            path: ['h'],
            root: 'param#1',
        });
    });

    it.each([
        ['for (const { document } of frames) probe(document)', ['document']],
        ['for (const [document] of frames) probe(document)', ['0']],
        ['for (const document of frames) probe(document)', []],
        ['for (const document in frames) probe(document)', []],
    ])('binds the loop variable of %s', (code, path) => {
        expect(resolve(code)).toEqual({ path, root: 'Other' });
    });
});

describe('SourceFileBindingResolver reassignment', () => {
    const isReassigned = (code: string) => explainProbe(code).reassigned;

    it.each([
        ['assignment', 'let r = props; r = refs; probe(r)'],
        ['assignment to an uninitialised variable', 'let r; r = refs; probe(r)'],
        ['compound assignment', 'let r = props; r ??= refs; probe(r)'],
        ['increment', 'let r = 0; r++; probe(r)'],
        ['decrement', 'let r = 0; --r; probe(r)'],
        ['object destructuring', 'let r = props; ({ r } = refs); probe(r)'],
        ['renamed object destructuring', 'let r = props; ({ h: r } = refs); probe(r)'],
        ['destructuring with a default', 'let r = props; ({ h: r = props } = refs); probe(r)'],
        ['object rest', 'let r = props; ({ ...r } = refs); probe(r)'],
        ['array destructuring', 'let r = props; [r] = refs; probe(r)'],
        ['array rest', 'let r = props; [, ...r] = refs; probe(r)'],
        ['for-of target', 'let r = props; for (r of refs) {} probe(r)'],
        ['parameter assignment', 'refs = props; probe(refs)'],
        ['nested function', 'let r = props; const f = () => { r = refs; }; probe(r)'],
    ])('flags %s', (_, body) => {
        expect(isReassigned(inConstructor(body))).toBe(true);
    });

    it('flags an assignment that comes before the declaration in the file', () => {
        expect(isReassigned('function init() { el = document; } let el = null; probe(el)')).toBe(
            true,
        );
    });

    it('flags the variable an alias was assigned from', () => {
        const alias = explainProbe(
            inConstructor('let r = props; r = refs; const h = r.h; probe(h)'),
        );
        expect(alias.assignedFrom?.accessedFrom?.reassigned).toBe(true);
    });

    it.each([
        ['a plain declaration', 'const r = refs; probe(r)'],
        ['a property assignment', 'const r = refs; r.h = 1; probe(r)'],
        ['an element assignment', "const r = refs; r['h'] = 1; probe(r)"],
        ['a comparison', 'const r = refs; r === props; probe(r)'],
        ['assignment to a shadowing variable', 'const r = refs; { let r; r = props; } probe(r)'],
        ['a read inside a destructuring default', 'let a; const r = refs; [a = r] = x; probe(r)'],
    ])('does not flag %s', (_, body) => {
        expect(isReassigned(inConstructor(body))).toBe(undefined);
    });

    it('leaves flattenVariable unchanged: it resolves to the initializer', () => {
        expect(resolve(inConstructor('let r = props; r = refs; probe(r.h)'))).toEqual({
            path: ['h'],
            root: 'param#0',
        });
    });
});

/**
 * Bug: `jay-stack validate` crashed on valid code (customer report on 0.26.16; passed on 0.26.11).
 * Found in: design-log/286 - validate crashes on for-loops and object spread.md
 * Expected: the resolver handles `for (;;)` and object spread.
 * Actual: "Cannot read properties of undefined (reading 'kind')" and "(reading 'name')".
 */
describe('SourceFileBindingResolver crashes on valid code (DL#286)', () => {
    it('should resolve inside a for loop with no initializer', () => {
        expect(resolve(inConstructor('for (;;) { probe(refs.h); break; }'))).toEqual({
            path: ['h'],
            root: 'param#1',
        });
    });

    it('should treat a property read from a spread object as unknown', () => {
        expect(
            resolve('const RESTING = {}; const state = { ...RESTING }; probe(state.brand)'),
        ).toEqual({
            path: ['brand'],
            root: undefined,
        });
    });

    it('should keep a property written after a spread', () => {
        expect(resolve(inConstructor('const s = { ...props, r: refs }; probe(s.r.h)'))).toEqual({
            path: ['h'],
            root: 'param#1',
        });
    });

    it('should treat a property written before a spread as unknown: the spread may override it', () => {
        expect(resolve(inConstructor('const s = { r: refs, ...props }; probe(s.r.h)'))).toEqual({
            path: ['r', 'h'],
            root: undefined,
        });
    });

    it.each([
        ['a method', '{ m() {}, r: refs }'],
        ['a getter', '{ get g() { return 1; }, r: refs }'],
        ['a computed key', "{ ['k']: 1, r: refs }"],
    ])('should skip %s and keep the other properties', (_, literal) => {
        expect(resolve(inConstructor(`const s = ${literal}; probe(s.r.h)`))).toEqual({
            path: ['h'],
            root: 'param#1',
        });
    });
});
