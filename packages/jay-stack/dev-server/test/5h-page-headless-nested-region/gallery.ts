import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import { createSignal } from '@jay-framework/component';
import type { GalleryContract, GalleryFastViewState, GalleryRefs } from './gallery.jay-contract';

export const gallery = makeJayStackComponent<GalleryContract>()
    .withProps<{}>()
    .withFastRender(async () => phaseOutput<GalleryFastViewState, {}>({ selectedIndex: 0 }, {}))
    .withInteractive((_props, refs: GalleryRefs) => {
        const [selectedIndex, setSelectedIndex] = createSignal(0);
        refs.next.onclick(() => setSelectedIndex(selectedIndex() + 1));
        return { render: () => ({ selectedIndex: selectedIndex() }) };
    });
