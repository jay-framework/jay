/**
 * Client-side context and helpers for headless component instances.
 *
 * Provides the mechanism to deliver server-produced fast ViewState and carryForward
 * to headless component instances on the client.
 *
 * Flow:
 * 1. makeCompositeJayComponent extracts __headlessInstances from ViewState/carryForward
 * 2. Registers HEADLESS_INSTANCES context during component construction
 * 3. makeHeadlessInstanceComponent creates instance components that resolve their data
 *    from this context by coordinate key
 */

import {
    createJayContext,
    findContext,
    ContextMarker,
    PreRenderElement,
    JayElement,
    currentConstructionContext,
} from '@jay-framework/runtime';
import {
    ComponentConstructor,
    ConcreteJayComponent,
    JayComponentCore,
    makeJayComponent,
    materializeViewState,
    createSignal,
    PARENT_CONTEXT_PROP,
    type ContextMarkers,
} from '@jay-framework/component';
import { Signals } from '@jay-framework/fullstack-component';

/**
 * Data structure for headless instance ViewStates and carryForwards.
 * Keyed by coordinate path (e.g., "product-card:0", "p1/product-card:0").
 */
export interface HeadlessInstancesData {
    viewStates: Record<string, object>;
    carryForwards: Record<string, object>;
}

/**
 * Context marker for headless instance data.
 * Provided by makeCompositeJayComponent, consumed by makeHeadlessInstanceComponent.
 */
export const HEADLESS_INSTANCES: ContextMarker<HeadlessInstancesData> =
    createJayContext<HeadlessInstancesData>('hi');

function makeSignals<T extends object>(obj: T): Signals<T> {
    return Object.keys(obj).reduce((signals, key) => {
        signals[key] = createSignal(obj[key]);
        return signals;
    }, {}) as Signals<T>;
}

/**
 * Create a headless instance component that receives its fast ViewState from the
 * HEADLESS_INSTANCES context, matched by coordinate key.
 *
 * This replaces makeJayComponent for headless instances. It wraps the plugin's
 * interactive constructor to inject the instance's fast ViewState signals and
 * carryForward before any plugin-defined context markers.
 *
 * @param preRender - The inline template's render function
 * @param interactiveConstructor - The plugin's interactive constructor
 * @param coordinateKey - Static coordinate key (e.g., "product-card:0") or a
 *   factory function for forEach instances that receives the current dataIds
 *   (accumulated trackBy values from ancestor forEach loops) and returns the key.
 * @param pluginContexts - Additional context markers from the plugin (if any)
 */
/**
 * Component definition shape expected by makeHeadlessInstanceComponent.
 * `clientDefaults` receives raw props (not signal-wrapped) since it's called
 * before the component construction context is set up.
 */
export interface HeadlessComponentDef {
    comp: ComponentConstructor<any, any, any, any, any>;
    contexts?: ContextMarkers<any>;
    clientDefaults?: (props: any) => { viewState: any; carryForward?: any };
}

export function makeHeadlessInstanceComponent<
    PropsT extends object,
    ViewState extends object,
    Refs extends object,
    JayElementT extends JayElement<ViewState, Refs>,
    CompCore extends JayComponentCore<PropsT, ViewState>,
