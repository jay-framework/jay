import { generatePromiseReconstruction } from '../lib/generate-client-script';

describe('generatePromiseReconstruction', () => {
    /**
     * Bug: the dev page logged an uncaught error for a rejected async property, because hydration does
     *   not listen to the promise.
     * Found in: DL#299 smoke test.
     * Expected: the rebuilt promise still rejects, and is handled.
     * Actual: `Uncaught (in promise)`.
     */
    it('rebuilds resolved and rejected promises without an unhandled rejection (DL#299)', async () => {
        const unhandled: unknown[] = [];
        const previous = process.listeners('unhandledRejection');
        process.removeAllListeners('unhandledRejection');
        process.on('unhandledRejection', (reason) => unhandled.push(reason));
        try {
            const viewState: Record<string, Promise<string>> = {};
            new Function(
                'viewState',
                generatePromiseReconstruction([
                    { id: 'message', status: 'resolved', value: 'hello' },
                    { id: 'broken', status: 'rejected', value: { message: 'down' } },
                ]),
            )(viewState);
            await new Promise((resolve) => setTimeout(resolve, 5));

            expect(unhandled).toEqual([]);
            expect(await viewState.message).toEqual('hello');
            expect(await viewState.broken.catch((error: Error) => error.message)).toEqual('down');
        } finally {
            process.removeAllListeners('unhandledRejection');
            previous.forEach((listener) => process.on('unhandledRejection', listener));
        }
    });
});
