import { describe, it, expect } from 'vitest';

import type { DesignMdFile, DesignToken } from '../../../lib/design-md-edit.js';
import {
    buildTreeRows,
    draftChangedSince,
    draftedToken,
    draftToEdits,
    fileRowKey,
    kindRowKey,
    parseRowKey,
    setInstructions,
    setTokenField,
    tokenRowKey,
    unsavedCount,
    type Draft,
} from '../../../lib/pages/settings/design-token-draft.js';

function token(overrides: Partial<DesignToken> & Pick<DesignToken, 'kind' | 'name'>): DesignToken {
    return { designMdPath: 'DESIGN.md', editable: true, ...overrides };
}

function files(): DesignMdFile[] {
    return [
        {
            designMdPath: 'DESIGN.md',
            label: 'Onsko',
            instructions: '# Onsko\n',
            tokens: [
                token({ kind: 'color', name: 'bg', value: '#fff' }),
                token({ kind: 'color', name: 'text', value: '#000' }),
                token({
                    kind: 'typography',
                    name: 'body',
                    typography: { fontSize: '16px', fontWeight: '400' },
                }),
                token({ kind: 'breakpoint', name: 'mobile', value: '600px', editable: false }),
            ],
        },
        {
            designMdPath: 'src/pages/shop/DESIGN.md',
            label: 'Design System (shop)',
            instructions: '',
            tokens: [
                token({
                    designMdPath: 'src/pages/shop/DESIGN.md',
                    kind: 'color',
                    name: 'sale',
                    value: '#e11',
                }),
            ],
        },
    ];
}

function rowSummary(rows: ReturnType<typeof buildTreeRows>): string[] {
    return rows.map((row) =>
        `${row.rowClass} | ${row.chevron}${row.label} ${row.meta} ${row.dirtyMark}`.trim(),
    );
}

describe('buildTreeRows', () => {
    it('groups by file, then token type (hiding empty types), then token', () => {
        const loaded = files();
        const draft = setTokenField(new Map(), loaded[0]!.tokens[0]!, 'value', '#fafafa');
        const expanded = new Set([fileRowKey('DESIGN.md'), kindRowKey('DESIGN.md', 'color')]);
        const rows = buildTreeRows(loaded, draft, expanded, {
            type: 'token',
            designMdPath: 'DESIGN.md',
            kind: 'color',
            name: 'text',
        });

        expect(rowSummary(rows)).toEqual([
            'tree-row tree-row--file | ▾DESIGN.md Onsko ●',
            'tree-row tree-row--kind | ▾Colors 2 ●',
            'tree-row tree-row--token | bg  ●',
            'tree-row tree-row--token tree-row--selected | text',
            'tree-row tree-row--kind | ▸Typography 1',
            'tree-row tree-row--kind | ▸Breakpoints 1',
            'tree-row tree-row--file | ▸src/pages/shop/DESIGN.md Design System (shop)',
        ]);
    });

    it('marks a selected file row', () => {
        const rows = buildTreeRows(files(), new Map(), new Set(), {
            type: 'file',
            designMdPath: 'src/pages/shop/DESIGN.md',
        });
        expect(rows.map((row) => row.rowClass)).toEqual([
            'tree-row tree-row--file',
            'tree-row tree-row--file tree-row--selected',
        ]);
    });
});

describe('parseRowKey', () => {
    it('round-trips file, kind and token keys', () => {
        expect(parseRowKey(fileRowKey('a/DESIGN.md'))).toEqual({
            type: 'file',
            designMdPath: 'a/DESIGN.md',
        });
        expect(parseRowKey(kindRowKey('DESIGN.md', 'spacing'))).toEqual({
            type: 'kind',
            designMdPath: 'DESIGN.md',
            kind: 'spacing',
        });
        expect(parseRowKey(tokenRowKey('DESIGN.md', 'color', 'bg'))).toEqual({
            type: 'token',
            designMdPath: 'DESIGN.md',
            kind: 'color',
            name: 'bg',
        });
        expect(parseRowKey('')).toEqual(null);
    });
});

describe('draft', () => {
    it('collects changed tokens and instructions per file into save edits', () => {
        const loaded = files();
        let draft: Draft = new Map();
        draft = setTokenField(draft, loaded[0]!.tokens[0]!, 'value', '#fafafa');
        draft = setTokenField(draft, loaded[0]!.tokens[2]!, 'fontWeight', '500');
        draft = setInstructions(draft, loaded[0]!, '# Onsko\n\nWarm.\n');
        draft = setTokenField(draft, loaded[1]!.tokens[0]!, 'value', '#be1');

        expect(unsavedCount(draft)).toEqual(4);
        expect(draftToEdits(draft)).toEqual([
            {
                designMdPath: 'DESIGN.md',
                tokens: [
                    { kind: 'color', name: 'bg', value: '#fafafa' },
                    { kind: 'typography', name: 'body', typography: { fontWeight: '500' } },
                ],
                instructions: '# Onsko\n\nWarm.\n',
            },
            {
                designMdPath: 'src/pages/shop/DESIGN.md',
                tokens: [{ kind: 'color', name: 'sale', value: '#be1' }],
            },
        ]);
    });

    it('drops an entry when the value is reverted to the loaded one', () => {
        const loaded = files();
        let draft = setTokenField(new Map(), loaded[0]!.tokens[0]!, 'value', '#fafafa');
        draft = setTokenField(draft, loaded[0]!.tokens[0]!, 'value', '#fff');
        draft = setInstructions(draft, loaded[0]!, 'changed');
        draft = setInstructions(draft, loaded[0]!, '# Onsko\n');

        expect(unsavedCount(draft)).toEqual(0);
        expect(draftToEdits(draft)).toEqual([]);
    });

    it('ignores edits to read-only tokens', () => {
        const breakpoint = files()[0]!.tokens[3]!;
        expect(unsavedCount(setTokenField(new Map(), breakpoint, 'value', '700px'))).toEqual(0);
    });

    it('overlays drafted typography fields on the loaded token', () => {
        const body = files()[0]!.tokens[2]!;
        const draft = setTokenField(new Map(), body, 'fontFamily', 'Lora');
        expect(draftedToken(draft, body).typography).toEqual({
            fontFamily: 'Lora',
            fontSize: '16px',
            fontWeight: '400',
        });
    });
});

describe('draftChangedSince', () => {
    it('keeps only edits made after the save snapshot', () => {
        const loaded = files();
        const sent = setTokenField(new Map(), loaded[0]!.tokens[0]!, 'value', '#fafafa');
        // Typed while the save was in flight: a new token, and a further change to the sent one.
        let current = setTokenField(sent, loaded[1]!.tokens[0]!, 'value', '#be1');
        current = setTokenField(current, loaded[0]!.tokens[1]!, 'value', '#111');

        expect(draftToEdits(draftChangedSince(sent, current))).toEqual([
            { designMdPath: 'DESIGN.md', tokens: [{ kind: 'color', name: 'text', value: '#111' }] },
            {
                designMdPath: 'src/pages/shop/DESIGN.md',
                tokens: [{ kind: 'color', name: 'sale', value: '#be1' }],
            },
        ]);
        expect(unsavedCount(draftChangedSince(sent, sent))).toEqual(0);
    });
});
