import { afterEach, describe, it, expect, vi } from 'vitest';
import path from 'node:path';
import { parseContract, type ContractTag } from '@jay-framework/compiler-jay-html';
import {
    generateDataItemContract,
    generateDataListContract,
    generateDataPagesContract,
} from '../lib/contract-generator';

/** The descriptions by tag, as the compiler reads them. */
function descriptions(tags: ContractTag[]): Record<string, string[] | undefined> {
    return Object.assign(
        {},
        ...tags.map((t) => ({ [t.tag]: t.description, ...descriptions(t.tags ?? []) })),
    );
}

describe('descriptions of a schema in the generated contracts', () => {
    afterEach(() => vi.restoreAllMocks());

    it.each([
        ['data-pages', generateDataPagesContract],
        ['data-list', generateDataListContract],
        ['data-item', generateDataItemContract],
    ])('%s keeps them as they are', async (name, { generate }) => {
        vi.spyOn(process, 'cwd').mockReturnValue(path.join(__dirname, 'fixtures', 'descriptions'));
        const [{ yaml }] = (await generate()) as Array<{ yaml: string }>;
        const { val, validations } = parseContract(yaml, `${name}.jay-contract`);
        expect(validations).toEqual([]);
        const { items, ...found } = descriptions(val!.tags);
        expect(found).toEqual({
            slug: ['Plain text'],
            colon: ['Format: one line'],
            hash: ['Shown as #1 # not a comment'],
            lines: ['First line\n- tag: second\n'],
            quotes: [`"Quoted" \\ it's`],
            year: ['2026'],
            list: ['[first]'],
            nested: ['{a}: b'],
            inner: ['* a: b'],
        });
    });
});
