import {
    makeJayStackComponent,
    RenderPipeline,
    type Signals,
} from '@jay-framework/fullstack-component';

type Items = Array<{ _id: string; name: string }>;
type Fast = { count: number; isOff: boolean; items: Items };

export const page = makeJayStackComponent()
    .withProps<{}>()
    .withSlowlyRender(async () =>
        RenderPipeline.for()
            .ok({})
            .toPhaseOutput(() => ({
                viewState: {
                    slowText: 'From the slow phase',
                    photo: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
                    photoName: 'A table',
                    article: '<h2 id="intro" class="title">Generated</h2>',
                },
                carryForward: {},
            })),
    )
    .withFastRender(async () =>
        RenderPipeline.for()
            .ok({})
            .toPhaseOutput(() => ({
                viewState: {
                    fastText: 'From the fast phase',
                    count: 3,
                    isOff: true,
                    items: [
                        { _id: '1', name: 'One' },
                        { _id: '2', name: 'Two' },
                    ],
                },
                carryForward: {},
            })),
    )
    .withInteractive((props, refs, fast: Signals<Fast>) => ({
        render: () => ({
            count: fast.count[0](),
            isOff: fast.isOff[0](),
            items: fast.items[0](),
        }),
    }));
