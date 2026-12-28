import ts from 'typescript';
import { promises as fs } from 'node:fs';
import { markdownOf, MarkdownBuilder, renderMarkdownBody } from '@jay-framework/ssr-runtime';
import { prettify } from '@jay-framework/compiler-shared';
import { fixtureFilePath, readFileAndGenerateMarkdownElementFile } from '../test-utils/file-utils';

/**
 * DL#257 — the markdown server target. Each fixture under `markdown-target/<case>/` has a
 * `page.jay-html`, the `generated-markdown-element.ts` it compiles to, a `view-state.json` and the
 * `expected.md` its compiled `renderMarkdown` writes.
 */
async function loadRenderMarkdown(folder: string) {
    const generated = await readFileAndGenerateMarkdownElementFile(folder);
    expect(generated.validations).toEqual([]);
    const js = ts.transpileModule(generated.val!, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const module = { exports: {} as any };
    const require = (id: string) =>
        id === '@jay-framework/ssr-runtime' ? { markdownOf, MarkdownBuilder } : {};
    new Function('module', 'exports', 'require', js)(module, module.exports, require);
    return { code: generated.val!, renderMarkdown: module.exports.renderMarkdown };
}

async function readJson(folder: string, file: string) {
    return JSON.parse(await fs.readFile(fixtureFilePath(folder, file), 'utf-8'));
}

async function readExpected(folder: string) {
    return fs.readFile(fixtureFilePath(folder, 'expected.md'), 'utf-8');
}

async function expectGeneratedModule(folder: string) {
    const { code } = await loadRenderMarkdown(folder);
    expect(await prettify(code)).toEqual(
        await prettify(
            await fs.readFile(fixtureFilePath(folder, 'generated-markdown-element.ts'), 'utf-8'),
        ),
    );
}

describe('generate jay-html markdown element (DL#257)', () => {
    describe.each([
        // Q2 — landmark selection
        'main-only',
        'landmarks-outside-main',
        'exclude-inside-main',
        'no-main',
        'two-mains',
        'main-in-headless-instance',
        // Q6 — `<main>` under a false `if`: empty markdown (the SEO validator warns)
        'main-under-if',
        // Q3 — element mapping, control flow, html-content
        'semantic-elements',
        'control-flow',
        'html-content',
        // DL#262 — `<pre>` keeps its whitespace and elements; `&#123;` is a literal brace
        'preformatted',
    ])('%s', (name) => {
        const folder = `markdown-target/${name}`;
        it('emits the generated module', async () => {
            await expectGeneratedModule(folder);
        });

        it('renders the expected markdown', async () => {
            const { renderMarkdown } = await loadRenderMarkdown(folder);
            const vs = await readJson(folder, 'view-state.json');
            expect(await renderMarkdownBody(renderMarkdown, vs)).toEqual(
                await readExpected(folder),
            );
        });
    });

    it('emits the generated module for async groups (no loading branch)', async () => {
        await expectGeneratedModule('markdown-target/async-group');
    });

    it('renders the resolved and rejected branches of async groups, never the loading one', async () => {
        const folder = 'markdown-target/async-group';
        const { renderMarkdown } = await loadRenderMarkdown(folder);
        const vs = {
            title: 'Product',
            reviews: Promise.resolve([
                { id: '1', text: 'Great' },
                { id: '2', text: 'Fine' },
            ]),
            stock: Promise.reject(new Error('out of service')),
        };
        expect(await renderMarkdownBody(renderMarkdown, vs)).toEqual(await readExpected(folder));
    });
});

/**
 * Bug: the markdown target stops at the first invalid binding.
 * Found in: Design Log #296 (criterion 4).
 * Expected: both invalid bindings reported, no output.
 * Actual: only the first message — the DL#253 throw aborts the render.
 */
describe('markdown target reports every invalid binding (DL#296)', () => {
    it('reports two invalid text bindings', async () => {
        const file = await readFileAndGenerateMarkdownElementFile(
            'basics/invalid-two-text-bindings',
        );
        expect(file.validations).toHaveLength(2);
        expect(file.val).toEqual('');
    });
});