>(
    preRender: PreRenderElement<ViewState, Refs, JayElementT>,
    componentDef: HeadlessComponentDef,
    coordinateKey: string | ((dataIds: string[]) => string),
    freeRefNames?: string[],
): (props: PropsT) => ConcreteJayComponent<PropsT, ViewState, Refs, CompCore, JayElementT> {
    const interactiveConstructor = componentDef.comp as ComponentConstructor<
        PropsT,
        Refs,
        ViewState,
        any,
        CompCore
    >;
    const resolvedContexts: ContextMarkers<any> = componentDef.contexts ?? ([] as any);
    const clientDefaults = componentDef.clientDefaults;

    // Wrap the interactive constructor to read instance data from the provided context
    const wrappedConstructor: ComponentConstructor<PropsT, Refs, ViewState, any, CompCore> = (
        signalProps,
        refs,
        ...pluginResolvedContexts: any[]
    ) => {
        // Read instance data from the context stack (provided by the composite component).
        // Use findContext (returns undefined when absent) rather than useContext (which throws):
        // a no-code structural passthrough composite can be rendered under a plain client render()
        // that has no composite wrapper, so HEADLESS_INSTANCES may legitimately be missing. Every
        // consumer below already tolerates undefined (optional chaining + clientDefaults fallback).
        // (DL#193 Phase 3.)
        const instanceData = findContext<HeadlessInstancesData>((_) => _ === HEADLESS_INSTANCES);

        // Resolve coordinate key: static string or dynamic factory (for forEach instances)
        const resolvedKey =
            typeof coordinateKey === 'function'
                ? coordinateKey(currentConstructionContext()?.dataIds ?? [])
                : coordinateKey;

        // Fallback: server keys by suffix (e.g. "product-widget:0") while hydrate uses full path
        // (e.g. "0/2/1/product-widget:0"); try suffix when full key not found
        const suffixKey =
            resolvedKey.includes('/') && resolvedKey.includes(':')
                ? (resolvedKey.split('/').find((s) => s.includes(':')) ?? resolvedKey)
                : resolvedKey;

        // Look up this instance's fast ViewState and carryForward by coordinate
        const fastVS =
            instanceData?.viewStates?.[resolvedKey] ?? instanceData?.viewStates?.[suffixKey];
        const cf =
            instanceData?.carryForwards?.[resolvedKey] ?? instanceData?.carryForwards?.[suffixKey];

        // Resolve ViewState and carryForward: server data > clientDefaults > empty
        let resolvedFastVS: object;
        let resolvedCf: object;

        if (fastVS) {
            resolvedFastVS = fastVS;
            resolvedCf = cf || {};
        } else if (clientDefaults) {
            // Access raw props via the proxy's .props getter (avoids signal unwrapping)
            const rawProps = signalProps.props();
            const defaults = clientDefaults(rawProps);
            resolvedFastVS = defaults.viewState;
            resolvedCf = defaults.carryForward ?? {};
        } else {
            // Only warn when the composite runtime IS present (instanceData defined) but this
            // instance has neither server data nor clientDefaults — a real misconfiguration.
            // When instanceData is undefined the composite runtime is absent entirely (e.g. a
            // structural composite under a plain client render()); empty fast ViewState is the
            // expected, non-erroneous case, so stay silent. (DL#193 Phase 3.)
            if (instanceData)
                console.warn(
                    `[Jay] Headless instance "${resolvedKey}" has no server data and no clientDefaults. ` +
                        `Add .withClientDefaults() to the component definition to provide fallback values.`,
                );
            resolvedFastVS = {};
            resolvedCf = {};
        }

        const signalVS = makeSignals(resolvedFastVS);
        const compCore = interactiveConstructor(
            signalProps,
            refs,
            signalVS,
            resolvedCf,
            ...pluginResolvedContexts,
        );

        // DL#198 Design D — when the region has free refs (region-body element refs not declared by its
        // contract), expose the region's refs public API as `compCore.freeRefs`. The page hands a per-region
        // FreeReferenceManager to childComp; at region mount it reads carriers from `freeRefs[name].getCarriers()`
        // (the aggregate proxy exposes `getCarriers` via the ref GetTrapProxy fallthrough) and mints a
        // page-context RefImpl over each free-ref DOM node, so the page reaches them as `refs.<regionRef>.<freeRef>`.
        // The driver only reads the names the page free manager owns, so non-free refs (contract refs) are ignored.
        if (freeRefNames?.length) (compCore as any).freeRefs = refs;

        // Merge render() output with full fast ViewState signals.
        // The interactive render() only returns interactive-phase properties (e.g., { value }).
        // Slow/fast-only properties (e.g., label) must persist from the initial ViewState.
        //
        // During hydration, the first render must use the server ViewState (matching the DOM)
        // so adoptElement/hydrateConditional find the elements they expect. The interactive
        // constructor may override values from client-local data (cookies, localStorage, etc.)
        // which would mismatch the SSR DOM.
        //
        // A dedicated signal gates the transition: the first reactive cycle reads it as false
        // and returns server ViewState. Setting it to true queues a second cycle that returns
        // client ViewState, patching the element tree to reflect client-side overrides.
        // See Design Log #112.
        const originalRender = compCore.render;
        const isHydrating = currentConstructionContext()?.isHydrating;

        if (isHydrating) {
            const [hydrationDone, setHydrationDone] = createSignal(false);
            compCore.render = () => {
                const done = hydrationDone();
                const clientVS = { ...resolvedFastVS, ...originalRender() };
                if (!done) {
                    setHydrationDone(true);
                    // Store materialized values for ViewState capture (DL#128).
                    // render() returns signal getters for the reactive system,
                    // but instanceData needs plain values for the automation API.
                    if (instanceData)
                        instanceData.viewStates[resolvedKey] = materializeViewState(resolvedFastVS);
                    return resolvedFastVS as any;
                }
                if (instanceData)
                    instanceData.viewStates[resolvedKey] = materializeViewState(clientVS);
                return clientVS;
            };
        } else {
            compCore.render = () => {
                const vs = { ...resolvedFastVS, ...originalRender() };
                // Store materialized values for ViewState capture (DL#128)
                if (instanceData) instanceData.viewStates[resolvedKey] = materializeViewState(vs);
                return vs;
            };
        }

        return compCore;
    };

    // Only pass plugin context markers — HEADLESS_INSTANCES is accessed via useContext directly
    return makeJayComponent(preRender, wrappedConstructor, ...resolvedContexts);
}

