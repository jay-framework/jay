import {
    makeJayStackComponent,
    RenderPipeline,
    type Signals,
} from '@jay-framework/fullstack-component';

type Items = Array<{ _id: string; name: string }>;

export const page = makeJayStackComponent()
    .withProps<{}>()
    .withFastRender(async () =>
        RenderPipeline.for()
            .ok({})
            .toPhaseOutput(() => ({
                viewState: {
                    items: [
                        { _id: '1', name: 'One' },
                        { _id: '2', name: 'Two' },
                    ],
                },
                carryForward: {},
            })),
    )
    .withInteractive((props, refs, fastViewState: Signals<{ items: Items }>) => ({
        render: () => ({ items: fastViewState.items[0]() }),
    }));
