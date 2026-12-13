/**
 * DL#269: settings-page model — tree rows (file → token type → token), the unsaved draft,
 * and previews. Pure and browser-safe (types only from design-md-edit.ts, which uses `fs`).
 */

import {
    buildColorItem,
    buildRoundedItem,
    buildSpacingItem,
    buildTypographyItem,
} from '../../add-menu-item-builders.js';
import type {
    DesignMdEdit,
    DesignMdFile,
    DesignToken,
    DesignTokenKind,
    EditableKind,
    TokenEdit,
    TypographyField,
} from '../../design-md-edit.js';

export const TYPOGRAPHY_FIELDS: readonly TypographyField[] = [
    'fontFamily',
    'fontSize',
    'fontWeight',
];

/** Tree order and labels of token types. */
export const KIND_LABELS: ReadonlyArray<[DesignTokenKind, string]> = [
    ['color', 'Colors'],
    ['typography', 'Typography'],
    ['spacing', 'Spacing'],
    ['rounded', 'Rounded'],
    ['breakpoint', 'Breakpoints'],
    ['animation', 'Animations'],
    ['component', 'Components'],
];

export type Selection =
    | { type: 'file'; designMdPath: string }
    | { type: 'token'; designMdPath: string; kind: DesignTokenKind; name: string };

/** Unsaved changes, per file. Only values that differ from the loaded file are kept. */
export type Draft = Map<string, { tokens: Map<string, TokenEdit>; instructions?: string }>;

export type TreeRow = {
    rowKey: string;
    label: string;
    meta: string;
    chevron: string;
    dirtyMark: string;
    rowClass: string;
};

export function tokenKey(kind: DesignTokenKind, name: string): string {
    return `${kind}:${name}`;
}

export function fileRowKey(designMdPath: string): string {
    return `file|${designMdPath}`;
}

export function kindRowKey(designMdPath: string, kind: DesignTokenKind): string {
    return `kind|${designMdPath}|${kind}`;
}

export function tokenRowKey(designMdPath: string, kind: DesignTokenKind, name: string): string {
    return `token|${designMdPath}|${kind}|${name}`;
}

export type ParsedRowKey =
    | { type: 'file'; designMdPath: string }
    | { type: 'kind'; designMdPath: string; kind: DesignTokenKind }
    | { type: 'token'; designMdPath: string; kind: DesignTokenKind; name: string };

export function parseRowKey(rowKey: string): ParsedRowKey | null {
    const [type, designMdPath, kind, ...rest] = rowKey.split('|');
    if (!designMdPath) return null;
    if (type === 'file') return { type, designMdPath };
    if (type === 'kind' && kind) return { type, designMdPath, kind: kind as DesignTokenKind };
    if (type === 'token' && kind && rest.length > 0) {
        return { type, designMdPath, kind: kind as DesignTokenKind, name: rest.join('|') };
    }
    return null;
}

export function isSelected(selection: Selection | null, row: ParsedRowKey): boolean {
    if (!selection || selection.designMdPath !== row.designMdPath) return false;
    if (row.type === 'file') return selection.type === 'file';
    if (row.type === 'token') {
        return (
            selection.type === 'token' && selection.kind === row.kind && selection.name === row.name
        );
    }
    return false;
}

function rowClass(level: 'file' | 'kind' | 'token', selected: boolean): string {
    return `tree-row tree-row--${level}${selected ? ' tree-row--selected' : ''}`;
}

export function buildTreeRows(
    files: DesignMdFile[],
    draft: Draft,
    expanded: ReadonlySet<string>,
    selection: Selection | null,
): TreeRow[] {
    const rows: TreeRow[] = [];
    for (const file of files) {
        const fileKey = fileRowKey(file.designMdPath);
        const fileDraft = draft.get(file.designMdPath);
        const fileOpen = expanded.has(fileKey);
        rows.push({
            rowKey: fileKey,
            label: file.designMdPath,
            meta: file.error ? 'invalid YAML' : file.label,
            chevron: fileOpen ? '▾' : '▸',
            dirtyMark: fileDraft ? '●' : '',
            rowClass: rowClass(
                'file',
                isSelected(selection, { type: 'file', designMdPath: file.designMdPath }),
            ),
        });
        if (!fileOpen) continue;

        for (const [kind, label] of KIND_LABELS) {
            const tokens = file.tokens.filter((token) => token.kind === kind);
            if (tokens.length === 0) continue;
            const kindKey = kindRowKey(file.designMdPath, kind);
            const kindOpen = expanded.has(kindKey);
            const kindDirty = tokens.some((token) =>
                fileDraft?.tokens.has(tokenKey(kind, token.name)),
            );
            rows.push({
                rowKey: kindKey,
                label,
                meta: String(tokens.length),
                chevron: kindOpen ? '▾' : '▸',
                dirtyMark: kindDirty ? '●' : '',
                rowClass: rowClass('kind', false),
            });
            if (!kindOpen) continue;

            for (const token of tokens) {
                const key = tokenRowKey(file.designMdPath, kind, token.name);
                rows.push({
                    rowKey: key,
                    label: token.name,
                    meta: token.editable ? '' : 'read-only',
                    chevron: '',
                    dirtyMark: fileDraft?.tokens.has(tokenKey(kind, token.name)) ? '●' : '',
                    rowClass: rowClass('token', isSelected(selection, parseRowKey(key)!)),
                });
            }
        }
    }
    return rows;
}

