import {
    makeJayStackComponent,
    phaseOutput,
    type Signals,
} from '@jay-framework/fullstack-component';

interface Item {
    _id: string;
    name: string;
    selected: boolean;
}

interface FastViewState {
    title: string;
    panelOpen: boolean;
    listOpen: boolean;
    items: Item[];
}

interface Refs {
    togglePanel: { onclick: (fn: () => void) => void };
    toggleList: { onclick: (fn: () => void) => void };
    items: { select: { onclick: (fn: (ctx: { viewState: Item }) => void) => void } };
}

const builder = makeJayStackComponent()
    .withProps<{}>()
    .withFastRender(async () =>
        phaseOutput(
            {
                title: 'Shapes',
                panelOpen: false,
                listOpen: false,
                items: [
                    { _id: 'a', name: 'Circle', selected: false },
                    { _id: 'b', name: 'Square', selected: true },
                ],
            },
            {},
        ),
    );

export const page = builder.withInteractive(
    (_props, refs: Refs, fastViewState: Signals<FastViewState>) => {
        const [title] = fastViewState.title;
        const [panelOpen, setPanelOpen] = fastViewState.panelOpen;
        const [listOpen, setListOpen] = fastViewState.listOpen;
        const [items, setItems] = fastViewState.items;

        refs.togglePanel.onclick(() => setPanelOpen(!panelOpen()));
        refs.toggleList.onclick(() => setListOpen(!listOpen()));
        refs.items.select.onclick(({ viewState }) =>
            setItems(
                items().map((item) =>
                    item._id === viewState._id ? { ...item, selected: !item.selected } : item,
                ),
            ),
        );

        return { render: () => ({ title, panelOpen, listOpen, items }) };
    },
);
