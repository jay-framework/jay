/**
 * DL#269 / DL#273: the Design tokens board model — files rail, token-type rail, board sections and
 * cards, inspector, the unsaved draft, and the save payload. Pure and browser-safe: it imports only
 * types from design-md-edit.ts (which uses `fs`).
 */

import type {
    DesignMdEdit,
    DesignMdFile,
    DesignToken,
    DesignTokenKind,
    TokenEdit,
    TokenOp,
} from '../../design-md-edit.js';

export const KIND_LABELS: ReadonlyArray<readonly [DesignTokenKind, string, string]> = [
    ['color', 'Colors', '●●'],
    ['typography', 'Typography', 'Aa'],
    ['spacing', 'Spacing', '↔'],
    ['rounded', 'Rounded', '◜'],
    ['animation', 'Motion', '∿'],
    ['component', 'Components', '◧'],
    ['breakpoint', 'Breakpoints', '▭'],
];

const SCALAR_KINDS: ReadonlySet<DesignTokenKind> = new Set([
    'color',
    'spacing',
    'rounded',
    'breakpoint',
]);
const GROUPABLE_KINDS: ReadonlySet<DesignTokenKind> = new Set([
    'color',
    'typography',
    'spacing',
    'rounded',
]);

/** Suggested fields for map kinds (the add-field list). */
export const SUGGESTED_FIELDS: Partial<Record<DesignTokenKind, readonly string[]>> = {
    typography: ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing'],
    animation: ['duration', 'easing', 'timingFunction', 'delay'],
    component: [
        'backgroundColor',
        'textColor',
        'typography',
        'rounded',
        'padding',
        'size',
        'height',
        'width',
    ],
};

export function kindLabel(kind: DesignTokenKind): string {
    return KIND_LABELS.find(([value]) => value === kind)?.[1] ?? kind;
}

export function isScalarKind(kind: DesignTokenKind): boolean {
    return SCALAR_KINDS.has(kind);
}

export function isGroupableKind(kind: DesignTokenKind): boolean {
    return GROUPABLE_KINDS.has(kind);
}

// ── Keys, draft ─────────────────────────────────────────────────────────

/** A token's identity inside its file: `<section>|<name>` (the section separates `motion` / `animations`). */
export function tokenKey(token: Pick<DesignToken, 'section' | 'name'>): string {
    return `${token.section}|${token.name}`;
}

/**
 * Unsaved changes of one file. Everything waits for Save (DL#273 follow-up): value edits (keyed by the
 * token's name after `ops`), instructions, metadata, and structural `ops` (rename / move, duplicate,
 * delete) in the order they were made. The server applies `ops` first, then the value edits.
 */
export type FileDraft = {
    tokens: Map<string, TokenEdit>;
    ops?: TokenOp[];
    instructions?: string;
    meta?: { name?: string; description?: string };
};
export type Draft = Map<string, FileDraft>;

function withFileDraft(
    draft: Draft,
    designMdPath: string,
    update: (entry: FileDraft) => void,
): Draft {
    const next: Draft = new Map(draft);
    const previous = draft.get(designMdPath);
    const entry: FileDraft = {
        tokens: new Map(previous?.tokens),
        ...(previous?.ops?.length ? { ops: [...previous.ops] } : {}),
        ...(previous?.instructions !== undefined ? { instructions: previous.instructions } : {}),
        ...(previous?.meta ? { meta: { ...previous.meta } } : {}),
    };
    update(entry);
    if (entry.meta && Object.keys(entry.meta).length === 0) delete entry.meta;
    if (entry.ops && entry.ops.length === 0) delete entry.ops;
    if (entry.tokens.size === 0 && !entry.ops && entry.instructions === undefined && !entry.meta) {
        next.delete(designMdPath);
    } else {
        next.set(designMdPath, entry);
    }
    return next;
}

