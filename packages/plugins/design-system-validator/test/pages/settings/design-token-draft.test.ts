import { describe, it, expect } from 'vitest';

import type { DesignMdFile, DesignToken } from '../../../lib/design-md-edit.js';
import {
    buildBoard,
    buildFileRows,
    buildInspector,
    buildTypeRows,
    contrastRatio,
    cssSafe,
    deleteToken,
    draftChangedSince,
    draftedFile,
    duplicateToken,
    nameProblem,
    renameToken,
    structuralFile,
    draftToEdits,
    duplicateName,
    makeTokenResolver,
    renameTarget,
    setInstructions,
    setMeta,
    setTokenField,
    setTokenValue,
    tokenKey,
    unsavedCount,
    type Draft,
} from '../../../lib/pages/settings/design-token-draft.js';

const SECTIONS: Record<string, string> = {
    color: 'colors',
    typography: 'typography',
    spacing: 'spacing',
    component: 'components',
    breakpoint: 'breakpoints',
};

function token(overrides: Partial<DesignToken> & Pick<DesignToken, 'kind' | 'name'>): DesignToken {
    return {
        designMdPath: 'DESIGN.md',
        section: SECTIONS[overrides.kind]!,
        editable: true,
        yaml: '',
        ...overrides,
    };
}

function file(): DesignMdFile {
    return {
        designMdPath: 'DESIGN.md',
        label: 'Jay pages',
        name: 'Jay pages',
        description: '',
        instructions: '# Jay\n',
        tokens: [
            token({ kind: 'color', name: 'surface.base', group: 'surface', value: '#f9f5f2' }),
            token({ kind: 'color', name: 'brand.primary', group: 'brand', value: '#e2552d' }),
            token({ kind: 'color', name: 'link', value: '{colors.brand.primary}' }),
            token({
                kind: 'typography',
                name: 'body',
                fields: { fontFamily: 'Inter', fontSize: '16px', fontWeight: '400' },
            }),
            token({ kind: 'spacing', name: 'md', value: '16px' }),
            token({
                kind: 'component',
                name: 'button',
                fields: {
                    backgroundColor: '{colors.brand.primary}',
                    typography: '{typography.body}',
                },
            }),
            token({ kind: 'breakpoint', name: 'tablet', value: '720px', editable: false }),
        ],
    };
}

const byName = (name: string) => file().tokens.find((t) => t.name === name)!;

describe('rails', () => {
    it('lists files with their token counts, and token types with counts (Overview first)', () => {
        expect(buildFileRows([file()], new Map(), 'DESIGN.md')).toEqual([
            {
                rowKey: 'DESIGN.md',
                path: 'DESIGN.md',
                meta: 'Jay pages · 7 tokens',
                rowClass: 'file-row selected',
            },
        ]);
        expect(
            buildTypeRows(file(), 'color').map((row) => [row.label, row.count, row.rowClass]),
        ).toEqual([
            ['Overview', '', 'type-row'],
            ['Colors', '3', 'type-row selected'],
            ['Typography', '1', 'type-row'],
            ['Spacing', '1', 'type-row'],
            ['Components', '1', 'type-row'],
            ['Breakpoints', '1', 'type-row'],
        ]);
    });
});

describe('buildBoard', () => {
    it('groups cards by YAML group (with an Ungrouped bucket) and resolves references for previews', () => {
        const colors = buildBoard(file(), new Map(), '', null)[0]!;
        expect(colors.label).toEqual('Colors');
        expect(
            colors.groups.map((group) => [
                group.name,
                group.showName,
                group.cards.map((c) => c.name),
            ]),
        ).toEqual([
            ['surface', true, ['base']],
            ['brand', true, ['primary']],
            ['Ungrouped', true, ['link']],
        ]);
        const link = colors.groups[2]!.cards[0]!;
        expect([link.swatch, link.meta]).toEqual(['#e2552d', '#e2552d ← {colors.brand.primary}']);
    });

    it('builds typography, component and breakpoint previews', () => {
        const sections = buildBoard(file(), new Map(), '', null);
        const card = (kind: string) =>
            sections.find((s) => s.rowKey === kind)!.groups[0]!.cards[0]!;
        expect([
            card('typography').fontFamily,
            card('typography').fontSize,
            card('typography').meta,
        ]).toEqual(['Inter, system-ui, sans-serif', '16px', 'Inter · 16px · 400']);
        expect([card('component').compBackground, card('component').fontFamily]).toEqual([
            '#e2552d',
            'Inter, system-ui, sans-serif',
        ]);
        expect(card('breakpoint').barWidth).toEqual('50%');
    });

    it('filters by search and marks drafted cards', () => {
        const draft = setTokenValue(new Map(), byName('surface.base'), '#ffffff');
        const colors = buildBoard(file(), draft, 'base', tokenKey(byName('surface.base')))[0]!;
        expect(colors.count).toEqual('1 of 3');
        expect(colors.groups[0]!.cards[0]).toMatchObject({
            dirty: true,
            swatch: '#ffffff',
            cardClass: 'card card-color selected',
        });
    });
});

