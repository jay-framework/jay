import {
    makeJayStackComponent,
    phaseOutput,
    type PageProps,
    type RequestQuery,
    type Signals,
} from '@jay-framework/fullstack-component';
import type { Props } from '@jay-framework/component';
import type { PageContract, PageFastViewState, PageElementRefs } from './page.jay-html';

// One page.ts shared by page.jay-html and page.b.jay-html (DL#278).
export const page = makeJayStackComponent<PageContract>()
    .withProps<PageProps>()
    .withSlowlyRender(async () => phaseOutput({ title: 'Variant Title' }, {}))
    .withFastRender(async (props: PageProps & RequestQuery) =>
        phaseOutput(
            { queryKeys: `keys:${Object.keys(props.query ?? {}).join(',')}`, count: 5 },
            {},
        ),
    )
    .withInteractive(
        (props: Props<PageProps>, refs: PageElementRefs, fast: Signals<PageFastViewState>) => {
            const [count, setCount] = fast.count;
            refs.increment.onclick(() => setCount(count() + 1));
            return { render: () => ({ count: count() }) };
        },
    );
