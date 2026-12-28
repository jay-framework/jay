/** What changed between two sequences: entries removed from the baseline and added in the candidate. */
export interface Hunk {
    /** Indexes in the baseline. */
    removed: number[];
    /** Indexes in the candidate. */
    added: number[];
    /** The baseline entries just before and after the hunk. */
    prev?: number;
    next?: number;
}

export interface Alignment {
    /** Entries that are in both, as `[baseline, candidate]` indexes. */
    same: Array<[number, number]>;
    hunks: Hunk[];
}

const MAX_CELLS = 4_000_000;

/** Align two sequences by longest common subsequence. `undefined`: too large to align. */
export function align(base: string[], cand: string[]): Alignment | undefined {
    const same: Alignment['same'] = [];
    let start = 0;
    while (start < base.length && start < cand.length && base[start] === cand[start]) {
        same.push([start, start]);
        start++;
    }
    let [bEnd, cEnd] = [base.length, cand.length];
    while (bEnd > start && cEnd > start && base[bEnd - 1] === cand[cEnd - 1]) {
        bEnd--;
        cEnd--;
    }
    const [n, m] = [bEnd - start, cEnd - start];
    if (n * m > MAX_CELLS) return undefined;

    // lcs[i * (m + 1) + j] = LCS length of base[start + i..bEnd) and cand[start + j..cEnd)
    const lcs = new Uint32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            lcs[i * (m + 1) + j] =
                base[start + i] === cand[start + j]
                    ? lcs[(i + 1) * (m + 1) + j + 1] + 1
                    : Math.max(lcs[(i + 1) * (m + 1) + j], lcs[i * (m + 1) + j + 1]);
        }
    }

    const hunks: Hunk[] = [];
    let open: Hunk | undefined;
    const hunk = () => (open ??= { removed: [], added: [], prev: same[same.length - 1]?.[0] });
    const close = (next: number | undefined) => {
        if (open) hunks.push({ ...open, next });
        open = undefined;
    };
    let [i, j] = [0, 0];
    while (i < n || j < m) {
        if (i < n && j < m && base[start + i] === cand[start + j]) {
            close(start + i);
            same.push([start + i++, start + j++]);
        } else if (j >= m || (i < n && lcs[(i + 1) * (m + 1) + j] >= lcs[i * (m + 1) + j + 1])) {
            hunk().removed.push(start + i++);
        } else {
            hunk().added.push(start + j++);
        }
    }
    close(bEnd < base.length ? bEnd : undefined);
    for (let k = 0; bEnd + k < base.length; k++) same.push([bEnd + k, cEnd + k]);
    return { same, hunks };
}
