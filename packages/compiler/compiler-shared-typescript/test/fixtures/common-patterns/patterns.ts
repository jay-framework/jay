// Valid JS/TS shapes the binding resolver must survive: `jay-stack validate` runs it over every
// component file and its relative imports (DL#288). Add a shape here when a new one crashes.
import defaultThing, { named as renamed, other } from './elsewhere';
import * as everything from './everything';

const RESTING = { brand: 'x', size: 1 };
const state = { ...RESTING };
const overridden = { brand: 'y', ...RESTING };
const extended = { ...RESTING, brand: 'z' };
const withMembers = {
    method() {
        return state.brand;
    },
    get getter() {
        return 1;
    },
    set setter(value: number) {},
    ['computed' + 1]: 2,
    [Symbol.iterator]: null,
    42: 'numeric key',
    'quoted key': renamed,
    shorthand: other,
    nested: { deep: { deeper: everything } },
};
const list = [...[1, 2], ...Object.keys(state)];
const call = Math.max(...list);
const { brand, ...restOfState } = state;
const { size: renamedSize = 3, missing = defaultThing } = state;
const [first, , third = 3, ...restOfList] = list;
const optional = withMembers?.nested?.deep?.['deeper'];
const nullish = optional ?? state.brand;
const tagged = String.raw`a${brand}b`;
const template = `${state.brand}-${extended.brand}-${overridden.brand}`;

export function loops(items: number[], record: Record<string, number>) {
    for (;;) break;
    let index = 0;
    for (; index < 3; index++) {}
    for (index = 0; index < 3; index++) {}
    for (let a = 0, b = 1; a < b; a++) {}
    for (const item of items) item.toFixed();
    for (const [key, value] of Object.entries(record)) key.at(value);
    for (const { length } of ['a']) length;
    let loose: number;
    for (loose of items) loose;
    let key: string;
    for (key in record) key;
    outer: for (const item of items) {
        for (;;) continue outer;
    }
    while (index--) {}
    do {} while (false);
}

export function controlFlow(value: unknown) {
    switch (typeof value) {
        case 'string':
            return value.length;
        default:
            break;
    }
    try {
        throw new Error('x');
    } catch {
        // no binding
    } finally {
        value = undefined;
    }
    try {
    } catch ({ message }) {
        message;
    }
    if (value) value = !value;
    return value ? 1 : 2;
}

export class Thing extends Object {
    static count = 0;
    #secret = 1;
    field = state.brand;
    constructor(private readonly injected: string) {
        super();
        this.field = this.injected;
    }
    get secret() {
        return this.#secret;
    }
    method = () => this.field;
}

export function* generator() {
    yield* [1, 2];
}

export async function asynchronous() {
    const result = await Promise.resolve(state);
    for await (const item of [Promise.resolve(1)]) item;
    return result?.brand;
}

export const arrow = ({ a = 1, ...rest } = {}, [b] = [], ...more: number[]) => ({
    a,
    rest,
    b,
    more,
    call,
    first,
    third,
    restOfList,
    restOfState,
    renamedSize,
    missing,
    nullish,
    tagged,
    template,
});

let counter = 0;
counter += 1;
counter++;
[counter] = [2];
({ counter } = { counter: 3 });
export default (props: { r: number }) => (props.r, counter);
