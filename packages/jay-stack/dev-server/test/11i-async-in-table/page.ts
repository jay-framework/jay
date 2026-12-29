import {
    makeJayStackComponent,
    phaseOutput,
    type Signals,
} from '@jay-framework/fullstack-component';

interface Refs {
    bump: { onclick: (fn: () => void) => void };
}

export const page = makeJayStackComponent()
    .withProps<{}>()
    .withSlowlyRender(async () => phaseOutput({ title: 'Async In Table' }, {}))
    .withFastRender(async () =>
        phaseOutput(
            {
                rows: Promise.resolve('row'),
                cells: Promise.resolve('cells'),
                note: Promise.resolve('note'),
                label: Promise.resolve('label'),
                count: 0,
            },
            {},
        ),
    )
    .withInteractive((_props, refs: Refs, fastViewState: Signals<{ count: number }>) => {
        const [count, setCount] = fastViewState.count;
        refs.bump.onclick(() => setCount(count() + 1));
        return { render: () => ({ count }) };
    });
