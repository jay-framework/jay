import { createSignal, type Props } from '@jay-framework/component';
import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import {
    type PageContract,
    type PageElementRefs,
    type PageFastViewState,
    type PageSlowViewState,
} from './page.jay-html';

export const page = makeJayStackComponent<PageContract>()
    .withProps<{}>()
    .withSlowlyRender(async () =>
        phaseOutput<PageSlowViewState, {}>(
            {
                productName: 'Parent Binding Shoe',
                images: [
                    { _id: 'img-1', url: '/images/test-image.png', alt: 'Shoe Front' },
                    { _id: 'img-2', url: '/images/test-image.png', alt: 'Shoe Side' },
                ],
            },
            {},
        ),
    )
    .withFastRender(async () =>
        phaseOutput<PageFastViewState, {}>({ stockLabel: 'In Stock 3', lowStock: true }, {}),
    )
    .withInteractive((_props: Props<{}>, refs: PageElementRefs) => {
        // The page owns stockLabel; the gallery region renders it via `{$parent.stockLabel}`, so a
        // page-side change must reach into the region body.
        const [stock, setStock] = createSignal(3);
        refs.restock.onclick(() => setStock((s) => s + 1));
        return {
            render: () => ({ stockLabel: `In Stock ${stock()}`, lowStock: stock() < 5 }),
        };
    });