export function findFile(files: DesignMdFile[], designMdPath: string): DesignMdFile | undefined {
    return files.find((file) => file.designMdPath === designMdPath);
}

export function findToken(
    files: DesignMdFile[],
    designMdPath: string,
    kind: DesignTokenKind,
    name: string,
): DesignToken | undefined {
    return findFile(files, designMdPath)?.tokens.find(
        (token) => token.kind === kind && token.name === name,
    );
}

/** The token as currently drafted (loaded values overlaid with unsaved edits). */
export function draftedToken(draft: Draft, token: DesignToken): DesignToken {
    const edit = draft.get(token.designMdPath)?.tokens.get(tokenKey(token.kind, token.name));
    if (!edit) return token;
    return {
        ...token,
        value: edit.value ?? token.value,
        typography: token.typography
            ? { ...token.typography, ...edit.typography }
            : token.typography,
    };
}

export function draftedInstructions(draft: Draft, file: DesignMdFile): string {
    return draft.get(file.designMdPath)?.instructions ?? file.instructions;
}

function withFileDraft(
    draft: Draft,
    designMdPath: string,
    update: (entry: { tokens: Map<string, TokenEdit>; instructions?: string }) => void,
): Draft {
    const next: Draft = new Map(draft);
    const previous = draft.get(designMdPath);
    const entry = {
        tokens: new Map(previous?.tokens),
        ...(previous?.instructions !== undefined ? { instructions: previous.instructions } : {}),
    };
    update(entry);
    if (entry.tokens.size === 0 && entry.instructions === undefined) next.delete(designMdPath);
    else next.set(designMdPath, entry);
    return next;
}

/** Set one field of a token (`value`, or a typography field). Reverting to the loaded value clears it. */
export function setTokenField(
    draft: Draft,
    token: DesignToken,
    field: 'value' | TypographyField,
    value: string,
): Draft {
    if (!token.editable) return draft;
    const kind = token.kind as EditableKind;
    return withFileDraft(draft, token.designMdPath, (entry) => {
        const key = tokenKey(kind, token.name);
        const edit: TokenEdit = { kind, name: token.name, ...entry.tokens.get(key) };
        if (field === 'value') {
            if (value === (token.value ?? '')) delete edit.value;
            else edit.value = value;
        } else {
            const typography = { ...edit.typography };
            if (value === (token.typography?.[field] ?? '')) delete typography[field];
            else typography[field] = value;
            if (Object.keys(typography).length > 0) edit.typography = typography;
            else delete edit.typography;
        }
        if (edit.value === undefined && edit.typography === undefined) entry.tokens.delete(key);
        else entry.tokens.set(key, edit);
    });
}

export function setInstructions(draft: Draft, file: DesignMdFile, instructions: string): Draft {
    return withFileDraft(draft, file.designMdPath, (entry) => {
        if (instructions === file.instructions) delete entry.instructions;
        else entry.instructions = instructions;
    });
}

export function unsavedCount(draft: Draft): number {
    let count = 0;
    for (const entry of draft.values()) {
        count += entry.tokens.size + (entry.instructions !== undefined ? 1 : 0);
    }
    return count;
}

/**
 * The part of `current` that differs from `sent` — edits made after a save snapshot was taken, so a
 * reload after the save keeps them instead of clearing the whole draft.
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
        const instructions =
            entry.instructions !== undefined && entry.instructions !== before?.instructions
                ? entry.instructions
                : undefined;
        if (tokens.size > 0 || instructions !== undefined) {
            kept.set(designMdPath, {
                tokens,
                ...(instructions !== undefined ? { instructions } : {}),
            });
        }
    }
    return kept;
}

/** The `saveDesignSystemTokens` payload: changed entries only. */
export function draftToEdits(draft: Draft): DesignMdEdit[] {
    return [...draft.entries()].map(([designMdPath, entry]) => ({
        designMdPath,
        tokens: [...entry.tokens.values()],
        ...(entry.instructions !== undefined ? { instructions: entry.instructions } : {}),
    }));
}

const NO_PREVIEW =
    '<div style="padding:12px;color:#64748b;font-family:sans-serif;font-size:13px;">No preview for this token.</div>';

/** Preview HTML from the drafted value — same builders as the add-menu catalog. */
export function tokenPreviewHtml(token: DesignToken, category: string): string {
    const value = token.value ?? '';
    const item =
        token.kind === 'color'
            ? buildColorItem(token.name, value, category)
            : token.kind === 'spacing'
              ? buildSpacingItem(token.name, value, category)
              : token.kind === 'rounded'
                ? buildRoundedItem(token.name, value, category)
                : token.kind === 'typography'
                  ? buildTypographyItem(token.name, token.typography ?? {}, category)
                  : null;
    if (item?.presentation?.type === 'html-fragment') return item.presentation.html;
    return token.previewHtml ?? NO_PREVIEW;
}
