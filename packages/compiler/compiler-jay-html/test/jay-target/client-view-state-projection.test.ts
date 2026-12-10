import ts from 'typescript';
import { htmlOf } from '@jay-framework/runtime';
import { readFileAndGenerateServerElementFile } from '../test-utils/file-utils';

/**
 * DL#261 TL;DR 4 — the client gets only the HTML of `html-content` values. Runs the generated
 * `toClientViewState` of a route against a ViewState with object values at every kind of path.
 */
async function loadToClientViewState(folder: string): Promise<(vs: any) => any> {
    const serverFile = await readFileAndGenerateServerElementFile(folder);
    expect(serverFile.validations).toEqual([]);
    const js = ts.transpileModule(serverFile.val!, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const module = { exports: {} as any };
    const require = (id: string) => {
        if (id === '@jay-framework/ssr-runtime') return { htmlOf };
        return {};
    };
    new Function('module', 'exports', 'require', js)(module, module.exports, require);
    return module.exports.toClientViewState;
}

const rich = (name: string) => ({ html: `<p>${name}</p>`, markdown: name });

describe('toClientViewState (DL#261)', () => {
    it('replaces html-content values with their html at every path', async () => {
        const toClientViewState = await loadToClientViewState(
            'contracts/page-with-html-content-projection',
        );
        const vs = {
            intro: rich('intro'),
            sections: [
                { id: 'a', body: rich('a'), notes: [{ id: 'n1', text: rich('n1') }] },
                { id: 'b', body: '<p>b</p>', notes: [] },
            ],
            __headlessInstances: {
                'a,rich-card:AR0': { title: 'a', body: rich('card a') },
                'S0/0/rich-card:AR0': { title: 'top', body: rich('top') },
                other: { body: rich('untouched') },
            },
        };

        expect(toClientViewState(vs)).toEqual({
            intro: '<p>intro</p>',
            sections: [
                { id: 'a', body: '<p>a</p>', notes: [{ id: 'n1', text: '<p>n1</p>' }] },
                { id: 'b', body: '<p>b</p>', notes: [] },
            ],
            __headlessInstances: {
                'a,rich-card:AR0': { title: 'a', body: '<p>card a</p>' },
                'S0/0/rich-card:AR0': { title: 'top', body: '<p>top</p>' },
                other: { body: rich('untouched') },
            },
        });
    });

    it('does not mutate the server ViewState', async () => {
        const toClientViewState = await loadToClientViewState(
            'contracts/page-with-html-content-projection',
        );
        const vs = { intro: rich('intro'), sections: [] };
        toClientViewState(vs);
        expect(vs.intro).toEqual(rich('intro'));
    });

    it('keeps paths absent from a partial (phase) ViewState absent', async () => {
        const toClientViewState = await loadToClientViewState(
            'contracts/page-with-html-content-projection',
        );
        expect(toClientViewState({ sections: [{ id: 'a' }] })).toEqual({
            sections: [{ id: 'a' }],
        });
    });
});
