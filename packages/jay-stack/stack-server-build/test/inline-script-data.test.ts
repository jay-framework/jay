import { generateClientScript } from '../lib';

/**
 * Bug: page data was written into inline scripts with plain `JSON.stringify`, so `</script>` in a value
 *   ended the script early.
 * Found in: DL#300.
 * Expected: the page has only its own scripts, and they receive the values unchanged.
 * Actual: the script ended inside the value and the page failed to load.
 */
describe('data in the dev page script (DL#300)', () => {
    const text = 'x</script><script>y</script><!--<script>\u2028\u2029';

    /** Parses the page the way a browser does, runs its data declarations and returns them. */
    async function run(html: string) {
        const { scripts } = new DOMParser().parseFromString(html, 'text/html');
        expect(scripts.length).toEqual(1);
        const [declarations] = scripts[0].textContent!.split('const target =');
        const body = declarations.replace(/^\s*import .*$/gm, '');
        const initData: unknown[] = [];
        const init = { _clientInit: async (data: unknown) => initData.push(data) };
        const AsyncFunction = (async () => {}).constructor as FunctionConstructor;
        const data = await new AsyncFunction(
            'jayInit0',
            'projectJayInit',
            'console',
            `${body}; return { slowViewState, viewState, fastCarryForward, trackByMap };`,
        )(init, init, { log: () => {} });
        return { ...data, initData };
    }

    async function generate(viewState: object) {
        return run(
            await generateClientScript(
                viewState,
                { carried: text },
                [],
                '/page.jay-html',
                { items: text },
                { plugin: { text }, project: { [text]: text } },
                { importPath: '/init.ts' },
                [{ name: 'plugin', importPath: '/plugin.ts', initExport: 'init' }],
                { slowViewState: { slow: text }, routePattern: '/', sourceFile: 'page.jay-html' },
            ),
        );
    }

    it('keeps every value unchanged', async () => {
        expect(await generate({ fast: text })).toEqual({
            slowViewState: { slow: text },
            viewState: { fast: text },
            fastCarryForward: { carried: text },
            trackByMap: { items: text },
            initData: [{ text }, { [text]: text }],
        });
    });

    it('keeps the outcomes of async properties unchanged', async () => {
        const { viewState } = await generate({
            resolved: Promise.resolve({ text }),
            empty: Promise.resolve(undefined),
            rejected: Promise.reject(new Error(text)),
        });
        const rejection = await viewState.rejected.catch((error: Error) => error.message);

        expect(await viewState.resolved).toEqual({ text });
        expect(await viewState.empty).toEqual(undefined);
        expect(rejection).toEqual(text);
    });
});
