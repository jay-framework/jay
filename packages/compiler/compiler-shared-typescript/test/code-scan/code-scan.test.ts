import type * as ts from 'typescript';
import tsBridge from '@jay-framework/typescript-bridge';
import {
    interactiveConstructors,
    isGlobalAccess,
    isParam,
    parseSource,
    refAccess,
    type ParsedSource,
} from '../../lib';

const { forEachChild, isCallExpression, isIdentifier } = tsBridge;

const parse = (code: string) => parseSource('/project/page.ts', code, '/project');

/** The argument of the `probe(…)` call in `code`. */
function probeArgument(source: ParsedSource): ts.Expression {
    let found: ts.Expression | undefined;
    const visit = (node: ts.Node) => {
        if (
            isCallExpression(node) &&
            isIdentifier(node.expression) &&
            node.expression.text === 'probe'
        )
            found = node.arguments[0];
        forEachChild(node, visit);
    };
    visit(source.sourceFile);
    return found!;
}

const STACK = "import { makeJayStackComponent } from '@jay-framework/fullstack-component';\n";
const COMPONENT = "import { makeJayComponent } from '@jay-framework/component';\n";

describe('interactiveConstructors', () => {
    it.each([
        ['inline', `${STACK}makeJayStackComponent().withInteractive((p, r) => 'ctor');`],
        [
            'after other builder calls',
            `${STACK}makeJayStackComponent().withProps().withInteractive((p, r) => 'ctor');`,
        ],
        [
            'a function declared below',
            `${STACK}makeJayStackComponent().withInteractive(Page); function Page(p, r) { return 'ctor'; }`,
        ],
        [
            'a typed const',
            `${STACK}const Page: Ctor = (p, r) => 'ctor'; makeJayStackComponent().withInteractive(Page as any);`,
        ],
        [
            'a generic arrow',
            `${STACK}const Page = <T,>(p: T, r) => 'ctor'; makeJayStackComponent().withInteractive(Page);`,
        ],
        [
            'a builder in a variable',
            `${STACK}const builder = makeJayStackComponent().withProps(); builder.withInteractive((p, r) => 'ctor');`,
        ],
        [
            'a builder passed through several variables',
            `${STACK}const a = makeJayStackComponent(); const b = a.withProps(); const c = b; c.withFastRender(f).withInteractive((p, r) => 'ctor');`,
        ],
        [
            'an aliased makeJayStackComponent',
            "import { makeJayStackComponent as make } from '@jay-framework/fullstack-component'; make().withInteractive((p, r) => 'ctor');",
        ],
        [
            'a namespace import',
            "import * as jay from '@jay-framework/fullstack-component'; jay.makeJayStackComponent().withInteractive((p, r) => 'ctor');",
        ],
        ['makeJayComponent', `${COMPONENT}makeJayComponent(render, (p, r) => 'ctor');`],
        [
            'an aliased makeJayComponent',
            "import { makeJayComponent as make } from '@jay-framework/component'; make(render, function (p, r) { return 'ctor'; });",
        ],
    ])('finds %s', (_, code) => {
        const found = interactiveConstructors(parse(code));
        expect(found.map((ctor) => /'ctor'/.test(ctor.getText()))).toEqual([true]);
    });

    it.each([
        ['another builder method', `${STACK}makeJayStackComponent().withFastRender((p) => 1);`],
        [
            'a local makeJayComponent',
            'function makeJayComponent() {} makeJayComponent(r, () => 1);',
        ],
        [
            'an imported constructor',
            `${STACK}import { P } from './p'; makeJayStackComponent().withInteractive(P);`,
        ],
        [
            'a reassigned constructor',
            `${STACK}let P = (p, r) => 1; P = (p, r) => 2; makeJayStackComponent().withInteractive(P);`,
        ],
        ['withInteractive of another API', 'other().withInteractive((p, r) => 1);'],
        [
            'a local makeJayStackComponent',
            'function makeJayStackComponent() {} makeJayStackComponent().withInteractive((p, r) => 1);',
        ],
        [
            'makeJayStackComponent of another module',
            "import { makeJayStackComponent } from './mine'; makeJayStackComponent().withInteractive((p, r) => 1);",
        ],
        [
            'a reassigned builder',
            `${STACK}let b = makeJayStackComponent(); b = other(); b.withInteractive((p, r) => 1);`,
        ],
        ['a builder defined by itself', 'var b = b.next(); b.withInteractive((p, r) => 1);'],
    ])('skips %s', (_, code) => {
        expect(interactiveConstructors(parse(code))).toEqual([]);
    });

    it('returns a constructor used twice once', () => {
        const code = `${STACK}const P = (p, r) => 1; const a = makeJayStackComponent(); a.withInteractive(P); a.withInteractive(P);`;
        expect(interactiveConstructors(parse(code))).toHaveLength(1);
    });
});

