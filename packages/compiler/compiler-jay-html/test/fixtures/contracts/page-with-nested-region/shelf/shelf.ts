/**
 * Placeholder coded (headless) component for test fixtures (DL#268).
 * Its presence makes <jay:shelf> a coded region whose body hosts a nested <jay:gallery> region.
 */
import { type Props } from '@jay-framework/component';
import {
    makeJayStackComponent,
    phaseOutput,
    type Signals,
} from '@jay-framework/fullstack-component';
import {
    type ShelfContract,
    type ShelfFastViewState,
    type ShelfRefs,
    type ShelfSlowViewState,
} from './shelf.jay-contract';

export const shelf = makeJayStackComponent<ShelfContract>()
    .withProps<{}>()
    .withSlowlyRender(async () => phaseOutput<ShelfSlowViewState, {}>({}, {}))
    .withFastRender(async () =>
        phaseOutput<ShelfFastViewState, {}>({ products: [{ _id: 'p1', name: 'Soap' }] }, {}),
    )
    .withInteractive(
        (_props: Props<{}>, _refs: ShelfRefs, fastViewState: Signals<ShelfFastViewState>) => ({
            render: () => ({ products: fastViewState.products[0] }),
        }),
    );
