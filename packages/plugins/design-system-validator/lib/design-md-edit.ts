/**
 * DL#269 / DL#271: read and edit design tokens, metadata and instructions in DESIGN.md files.
 *
 * The settings page edits DESIGN.md (the source), never the generated add-menu catalog.
 * - Value edits splice only the edited scalar's source range (located with the `yaml` Document API),
 *   so comments, key order, quoting and the markdown body stay byte-identical.
 * - Structural edits (new fields, field deletes, rename / move between groups, duplicate, delete)
 *   change the yaml Document and re-serialize it; comments are kept by the Document API.
 * - Every edit is verified before anything is written: the result must parse with both readers and
 *   read back what was edited.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    isMap,
    isPair,
    isScalar,
    parseDocument,
    stringify,
    type Document,
    type Pair,
    type Scalar,
    type YAMLMap,
} from 'yaml';

import { findAllDesignMdFiles } from './design-md-files.js';
import { categoryName } from './generate-add-menu.js';
import { makeDesignValueResolver, parseDesignMd } from './parse-design-md.js';

export type DesignTokenKind =
    'color' | 'typography' | 'spacing' | 'rounded' | 'animation' | 'component' | 'breakpoint';

/** Kinds whose token is a single scalar; the others are maps of fields. */
export const SCALAR_KINDS: ReadonlySet<DesignTokenKind> = new Set([
    'color',
    'spacing',
    'rounded',
    'breakpoint',
]);

/** The YAML section(s) of each kind. Motion is the spec's `motion` or Jay's `animations`. */
const KIND_SECTIONS: Record<DesignTokenKind, readonly string[]> = {
    color: ['colors'],
    typography: ['typography'],
    spacing: ['spacing'],
    rounded: ['rounded'],
    animation: ['motion', 'animations'],
    component: ['components'],
    breakpoint: ['breakpoints'],
};

/** Kinds whose section may group tokens (spec: colors, typography, rounded, spacing). One level. */
const GROUPABLE_KINDS: ReadonlySet<DesignTokenKind> = new Set([
    'color',
    'typography',
    'spacing',
    'rounded',
]);

