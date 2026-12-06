/**
 * Coded (headless) gallery region (DL#196). It owns only navigation state; the images it shows are
 * the enclosing page's data, reached from the region body via `$parent` (see
 * pages/parent-binding-region).
 */
import { createSignal, type Props } from '@jay-framework/component';
import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import {
    type ProductGalleryContract,
    type ProductGalleryFastViewState,
    type ProductGalleryRefs,
    type ProductGallerySlowViewState,
} from './product-gallery.jay-contract';

export const productGallery = makeJayStackComponent<ProductGalleryContract>()
    .withProps<{}>()
    .withSlowlyRender(async () =>
        phaseOutput<ProductGallerySlowViewState, {}>({ galleryTitle: 'Gallery' }, {}),
    )
    .withFastRender(async () =>
        phaseOutput<ProductGalleryFastViewState, {}>({ selectedIndex: 0 }, {}),
    )
    .withInteractive((_props: Props<{}>, refs: ProductGalleryRefs) => {
        const [selectedIndex, setSelectedIndex] = createSignal(0);
        refs.prev.onclick(() => setSelectedIndex((i) => Math.max(0, i - 1)));
        refs.next.onclick(() => setSelectedIndex((i) => i + 1));
        return { render: () => ({ selectedIndex }) };
    });