function baseEdit(token: DesignToken, previous?: TokenEdit): TokenEdit {
    return { kind: token.kind, section: token.section, name: token.name, ...previous };
}

/**
 * Set a scalar token's value. `token` is the structural token (see {@link structuralFile}); reverting
 * to its value clears the edit.
 */
export function setTokenValue(draft: Draft, token: DesignToken, value: string): Draft {
    if (!token.editable || !isScalarKind(token.kind)) return draft;
    return withFileDraft(draft, token.designMdPath, (entry) => {
        const key = tokenKey(token);
        const edit = baseEdit(token, entry.tokens.get(key));
        if (value === (token.value ?? '')) delete edit.value;
        else edit.value = value;
        if (edit.value === undefined) entry.tokens.delete(key);
        else entry.tokens.set(key, edit);
    });
}

/** Set (string), add (a new field) or remove (`null`) a field of a map token. */
export function setTokenField(
    draft: Draft,
    token: DesignToken,
    field: string,
    value: string | null,
): Draft {
    if (!token.editable || isScalarKind(token.kind)) return draft;
    return withFileDraft(draft, token.designMdPath, (entry) => {
        const key = tokenKey(token);
        const edit = baseEdit(token, entry.tokens.get(key));
        const fields = { ...edit.fields };
        const loaded = token.fields?.[field];
        const unchanged = value === null ? loaded === undefined : value === loaded;
        if (unchanged) delete fields[field];
        else fields[field] = value;
        if (Object.keys(fields).length > 0) edit.fields = fields;
        else delete edit.fields;
        if (edit.fields === undefined) entry.tokens.delete(key);
        else entry.tokens.set(key, edit);
    });
}

export function setInstructions(draft: Draft, file: DesignMdFile, instructions: string): Draft {
    return withFileDraft(draft, file.designMdPath, (entry) => {
        if (instructions === file.instructions) delete entry.instructions;
        else entry.instructions = instructions;
    });
}

export function setMeta(
    draft: Draft,
    file: DesignMdFile,
    field: 'name' | 'description',
    value: string,
): Draft {
    return withFileDraft(draft, file.designMdPath, (entry) => {
        const meta = { ...entry.meta };
        if (value === file[field]) delete meta[field];
        else meta[field] = value;
        entry.meta = meta;
    });
}

const NAME_PART = /^[A-Za-z0-9_-]+$/;

/** Why `to` can't be the token's new name in this file (`''` when it can). Same rules as the server. */
export function nameProblem(structural: DesignMdFile, token: DesignToken, to: string): string {
    const parts = to.split('.');
    const maxParts = isGroupableKind(token.kind) ? 2 : 1;
    if (parts.length > maxParts || !parts.every((part) => NAME_PART.test(part))) {
        return maxParts === 2
            ? `"${to}" is not a valid name — use letters, digits, - and _, with at most one group`
            : `"${to}" is not a valid name — use letters, digits, - and _`;
    }
    const taken = structural.tokens.some((t) => t.section === token.section && t.name === to);
    return taken ? `${token.section}.${to} already exists` : '';
}

function moveEdit(entry: FileDraft, token: DesignToken, to: string, keepSource: boolean) {
    const from = tokenKey(token);
    const edit = entry.tokens.get(from);
    if (!edit) return;
    if (!keepSource) entry.tokens.delete(from);
    entry.tokens.set(tokenKey({ section: token.section, name: to }), { ...edit, name: to });
}

/** Rename or move (another group) a token. Its pending value edit follows it. */
export function renameToken(draft: Draft, token: DesignToken, to: string): Draft {
    if (to === token.name) return draft;
    return withFileDraft(draft, token.designMdPath, (entry) => {
        entry.ops = [
            ...(entry.ops ?? []),
            { op: 'rename', kind: token.kind, section: token.section, name: token.name, to },
        ];
        moveEdit(entry, token, to, false);
    });
}

