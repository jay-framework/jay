/**
 * DL#269: read and edit design tokens and instructions in DESIGN.md files.
 *
 * The settings page edits DESIGN.md (the source), never the generated add-menu catalog.
 * Token edits splice only the edited scalar's source range (located with the `yaml` Document
 * API), so comments, key order, quoting and the markdown body stay byte-identical.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AddMenuItem } from '@jay-framework/plugin-validator';
import { isMap, isScalar, parseDocument, stringify, type Document, type Scalar } from 'yaml';

import {
    buildAnimationItems,
    buildBreakpointItems,
    buildComponentItems,
} from './add-menu-item-builders.js';
import { findAllDesignMdFiles } from './design-md-files.js';
import { categoryName } from './generate-add-menu.js';
import { parseDesignMd } from './parse-design-md.js';

export type EditableKind = 'color' | 'spacing' | 'rounded' | 'typography';
export type DesignTokenKind = EditableKind | 'breakpoint' | 'animation' | 'component';
export type TypographyField = 'fontFamily' | 'fontSize' | 'fontWeight';
const TYPOGRAPHY_FIELDS: readonly TypographyField[] = ['fontFamily', 'fontSize', 'fontWeight'];

export interface TypographyValues {
    fontFamily?: string;
    fontSize?: string;
    fontWeight?: string;
    /** Read-only; used for the preview only. */
    lineHeight?: string;
    /** Read-only; used for the preview only. */
    letterSpacing?: string;
}

export interface DesignToken {
    /** Relative to the project root. */
    designMdPath: string;
    kind: DesignTokenKind;
    name: string;
    /** Raw source text for color/spacing/rounded/breakpoint; a one-line summary for animation/component. */
    value?: string;
    typography?: TypographyValues;
    editable: boolean;
    /** Preview for read-only kinds (editable kinds are previewed from the draft on the client). */
    previewHtml?: string;
}

export interface DesignMdFile {
    designMdPath: string;
    label: string;
    /** Markdown body after the closing `---` (the whole file when there is no frontmatter). */
    instructions: string;
    tokens: DesignToken[];
}

export interface TokenEdit {
    kind: EditableKind;
    name: string;
    value?: string;
    typography?: Partial<Record<TypographyField, string>>;
}

export interface DesignMdEdit {
    designMdPath: string;
    tokens: TokenEdit[];
    /** Replaces the body when present. */
    instructions?: string;
}

const KIND_SECTIONS: Record<DesignTokenKind, string> = {
    color: 'colors',
    typography: 'typography',
    spacing: 'spacing',
    rounded: 'rounded',
    breakpoint: 'breakpoints',
    animation: 'animations',
    component: 'components',
};

const EDITABLE_KINDS = new Set<DesignTokenKind>(['color', 'spacing', 'rounded', 'typography']);

// ── Split frontmatter / body ────────────────────────────────────────────

interface SplitDesignMd {
    /** `---\n` (opening fence, including its newline) — empty when there is no frontmatter. */
    open: string;
    frontmatter: string | null;
    /** `\n---` plus the newline that follows it, when present. */
    close: string;
    body: string;
}

/** Same rule as `extractFrontmatter` in parse-design-md.ts: `^---\s*\n…\n---`. */
function splitDesignMd(content: string): SplitDesignMd {
    const match = content.match(/^(---\s*\n)([\s\S]*?)(\n---(?:\r?\n)?)/);
    if (!match) return { open: '', frontmatter: null, close: '', body: content };
    return {
        open: match[1]!,
        frontmatter: match[2]!,
        close: match[3]!,
        body: content.slice(match[0].length),
    };
}

function joinDesignMd(split: SplitDesignMd): string {
    if (split.frontmatter === null) return split.body;
    // A rewritten body needs a newline after the closing fence.
    const close = split.body && !split.close.endsWith('\n') ? `${split.close}\n` : split.close;
    return `${split.open}${split.frontmatter}${close}${split.body}`;
}

// ── Read ────────────────────────────────────────────────────────────────

