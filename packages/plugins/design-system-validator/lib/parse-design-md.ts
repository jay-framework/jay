import yaml from 'js-yaml';
import fs from 'node:fs';
import path from 'node:path';

export interface TypographyToken {
    fontFamily?: string;
    fontSize?: string;
    fontWeight?: string | number;
    lineHeight?: string | number;
    letterSpacing?: string;
}

export interface ComponentSpec {
    [property: string]: string;
}

export interface AnimationPreset {
    duration?: string;
    /** `easing` (Jay `animations`) or the spec's `timingFunction` (`motion`). */
    easing?: string;
    delay?: string;
}

export interface DesignRules {
    'max-font-weights'?: number;
    'max-primary-buttons'?: number;
    'require-contrast-aa'?: boolean;
}

/** A `{path.to.token}` reference that can't be resolved (DL#271). `path` is where it is used. */
export interface DesignRefProblem {
    path: string;
    ref: string;
    reason: 'unknown' | 'cycle' | 'group';
}

/**
 * Parsed DESIGN.md tokens. Groups (spec: optional nested YAML maps in colors / typography / rounded /
 * spacing) are flattened to dot-path names (`surface.base`); every `{ref}` is resolved (DL#271).
 */
export interface DesignTokens {
    name?: string;
    description?: string;
    colors: Record<string, string>;
    typography: Record<string, TypographyToken>;
    spacing: Record<string, string>;
    rounded: Record<string, string>;
    breakpoints: Record<string, string>;
    animations: Record<string, AnimationPreset>;
    components: Record<string, ComponentSpec>;
    rawComponents: Record<string, ComponentSpec>;
    rules: DesignRules;
    /** Group of each grouped token, keyed `<section>.<flat name>` (e.g. `colors.surface.base` → `surface`). */
    groups: Record<string, string>;
    refProblems: DesignRefProblem[];
}

type RawValue = string | number | boolean | null | RawMap | RawValue[];
interface RawMap {
    [key: string]: RawValue;
}

interface RawDesignMd {
    name?: string;
    description?: string;
    colors?: RawMap;
    typography?: RawMap;
    spacing?: RawMap;
    rounded?: RawMap;
    breakpoints?: RawMap;
    animations?: Record<string, RawMap>;
    motion?: Record<string, RawMap>;
    components?: Record<string, RawMap>;
    rules?: DesignRules;
}

function extractFrontmatter(content: string): string | null {
    const match = content.match(/^---\s*\n([\s\S]*?)\n---/);
    return match ? match[1] : null;
}

function isMap(value: unknown): value is RawMap {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const REF = /\{([^}]+)\}/g;

/**
 * Resolves `{a.b.c}` references against the raw frontmatter tree, following chains. Unknown paths,
 * cycles and (outside components) group/composite targets stay as written and are recorded.
 */
function makeResolver(root: RawMap, problems: DesignRefProblem[]) {
    const lookup = (refPath: string): RawValue | undefined => {
        let current: RawValue | undefined = root;
        for (const part of refPath.split('.')) {
            if (!isMap(current)) return undefined;
            current = current[part];
        }
        return current;
    };
    /** `written` is the reference as it appears at `usedAt` (problems report it, not a chain link). */
    const resolve = (
        value: string,
        usedAt: string,
        allowComposite: boolean,
        stack: string[] = [],
        written?: string,
    ): string =>
        value.replace(REF, (whole, refPath: string) => {
            const reported = written ?? whole;
            if (stack.includes(refPath)) {
                problems.push({ path: usedAt, ref: reported, reason: 'cycle' });
                return whole;
            }
            const target = lookup(refPath);
            if (target === undefined || target === null) {
                problems.push({ path: usedAt, ref: reported, reason: 'unknown' });
                return whole;
            }
            if (typeof target === 'string') {
                return resolve(target, usedAt, allowComposite, [...stack, refPath], reported);
            }
            if (typeof target === 'number' || typeof target === 'boolean') return String(target);
            // A group or composite token (e.g. `{typography.body}`): only components may use it (spec).
            if (!allowComposite) problems.push({ path: usedAt, ref: reported, reason: 'group' });
            return whole;
        });
    return resolve;
}

/** Flatten one section's groups into dot-path names. `isLeaf` decides what counts as a token. */
function flattenSection(
    section: RawMap | undefined,
    sectionName: string,
    isLeaf: (value: RawValue) => boolean,
    groups: Record<string, string>,
): Array<[string, RawValue]> {
    const out: Array<[string, RawValue]> = [];
    const walk = (map: RawMap, prefix: string, group: string | undefined) => {
        for (const [key, value] of Object.entries(map)) {
            const name = prefix ? `${prefix}.${key}` : key;
            if (isMap(value) && !isLeaf(value)) {
                walk(value, name, group ?? key);
            } else {
                out.push([name, value]);
                if (group) groups[`${sectionName}.${name}`] = group;
            }
        }
    };
    if (section && isMap(section)) walk(section, '', undefined);
    return out;
}

