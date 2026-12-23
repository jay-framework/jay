import {
    makeJayStackComponent,
    phaseOutput,
    type PageProps,
    type Signals,
} from '@jay-framework/fullstack-component';
import type { Props } from '@jay-framework/component';
import type {
    PageContract,
    PageElementRefs,
    PageFastViewState,
    PageViewState,
} from './page.jay-html';

// DL#127 / DL#281 — the page saves its own ViewState through the dev server's freeze endpoint,
// the same request the Alt+S shortcut sends. Dev only: production has no /_jay/freeze.
export const page = makeJayStackComponent<PageContract>()
    .withProps<PageProps>()
    .withFastRender(async () =>
        phaseOutput<PageFastViewState, {}>(
            { count: 0, highlighted: false, freezeStatus: '', hasFreeze: false, freezeId: '' },
            {},
        ),
    )
    .withInteractive(
        (
            _props: Props<PageProps>,
            refs: PageElementRefs,
            fastViewState: Signals<PageFastViewState>,
        ) => {
            const [count, setCount] = fastViewState.count;
            const [highlighted, setHighlighted] = fastViewState.highlighted;
            const [freezeStatus, setFreezeStatus] = fastViewState.freezeStatus;
            const [hasFreeze, setHasFreeze] = fastViewState.hasFreeze;
            const [freezeId, setFreezeId] = fastViewState.freezeId;

            refs.incrementButton.onclick(() => setCount(count() + 1));
            refs.toggleButton.onclick(() => setHighlighted(!highlighted()));
            refs.freezeButton.onclick(async () => {
                const viewState: PageViewState = {
                    count: count(),
                    highlighted: highlighted(),
                    freezeStatus: freezeStatus(),
                    hasFreeze: hasFreeze(),
                    freezeId: freezeId(),
                };
                const res = await fetch('/_jay/freeze', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ route: window.location.pathname, viewState }),
                });
                if (!res.ok) {
                    setFreezeStatus(`Freeze failed: ${res.status}`);
                    return;
                }
                const { id } = await res.json();
                setFreezeId(id);
                setHasFreeze(true);
                setFreezeStatus(`Saved freeze ${id}`);
            });

            return {
                render: () => ({
                    count: count(),
                    highlighted: highlighted(),
                    freezeStatus: freezeStatus(),
                    hasFreeze: hasFreeze(),
                    freezeId: freezeId(),
                }),
            };
        },
    );
