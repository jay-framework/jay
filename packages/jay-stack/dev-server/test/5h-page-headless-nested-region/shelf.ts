import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import type { ShelfContract, ShelfFastViewState } from './shelf.jay-contract';

export const shelf = makeJayStackComponent<ShelfContract>()
    .withProps<{}>()
    .withFastRender(async () =>
        phaseOutput<ShelfFastViewState, {}>(
            {
                products: [
                    { _id: 'p1', name: 'Soap' },
                    { _id: 'p2', name: 'Cream' },
                    { _id: 'p3', name: 'Serum' },
                ],
            },
            {},
        ),
    )
    .withInteractive((_props, _refs, fastViewState) => ({
        render: () => ({ products: fastViewState.products[0] }),
    }));
