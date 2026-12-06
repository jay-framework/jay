/**
 * Placeholder coded (headless) component for test fixtures (DL#241).
 * Its presence makes <jay:gallery> a coded region — a real component boundary.
 */
import { createSignal, type Props } from '@jay-framework/component';
import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import {
    type GalleryContract,
    type GalleryFastViewState,
    type GalleryRefs,
    type GallerySlowViewState,
} from './gallery.jay-contract';

export const gallery = makeJayStackComponent<GalleryContract>()
    .withProps<{}>()
    .withSlowlyRender(async () =>
        phaseOutput<GallerySlowViewState, {}>({ galleryTitle: 'Gallery' }, {}),
    )
    .withFastRender(async () => phaseOutput<GalleryFastViewState, {}>({ selectedIndex: 0 }, {}))
    .withInteractive((_props: Props<{}>, refs: GalleryRefs) => {
        const [selectedIndex, setSelectedIndex] = createSignal(0);
        refs.next.onclick(() => setSelectedIndex((i) => i + 1));
        return { render: () => ({ selectedIndex }) };
    });
