import { BaseJayElement, noopUpdate } from '../../lib';

/**
 * A leaf element that records whether it is currently mounted — a stand-in for anything
 * an element forwards mount/unmount to (refs, child components). `mountCount`/`unmountCount`
 * count every call, so a double mount is visible even though `mounted` would not change.
 */
export interface MountProbe {
    mounted: boolean;
    mountCount: number;
    unmountCount: number;
    element: () => BaseJayElement<any>;
}

function probeMount(probe: MountProbe) {
    probe.mounted = true;
    probe.mountCount++;
}

function probeUnmount(probe: MountProbe) {
    probe.mounted = false;
    probe.unmountCount++;
}

export function mkMountProbe(): MountProbe {
    const probe: MountProbe = {
        mounted: false,
        mountCount: 0,
        unmountCount: 0,
        element: () => ({
            dom: document.createElement('span'),
            update: noopUpdate,
            mount: () => probeMount(probe),
            unmount: () => probeUnmount(probe),
        }),
    };
    return probe;
}

/**
 * Models a `childComp`: it marks itself mounted when its element is constructed (own root
 * context), whatever the enclosing element's mount state. The construction-time mount sets
 * `mounted` without incrementing `mountCount`, and later mount/unmount calls are not guarded.
 */
export function mkSelfMountingProbe(): MountProbe {
    const probe: MountProbe = {
        mounted: false,
        mountCount: 0,
        unmountCount: 0,
        element: () => {
            probe.mounted = true;
            return {
                dom: document.createElement('span'),
                update: noopUpdate,
                mount: () => probeMount(probe),
                unmount: () => probeUnmount(probe),
            };
        },
    };
    return probe;
}