/** Duplicate a token; the copy starts with the source's pending value edit too. */
export function duplicateToken(draft: Draft, token: DesignToken, to: string): Draft {
    return withFileDraft(draft, token.designMdPath, (entry) => {
        entry.ops = [
            ...(entry.ops ?? []),
            { op: 'duplicate', kind: token.kind, section: token.section, name: token.name, to },
        ];
        moveEdit(entry, token, to, true);
    });
}

export function deleteToken(draft: Draft, token: DesignToken): Draft {
    return withFileDraft(draft, token.designMdPath, (entry) => {
        entry.ops = [
            ...(entry.ops ?? []),
            { op: 'delete', kind: token.kind, section: token.section, name: token.name },
        ];
        entry.tokens.delete(tokenKey(token));
    });
}

/**
 * The file's tokens after the draft's structural ops (renamed, moved, duplicated, deleted), before
 * value edits. Edits compare against these tokens.
 */
export function structuralFile(draft: Draft, file: DesignMdFile): DesignMdFile {
    const ops = draft.get(file.designMdPath)?.ops ?? [];
    if (ops.length === 0) return file;
    const tokens = [...file.tokens];
    for (const op of ops) {
        const index = tokens.findIndex((t) => t.section === op.section && t.name === op.name);
        if (index < 0) continue;
        const source = tokens[index]!;
        if (op.op === 'delete') {
            tokens.splice(index, 1);
            continue;
        }
        const parts = op.to.split('.');
        const moved: DesignToken = {
            ...source,
            name: op.to,
            ...(parts.length === 2 ? { group: parts[0]! } : { group: undefined }),
            // The snippet is the saved YAML; it refreshes after Save.
            yaml: `# not saved yet (${op.op} of ${source.name})\n${source.yaml}`,
        };
        if (!moved.group) delete moved.group;
        if (op.op === 'rename') tokens.splice(index, 1, moved);
        else tokens.splice(index + 1, 0, moved);
    }
    return { ...file, tokens };
}

/** The token with unsaved value edits applied (resolved values are recomputed by the caller). */
export function draftedToken(draft: Draft, token: DesignToken): DesignToken {
    const edit = draft.get(token.designMdPath)?.tokens.get(tokenKey(token));
    if (!edit) return token;
    if (isScalarKind(token.kind)) return { ...token, value: edit.value ?? token.value };
    const fields: Record<string, string> = { ...token.fields };
    for (const [field, value] of Object.entries(edit.fields ?? {})) {
        if (value === null) delete fields[field];
        else fields[field] = value;
    }
    return { ...token, fields };
}

/** The file as it will be after Save: structural ops, then value edits, metadata and instructions. */
export function draftedFile(draft: Draft, file: DesignMdFile): DesignMdFile {
    const entry = draft.get(file.designMdPath);
    if (!entry) return file;
    const structural = structuralFile(draft, file);
    return {
        ...structural,
        name: entry.meta?.name ?? file.name,
        description: entry.meta?.description ?? file.description,
        instructions: entry.instructions ?? file.instructions,
        tokens: structural.tokens.map((token) => draftedToken(draft, token)),
    };
}

/** A token with a pending value edit, or created / renamed by a pending op. */
export function isTokenDirty(draft: Draft, token: DesignToken): boolean {
    const entry = draft.get(token.designMdPath);
    if (!entry) return false;
    const key = tokenKey(token);
    return (
        entry.tokens.has(key) ||
        (entry.ops ?? []).some(
            (op) => op.op !== 'delete' && tokenKey({ section: op.section!, name: op.to }) === key,
        )
    );
}

export function unsavedCount(draft: Draft): number {
    let count = 0;
    for (const entry of draft.values()) {
        count +=
            entry.tokens.size +
            (entry.ops?.length ?? 0) +
            (entry.instructions !== undefined ? 1 : 0) +
            Object.keys(entry.meta ?? {}).length;
    }
    return count;
}

