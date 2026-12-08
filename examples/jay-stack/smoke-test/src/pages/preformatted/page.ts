import { createSignal, type Props } from '@jay-framework/component';
import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import {
    type PageContract,
    type PageFastViewState,
    type PageElementRefs,
    type PageInteractiveViewState,
    type PageSlowViewState,
} from './page.jay-html';

// DL#262: step 0 is the SSR state. Later steps change the interactive values, show the conditional
// <pre> and change the list, so whitespace and braces are checked in text the client writes too.
const STEPS: PageInteractiveViewState[] = [
    { label: 'L0', count: 0, shown: false, items: [{ _id: 'a', name: 'A' }] },
    {
        label: 'L1',
        count: 1,
        shown: true,
        items: [
            { _id: 'b', name: 'B' },
            { _id: 'a', name: 'A' },
        ],
    },
    { label: 'L2', count: 22, shown: false, items: [] },
];

export const page = makeJayStackComponent<PageContract>()
    .withProps<{}>()
    .withSlowlyRender(async () =>
        phaseOutput<PageSlowViewState, {}>(
            { slowSample: 'function f(x) {\n    return { x };\n}' },
            {},
        ),
    )
    .withFastRender(async () =>
        phaseOutput<PageFastViewState, {}>(
            { ...STEPS[0], fastSample: 'tags:\n  - tag: text\n    type: data' },
            {},
        ),
    )
    .withInteractive((_props: Props<{}>, refs: PageElementRefs) => {
        const [step, setStep] = createSignal(0);
        refs.step.onclick(() => setStep((s) => (s + 1) % STEPS.length));
        return {
            render: () => STEPS[step()],
        };
    });