describe('draft', () => {
    it('collects value, field, meta and instruction edits into save edits, with structural ops', () => {
        let draft: Draft = new Map();
        draft = setTokenValue(draft, byName('surface.base'), '#fafafa');
        draft = setTokenField(draft, byName('button'), 'padding', '10px');
        draft = setTokenField(draft, byName('button'), 'typography', null);
        draft = setMeta(draft, file(), 'description', 'Warm.');
        draft = setInstructions(draft, file(), '# Jay\n\nWarm.\n');
        draft = deleteToken(draft, byName('link'));

        expect(unsavedCount(draft)).toEqual(5);
        expect(draftToEdits(draft)).toEqual([
            {
                designMdPath: 'DESIGN.md',
                tokens: [
                    { kind: 'color', section: 'colors', name: 'surface.base', value: '#fafafa' },
                    {
                        kind: 'component',
                        section: 'components',
                        name: 'button',
                        fields: { padding: '10px', typography: null },
                    },
                ],
                ops: [{ op: 'delete', kind: 'color', section: 'colors', name: 'link' }],
                instructions: '# Jay\n\nWarm.\n',
                meta: { description: 'Warm.' },
            },
        ]);
    });

    it('drops an edit reverted to the loaded value, and ignores read-only tokens', () => {
        let draft = setTokenValue(new Map(), byName('surface.base'), '#fafafa');
        draft = setTokenValue(draft, byName('surface.base'), '#f9f5f2');
        draft = setTokenField(draft, byName('body'), 'fontSize', '18px');
        draft = setTokenField(draft, byName('body'), 'fontSize', '16px');
        draft = setTokenValue(draft, byName('tablet'), '800px');
        expect(unsavedCount(draft)).toEqual(0);
    });

    it('keeps only edits made after the save snapshot', () => {
        const sent = setTokenValue(new Map(), byName('surface.base'), '#fafafa');
        const current = setTokenValue(sent, byName('md'), '20px');
        expect(draftToEdits(draftChangedSince(sent, current))).toEqual([
            {
                designMdPath: 'DESIGN.md',
                tokens: [{ kind: 'spacing', section: 'spacing', name: 'md', value: '20px' }],
            },
        ]);
    });
});

describe('inspector', () => {
    it('shows contrast, link options (same kind first) and the resolved value of a reference', () => {
        const inspector = buildInspector(file(), new Map(), byName('link'));
        expect([inspector.breadcrumb, inspector.keyName, inspector.groupName]).toEqual([
            'DESIGN.md › Colors',
            'link',
            '',
        ]);
        expect(inspector.resolvedNote).toEqual('→ #e2552d');
        expect(inspector.linkOptions.map((option) => option.rowKey)).toEqual([
            '',
            '{colors.surface.base}',
            '{colors.brand.primary}',
            '{spacing.md}',
            '{breakpoints.tablet}',
        ]);
        expect([inspector.contrastOnLight, inspector.contrastOnDarkClass]).toEqual([
            '3.8:1 AA large',
            'contrast pass',
        ]);
    });

    it('lists the fields of a map token and offers the missing suggested fields', () => {
        const inspector = buildInspector(file(), new Map(), byName('button'));
        expect(inspector.fieldRows.map((row) => [row.field, row.resolved])).toEqual([
            ['backgroundColor', '→ #e2552d'],
            ['typography', ''],
        ]);
        expect(inspector.addFieldOptions.map((option) => option.rowKey)).toEqual([
            '',
            'textColor',
            'rounded',
            'padding',
            'size',
            'height',
            'width',
        ]);
    });
});