const isScalarLeaf = (value: RawValue) => !isMap(value);
/** A typography token is a map of scalar fields; a map holding maps is a group. */
const isTypographyLeaf = (value: RawValue) =>
    !isMap(value) || Object.values(value).every((field) => !isMap(field));

export function parseDesignMd(content: string): DesignTokens | null {
    const frontmatter = extractFrontmatter(content);
    if (!frontmatter) return null;

    const raw = yaml.load(frontmatter) as RawDesignMd;
    if (!raw || typeof raw !== 'object') return null;

    const groups: Record<string, string> = {};
    const refProblems: DesignRefProblem[] = [];
    const resolve = makeResolver(raw as RawMap, refProblems);

    const scalars = (sectionName: keyof RawDesignMd, grouped: boolean): Record<string, string> => {
        const section = raw[sectionName] as RawMap | undefined;
        const entries = grouped
            ? flattenSection(section, sectionName, isScalarLeaf, groups)
            : Object.entries(isMap(section) ? section : {});
        const result: Record<string, string> = {};
        for (const [name, value] of entries) {
            if (isMap(value) || Array.isArray(value) || value === null) continue;
            result[name] = resolve(String(value), `${sectionName}.${name}`, false);
        }
        return result;
    };

    const typography: Record<string, TypographyToken> = {};
    for (const [name, value] of flattenSection(
        raw.typography,
        'typography',
        isTypographyLeaf,
        groups,
    )) {
        if (!isMap(value)) continue;
        const token: Record<string, string | number> = {};
        for (const [field, fieldValue] of Object.entries(value)) {
            if (typeof fieldValue === 'string') {
                token[field] = resolve(fieldValue, `typography.${name}.${field}`, false);
            } else if (typeof fieldValue === 'number') {
                token[field] = fieldValue;
            }
        }
        typography[name] = token as TypographyToken;
    }

    // Jay `animations` (duration/easing) and the spec's `motion` (duration/delay/timingFunction).
    const animations: Record<string, AnimationPreset> = {};
    for (const sectionName of ['animations', 'motion'] as const) {
        const section = raw[sectionName];
        if (!isMap(section)) continue;
        for (const [name, preset] of Object.entries(section)) {
            if (!isMap(preset)) continue;
            const field = (key: string) =>
                preset[key] == null
                    ? undefined
                    : resolve(String(preset[key]), `${sectionName}.${name}.${key}`, false);
            const easing = field('easing') ?? field('timingFunction');
            animations[name] = {
                ...(field('duration') !== undefined ? { duration: field('duration') } : {}),
                ...(easing !== undefined ? { easing } : {}),
                ...(field('delay') !== undefined ? { delay: field('delay') } : {}),
            };
        }
    }

    const rawComponents: Record<string, ComponentSpec> = {};
    const components: Record<string, ComponentSpec> = {};
    if (isMap(raw.components)) {
        for (const [name, spec] of Object.entries(raw.components)) {
            if (!isMap(spec)) continue;
            rawComponents[name] = {};
            components[name] = {};
            for (const [prop, value] of Object.entries(spec)) {
                if (value == null || isMap(value)) continue;
                rawComponents[name][prop] = String(value);
                components[name][prop] = resolve(String(value), `components.${name}.${prop}`, true);
            }
        }
    }

    return {
        name: raw.name,
        ...(raw.description !== undefined ? { description: String(raw.description) } : {}),
        colors: scalars('colors', true),
        typography,
        spacing: scalars('spacing', true),
        rounded: scalars('rounded', true),
        breakpoints: scalars('breakpoints', false),
        animations,
        components,
        rawComponents,
        rules: raw.rules || {},
        groups,
        refProblems,
    };
}

export interface FoundDesignMd {
    tokens: DesignTokens;
    designMdPath: string;
}

export function findDesignMd(filePath: string, projectRoot: string): FoundDesignMd | null {
    let dir = path.dirname(path.resolve(projectRoot, filePath));
    const root = path.resolve(projectRoot);

    while (dir.startsWith(root)) {
        const candidate = path.join(dir, 'DESIGN.md');
        if (fs.existsSync(candidate)) {
            const content = fs.readFileSync(candidate, 'utf-8');
            const tokens = parseDesignMd(content);
            if (!tokens) return null;
            const designMdPath = path.relative(projectRoot, candidate);
            return { tokens, designMdPath };
        }
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
    }

    return null;
}

/**
 * Resolve `{refs}` in a value against a parsed frontmatter tree (DL#271) — for showing the resolved
 * value next to a raw reference. Unresolvable references stay as written.
 */
export function makeDesignValueResolver(
    root: object,
): (value: string, allowComposite?: boolean) => string {
    const resolve = makeResolver(root as RawMap, []);
    return (value, allowComposite = false) => resolve(value, '', allowComposite);
}