/** The `saveDesignSystemTokens` payload: changed entries only. */
export function draftToEdits(draft: Draft): DesignMdEdit[] {
    return [...draft.entries()].map(([designMdPath, entry]) => ({
        designMdPath,
        tokens: [...entry.tokens.values()],
        ...(entry.ops?.length ? { ops: entry.ops } : {}),
        ...(entry.instructions !== undefined ? { instructions: entry.instructions } : {}),
        ...(entry.meta ? { meta: entry.meta } : {}),
    }));
}

/**
 * The part of `current` that differs from `sent` — edits made after a save snapshot was taken, so a
 * reload after the save keeps them instead of clearing the whole draft. Ops are append-only, so the
 * ones after the sent ones are kept (they act on the saved names).
 */
export function draftChangedSince(sent: Draft, current: Draft): Draft {
    const kept: Draft = new Map();
    for (const [designMdPath, entry] of current) {
        const before = sent.get(designMdPath);
        const tokens = new Map(
            [...entry.tokens].filter(
                ([key, edit]) => JSON.stringify(before?.tokens.get(key)) !== JSON.stringify(edit),
            ),
        );
        const ops = (entry.ops ?? []).slice(before?.ops?.length ?? 0);
        const instructions =
            entry.instructions !== undefined && entry.instructions !== before?.instructions
                ? entry.instructions
                : undefined;
        const meta = Object.fromEntries(
            Object.entries(entry.meta ?? {}).filter(
                ([field, value]) => before?.meta?.[field as 'name' | 'description'] !== value,
            ),
        );
        const hasMeta = Object.keys(meta).length > 0;
        if (tokens.size > 0 || ops.length > 0 || instructions !== undefined || hasMeta) {
            kept.set(designMdPath, {
                tokens,
                ...(ops.length > 0 ? { ops } : {}),
                ...(instructions !== undefined ? { instructions } : {}),
                ...(hasMeta ? { meta } : {}),
            });
        }
    }
    return kept;
}

// ── References, CSS, contrast ───────────────────────────────────────────

/**
 * Resolve `{section.path}` references against a file's (drafted) tokens, following chains. Same rules
 * as the server resolver: a scalar token or a single field of a map token; unresolvable stays as written.
 */
export function makeTokenResolver(tokens: DesignToken[]): (value: string) => string {
    const scalars = new Map<string, string>();
    const maps = new Map<string, Record<string, string>>();
    for (const token of tokens) {
        const path = `${token.section}.${token.name}`;
        if (token.value !== undefined) scalars.set(path, token.value);
        if (token.fields) maps.set(path, token.fields);
    }
    const lookup = (refPath: string): string | undefined => {
        if (scalars.has(refPath)) return scalars.get(refPath);
        const cut = refPath.lastIndexOf('.');
        if (cut < 0) return undefined;
        return maps.get(refPath.slice(0, cut))?.[refPath.slice(cut + 1)];
    };
    const resolve = (value: string, depth: number): string =>
        depth > 10
            ? value
            : value.replace(/\{([^}]+)\}/g, (whole, refPath: string) => {
                  const target = lookup(refPath);
                  return target === undefined ? whole : resolve(target, depth + 1);
              });
    return (value) => resolve(value, 0);
}

