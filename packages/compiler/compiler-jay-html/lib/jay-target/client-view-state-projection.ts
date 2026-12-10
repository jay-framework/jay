/**
 * Generated `toClientViewState(vs)` for route server elements (DL#261 TL;DR 4).
 *
 * `html-content` values may be `{ html, markdown?, text? }` on the server; the client only ever renders
 * the HTML. The compiler knows which ViewState paths are `html-content`, so the server element exports a
 * projection that replaces each such value with `htmlOf(value)` before the slow/fast payloads are sent
 * to `init()` — the markdown (and text) never ships to the browser.
 */
import {
    isArrayType,
    isHtmlContentType,
    isObjectType,
    isOptionalType,
    JayImportedType,
    JayType,
} from '@jay-framework/compiler-shared';

/** How a `__headlessInstances` key selects the projector of one `<jay:x>` instance. */
export interface HeadlessInstanceProjection {
    /** Static instance: the full coordinate key. */
    staticKey?: string;
    /** forEach instance: keys end with `,<suffix>` (`<trackBy>,<suffix>`). */
    keySuffix?: string;
    rootType: JayType;
}

/** Is there an `html-content` leaf anywhere in the type (through imported types too)? */
function hasHtmlContent(aType: JayType, seen: Set<JayType> = new Set()): boolean {
    if (!aType || seen.has(aType)) return false;
    seen.add(aType);
    if (isHtmlContentType(aType)) return true;
    if (aType instanceof JayImportedType) return hasHtmlContent(aType.type, seen);
    if (isObjectType(aType)) return Object.values(aType.props).some((p) => hasHtmlContent(p, seen));
    if (isArrayType(aType)) return hasHtmlContent(aType.itemType, seen);
    if (isOptionalType(aType)) return hasHtmlContent(aType.innerType, seen);
    // Promises are not serialized to the client; recursive types are not followed.
    return false;
}

/** Emits one named projector function per type that holds `html-content`. */
class ProjectorEmitter {
    readonly functions: string[] = [];
    private readonly names = new Map<JayType, string>();
    private counter = 0;

    /** Expression projecting `expr` of `aType`, or `null` when it holds no `html-content`. */
    project(aType: JayType, expr: string): string | null {
        if (!hasHtmlContent(aType)) return null;
        if (isHtmlContentType(aType)) return `htmlOf(${expr})`;
        if (aType instanceof JayImportedType) return this.project(aType.type, expr);
        if (isOptionalType(aType)) return this.project(aType.innerType, expr);
        if (isArrayType(aType)) {
            const item = this.project(aType.itemType, 'item');
            return `(Array.isArray(${expr}) ? ${expr}.map((item: any) => ${item}) : ${expr})`;
        }
        if (isObjectType(aType)) return `${this.objectProjector(aType)}(${expr})`;
        return null;
    }

    private objectProjector(aType: JayType & { props: Record<string, JayType> }): string {
        const existing = this.names.get(aType);
        if (existing) return existing;
        const name = `project${this.counter++}`;
        this.names.set(aType, name);
        const lines = [`function ${name}(v: any): any {`];
        lines.push(`    if (v == null || typeof v !== 'object') return v;`);
        lines.push(`    const out = { ...v };`);
        for (const [key, propType] of Object.entries(aType.props)) {
            const access = `v[${JSON.stringify(key)}]`;
            const projected = this.project(propType, access);
            if (projected)
                lines.push(
                    `    if (${JSON.stringify(key)} in v) out[${JSON.stringify(key)}] = ${projected};`,
                );
        }
        lines.push(`    return out;`, `}`);
        this.functions.push(lines.join('\n'));
        return name;
    }
}

/**
 * Generate the `toClientViewState` export. Routes with no `html-content` get no export (`code: ''`);
 * callers treat a missing export as identity (deviation from DL#261, which asked for an identity
 * function — it would only add noise to every server element).
 */
export function generateToClientViewState(
    pageType: JayType,
    instances: HeadlessInstanceProjection[],
): { code: string; usesHtmlOf: boolean } {
    const emitter = new ProjectorEmitter();
    const page = emitter.project(pageType, 'vs');
    const instanceProjectors = instances
        .map((inst) => ({ inst, p: emitter.project(inst.rootType, 'value') }))
        .filter((x) => x.p !== null);

    if (!page && instanceProjectors.length === 0) {
        return { code: '', usesHtmlOf: false };
    }

    const lines: string[] = [`export function toClientViewState(vs: any): any {`];
    lines.push(`    if (vs == null || typeof vs !== 'object') return vs;`);
    lines.push(page ? `    const out: any = ${page};` : `    const out: any = { ...vs };`);
    if (instanceProjectors.length > 0) {
        lines.push(`    const instances = vs.__headlessInstances;`);
        lines.push(`    if (instances && typeof instances === 'object') {`);
        lines.push(`        const projected: any = {};`);
        lines.push(`        for (const key of Object.keys(instances)) {`);
        lines.push(`            const value = instances[key];`);
        const branches = instanceProjectors.map(({ inst, p }) => {
            const cond = inst.staticKey
                ? `key === ${JSON.stringify(inst.staticKey)}`
                : `key.endsWith(${JSON.stringify(',' + inst.keySuffix)})`;
            return `if (${cond}) projected[key] = ${p};`;
        });
        lines.push(`            ${branches.join('\n            else ')}`);
        lines.push(`            else projected[key] = value;`);
        lines.push(`        }`);
        lines.push(`        out.__headlessInstances = projected;`);
        lines.push(`    }`);
    }
    lines.push(`    return out;`);
    lines.push(`}`);
    return { code: [lines.join('\n'), ...emitter.functions].join('\n\n'), usesHtmlOf: true };
}