/** Field order for map kinds (others follow in file order). */
export const KIND_FIELDS: Partial<Record<DesignTokenKind, readonly string[]>> = {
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

const NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

export interface DesignToken {
    /** Relative to the project root. */
    designMdPath: string;
    kind: DesignTokenKind;
    /** The YAML section the token lives in (`colors`, `motion`, `animations`, …). */
    section: string;
    /** Dot path inside the section: `key`, or `group.key` for a grouped token. */
    name: string;
    group?: string;
    /** Scalar kinds: the raw source value (a literal, or a `{ref}` as written). */
    value?: string;
    /** Scalar kinds: `value` with references resolved. */
    resolved?: string;
    /** Map kinds: raw field values. */
    fields?: Record<string, string>;
    /** Map kinds: field values with references resolved. */
    resolvedFields?: Record<string, string>;
    editable: boolean;
    /** Why the token can't be edited here (an alias, a deeper nesting, …). */
    readOnlyReason?: string;
    /** The token's YAML as it appears in DESIGN.md, with its section (and group) header. */
    yaml: string;
}

export interface DesignMdFile {
    designMdPath: string;
    label: string;
    /** Frontmatter `name` / `description` (spec). */
    name: string;
    description: string;
    /** Markdown body after the closing `---` (the whole file when there is no frontmatter). */
    instructions: string;
    tokens: DesignToken[];
    /** Set when the frontmatter can't be parsed; the file then has no tokens (its instructions stay editable). */
    error?: string;
}

/** A value edit of one token. For map kinds, a `null` field deletes it; an unknown field is added. */
export interface TokenEdit {
    kind: DesignTokenKind;
    /** Defaults to the kind's first section. */
    section?: string;
    name: string;
    value?: string;
    fields?: Record<string, string | null>;
}

/** A structural edit. `to` is the new dot path (`key` or `group.key`). */
export type TokenOp =
    | { op: 'rename'; kind: DesignTokenKind; section?: string; name: string; to: string }
    | { op: 'duplicate'; kind: DesignTokenKind; section?: string; name: string; to: string }
    | { op: 'delete'; kind: DesignTokenKind; section?: string; name: string };

export interface DesignMdEdit {
    designMdPath: string;
    tokens: TokenEdit[];
    /** Applied after the value edits, in order. */
    ops?: TokenOp[];
    meta?: { name?: string; description?: string };
    /** Replaces the body when present. */
    instructions?: string;
}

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

function keyOf(pair: Pair): string {
    return String(isScalar(pair.key) ? pair.key.value : pair.key);
}

function scalarText(frontmatter: string, node: unknown): string | undefined {
    if (!isScalar(node)) return undefined;
    // Numbers keep their source spelling (`1.50`, `0`); strings are shown unquoted.
    if (typeof node.value === 'number' && node.range) {
        return frontmatter.slice(node.range[0], node.range[1]);
    }
    return node.value == null ? '' : String(node.value);
}

/** A map whose values are all scalars (a typography/motion/component token, not a group). */
function isFieldMap(node: unknown): node is YAMLMap {
    return isMap(node) && node.items.every((pair) => isScalar(pair.value));
}

/** The source lines of a pair (from its key's line start to the end of its value). */
function pairSource(frontmatter: string, pair: Pair): string {
    const key = pair.key as Scalar;
    const value = pair.value as { range?: [number, number, number] } | null;
    if (!key?.range) return '';
    const start = frontmatter.lastIndexOf('\n', key.range[0] - 1) + 1;
    const valueEnd = value?.range ? value.range[1] : key.range[1];
    // A block map's range already ends at a line break (the next key starts there); a scalar's ends
    // mid-line, so extend it to the end of that line to keep a trailing `# comment`.
    const endsLine = frontmatter[valueEnd - 1] === '\n';
    const lineEnd = frontmatter.indexOf('\n', valueEnd);
    const end = endsLine ? valueEnd : lineEnd === -1 ? frontmatter.length : lineEnd;
    return frontmatter.slice(start, end).replace(/\s+$/, '');
}

function indentBlock(text: string, indent: string): string {
    const lines = text.split('\n');
    const common = Math.min(
        ...lines.filter((line) => line.trim()).map((line) => line.match(/^ */)![0].length),
    );
    return lines.map((line) => indent + line.slice(common)).join('\n');
}

function tokenYaml(frontmatter: string, section: string, group: string | undefined, pair: Pair) {
    const body = pairSource(frontmatter, pair);
    return group
        ? `${section}:\n  ${group}:\n${indentBlock(body, '    ')}`
        : `${section}:\n${indentBlock(body, '  ')}`;
}

interface TokenNode {
    name: string;
    group?: string;
    pair: Pair;
}

/** One level of groups: a map entry that holds maps (or, for scalar kinds, holds anything) is a group. */
function sectionTokens(kind: DesignTokenKind, section: YAMLMap): TokenNode[] {
    const out: TokenNode[] = [];
    const scalarKind = SCALAR_KINDS.has(kind);
    for (const pair of section.items) {
        const key = keyOf(pair);
        const isGroup =
            GROUPABLE_KINDS.has(kind) &&
            isMap(pair.value) &&
            (scalarKind || !isFieldMap(pair.value));
        if (!isGroup) {
            out.push({ name: key, pair });
            continue;
        }
        for (const inner of (pair.value as YAMLMap).items) {
            out.push({ name: `${key}.${keyOf(inner)}`, group: key, pair: inner });
        }
    }
    return out;
}

function shapeProblem(kind: DesignTokenKind, node: unknown, group?: string): string {
    if (SCALAR_KINDS.has(kind)) {
        if (isScalar(node)) return '';
        return group
            ? 'Groups nested deeper than one level are not editable here.'
            : 'This token is not a plain value (e.g. an alias or a nested map).';
    }
    if (!isMap(node)) return 'This token is not a map of fields (e.g. a `{ref}` or an alias).';
    if (!isFieldMap(node)) return 'This token has a field that is not a plain value.';
    return '';
}

function readTokens(
    designMdPath: string,
    frontmatter: string,
    resolve: (value: string, allowComposite?: boolean) => string,
): DesignToken[] {
    const doc = parseDocument(frontmatter);
    const tokens: DesignToken[] = [];
    for (const kind of Object.keys(KIND_SECTIONS) as DesignTokenKind[]) {
        for (const section of KIND_SECTIONS[kind]) {
            const sectionNode = doc.get(section, true);
            if (!isMap(sectionNode)) continue;
            for (const { name, group, pair } of sectionTokens(kind, sectionNode)) {
                const problem = shapeProblem(kind, pair.value, group);
                const token: DesignToken = {
                    designMdPath,
                    kind,
                    section,
                    name,
                    ...(group ? { group } : {}),
                    editable: !problem,
                    ...(problem ? { readOnlyReason: problem } : {}),
                    yaml: tokenYaml(frontmatter, section, group, pair),
                };
                if (SCALAR_KINDS.has(kind)) {
                    const value = scalarText(frontmatter, pair.value) ?? '';
                    token.value = value;
                    token.resolved = resolve(value);
                } else if (isMap(pair.value)) {
                    const fields: Record<string, string> = {};
                    const resolvedFields: Record<string, string> = {};
                    for (const field of pair.value.items) {
                        const text = scalarText(frontmatter, field.value);
                        if (text === undefined) continue;
                        fields[keyOf(field)] = text;
                        resolvedFields[keyOf(field)] = resolve(text, kind === 'component');
                    }
                    token.fields = fields;
                    token.resolvedFields = resolvedFields;
                }
                tokens.push(token);
            }
        }
    }
    return tokens;
}

/** A parse error message for the frontmatter (both the `yaml` and the js-yaml reader), or '' when it is valid. */
function frontmatterProblem(frontmatter: string | null): string {
    if (frontmatter === null) return '';
    const doc = parseDocument(frontmatter);
    if (doc.errors.length > 0) return doc.errors[0]!.message.split('\n')[0]!;
    try {
        parseDesignMd(`---\n${frontmatter}\n---\n`);
    } catch (error) {
        return error instanceof Error ? error.message.split('\n')[0]! : String(error);
    }
    return '';
}

export function readDesignMdFile(projectRoot: string, absolutePath: string): DesignMdFile {
    const content = fs.readFileSync(absolutePath, 'utf-8');
    const designMdPath = path.relative(projectRoot, absolutePath);
    const split = splitDesignMd(content);
    const problem = frontmatterProblem(split.frontmatter);
    if (problem) {
        // A broken file must not break the page: show it without tokens so it can be fixed or replaced.
        const label = categoryName(absolutePath, projectRoot, {});
        return {
            designMdPath,
            label,
            name: '',
            description: '',
            instructions: split.body,
            tokens: [],
            error: problem,
        };
    }
    const parsed = parseDesignMd(content);
    const label = categoryName(absolutePath, projectRoot, parsed ?? {});
    if (split.frontmatter === null) {
        return {
            designMdPath,
            label,
            name: '',
            description: '',
            instructions: split.body,
            tokens: [],
        };
    }
    const root = (parseDocument(split.frontmatter).toJS() ?? {}) as object;
    return {
        designMdPath,
        label,
        name: parsed?.name ?? '',
        description: parsed?.description ?? '',
        instructions: split.body,
        tokens: readTokens(designMdPath, split.frontmatter, makeDesignValueResolver(root)),
    };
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
function scalarSource(original: Scalar, value: string, inFlow: boolean): string {
    if (
        typeof original.value === 'number' &&
        value.trim() !== '' &&
        Number.isFinite(Number(value))
    ) {
        return value.trim();
    }
    if (original.type === 'QUOTE_SINGLE' && !value.includes('\n')) {
        return `'${value.replace(/'/g, "''")}'`;
    }
    if (original.type !== 'PLAIN') return JSON.stringify(value);
    // Plain: yaml quotes it only when needed (`#fff` → "#fff", `{colors.x}` → "{colors.x}"). A splice
    // must stay on one line (no folding — `lineWidth: 0`), and inside `{ … }` / `[ … ]` flow indicators
    // would split the value into extra keys — use a double-quoted scalar in both cases.
    const plain = stringify(value, { lineWidth: 0 }).trimEnd();
    if (plain.includes('\n') || (inFlow && /[,[\]{}]/.test(plain))) return JSON.stringify(value);
    return plain;
}

function sectionOf(kind: DesignTokenKind, section?: string): string {
    const sections = KIND_SECTIONS[kind];
    if (section !== undefined && !sections.includes(section)) {
        throw new Error(`${section} is not a ${kind} section`);
    }
    return section ?? sections[0]!;
}

function tokenPath(kind: DesignTokenKind, section: string | undefined, name: string): string[] {
    return [sectionOf(kind, section), ...name.split('.')];
}

/** A YAML value for a new node: numbers stay numbers. */
function nodeValue(value: string): string | number {
    return value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : value;
}

interface ScalarSet {
    path: string[];
    value: string;
}

function valueSets(edit: TokenEdit): { sets: ScalarSet[]; deletes: string[][] } {
    const base = tokenPath(edit.kind, edit.section, edit.name);
    if (SCALAR_KINDS.has(edit.kind)) {
        return {
            sets: edit.value === undefined ? [] : [{ path: base, value: edit.value }],
            deletes: [],
        };
    }
    const sets: ScalarSet[] = [];
    const deletes: string[][] = [];
    for (const [field, value] of Object.entries(edit.fields ?? {})) {
        if (!NAME_PATTERN.test(field)) throw new Error(`Invalid field name "${field}"`);
        if (value === null) deletes.push([...base, field]);
        else sets.push({ path: [...base, field], value });
    }
    return { sets, deletes };
}

function validName(dotPath: string, kind: DesignTokenKind): string[] {
    const parts = dotPath.split('.');
    const maxParts = GROUPABLE_KINDS.has(kind) ? 2 : 1;
    if (parts.length > maxParts || !parts.every((part) => NAME_PATTERN.test(part))) {
        throw new Error(
            maxParts === 2
                ? `Invalid token name "${dotPath}" — use letters, digits, - and _, with at most one group (group.name)`
                : `Invalid token name "${dotPath}" — use letters, digits, - and _`,
        );
    }
    return parts;
}

function findPair(doc: Document, keyPath: string[]): { map: YAMLMap; pair: Pair; index: number } {
    const parent = doc.getIn(keyPath.slice(0, -1), true);
    const key = keyPath[keyPath.length - 1]!;
    if (isMap(parent)) {
        const index = parent.items.findIndex((pair) => keyOf(pair) === key);
        if (index >= 0) return { map: parent, pair: parent.items[index]!, index };
    }
    throw new Error(`Unknown token ${keyPath.join('.')}`);
}

/** The map a token path's last key lives in, created (as a group) when missing. */
function ensureParent(doc: Document, keyPath: string[]): YAMLMap {
    const parentPath = keyPath.slice(0, -1);
    if (!doc.hasIn(parentPath)) doc.setIn(parentPath, doc.createNode({}));
    const parent = doc.getIn(parentPath, true);
    if (!isMap(parent)) throw new Error(`${parentPath.join('.')} is not a group`);
    return parent;
}

function applyOp(doc: Document, op: TokenOp): void {
    const from = tokenPath(op.kind, op.section, op.name);
    const { map, pair, index } = findPair(doc, from);
    if (op.op === 'delete') {
        map.items.splice(index, 1);
        dropEmptyGroup(doc, from);
        return;
    }
    const toParts = validName(op.to, op.kind);
    const to = [from[0]!, ...toParts];
    if (doc.hasIn(to)) throw new Error(`${to.join('.')} already exists`);
    const target = ensureParent(doc, to);
    const newKey = toParts[toParts.length - 1]!;
    if (op.op === 'rename') {
        map.items.splice(index, 1);
        if (isScalar(pair.key)) pair.key.value = newKey;
        else pair.key = doc.createNode(newKey);
        // Same parent: keep the position; another group: append there.
        if (target === map) map.items.splice(index, 0, pair);
        else target.items.push(pair);
        dropEmptyGroup(doc, from);
        return;
    }
    // duplicate: a deep copy next to the original (or at the end of the target group).
    const copyValue = isScalar(pair.value) || isMap(pair.value) ? pair.value.clone() : pair.value;
    const copy = doc.createPair(newKey, copyValue);
    if (target === map) map.items.splice(index + 1, 0, copy);
    else target.items.push(copy);
}

/** A group left empty by a move or delete is removed. */
function dropEmptyGroup(doc: Document, keyPath: string[]): void {
    if (keyPath.length < 3) return;
    const groupPath = keyPath.slice(0, -1);
    const group = doc.getIn(groupPath, true);
    if (isMap(group) && group.items.length === 0) doc.deleteIn(groupPath);
}

/** Apply value edits, metadata and structural ops to frontmatter text. Throws (writing nothing) on any problem. */
export function applyTokenEdits(
    frontmatter: string,
    edits: TokenEdit[],
    designMdPath = 'DESIGN.md',
    ops: TokenOp[] = [],
    meta: DesignMdEdit['meta'] = {},
): string {
    const doc = parseDocument(frontmatter);
    const splices: Splice[] = [];
    const additions: ScalarSet[] = [];
    const deletes: string[][] = [];
    const sets: ScalarSet[] = [];

    for (const edit of edits) {
        const base = tokenPath(edit.kind, edit.section, edit.name);
        if (!doc.hasIn(base)) {
            throw new Error(`Unknown ${edit.kind} token "${edit.name}" in ${designMdPath}`);
        }
        const collected = valueSets(edit);
        sets.push(...collected.sets);
        deletes.push(...collected.deletes);
    }
    for (const [key, value] of Object.entries(meta ?? {})) {
        if (value !== undefined) sets.push({ path: [key], value });
    }

    for (const { path: keyPath, value } of sets) {
        const node = doc.getIn(keyPath, true);
        if (isScalar(node) && node.range) {
            const parent = doc.getIn(keyPath.slice(0, -1), true);
            const inFlow = isMap(parent) && parent.flow === true;
            splices.push({
                start: node.range[0],
                end: node.range[1],
                text: scalarSource(node, value, inFlow),
            });
        } else if (node === undefined) {
            additions.push({ path: keyPath, value });
        } else {
            throw new Error(`${keyPath.join('.')} in ${designMdPath} is not a scalar`);
        }
    }

    let result = frontmatter;
    for (const splice of splices.sort((a, b) => b.start - a.start)) {
        result = result.slice(0, splice.start) + splice.text + result.slice(splice.end);
    }
    if (additions.length > 0 || deletes.length > 0) {
        // Adding or removing a key can't be a splice; re-serialize (the Document API keeps comments).
        const changed = parseDocument(result);
        for (const { path: keyPath, value } of additions) {
            if (keyPath.length === 1) insertRootKey(changed, keyPath[0]!, nodeValue(value));
            else changed.setIn(keyPath, nodeValue(value));
        }
        for (const keyPath of deletes) changed.deleteIn(keyPath);
        result = reserialize(changed, frontmatter);
    }
    verifyFrontmatter(result, designMdPath);
    verifySets(result, sets, deletes, designMdPath);

    if (ops.length > 0) {
        const structural = parseDocument(result);
        for (const op of ops) applyOp(structural, op);
        result = reserialize(structural, frontmatter);
        verifyFrontmatter(result, designMdPath);
        verifyOps(result, ops, designMdPath);
    }
    return result;
}

/** A new root key (e.g. `description`) goes right after the spec's metadata keys, not at the end. */
function insertRootKey(doc: Document, key: string, value: string | number): void {
    const root = doc.contents;
    if (!isMap(root)) {
        doc.setIn([key], value);
        return;
    }
    const metaKeys = ['version', 'name', 'description'];
    let index = 0;
    root.items.forEach((pair, i) => {
        if (metaKeys.includes(keyOf(pair))) index = i + 1;
    });
    root.items.splice(index, 0, doc.createPair(key, value));
}

function reserialize(doc: Document, original: string): string {
    return String(doc).replace(/\n$/, original.endsWith('\n') ? '\n' : '');
}

function verifyFrontmatter(frontmatter: string, designMdPath: string): void {
    const problem = frontmatterProblem(frontmatter);
    if (problem) {
        throw new Error(`Edit would make ${designMdPath} invalid (${problem}); nothing was saved`);
    }
}

/** Every edited path must read back the edited value, and every deleted field must be gone. */
function verifySets(
    frontmatter: string,
    sets: ScalarSet[],
    deletes: string[][],
    designMdPath: string,
) {
    const doc = parseDocument(frontmatter);
    for (const { path: keyPath, value } of sets) {
        const actual = doc.getIn(keyPath);
        const same =
            typeof actual === 'number'
                ? actual === Number(value)
                : String(actual) === value || String(actual) === value.trim();
        if (!same) {
            throw new Error(
                `Edit of ${keyPath.join('.')} in ${designMdPath} would read back as ${JSON.stringify(actual)}; nothing was saved`,
            );
        }
    }
    for (const keyPath of deletes) {
        if (doc.hasIn(keyPath)) {
            throw new Error(
                `${keyPath.join('.')} in ${designMdPath} was not removed; nothing was saved`,
            );
        }
    }
}

function verifyOps(frontmatter: string, ops: TokenOp[], designMdPath: string): void {
    const doc = parseDocument(frontmatter);
    for (const op of ops) {
        const section = sectionOf(op.kind, op.section);
        const expectPresent = op.op === 'delete' ? [] : [[section, ...op.to.split('.')]];
        const expectGone = op.op === 'duplicate' ? [] : [[section, ...op.name.split('.')]];
        for (const keyPath of expectPresent) {
            if (!doc.hasIn(keyPath)) {
                throw new Error(
                    `${keyPath.join('.')} is missing after ${op.op} in ${designMdPath}; nothing was saved`,
                );
            }
        }
        for (const keyPath of expectGone) {
            // A rename onto the same name never happens (`to` must not exist), so the old path must be gone.
            if (doc.hasIn(keyPath)) {
                throw new Error(
                    `${keyPath.join('.')} still exists after ${op.op} in ${designMdPath}; nothing was saved`,
                );
            }
        }
    }
}

/** Apply one file's edits to its content. */
export function applyDesignMdEdit(content: string, edit: DesignMdEdit): string {
    const split = splitDesignMd(content);
    const ops = edit.ops ?? [];
    const meta = edit.meta ?? {};
    const touchesFrontmatter =
        edit.tokens.length > 0 ||
        ops.length > 0 ||
        Object.values(meta).some((v) => v !== undefined);
    if (touchesFrontmatter) {
        if (split.frontmatter === null) {
            throw new Error(`${edit.designMdPath} has no frontmatter — it has no tokens to edit`);
        }
        split.frontmatter = applyTokenEdits(
            split.frontmatter,
            edit.tokens,
            edit.designMdPath,
            ops,
            meta,
        );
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
 * Applies each file's edits (re-reading the file, so a concurrent edit to another scalar is kept).
 * All files are edited in memory and verified before any is written. Returns the files written.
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
