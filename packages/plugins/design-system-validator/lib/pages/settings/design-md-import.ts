/**
 * DL#270: settings-page model for "New / replace DESIGN.md" — location list, source tabs and
 * the review card. Pure and browser-safe (types only from server modules).
 */

import type { DesignMdSummary, DesignMdTarget } from '../../design-md-sources.js';

export type ImportSourceType = 'parent' | 'seed' | 'library' | 'upload';

export type ImportListRow = {
    rowKey: string;
    label: string;
    meta: string;
    rowClass: string;
};

export type ImportTab = {
    rowKey: ImportSourceType;
    label: string;
    rowClass: string;
    disabled: boolean;
};

export function targetLabel(target: DesignMdTarget): string {
    return target.dir === '' ? 'Project root' : `${target.dir}/`;
}

function listRowClass(selected: boolean): string {
    return selected ? 'import-row import-row--selected' : 'import-row';
}

export function targetRows(targets: DesignMdTarget[], selectedDir: string | null): ImportListRow[] {
    return targets.map((target) => ({
        rowKey: target.dir,
        label: targetLabel(target),
        meta: target.exists ? 'replace' : 'new',
        rowClass: listRowClass(target.dir === selectedDir),
    }));
}

/** The default source for a location (DL#270 Q3: the parent when there is one). */
export function defaultSource(target: DesignMdTarget): ImportSourceType {
    return target.parent ? 'parent' : 'seed';
}

export function sourceTabs(
    target: DesignMdTarget | undefined,
    active: ImportSourceType,
): ImportTab[] {
    const tabs: Array<[ImportSourceType, string]> = [
        ['parent', target?.parent ? `Copy of ${target.parent}` : 'Copy of parent'],
        ['seed', 'Seeds'],
        ['library', 'designmd.app'],
        ['upload', 'Upload'],
    ];
    return tabs.map(([type, label]) => ({
        rowKey: type,
        label,
        rowClass: type === active ? 'import-tab import-tab--active' : 'import-tab',
        disabled: !target || (type === 'parent' && !target.parent),
    }));
}

export function itemRows(
    items: Array<{ key: string; title: string; description: string; meta?: string }>,
    selectedKey: string | null,
): ImportListRow[] {
    return items.map((item) => ({
        rowKey: item.key,
        label: item.title,
        meta: [item.meta, item.description].filter(Boolean).join(' · '),
        rowClass: listRowClass(item.key === selectedKey),
    }));
}

export type ReviewView = {
    ok: boolean;
    title: string;
    counts: string;
    removed: string;
    instructions: string;
    error: string;
};

const COUNT_LABELS: Array<[keyof Extract<DesignMdSummary, { ok: true }>['counts'], string]> = [
    ['colors', 'colors'],
    ['typography', 'typography'],
    ['spacing', 'spacing'],
    ['rounded', 'rounded'],
    ['breakpoints', 'breakpoints'],
    ['animations', 'animations'],
    ['components', 'components'],
];

export function reviewView(summary: DesignMdSummary, fallbackTitle: string): ReviewView {
    if (summary.ok === false) {
        return {
            ok: false,
            title: fallbackTitle,
            counts: '',
            removed: '',
            instructions: '',
            error: summary.reason,
        };
    }
    const counts = COUNT_LABELS.filter(([key]) => summary.counts[key] > 0)
        .map(([key, label]) => `${summary.counts[key]} ${label}`)
        .join(' · ');
    const removed = summary.removedTokens.length
        ? `Replacing removes ${summary.removedTokens.length} token(s): ${summary.removedTokens.join(', ')}`
        : '';
    return {
        ok: true,
        title: summary.name ?? fallbackTitle,
        counts,
        removed,
        instructions: summary.instructionsPreview,
        error: '',
    };
}