/** A value safe to put in one CSS declaration of a style binding (no `;`, braces, markup or url()). */
export function cssSafe(value: string | undefined): string {
    if (!value) return '';
    const trimmed = value.trim();
    if (/[;{}<>\\]|url\s*\(|expression\s*\(|image-set\s*\(/i.test(trimmed)) return '';
    return trimmed;
}

function parseColor(value: string): [number, number, number] | null {
    const hex = value.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hex) {
        const digits = hex[1]!.length === 3 ? [...hex[1]!].map((d) => d + d).join('') : hex[1]!;
        return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16)) as [
            number,
            number,
            number,
        ];
    }
    const rgb = value.trim().match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
    return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

function luminance([r, g, b]: [number, number, number]): number {
    const channel = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio of two colors, or null when either can't be parsed. */
export function contrastRatio(a: string, b: string): number | null {
    const ca = parseColor(a);
    const cb = parseColor(b);
    if (!ca || !cb) return null;
    const [hi, lo] = [luminance(ca), luminance(cb)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
}

/** `#rrggbb` for a color input, or '' when the value isn't a plain hex color. */
export function hexForPicker(value: string): string {
    const rgb = parseColor(value);
    if (!rgb || !/^#/.test(value.trim())) return '';
    return `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

// ── Rails ───────────────────────────────────────────────────────────────

export type FileRow = { rowKey: string; path: string; meta: string; rowClass: string };

export function buildFileRows(
    files: DesignMdFile[],
    draft: Draft,
    selectedPath: string,
): FileRow[] {
    return files.map((file) => ({
        rowKey: file.designMdPath,
        path: file.designMdPath,
        meta: file.error
            ? 'invalid YAML'
            : `${file.label} · ${file.tokens.length} token${file.tokens.length === 1 ? '' : 's'}${draft.has(file.designMdPath) ? ' · unsaved' : ''}`,
        rowClass: `file-row${file.designMdPath === selectedPath ? ' selected' : ''}`,
    }));
}

export type TypeRow = {
    rowKey: string;
    label: string;
    icon: string;
    count: string;
    rowClass: string;
};

export function buildTypeRows(file: DesignMdFile | undefined, activeType: string): TypeRow[] {
    const rows: TypeRow[] = [
        {
            rowKey: 'overview',
            label: 'Overview',
            icon: '¶',
            count: '',
            rowClass: `type-row${activeType === 'overview' ? ' selected' : ''}`,
        },
    ];
    for (const [kind, label, icon] of KIND_LABELS) {
        const count = file?.tokens.filter((token) => token.kind === kind).length ?? 0;
        if (count === 0) continue;
        rows.push({
            rowKey: kind,
            label,
            icon,
            count: String(count),
            rowClass: `type-row${activeType === kind ? ' selected' : ''}`,
        });
    }
    return rows;
}

/** The settings page doesn't load the site's fonts: fall back to sans-serif rather than the UA serif. */
function previewFont(fontFamily: string | undefined): string {
    const safe = cssSafe(fontFamily);
    if (!safe) return '';
    return /\b(sans-serif|serif|monospace|system-ui|cursive)\b/.test(safe)
        ? safe
        : `${safe}, system-ui, sans-serif`;
}

// ── Board ───────────────────────────────────────────────────────────────

export type BoardCard = {
    rowKey: string;
    name: string;
    meta: string;
    dirty: boolean;
    cardClass: string;
    // Per-kind preview style values (each is one CSS value, sanitized).
    swatch: string;
    fontFamily: string;
    fontSize: string;
    fontWeight: string;
    lineHeight: string;
    letterSpacing: string;
    barWidth: string;
    radius: string;
    compBackground: string;
    compColor: string;
    compRadius: string;
    compPadding: string;
    compLabel: string;
};

export type BoardGroup = { rowKey: string; name: string; showName: boolean; cards: BoardCard[] };

export type BoardSection = {
    rowKey: string;
    label: string;
    count: string;
    isColor: boolean;
    isTypography: boolean;
    isSpacing: boolean;
    isRounded: boolean;
    isMotion: boolean;
    isComponent: boolean;
    isBreakpoint: boolean;
    isJayExtension: boolean;
    groups: BoardGroup[];
};

function matches(token: DesignToken, query: string): boolean {
    if (!query) return true;
    const haystack = [token.name, token.value ?? '', ...Object.values(token.fields ?? {})]
        .join(' ')
        .toLowerCase();
    return haystack.includes(query.toLowerCase());
}

function fieldsOf(token: DesignToken, resolve: (value: string) => string): Record<string, string> {
    return Object.fromEntries(
        Object.entries(token.fields ?? {}).map(([field, value]) => [field, resolve(value)]),
    );
}

/** A component's `typography` field may reference a whole typography token (spec: composite). */
function componentTypography(
    token: DesignToken,
    tokens: DesignToken[],
    resolve: (value: string) => string,
): Record<string, string> {
    const ref = token.fields?.typography?.match(/^\{typography\.([^}]+)\}$/)?.[1];
    const target = ref ? tokens.find((t) => t.kind === 'typography' && t.name === ref) : undefined;
    return target ? fieldsOf(target, resolve) : {};
}

const EMPTY_STYLE = {
    swatch: '',
    fontFamily: '',
    fontSize: '',
    fontWeight: '',
    lineHeight: '',
    letterSpacing: '',
    barWidth: '',
    radius: '',
    compBackground: '',
    compColor: '',
    compRadius: '',
    compPadding: '',
    compLabel: '',
};

/** Preview style values and the meta line of one token (shared by board cards and the inspector). */
export function tokenPreview(
    token: DesignToken,
    tokens: DesignToken[],
    resolve: (value: string) => string,
): typeof EMPTY_STYLE & { meta: string } {
    const value = token.value !== undefined ? resolve(token.value) : '';
    const fields = fieldsOf(token, resolve);
    const refNote = token.value?.includes('{') ? ` ← ${token.value}` : '';
    switch (token.kind) {
        case 'color':
            return { ...EMPTY_STYLE, swatch: cssSafe(value), meta: `${value}${refNote}` };
        case 'spacing':
            return { ...EMPTY_STYLE, barWidth: cssSafe(value), meta: `${value}${refNote}` };
        case 'rounded':
            return { ...EMPTY_STYLE, radius: cssSafe(value), meta: `${value}${refNote}` };
        case 'breakpoint': {
            const px = parseFloat(value);
            const width = Number.isFinite(px)
                ? `${Math.min(100, Math.max(2, (px / 1440) * 100))}%`
                : '';
            return { ...EMPTY_STYLE, barWidth: width, meta: `${value}${refNote}` };
        }
        case 'typography':
            return {
                ...EMPTY_STYLE,
                fontFamily: previewFont(fields.fontFamily),
                fontSize: cssSafe(fields.fontSize),
                fontWeight: cssSafe(fields.fontWeight),
                lineHeight: cssSafe(fields.lineHeight),
                letterSpacing: cssSafe(fields.letterSpacing),
                meta: [
                    fields.fontFamily,
                    [fields.fontSize, fields.lineHeight].filter(Boolean).join(' / '),
                    fields.fontWeight,
                ]
                    .filter(Boolean)
                    .join(' · '),
            };
        case 'animation':
            return {
                ...EMPTY_STYLE,
                meta:
                    [
                        fields.duration,
                        fields.easing ?? fields.timingFunction,
                        fields.delay && `delay ${fields.delay}`,
                    ]
                        .filter(Boolean)
                        .join(' · ') || 'no timing',
            };
        case 'component': {
            const typography = componentTypography(token, tokens, resolve);
            return {
                ...EMPTY_STYLE,
                compBackground: cssSafe(fields.backgroundColor),
                compColor: cssSafe(fields.textColor),
                compRadius: cssSafe(fields.rounded),
                compPadding: cssSafe(fields.padding) || '8px 16px',
                fontFamily: previewFont(typography.fontFamily),
                fontSize: cssSafe(typography.fontSize),
                fontWeight: cssSafe(typography.fontWeight),
                compLabel: token.name,
                meta:
                    [token.fields?.padding, token.fields?.rounded].filter(Boolean).join(' · ') ||
                    'inherits base',
            };
        }
    }
}

export function buildBoard(
    file: DesignMdFile,
    draft: Draft,
    query: string,
    selectedKey: string | null,
): BoardSection[] {
    const drafted = draftedFile(draft, file);
    const resolve = makeTokenResolver(drafted.tokens);
    const sections: BoardSection[] = [];
    for (const [kind, label] of KIND_LABELS) {
        const all = drafted.tokens.filter((token) => token.kind === kind);
        if (all.length === 0) continue;
        const shown = all.filter((token) => matches(token, query));
        const groups: BoardGroup[] = [];
        for (const token of shown) {
            const groupName = token.group ?? '';
            let group = groups.find((entry) => entry.name === groupName);
            if (!group) {
                group = {
                    rowKey: `${kind}|${groupName}`,
                    name: groupName,
                    showName: false,
                    cards: [],
                };
                groups.push(group);
            }
            const key = tokenKey(token);
            const preview = tokenPreview(token, drafted.tokens, resolve);
            const dirty = isTokenDirty(draft, token);
            group.cards.push({
                rowKey: key,
                name: token.group ? token.name.slice(token.group.length + 1) : token.name,
                ...preview,
                dirty,
                cardClass: `card card-${kind}${key === selectedKey ? ' selected' : ''}`,
            });
        }
        // Group headings only when the section has groups (ungrouped tokens get "Ungrouped").
        const grouped = groups.some((group) => group.name);
        for (const group of groups) {
            group.showName = grouped;
            if (grouped && !group.name) group.name = 'Ungrouped';
        }
        sections.push({
            rowKey: kind,
            label,
            count: query ? `${shown.length} of ${all.length}` : String(all.length),
            isColor: kind === 'color',
            isTypography: kind === 'typography',
            isSpacing: kind === 'spacing',
            isRounded: kind === 'rounded',
            isMotion: kind === 'animation',
            isComponent: kind === 'component',
            isBreakpoint: kind === 'breakpoint',
            isJayExtension: kind === 'breakpoint',
            groups,
        });
    }
    return sections;
}

// ── Inspector ───────────────────────────────────────────────────────────

export type FieldRow = { rowKey: string; field: string; value: string; resolved: string };
export type LinkOption = { rowKey: string; label: string };

export type Inspector = {
    breadcrumb: string;
    heading: string;
    keyName: string;
    groupName: string;
    showGroup: boolean;
    isScalar: boolean;
    value: string;
    resolvedNote: string;
    pickerColor: string;
    showPicker: boolean;
    linkOptions: LinkOption[];
    fieldRows: FieldRow[];
    addFieldOptions: LinkOption[];
    yaml: string;
    editable: boolean;
    readOnlyReason: string;
    preview: ReturnType<typeof tokenPreview>;
    isColor: boolean;
    isTypography: boolean;
    isSpacing: boolean;
    isRounded: boolean;
    isMotion: boolean;
    isComponent: boolean;
    isBreakpoint: boolean;
    contrastOnLight: string;
    contrastOnDark: string;
    contrastOnLightClass: string;
    contrastOnDarkClass: string;
};

const LIGHT = '#ffffff';
const DARK = '#1b1a19';

function contrastLabel(ratio: number | null): { text: string; className: string } {
    if (ratio === null) return { text: 'n/a', className: 'contrast' };
    const grade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA large' : 'fail';
    return {
        text: `${ratio.toFixed(1)}:1 ${grade}`,
        className: `contrast ${grade === 'fail' ? 'fail' : 'pass'}`,
    };
}

/** Link targets for a scalar value: tokens of the same kind first, then the other scalar tokens. */
function linkOptions(token: DesignToken, tokens: DesignToken[]): LinkOption[] {
    const own = `${token.section}.${token.name}`;
    const candidates = tokens.filter(
        (t) => t.value !== undefined && `${t.section}.${t.name}` !== own,
    );
    const sorted = [
        ...candidates.filter((t) => t.kind === token.kind),
        ...candidates.filter((t) => t.kind !== token.kind),
    ];
    return [
        { rowKey: '', label: 'Link token…' },
        ...sorted.map((t) => ({
            rowKey: `{${t.section}.${t.name}}`,
            label: `${t.section}.${t.name}`,
        })),
    ];
}

export function buildInspector(file: DesignMdFile, draft: Draft, token: DesignToken): Inspector {
    const drafted = draftedFile(draft, file);
    const current = drafted.tokens.find((t) => tokenKey(t) === tokenKey(token)) ?? token;
    const resolve = makeTokenResolver(drafted.tokens);
    const preview = tokenPreview(current, drafted.tokens, resolve);
    const value = current.value ?? '';
    const resolvedValue = resolve(value);
    const keyName = current.group ? current.name.slice(current.group.length + 1) : current.name;
    const onLight = contrastLabel(
        token.kind === 'color' ? contrastRatio(resolvedValue, LIGHT) : null,
    );
    const onDark = contrastLabel(
        token.kind === 'color' ? contrastRatio(resolvedValue, DARK) : null,
    );
    const fields = current.fields ?? {};
    const suggested = SUGGESTED_FIELDS[current.kind] ?? [];
    return {
        breadcrumb: `${file.designMdPath} › ${kindLabel(current.kind)}${current.group ? ` › ${current.group}` : ''}`,
        heading: current.name,
        keyName,
        groupName: current.group ?? '',
        showGroup: isGroupableKind(current.kind),
        isScalar: isScalarKind(current.kind),
        value,
        resolvedNote: resolvedValue !== value ? `→ ${resolvedValue}` : '',
        pickerColor: current.kind === 'color' ? hexForPicker(resolvedValue) : '',
        showPicker: current.kind === 'color' && current.editable,
        linkOptions: isScalarKind(current.kind) ? linkOptions(current, drafted.tokens) : [],
        fieldRows: Object.entries(fields).map(([field, fieldValue]) => {
            // A whole-token reference (e.g. `{typography.body}` in a component) has no single value.
            const resolvedField = resolve(fieldValue);
            return {
                rowKey: field,
                field,
                value: fieldValue,
                resolved: resolvedField !== fieldValue ? `→ ${resolvedField}` : '',
            };
        }),
        addFieldOptions: [
            { rowKey: '', label: 'Add field…' },
            ...suggested
                .filter((field) => !(field in fields))
                .map((field) => ({ rowKey: field, label: field })),
        ],
        yaml: token.yaml,
        editable: current.editable,
        readOnlyReason: current.readOnlyReason ?? '',
        preview,
        isColor: current.kind === 'color',
        isTypography: current.kind === 'typography',
        isSpacing: current.kind === 'spacing',
        isRounded: current.kind === 'rounded',
        isMotion: current.kind === 'animation',
        isComponent: current.kind === 'component',
        isBreakpoint: current.kind === 'breakpoint',
        contrastOnLight: onLight.text,
        contrastOnDark: onDark.text,
        contrastOnLightClass: onLight.className,
        contrastOnDarkClass: onDark.className,
    };
}

/** A free name for a duplicate: `name-copy`, `name-copy-2`, … in the same group. */
/** `file` is the structural file (pending renames / duplicates count as taken). */
export function duplicateName(file: DesignMdFile, token: DesignToken): string {
    const taken = new Set(
        file.tokens.filter((t) => t.section === token.section).map((t) => t.name),
    );
    let candidate = `${token.name}-copy`;
    for (let i = 2; taken.has(candidate); i++) candidate = `${token.name}-copy-${i}`;
    return candidate;
}

/** The dot path for a rename from the inspector's Name and Group fields. */
export function renameTarget(token: DesignToken, keyName: string, groupName: string): string {
    const key = keyName.trim();
    const group = isGroupableKind(token.kind) ? groupName.trim() : '';
    return group ? `${group}.${key}` : key;
}
