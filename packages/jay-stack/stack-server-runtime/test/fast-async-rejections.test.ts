import {
    phaseOutput,
    type AnyJayStackComponentDefinition,
} from '@jay-framework/fullstack-component';
import { renderFastChangingData, type DevServerPagePart } from '../lib';

function part(
    fastRender: AnyJayStackComponentDefinition['fastRender'],
    key?: string,
): DevServerPagePart {
    return {
        compDefinition: {
            services: [],
            contexts: [],
            loadParams: async function* () {},
            slowlyRender: undefined as any,
            fastRender,
            comp: undefined as any,
        },
        clientPart: 'not important',
        clientImport: 'not important',
        key,
    };
}

/**
 * Bug: a promise in the fast ViewState that rejected before the template was rendered ended the server
 *   process, because nothing handled it yet.
 * Found in: DL#299 (case D), a production server and an immediately rejected promise.
 * Expected: no unhandled rejection; the template still receives the rejected promise.
 * Actual: `unhandledRejection`, so Node exited.
 */
describe('fast phase async rejections (DL#299)', () => {
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => unhandled.push(reason);
    let previous: NodeJS.UnhandledRejectionListener[];

    beforeEach(() => {
        unhandled.length = 0;
        previous = process.listeners('unhandledRejection');
        process.removeAllListeners('unhandledRejection');
        process.on('unhandledRejection', record);
    });
    afterEach(() => {
        process.removeAllListeners('unhandledRejection');
        previous.forEach((listener) => process.on('unhandledRejection', listener));
    });

    const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 5));

    it.each([
        ['a page property', () => ({ message: Promise.reject(new Error('down')) })],
        ['a nested property', () => ({ user: { name: Promise.reject(new Error('down')) } })],
        ['a repeated item', () => ({ items: [{ name: Promise.reject(new Error('down')) }] })],
    ])('%s that rejects at once is not unhandled', async (_name, viewState) => {
        await renderFastChangingData({}, { language: 'en', url: '/' }, {}, [
            part(async () => phaseOutput(viewState(), {})),
        ]);
        await nextTurn();
        expect(unhandled).toEqual([]);
    });

    it('is not unhandled while a later part is still rendering', async () => {
        await renderFastChangingData({}, { language: 'en', url: '/' }, {}, [
            part(async () => phaseOutput({ message: Promise.reject(new Error('down')) }, {})),
            part(async () => {
                await nextTurn();
                return phaseOutput({}, {});
            }, 'slowPart'),
        ]);
        expect(unhandled).toEqual([]);
    });

    it('the template still receives the rejection', async () => {
        const result: any = await renderFastChangingData({}, { language: 'en', url: '/' }, {}, [
            part(async () => phaseOutput({ message: Promise.reject(new Error('down')) }, {})),
        ]);
        await nextTurn();
        const reason = await result.rendered.message.then(
            () => undefined,
            (error: Error) => error.message,
        );
        expect(reason).toEqual('down');
    });
});