describe('refAccess', () => {
    const resolve = (body: string, refsParam = 'refs') => {
        const source = parse(
            `${STACK}makeJayStackComponent().withInteractive((props, ${refsParam}) => { ${body} });`,
        );
        const [ctor] = interactiveConstructors(source);
        return refAccess(source, probeArgument(source), ctor);
    };

    it.each([
        ['probe(refs.h)', ['h']],
        ["probe(refs['h'])", ['h']],
        ['probe(refs.h!)', ['h']],
        ['probe(refs.items.heading)', ['items', 'heading']],
        ['const r = refs; probe(r.h)', ['h']],
        ['const { h } = refs; probe(h)', ['h']],
        ['const { h: heading } = refs; probe(heading)', ['h']],
        ['probe(refs.items.heading.find((i) => i.id === 1))', ['items', 'heading']],
        ['probe(refs.items.heading.find(Boolean)!)', ['items', 'heading']],
        ['const h = refs.items.heading.find(Boolean); probe(h)', ['items', 'heading']],
        ['const f = () => probe(refs.h)', ['h']],
    ])('%s', (body, expected) => {
        expect(resolve(body)).toEqual(expected);
    });

    it('resolves destructured refs', () => {
        expect(resolve('probe(h)', '{ h }')).toEqual(['h']);
    });

    it.each([
        ['props', 'probe(props.h)'],
        ['refs itself', 'probe(refs)'],
        ['a shadowed refs', 'const f = (refs) => probe(refs.h)'],
        ['a reassigned alias', 'let h = refs.a; h = refs.b; probe(h)'],
        ['an alias of a reassigned variable', 'let r = refs; r = props; const h = r.h; probe(h)'],
        ['an uninitialised variable', 'let r; probe(r)'],
        ['a property of a found element', 'probe(refs.items.find(Boolean).other)'],
        ['another call', 'probe(refs.items.map(Boolean))'],
        ['a self-referencing find', 'const h = h.find(Boolean); probe(h)'],
        ['a quoted destructuring key', "const { 'h-x': h } = refs; probe(h)"],
    ])('is undefined for %s', (_, body) => {
        expect(resolve(body)).toBe(undefined);
    });
});

describe('isGlobalAccess', () => {
    const resolve = (code: string, path?: string[]) => {
        const source = parse(code);
        return isGlobalAccess(source, probeArgument(source), 'document', path);
    };

    it.each([
        ['probe(document)'],
        ['probe(window.document)'],
        ['probe(globalThis.document)'],
        ['probe(self.window.document)'],
        ['const d = document; probe(d)'],
        ['const { document: d } = window; probe(d)'],
        ['const o = { d: document }; probe(o.d)'],
        ['try {} catch (e) { probe(document) }'],
    ])('true: %s', (code) => {
        expect(resolve(code)).toBe(true);
    });

    it.each([
        ['probe(document.body)'],
        ['probe(foo.document)'],
        ['const document = make(); probe(document)'],
        ['(document) => probe(document)'],
        ["import { document } from './dom'; probe(document)"],
        ['try {} catch (document) { probe(document) }'],
        ['for (const { document } of frames) probe(document)'],
        ['let d = document; d = other; probe(d)'],
        ['let o; probe(o)'],
        ['const window = frame; probe(window.document)'],
    ])('false: %s', (code) => {
        expect(resolve(code)).toBe(false);
    });

    it('matches a property path exactly', () => {
        expect(resolve('const { body } = document; probe(body.style)', ['body', 'style'])).toBe(
            true,
        );
        expect(resolve('probe(document.body[`style`])', ['body', 'style'])).toBe(true);
        expect(resolve('probe(document.body.style)', ['body'])).toBe(false);
    });
});

describe('isParam', () => {
    const resolve = (callback: string) => {
        const source = parse(`run(${callback});`);
        let fn: ts.FunctionLikeDeclarationBase | undefined;
        const [statement] = source.sourceFile.statements as unknown as ts.ExpressionStatement[];
        fn = (statement.expression as ts.CallExpression).arguments[0] as ts.ArrowFunction;
        return isParam(source, probeArgument(source), fn.parameters[0]);
    };

    it.each([
        ['(el) => probe(el)', true],
        ['(el) => { const e = el; probe(e); }', true],
        ['(el) => items.forEach(() => probe(el))', true],
        ['(el) => items.forEach((el) => probe(el))', false],
        ['(el) => probe(el.firstChild)', false],
        ['(el) => probe(other)', false],
        ['(el) => { el = other; probe(el); }', false],
    ])('%s is %s', (callback, expected) => {
        expect(resolve(callback)).toBe(expected);
    });
});

describe('ParsedSource.locate', () => {
    it('gives the project-relative file and the 1-based line of a node', () => {
        const source = parseSource('/project/src/a.ts', '// note\n\n  probe(x);', '/project');
        expect(source.locate(probeArgument(source))).toEqual({ file: 'src/a.ts', line: 3 });
    });
});