describe('helpers', () => {
    it('resolves reference chains against the drafted tokens', () => {
        const resolve = makeTokenResolver(file().tokens);
        expect(resolve('{colors.link}')).toEqual('#e2552d');
        expect(resolve('{typography.body.fontSize}')).toEqual('16px');
        expect(resolve('{colors.nope}')).toEqual('{colors.nope}');
    });

    it('rejects CSS values that could escape a style declaration', () => {
        expect(cssSafe('#fff')).toEqual('#fff');
        expect(cssSafe('red; position: fixed')).toEqual('');
        expect(cssSafe('url(https://tracker.example/p.gif)')).toEqual('');
    });

    it('computes WCAG contrast', () => {
        expect(contrastRatio('#000000', '#ffffff')!.toFixed(1)).toEqual('21.0');
        expect(contrastRatio('not-a-color', '#fff')).toEqual(null);
    });

    it('names duplicates and rename targets', () => {
        expect(duplicateName(file(), byName('surface.base'))).toEqual('surface.base-copy');
        expect(renameTarget(byName('surface.base'), 'canvas', 'surface')).toEqual('surface.canvas');
        expect(renameTarget(byName('surface.base'), 'canvas', '')).toEqual('canvas');
        expect(renameTarget(byName('tablet'), 'wide', 'ignored')).toEqual('wide');
    });
});

/** DL#273 follow-up: rename / move / duplicate / delete wait for Save like every other edit. */
describe('structural edits in the draft', () => {
    it('shows renames, moves, duplicates and deletes before Save, and carries pending values along', () => {
        let draft: Draft = setTokenValue(new Map(), byName('surface.base'), '#fafafa');
        draft = renameToken(draft, byName('surface.base'), 'canvas.base');
        const moved = structuralFile(draft, file()).tokens.find((t) => t.name === 'canvas.base')!;
        draft = duplicateToken(draft, moved, 'canvas.alt');
        draft = deleteToken(draft, byName('md'));

        const drafted = draftedFile(draft, file());
        expect(
            drafted.tokens
                .filter((t) => t.kind === 'color' || t.kind === 'spacing')
                .map((t) => [t.name, t.group ?? null, t.value]),
        ).toEqual([
            ['canvas.base', 'canvas', '#fafafa'],
            ['canvas.alt', 'canvas', '#fafafa'],
            ['brand.primary', 'brand', '#e2552d'],
            ['link', null, '{colors.brand.primary}'],
        ]);
        expect(unsavedCount(draft)).toEqual(5);
        expect(draftToEdits(draft)[0]!.ops!.map((op) => op.op)).toEqual([
            'rename',
            'duplicate',
            'delete',
        ]);
        expect(draftToEdits(draft)[0]!.tokens.map((t) => t.name)).toEqual([
            'canvas.base',
            'canvas.alt',
        ]);
    });

    it('rejects a taken or invalid name, using the names after pending ops', () => {
        const draft = renameToken(new Map(), byName('surface.base'), 'canvas');
        const structural = structuralFile(draft, file());
        expect(nameProblem(structural, byName('link'), 'canvas')).toEqual(
            'colors.canvas already exists',
        );
        expect(nameProblem(structural, byName('link'), 'surface.base')).toEqual('');
        expect(nameProblem(structural, byName('link'), 'a.b.c')).toMatch(/not a valid name/);
    });

    it('keeps ops made after the save snapshot', () => {
        const sent = renameToken(new Map(), byName('surface.base'), 'canvas');
        const current = deleteToken(sent, byName('md'));
        expect(draftToEdits(draftChangedSince(sent, current))).toEqual([
            {
                designMdPath: 'DESIGN.md',
                tokens: [],
                ops: [{ op: 'delete', kind: 'spacing', section: 'spacing', name: 'md' }],
            },
        ]);
    });
});
