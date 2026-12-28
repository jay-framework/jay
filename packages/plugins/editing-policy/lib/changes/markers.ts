import { align } from './align.js';
import { chainKey, Marker } from './parts.js';

// Added, removed and moved `jay-policy` markers (DL#289 §4). Markers are counted per chain, so one of
// several with the same name counts too.

export interface MarkerChange {
    /** The marker's chain, with the names the baseline knows. */
    chain: string[];
    action: 'added' | 'removed' | 'reordered';
    /** The name has as many markers as before, so it was moved to or from another part. */
    moved: boolean;
    /** The innermost part of the baseline that the marker is in. */
    part: string[];
    /** A marker the change may be about, in the candidate unless it was removed. */
    marker: Marker;
}

/** `shared` are the names that both versions have; the others are left out when chains are compared. */
export function changedMarkers(
    base: Marker[],
    cand: Marker[],
    shared: Set<string>,
): MarkerChange[] {
    const keyOf = ({ name, within }: Marker) =>
        chainKey([...within.filter((n) => shared.has(n)), name]);
    const [baseByKey, candByKey] = [groupBy(base, keyOf), groupBy(cand, keyOf)];
    const [baseByName, candByName] = [base, cand].map((side) => groupBy(side, (m) => m.name));
    const count = (groups: Map<string, Marker[]>, key: string) => groups.get(key)?.length ?? 0;
    const baseNames = new Set(baseByName.keys());
    const baseChains = new Set([[], ...base.map(chainOf)].map(chainKey));

    const changes = new Map<string, MarkerChange>();
    const add = (marker: Marker, action: MarkerChange['action']) => {
        const chain = chainOf(marker).filter(
            (n, i, all) => i === all.length - 1 || baseNames.has(n),
        );
        const part = chain.slice(0, -1);
        while (!baseChains.has(chainKey(part))) part.pop();
        const moved = count(baseByName, marker.name) === count(candByName, marker.name);
        const key = `${chainKey(chain)} ${action}`;
        if (!changes.has(key)) changes.set(key, { chain, action, moved, part, marker });
    };

    const counted = new Set<string>();
    for (const key of new Set([...baseByKey.keys(), ...candByKey.keys()])) {
        const more = count(candByKey, key) - count(baseByKey, key);
        if (more === 0) continue;
        counted.add(key);
        // Which one of several it was can't be told, so each chain they have counts.
        if (more < 0) baseByKey.get(key)!.forEach((m) => add(m, 'removed'));
        else candByKey.get(key)!.forEach((m) => add(m, 'added'));
    }

    // Order among the markers of one part, without those that already count as added or removed.
    const inOrder = (side: Marker[]) =>
        groupBy(
            side.filter((m) => !counted.has(keyOf(m))),
            (m) => chainKey(m.within.filter((n) => shared.has(n))),
        );
    const [baseOrder, candOrder] = [inOrder(base), inOrder(cand)];
    for (const [around, before] of baseOrder) {
        const after = candOrder.get(around) ?? [];
        // With as many parts as before, a marker that went from one to another was moved too.
        const placed = count(baseByKey, around) === count(candByKey, around);
        const values = (side: Marker[], all: Map<string, Marker[]>) =>
            side.map((m) => {
                const parent = partAround(m, shared);
                return placed && parent ? `${all.get(around)!.indexOf(parent)}:${m.name}` : m.name;
            });
        const alignment = align(values(before, baseByKey), values(after, candByKey));
        const moved = alignment
            ? alignment.hunks.flatMap((h) => h.added.map((i) => after[i]))
            : after;
        moved.forEach((m) => add(m, 'reordered'));
    }
    return [...changes.values()];
}

/** The marked element around it, passing over names that only one version has. */
function partAround({ parent }: Marker, shared: Set<string>): Marker | undefined {
    return parent && !shared.has(parent.name) ? partAround(parent, shared) : parent;
}

function chainOf({ within, name }: Marker): string[] {
    return [...within, name];
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
    const groups = new Map<string, T[]>();
    for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
    return groups;
}