function scalarText(frontmatter: string, node: unknown): string | undefined {
    if (!isScalar(node)) return undefined;
    // Numbers keep their source spelling (`1.50`, `0`); strings are shown unquoted.
    if (typeof node.value === 'number' && node.range) {
        return frontmatter.slice(node.range[0], node.range[1]);
    }
    return node.value == null ? '' : String(node.value);
}

function mapEntries(doc: Document, section: string): Array<[string, unknown]> {
    const node = doc.get(section, true);
    if (!isMap(node)) return [];
    return node.items.map((pair) => [
        String(isScalar(pair.key) ? pair.key.value : pair.key),
        pair.value,
    ]);
}

function oneLine(record: Record<string, unknown>): string {
    return Object.entries(record)
        .map(([key, value]) => `${key}: ${String(value)}`)
        .join('; ');
}

function readOnlyPreviews(content: string, label: string): Map<string, string> {
    const tokens = parseDesignMd(content);
    const previews = new Map<string, string>();
    if (!tokens) return previews;
    const items: AddMenuItem[] = [
        ...buildBreakpointItems(tokens, label),
        ...buildAnimationItems(tokens, label),
        ...buildComponentItems(tokens, label),
    ];
    for (const item of items) {
        if (item.presentation?.type === 'html-fragment') {
            previews.set(item.id, item.presentation.html);
        }
    }
    return previews;
}

function readTokens(designMdPath: string, frontmatter: string, previews: Map<string, string>) {
    const doc = parseDocument(frontmatter);
    const tokens: DesignToken[] = [];
    const kinds = Object.keys(KIND_SECTIONS) as DesignTokenKind[];
    for (const kind of kinds) {
        for (const [name, node] of mapEntries(doc, KIND_SECTIONS[kind])) {
            const token: DesignToken = {
                designMdPath,
                kind,
                name,
                editable: EDITABLE_KINDS.has(kind),
            };
            if (kind === 'typography' || kind === 'animation' || kind === 'component') {
                const fields: Record<string, string> = {};
                if (isMap(node)) {
                    for (const pair of node.items) {
                        const key = String(isScalar(pair.key) ? pair.key.value : pair.key);
                        const text = scalarText(frontmatter, pair.value);
                        if (text !== undefined) fields[key] = text;
                    }
                }
                if (kind === 'typography') token.typography = fields as TypographyValues;
                else token.value = oneLine(fields);
            } else {
                token.value = scalarText(frontmatter, node) ?? '';
            }
            const preview = previews.get(`design-system:${kind}-${name}`);
            if (!token.editable && preview) token.previewHtml = preview;
            tokens.push(token);
        }
    }
    return tokens;
}

export function readDesignMdFile(projectRoot: string, absolutePath: string): DesignMdFile {
    const content = fs.readFileSync(absolutePath, 'utf-8');
    const designMdPath = path.relative(projectRoot, absolutePath);
    const split = splitDesignMd(content);
    const parsed = parseDesignMd(content);
    const label = categoryName(absolutePath, projectRoot, parsed ?? {});
    const tokens =
        split.frontmatter === null
            ? []
            : readTokens(designMdPath, split.frontmatter, readOnlyPreviews(content, label));
    return { designMdPath, label, instructions: split.body, tokens };
}

export function readDesignMdFiles(projectRoot: string): DesignMdFile[] {
    return findAllDesignMdFiles(projectRoot).map((file) => readDesignMdFile(projectRoot, file));
}

// ── Write ───────────────────────────────────────────────────────────────

interface Splice {
    start: number;
    end: number;
    text: string;
}

/** Source text for a new scalar value, keeping the original node's style where possible (DL#269 Q3). */
function scalarSource(original: Scalar, value: string): string {
    if (
        typeof original.value === 'number' &&
        value.trim() !== '' &&
        Number.isFinite(Number(value))
    ) {
        return value.trim();
    }
    if (original.type === 'QUOTE_SINGLE') return `'${value.replace(/'/g, "''")}'`;
    if (original.type === 'QUOTE_DOUBLE') return JSON.stringify(value);
    // Plain: yaml quotes it only when needed (`#fff` → "#fff", `400` → "400").
    return stringify(value).trimEnd();
}

