import {
    AnyFastRenderResult,
    HeadTag,
    PageProps,
    phaseOutput,
} from '@jay-framework/fullstack-component';
import type { DevServerPagePart, HeadlessInstanceComponent } from './types';
import { observeRejections } from './observe-rejections';
import { resolveServices } from './services';
import type { InstancePhaseData } from './instance-slow-render';
import type { ForEachHeadlessInstance } from './types';
import { computeForEachInstanceKey } from './types';
import {
    coerceInstancePropValue,
    normalizeAndResolveInstanceProps,
    resolvePathValue,
    resolvePropBinding,
} from './resolve-instance-props';

export async function renderFastChangingData(
    pageParams: object,
    pageProps: PageProps,
    carryForward: object,
    parts: Array<DevServerPagePart>,
    instancePhaseData?: InstancePhaseData,
    forEachInstances?: ForEachHeadlessInstance[],
    headlessInstanceComponents?: HeadlessInstanceComponent[],
    mergedSlowViewState?: object,
    query: Record<string, string> = {},
    cookies: Record<string, string> = {},
): Promise<AnyFastRenderResult> {
    let fastViewState = {};
    let fastCarryForward = {};
    const fastHeadTagSources: HeadTag[][] = [];
    const responseHeaderSources: Record<string, string>[] = [];
    for (const part of parts) {
        const { compDefinition, key, contractInfo } = part;
        if (compDefinition.fastRender) {
            const partSlowlyCarryForward = key ? carryForward[key] : carryForward;

            // Resolve services from registry
            const services = resolveServices(compDefinition.services);

            // Build props with contract info if available (for dynamic contracts)
            const partProps = {
                ...pageProps,
                ...pageParams,
                query,
                cookies,
                ...(contractInfo && {
                    contractName: contractInfo.contractName,
                    metadata: contractInfo.metadata,
                }),
                ...(part.headlessProps || {}),
            };

            const fastRenderedPart = compDefinition.slowlyRender
                ? await compDefinition.fastRender(partProps, partSlowlyCarryForward, ...services)
                : await compDefinition.fastRender(partProps, ...services);
            if (fastRenderedPart.kind === 'PhaseOutput') {
                observeRejections(fastRenderedPart.rendered);
                if (!key) {
                    fastViewState = { ...fastViewState, ...fastRenderedPart.rendered };
                    fastCarryForward = { ...fastCarryForward, ...fastRenderedPart.carryForward };
                } else {
                    fastViewState[key] = fastRenderedPart.rendered;
                    fastCarryForward[key] = fastRenderedPart.carryForward;
                }
                // Collect head tags from page parts (DL#127)
                if (fastRenderedPart.headTags) {
                    fastHeadTagSources.push(fastRenderedPart.headTags);
                }
                if (fastRenderedPart.responseHeaders) {
                    responseHeaderSources.push(fastRenderedPart.responseHeaders);
                }
            } else return fastRenderedPart;
        }
    }

    // Run fast render for headless instances (DL#109).
    // Absorbs renderFastChangingDataForInstances + renderFastChangingDataForForEachInstances.
    const instanceViewStates: Record<string, object> = {};
    const instanceCarryForwards: Record<string, object> = {};

    if (instancePhaseData && headlessInstanceComponents) {
        const componentByContractName = new Map<string, HeadlessInstanceComponent>();
        for (const comp of headlessInstanceComponents) {
            componentByContractName.set(comp.contractName, comp);
        }

        // Static instances
        for (const instance of instancePhaseData.discovered) {
            const coordKey = instance.coordinate.join('/');
            const comp = componentByContractName.get(instance.contractName);
            if (!comp) continue;

            if (comp.compDefinition.fastRender) {
                const services = resolveServices(comp.compDefinition.services);
                const cf = instancePhaseData.carryForwards[coordKey];

                // Nested instances resolve against their enclosing instance's resolved
                // (slow+fast) ViewState; top-level instances against the page (DL#196).
                // The enclosing instance was rendered earlier this loop (parent-first order),
                // so its fast ViewState is already in instanceViewStates.
                const parentKey = instance.parentCoordinate?.join('/');
                const enclosingViewState = parentKey
                    ? {
                          ...(instancePhaseData.slowViewStates?.[parentKey] || {}),
                          ...(instanceViewStates[parentKey] || {}),
                      }
                    : { ...(mergedSlowViewState || {}), ...fastViewState };

                const instanceProps = {
                    ...normalizeAndResolveInstanceProps(instance.props, comp.contract?.props, {
                        pageViewState: enclosingViewState,
                        pageParams,
                        pageProps,
                    }),
                    query,
                    cookies,
                };
                const fastResult = comp.compDefinition.slowlyRender
                    ? await comp.compDefinition.fastRender(instanceProps, cf, ...services)
                    : await comp.compDefinition.fastRender(instanceProps, ...services);

                if (fastResult.kind === 'PhaseOutput') {
                    observeRejections(fastResult.rendered);
                    instanceViewStates[coordKey] = fastResult.rendered;
                    if (fastResult.carryForward) {
                        instanceCarryForwards[coordKey] = fastResult.carryForward;
                    }
                    if (fastResult.headTags) {
                        fastHeadTagSources.push(fastResult.headTags);
                    }
                    if (fastResult.responseHeaders) {
                        responseHeaderSources.push(fastResult.responseHeaders);
                    }
                }
            } else {
                // No fastRender — the dev server merges slow VS separately.
                instanceViewStates[coordKey] = {};
            }
        }
    }

    // ForEach instances
    if (forEachInstances && forEachInstances.length > 0 && headlessInstanceComponents) {
        const componentByContractName = new Map<string, HeadlessInstanceComponent>();
        for (const comp of headlessInstanceComponents) {
            componentByContractName.set(comp.contractName, comp);
        }

        const mergedForEachVS = { ...(mergedSlowViewState || {}), ...fastViewState };

        for (const instance of forEachInstances) {
            const comp = componentByContractName.get(instance.contractName);
            if (!comp) continue;

            const items = resolvePathValue(mergedForEachVS, instance.forEachPath);
            if (!Array.isArray(items)) continue;

            const contractProps = comp.contract?.props ?? [];
            const matchProp = (key: string) =>
                contractProps.find((p) => p.name.toLowerCase() === key.toLowerCase());

            for (const item of items) {
                const trackByValue = String(item[instance.trackBy]);
                const props: Record<string, string | number | boolean | object> = {};
                for (const [propName, binding] of Object.entries(instance.propBindings)) {
                    const match = matchProp(propName);
                    const resolved = resolvePropBinding(String(binding), item);
                    props[match?.name ?? propName] = coerceInstancePropValue(
                        resolved,
                        match?.dataType,
                    );
                }

                const services = resolveServices(comp.compDefinition.services);
                const coord = computeForEachInstanceKey(trackByValue, instance.coordinateSuffix);

                // ForEach instances have no pre-baked slow ViewState (the array is only known
                // at request time), so run slowlyRender per item here — unlike static instances,
                // whose slow ViewState is baked at build time (DL#198).
                let slowVS: object = {};
                let cf: object = {};
                if (comp.compDefinition.slowlyRender) {
                    const slowResult = await comp.compDefinition.slowlyRender(props, ...services);
                    if (slowResult.kind === 'PhaseOutput') {
                        slowVS = slowResult.rendered;
                        cf = slowResult.carryForward;
                    }
                }

                if (comp.compDefinition.fastRender) {
                    const forEachProps = { ...props, query, cookies };
                    const fastResult = comp.compDefinition.slowlyRender
                        ? await comp.compDefinition.fastRender(forEachProps, cf, ...services)
                        : await comp.compDefinition.fastRender(forEachProps, ...services);

                    if (fastResult.kind === 'PhaseOutput') {
                        observeRejections(fastResult.rendered);
                        instanceViewStates[coord] = { ...slowVS, ...fastResult.rendered };
                        if (fastResult.carryForward) {
                            instanceCarryForwards[coord] = fastResult.carryForward;
                        }
                    }
                } else if (comp.compDefinition.slowlyRender) {
                    // Slow-only forEach instance: populate from the per-item slow render alone.
                    instanceViewStates[coord] = slowVS;
                    if (cf && Object.keys(cf).length > 0) {
                        instanceCarryForwards[coord] = cf;
                    }
                }
            }
        }
    }

    // Merge instance data into viewState
    if (Object.keys(instanceViewStates).length > 0) {
        (fastViewState as any).__headlessInstances = instanceViewStates;
    }
    if (Object.keys(instanceCarryForwards).length > 0) {
        (fastCarryForward as any).__headlessInstances = instanceCarryForwards;
    }

    const result = phaseOutput(fastViewState, fastCarryForward);
    if (fastHeadTagSources.length > 0) {
        result.headTags = fastHeadTagSources.flat();
    }
    if (responseHeaderSources.length > 0) {
        result.responseHeaders = Object.assign({}, ...responseHeaderSources);
    }
    return Promise.resolve(result);
}
