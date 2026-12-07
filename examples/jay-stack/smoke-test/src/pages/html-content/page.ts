import {
    makeJayStackComponent,
    RenderPipeline,
    type PageProps,
} from '@jay-framework/fullstack-component';
import type { PageContract, PageFastViewState } from './page.jay-html';

export const page = makeJayStackComponent<PageContract>()
    .withProps<PageProps>()
    .withFastRender(async () => {
        const Pipeline = RenderPipeline.for<PageFastViewState, {}>();
        return Pipeline.ok({}).toPhaseOutput(() => ({
            viewState: {
                title: '<b>This should be escaped</b>',
                // DL#261: object form — HTML targets render `html`; the markdown target reads `markdown`.
                richContent: {
                    html: '<b>This should be bold</b> and <em>italic</em>',
                    markdown: '**This should be bold** and *italic*',
                },
            },
            carryForward: {},
        }));
    });