/**
 * DL#196 — client/hydrate twin of the server's `makePassthroughInstanceComponent`.
 *
 * A no-code (structural) region has a materialised template but no author `.ts` logic module, so
 * there is nothing to import as the interactive constructor. This synthesises an identity instance:
 * the interactive phase contributes no properties (`render: () => ({})`), so the merged output is
 * exactly the fast ViewState resolved from the HEADLESS_INSTANCES context by coordinate; when no
 * server data is present, `clientDefaults` echoes the incoming props — mirroring the server
 * passthrough's per-phase prop echo. All the coordinate lookup, suffix fallback, and hydration
 * gating is inherited from `makeHeadlessInstanceComponent`.
 *
 * DL deviation: DL#196 §Prior Art claimed "no new runtime". The server passthrough exists at load
 * time, but the client/hydrate target imports each instance's logic and had no passthrough path — a
 * no-code region needs this identity constructor to compile as a real instance. Kept minimal (a thin
 * wrapper over the existing instance machinery). See DL#196 Implementation Results.
 */
function withoutParentContext<PropsT extends object>(props: PropsT): PropsT {
    if (!props || !(PARENT_CONTEXT_PROP in props)) return props;
    const { [PARENT_CONTEXT_PROP]: _, ...rest } = props as any;
    return rest;
}

export function makePassthroughHeadlessInstanceComponent<
    PropsT extends object,
    ViewState extends object,
    Refs extends object,
    JayElementT extends JayElement<ViewState, Refs>,
    CompCore extends JayComponentCore<PropsT, ViewState>,
>(
    preRender: PreRenderElement<ViewState, Refs, JayElementT>,
    coordinateKey: string | ((dataIds: string[]) => string),
    freeRefNames?: string[],
): (props: PropsT) => ConcreteJayComponent<PropsT, ViewState, Refs, CompCore, JayElementT> {
    const passthroughDef: HeadlessComponentDef = {
        // Identity interactive constructor: reactively echo props as the interactive ViewState.
        // Reading `signalProps.props()` INSIDE render registers a reactive dependency on the props
        // signal (component.ts makePropsProxy `_props`), so a parent props update — e.g. a binding
        // like `status="{currentStatus}"` — re-runs this render reaction and patches the element.
        // The merged output ({ ...resolvedFastVS, ...signalProps.props() }) is the fast ViewState
        // with live props overlaid. Returning a static `{}` here (the earlier form) read nothing
        // reactively, so prop updates never re-rendered the region.
        // DL#241: the reserved `__parentContext` prop feeds the synthetic parent scope, not the
        // region's own ViewState, so it is dropped from the echo.
        comp: (signalProps) => ({ render: () => withoutParentContext(signalProps.props()) }),
        // Echo props as ViewState when the region has no server data (mirrors the server passthrough).
        clientDefaults: (props) => ({ viewState: withoutParentContext(props) }),
    };
    return makeHeadlessInstanceComponent<PropsT, ViewState, Refs, JayElementT, CompCore>(
        preRender,
        passthroughDef,
        coordinateKey,
        freeRefNames,
    );
}
