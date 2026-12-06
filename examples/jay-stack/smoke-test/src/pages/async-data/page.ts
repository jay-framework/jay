import { createSignal, type Props } from '@jay-framework/component';
import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import { type PageContract, type PageElementRefs } from './page.jay-html';

export const page = makeJayStackComponent<PageContract>()
    .withProps<{}>()
    .withSlowlyRender(async () => phaseOutput({ title: 'Async Data Test' }, {}))
    .withFastRender(async () => {
        const asyncMessage = Promise.resolve('loaded async content');
        const asyncNote = Promise.resolve('note');
        return phaseOutput({ asyncMessage, asyncNote, shown: false, count: 0 }, {});
    })
    .withInteractive((_props: Props<{}>, refs: PageElementRefs) => {
        const [count, setCount] = createSignal(0);
        refs.bump.onclick(() => setCount((c) => c + 1));
        return {
            render: () => ({ shown: count() % 2 === 1, count: count() }),
        };
    });
