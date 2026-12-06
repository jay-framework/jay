import { createSignal, type Props } from '@jay-framework/component';
import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import {
    type PageContract,
    type PageFastViewState,
    type PageElementRefs,
    type PageInteractiveViewState,
    type PageSlowViewState,
} from './page.jay-html';

// Step 0 is the SSR state; every later step flips the flags, fills/empties `empty`, and changes the
// list sizes (step 3 empties them), so each text case is exercised across appear / disappear /
// reorder.
const STEPS: PageInteractiveViewState[] = [
    {
        label: 'L0',
        info: { name: 'N0' },
        empty: '',
        count: 0,
        flagA: true,
        flagB: false,
        items: [
            { _id: 'a', label: 'a', hot: true },
            { _id: 'b', label: 'b', hot: false },
        ],
        noItems: [],
    },
    {
        label: 'L1',
        info: { name: 'N1' },
        empty: 'E1',
        count: 0,
        flagA: false,
        flagB: true,
        items: [
            { _id: 'b', label: 'b', hot: true },
            { _id: 'c', label: 'c', hot: false },
        ],
        noItems: [{ _id: 'x', label: 'x' }],
    },
    {
        label: 'L2',
        info: { name: 'N2' },
        empty: '',
        count: 0,
        flagA: true,
        flagB: true,
        items: [{ _id: 'a', label: 'a', hot: false }],
        noItems: [],
    },
    {
        label: 'L3',
        info: { name: 'N3' },
        empty: 'E3',
        count: 0,
        flagA: false,
        flagB: false,
        items: [],
        noItems: [],
    },
];

export const page = makeJayStackComponent<PageContract>()
    .withProps<{}>()
    .withSlowlyRender(async () =>
        phaseOutput<PageSlowViewState, {}>(
            { title: 'Slow title', slowHidden: false, slowShown: true },
            {},
        ),
    )
    .withFastRender(async () =>
        phaseOutput<PageFastViewState, {}>({ ...STEPS[0], fastHidden: false }, {}),
    )
    .withInteractive((_props: Props<{}>, refs: PageElementRefs) => {
        const [step, setStep] = createSignal(0);
        const [count, setCount] = createSignal(0);
        refs.step.onclick(() => setStep((s) => (s + 1) % STEPS.length));
        refs.bump.onclick(() => setCount((c) => c + 1));
        return {
            render: () => ({ ...STEPS[step()], count: count() }),
        };
    });
