import {
    makeJayStackComponent,
    phaseOutput,
    type PageProps,
} from '@jay-framework/fullstack-component';
import type { PageContract, PageFastViewState } from './page.jay-html';

export const page = makeJayStackComponent<PageContract>()
    .withProps<PageProps>()
    .withFastRender(async () =>
        phaseOutput<PageFastViewState, {}>(
            {
                items: [
                    { _id: 'i1', label: 'First item' },
                    { _id: 'i2', label: 'Second item' },
                ],
            },
            {},
        ),
    );
