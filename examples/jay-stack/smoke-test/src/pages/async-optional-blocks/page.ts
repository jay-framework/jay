import { createSignal, type Props } from '@jay-framework/component';
import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import { type PageContract, type PageElementRefs } from './page.jay-html';

export const page = makeJayStackComponent<PageContract>()
    .withProps<{}>()
    .withSlowlyRender(async () => phaseOutput({ title: 'Async Optional Blocks' }, {}))
    .withFastRender(async () =>
        phaseOutput(
            {
                note: Promise.resolve('note'),
                lines: Promise.resolve(`it's "one"\ntwo \\ three`),
                broken: Promise.reject<string>(new Error('down')),
                shown: false,
                count: 0,
            },
            {},
        ),
    )
    .withInteractive((_props: Props<{}>, refs: PageElementRefs) => {
        const [count, setCount] = createSignal(0);
        refs.bump.onclick(() => setCount((c) => c + 1));
        return {
            render: () => ({ shown: count() % 2 === 1, count: count() }),
        };
    });
