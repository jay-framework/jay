import {
    ReferencesManager,
    slowForEachItem,
    ConstructContext,
    adoptText,
    adoptElement,
    // @ts-ignore
} from '/@fs/Users/yoav/work/jay/main/packages/runtime/runtime/dist/index.js';
export function hydrate(rootElement, options) {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptElement('0', {}, [
                adoptText((vs) => vs.title, '0/0'),
                slowForEachItem(
                    (vs) => vs.products,
                    0,
                    'p1',
                    () => adoptText((vs1) => vs1.name, 'p1/0/0'),
                    adoptText((vs1) => vs1.price, 'p1/0/1'),
                ),
                slowForEachItem(
                    (vs) => vs.products,
                    1,
                    'p2',
                    () => adoptText((vs1) => vs1.name, 'p2/0/0'),
                    adoptText((vs1) => vs1.price, 'p2/0/1'),
                ),
            ]),
        );
    return [refManager.getPublicAPI(), render];
}