function tokenPaths(edit: TokenEdit): Array<{ path: string[]; value: string }> {
    const section = KIND_SECTIONS[edit.kind];
    if (edit.kind === 'typography') {
        return TYPOGRAPHY_FIELDS.filter((field) => edit.typography?.[field] !== undefined).map(
            (field) => ({ path: [section, edit.name, field], value: edit.typography![field]! }),
        );
    }
    return edit.value === undefined ? [] : [{ path: [section, edit.name], value: edit.value }];
}

/** Apply token edits to frontmatter text. Throws on an unknown token. */
export function applyTokenEdits(
    frontmatter: string,
    edits: TokenEdit[],
    designMdPath = 'DESIGN.md',
): string {
    const doc = parseDocument(frontmatter);
    const splices: Splice[] = [];
    const additions: Array<{ path: string[]; value: string }> = [];

    for (const edit of edits) {
        if (!EDITABLE_KINDS.has(edit.kind)) {
            throw new Error(`${edit.kind} tokens are read-only (${designMdPath})`);
        }
        const tokenPath = [KIND_SECTIONS[edit.kind], edit.name];
        if (!doc.hasIn(tokenPath)) {
            throw new Error(`Unknown ${edit.kind} token "${edit.name}" in ${designMdPath}`);
        }
        for (const { path: keyPath, value } of tokenPaths(edit)) {
            const node = doc.getIn(keyPath, true);
            if (isScalar(node) && node.range) {
                const text = scalarSource(node, value);
                splices.push({ start: node.range[0], end: node.range[1], text });
            } else if (node === undefined) {
                // A typography field the token doesn't declare yet.
                additions.push({ path: keyPath, value });
            } else {
                throw new Error(`${keyPath.join('.')} in ${designMdPath} is not a scalar`);
            }
        }
    }

    let result = frontmatter;
    for (const splice of splices.sort((a, b) => b.start - a.start)) {
        result = result.slice(0, splice.start) + splice.text + result.slice(splice.end);
    }
    if (additions.length === 0) return result;

    // Adding a key can't be a splice; re-serialize (comments are kept by the Document API).
    const added = parseDocument(result);
    for (const { path: keyPath, value } of additions) {
        const numeric = value.trim() !== '' && Number.isFinite(Number(value));
        added.setIn(keyPath, numeric ? Number(value) : value);
    }
    return String(added).replace(/\n$/, frontmatter.endsWith('\n') ? '\n' : '');
}

/** Apply one file's edits to its content. */
export function applyDesignMdEdit(content: string, edit: DesignMdEdit): string {
    const split = splitDesignMd(content);
    if (edit.tokens.length > 0) {
        if (split.frontmatter === null) {
            throw new Error(`${edit.designMdPath} has no frontmatter — it has no tokens to edit`);
        }
        split.frontmatter = applyTokenEdits(split.frontmatter, edit.tokens, edit.designMdPath);
    }
    if (edit.instructions !== undefined) split.body = edit.instructions;
    return joinDesignMd(split);
}

function resolveDesignMdPath(projectRoot: string, designMdPath: string): string {
    const known = findAllDesignMdFiles(projectRoot);
    const absolute = path.resolve(projectRoot, designMdPath);
    if (!known.includes(absolute)) {
        throw new Error(`Not a DESIGN.md file of this project: ${designMdPath}`);
    }
    return absolute;
}

/**
 * Token edits splice the scalar; instructions replace the body. Re-reads each file, so a
 * concurrent edit to another scalar is kept. Returns the files written (relative paths).
 * All edits are validated before any file is written.
 */
export function applyDesignMdEdits(projectRoot: string, edits: DesignMdEdit[]): string[] {
    const writes: Array<{ absolute: string; rel: string; content: string }> = [];
    for (const edit of edits) {
        const absolute = resolveDesignMdPath(projectRoot, edit.designMdPath);
        const before = fs.readFileSync(absolute, 'utf-8');
        const after = applyDesignMdEdit(before, edit);
        if (after !== before) writes.push({ absolute, rel: edit.designMdPath, content: after });
    }
    for (const write of writes) fs.writeFileSync(write.absolute, write.content, 'utf-8');
    return writes.map((write) => write.rel);
}
