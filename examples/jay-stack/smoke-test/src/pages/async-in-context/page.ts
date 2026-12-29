import { createSignal, type Props } from '@jay-framework/component';
import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import { type PageContract, type PageElementRefs } from './page.jay-html';

/** Resolves after half a second, so the loading content shows before the swap. */
const later = (value: string) =>
    new Promise<string>((resolve) => setTimeout(() => resolve(value), 500));

export const page = makeJayStackComponent<PageContract>()
    .withProps<{}>()
    .withSlowlyRender(async () => phaseOutput({ title: 'Async In Context' }, {}))
    .withFastRender(async () =>
        phaseOutput(
            {
                rows: later('row'),
                cells: later('cells'),
                cell: later('cell'),
                note: later('note'),
                choice: later('choice'),
                label: later('label'),
                item: later('item'),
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
