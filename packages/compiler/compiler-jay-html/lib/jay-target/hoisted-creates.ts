import { HTMLElement } from 'node-html-parser';

/**
 * DL#282: the create callbacks one emitted function (`hydrate()` or a region's hydrate render
 * function) declares as named consts, so an ancestor's create body references a nested callback
 * instead of repeating it.
 *
 * Use one instance per emitted function: the consts are local to it, and `find` cannot tell that a
 * matching const lives in another function.
 */
export class HoistedCreates {
    private readonly byElement = new Map<HTMLElement, { name: string; key: string }>();
    private readonly names = new Set<string>();
    private readonly declarations: string[] = [];

    /** Declare `body` as the create callback of `element`, and return the const name. */
    register(
        element: HTMLElement,
        coordinate: string,
        params: string,
        viewStateType: string,
        body: string,
    ): string {
        const base = `create_${coordinate.replace(/\W/g, '_')}`;
        let name = base;
        for (let suffix = 2; this.names.has(name); suffix++) name = `${base}_${suffix}`;
        this.names.add(name);
        this.byElement.set(element, { name, key: guardKey(body) });
        this.declarations.push(
            `    const ${name} = (${params}): BaseJayElement<${viewStateType}> => ${body.trim()};`,
        );
        return name;
    }

    /** The const for `element`, if its body is the same code as `body`. */
    find(element: HTMLElement, body: string): string | undefined {
        const hoisted = this.byElement.get(element);
        return hoisted?.key === guardKey(body) ? hoisted.name : undefined;
    }

    /** The const declarations, each on its own lines; empty when nothing was hoisted. */
    render(): string {
        return this.declarations.map((declaration) => `${declaration}\n`).join('');
    }
}

/**
 * The same body is indented differently by the hydrate and element targets, including whitespace
 * where the other has none. Both texts come from the same element, so dropping all whitespace cannot
 * hide a difference in string content.
 */
function guardKey(body: string): string {
    return body.replace(/\s+/g, '');
}
