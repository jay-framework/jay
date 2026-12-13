import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import yaml from 'js-yaml';

import { generateDesignSystemAgentKit } from '../lib/generate-add-menu.js';
import {
    applyDesignMdEdit,
    applyDesignMdEdits,
    readDesignMdFiles,
    type DesignMdEdit,
} from '../lib/design-md-edit.js';

const FIXTURES = path.join(__dirname, 'fixtures', 'settings-edit');

function fixture(name: string): string {
    return fs.readFileSync(path.join(FIXTURES, name), 'utf-8');
}

/** Temp project: root DESIGN.md from `input.DESIGN.md`, plus optional page-scoped files. */
function makeProject(pages: Record<string, string> = {}): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsv-design-md-edit-'));
    fs.writeFileSync(path.join(dir, 'DESIGN.md'), fixture('input.DESIGN.md'));
    for (const [rel, content] of Object.entries(pages)) {
        const file = path.join(dir, 'src', 'pages', rel, 'DESIGN.md');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
    }
    return dir;
}

function edit(overrides: Partial<DesignMdEdit>): DesignMdEdit {
    return { designMdPath: 'DESIGN.md', tokens: [], ...overrides };
}

describe('applyDesignMdEdit', () => {
    it('changes only the edited color scalar, keeping quotes and comments', () => {
        const result = applyDesignMdEdit(
            fixture('input.DESIGN.md'),
            edit({ tokens: [{ kind: 'color', name: 'bg-primary', value: '#f0ebe3' }] }),
        );
        expect(result).toEqual(fixture('expected-color.DESIGN.md'));
    });

    it('applies several edits in one file (double quotes, plain, numbers, typography fields)', () => {
        const result = applyDesignMdEdit(
            fixture('input.DESIGN.md'),
            edit({
                tokens: [
                    { kind: 'color', name: 'bg-surface', value: '#fefefe' },
                    {
                        kind: 'typography',
                        name: 'heading',
                        fields: { fontFamily: 'Lora', fontWeight: '600' },
                    },
                    { kind: 'spacing', name: 'md', value: '20px' },
                    { kind: 'rounded', name: 'none', value: '2' },
                ],
            }),
        );
        expect(result).toEqual(fixture('expected-multi.DESIGN.md'));
    });

    it('replaces only the body when instructions change', () => {
        const result = applyDesignMdEdit(
            fixture('input.DESIGN.md'),
            edit({ instructions: '# Onsko\n\nWarm neutrals only.\n' }),
        );
        expect(result).toEqual(fixture('expected-instructions.DESIGN.md'));
    });

    it('quotes a plain value that would otherwise not be a string', () => {
        const input = '---\nspacing:\n  sm: 8px\n---\n';
        const result = applyDesignMdEdit(
            input,
            edit({ tokens: [{ kind: 'spacing', name: 'sm', value: '#8' }] }),
        );
        expect(result).toEqual('---\nspacing:\n  sm: "#8"\n---\n');
    });

    it('turns a number into a string when the new value is not numeric', () => {
        const input = '---\nrounded:\n  none: 0\n---\n';
        const result = applyDesignMdEdit(
            input,
            edit({ tokens: [{ kind: 'rounded', name: 'none', value: '2px' }] }),
        );
        expect(result).toEqual('---\nrounded:\n  none: 2px\n---\n');
    });

    it('adds a typography field the token does not declare yet', () => {
        const input = '---\ntypography:\n  # Body text\n  body:\n    fontSize: 16px\n---\nBody\n';
        const result = applyDesignMdEdit(
            input,
            edit({
                tokens: [{ kind: 'typography', name: 'body', fields: { fontWeight: '500' } }],
            }),
        );
        expect(result).toEqual(
            '---\ntypography:\n  # Body text\n  body:\n    fontSize: 16px\n    fontWeight: 500\n---\nBody\n',
        );
    });

    it('throws on an unknown token', () => {
        expect(() =>
            applyDesignMdEdit(
                fixture('input.DESIGN.md'),
                edit({ tokens: [{ kind: 'color', name: 'missing', value: '#000' }] }),
            ),
        ).toThrow('Unknown color token "missing" in DESIGN.md');
    });

    it('edits the instructions of a file without frontmatter', () => {
        const result = applyDesignMdEdit(
            fixture('no-frontmatter.DESIGN.md'),
            edit({ instructions: '# Notes\n' }),
        );
        expect(result).toEqual('# Notes\n');
    });
});

describe('readDesignMdFiles', () => {
    it('reads raw and resolved values, fields and the body; every plain-valued token is editable', () => {
        const projectRoot = makeProject();
        const [file] = readDesignMdFiles(projectRoot);

        expect(file!.designMdPath).toEqual('DESIGN.md');
        expect(file!.label).toEqual('Onsko');
        expect(file!.name).toEqual('Onsko');
        expect(file!.instructions).toEqual(
            '\n# Onsko design system\n\nUse warm neutrals. Never use pure black.\n',
        );
        expect(
            file!.tokens.map(({ kind, section, name, value, resolved, fields, editable }) => ({
                kind,
                section,
                name,
                ...(value !== undefined ? { value, resolved } : { fields }),
                editable,
            })),
        ).toEqual([
            {
                kind: 'color',
                section: 'colors',
                name: 'bg-primary',
                value: '#faf7f2',
                resolved: '#faf7f2',
                editable: true,
            },
            {
                kind: 'color',
                section: 'colors',
                name: 'bg-surface',
                value: '#ffffff',
                resolved: '#ffffff',
                editable: true,
            },
            {
                kind: 'color',
                section: 'colors',
                name: 'text-primary',
                value: '#1c1917',
                resolved: '#1c1917',
                editable: true,
            },
            {
                kind: 'color',
                section: 'colors',
                name: 'accent',
                value: '{colors.text-primary}',
                resolved: '#1c1917',
                editable: true,
            },
            {
                kind: 'typography',
                section: 'typography',
                name: 'heading',
                fields: {
                    fontFamily: 'Poppins',
                    fontSize: '32px',
                    fontWeight: '700',
                    lineHeight: '1.2',
                },
                editable: true,
            },
            {
                kind: 'typography',
                section: 'typography',
                name: 'body',
                fields: { fontFamily: 'Inter, sans-serif', fontSize: '16px' },
                editable: true,
            },
            {
                kind: 'spacing',
                section: 'spacing',
                name: 'sm',
                value: '8px',
                resolved: '8px',
                editable: true,
            },
            {
                kind: 'spacing',
                section: 'spacing',
                name: 'md',
                value: '16px',
                resolved: '16px',
                editable: true,
            },
            {
                kind: 'rounded',
                section: 'rounded',
                name: 'none',
                value: '0',
                resolved: '0',
                editable: true,
            },
            {
                kind: 'rounded',
                section: 'rounded',
                name: 'card',
                value: '12px',
                resolved: '12px',
                editable: true,
            },
            {
                kind: 'component',
                section: 'components',
                name: 'button-primary',
                fields: { backgroundColor: '{colors.accent}', rounded: '12px' },
                editable: true,
            },
            {
                kind: 'breakpoint',
                section: 'breakpoints',
                name: 'mobile',
                value: '600px',
                resolved: '600px',
                editable: true,
            },
        ]);
        expect(file!.tokens.find((token) => token.name === 'heading')!.yaml).toEqual(
            'typography:\n  heading:\n    fontFamily: Poppins\n    fontSize: 32px\n    fontWeight: 700\n    lineHeight: 1.2',
        );
        const button = file!.tokens.find((token) => token.name === 'button-primary')!;
        expect(button.resolvedFields).toEqual({ backgroundColor: '#1c1917', rounded: '12px' });
        expect(button.yaml).toEqual(
            "components:\n  button-primary:\n    backgroundColor: '{colors.accent}'\n    rounded: 12px",
        );
    });
    it('lists page-scoped DESIGN.md files with their own tokens', () => {
        const projectRoot = makeProject({ shop: '---\ncolors:\n  sale: "#e11d48"\n---\n' });
        const files = readDesignMdFiles(projectRoot);

        expect(files.map((file) => [file.designMdPath, file.label])).toEqual([
            ['DESIGN.md', 'Onsko'],
            ['src/pages/shop/DESIGN.md', 'Design System (shop)'],
        ]);
        expect(
            files[1]!.tokens.map((token) => `${token.kind}:${token.name}=${token.value}`),
        ).toEqual(['color:sale=#e11d48']);
    });
});

describe('applyDesignMdEdits', () => {
    it('writes a token that exists only in a page-scoped DESIGN.md', () => {
        const projectRoot = makeProject({ shop: '---\ncolors:\n  sale: "#e11d48"\n---\n' });
        const written = applyDesignMdEdits(projectRoot, [
            {
                designMdPath: 'src/pages/shop/DESIGN.md',
                tokens: [{ kind: 'color', name: 'sale', value: '#be123c' }],
            },
        ]);

        expect(written).toEqual(['src/pages/shop/DESIGN.md']);
        expect(
            fs.readFileSync(path.join(projectRoot, 'src/pages/shop/DESIGN.md'), 'utf-8'),
        ).toEqual('---\ncolors:\n  sale: "#be123c"\n---\n');
        expect(fs.readFileSync(path.join(projectRoot, 'DESIGN.md'), 'utf-8')).toEqual(
            fixture('input.DESIGN.md'),
        );
    });

    it('refuses paths that are not DESIGN.md files of the project, writing nothing', () => {
        const projectRoot = makeProject();
        expect(() =>
            applyDesignMdEdits(projectRoot, [
                edit({ tokens: [{ kind: 'color', name: 'bg-primary', value: '#000000' }] }),
                { designMdPath: '../DESIGN.md', tokens: [], instructions: 'x' },
            ]),
        ).toThrow('Not a DESIGN.md file of this project: ../DESIGN.md');
        expect(fs.readFileSync(path.join(projectRoot, 'DESIGN.md'), 'utf-8')).toEqual(
            fixture('input.DESIGN.md'),
        );
    });

    it('the add-menu catalog regenerated from DESIGN.md reflects the edit', async () => {
        const projectRoot = makeProject();
        applyDesignMdEdits(projectRoot, [
            edit({ tokens: [{ kind: 'color', name: 'bg-primary', value: '#f0ebe3' }] }),
        ]);
        await generateDesignSystemAgentKit({
            pluginName: 'design-system-validator',
            projectRoot,
            referencesDir: path.join(
                projectRoot,
                'agent-kit',
                'references',
                'design-system-validator',
            ),
            services: new Map(),
            force: false,
        });

        const catalog = yaml.load(
            fs.readFileSync(
                path.join(projectRoot, 'agent-kit/aiditor/add-menu/design-system.generated.yaml'),
                'utf-8',
            ),
        ) as { items: Array<{ id: string; prompt: string }> };
        const item = catalog.items.find((entry) => entry.id === 'design-system:color-bg-primary');
        expect(item!.prompt).toEqual(
            'Use color token "bg-primary" with value #f0ebe3 from DESIGN.md.',
        );
    });
});

/** PR #251 review: splices that corrupted DESIGN.md, broken files and non-plain tokens. */
describe('review fixes', () => {
    const shapes = () => fixture('shapes.DESIGN.md');
    const FONT_STACK =
        'Inter, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif';

    function frontmatterOf(content: string): any {
        return yaml.load(content.split('\n---\n')[0]!.replace(/^---\n/, ''));
    }

    it('keeps a long plain value on one line (no folding at 80 columns)', () => {
        const result = applyDesignMdEdit(
            shapes(),
            edit({
                tokens: [{ kind: 'typography', name: 'body', fields: { fontFamily: FONT_STACK } }],
            }),
        );
        expect(result).toEqual(fixture('expected-font-stack.DESIGN.md'));
        expect(frontmatterOf(result).typography.body).toEqual({
            fontFamily: FONT_STACK,
            fontSize: '16px',
        });
    });

    it('double-quotes a value with a comma inside a { … } map', () => {
        const result = applyDesignMdEdit(
            shapes(),
            edit({
                tokens: [
                    {
                        kind: 'typography',
                        name: 'inline',
                        fields: { fontFamily: 'Inter, sans-serif' },
                    },
                ],
            }),
        );
        expect(result).toEqual(fixture('expected-flow-comma.DESIGN.md'));
        expect(frontmatterOf(result).typography.inline).toEqual({
            fontFamily: 'Inter, sans-serif',
            fontSize: '16px',
        });
    });

    it('marks aliases, nested maps and {ref} typography as read-only, with a reason', () => {
        const projectRoot = makeProject({ shapes: shapes() });
        const file = readDesignMdFiles(projectRoot).find(
            (entry) => entry.designMdPath === 'src/pages/shapes/DESIGN.md',
        )!;
        expect(
            file.tokens
                .filter((token) => token.kind === 'color' || token.kind === 'typography')
                .map((token) => [token.kind, token.name, token.editable, !!token.readOnlyReason]),
        ).toEqual([
            ['color', 'base', true, false],
            ['color', 'primary', true, false],
            ['color', 'primary-alias', false, true],
            // `brand: { 500: …, 600: … }` is a one-level group (DL#273).
            ['color', 'brand.500', true, false],
            ['color', 'brand.600', true, false],
            ['typography', 'body', true, false],
            ['typography', 'inline', true, false],
            ['typography', 'ref', false, true],
        ]);
    });

    it('loads the other files when one DESIGN.md has invalid YAML; the broken one has no tokens', () => {
        const projectRoot = makeProject({ broken: fixture('invalid.DESIGN.md') });
        const files = readDesignMdFiles(projectRoot);
        expect(
            files.map((file) => [file.designMdPath, file.tokens.length > 0, !!file.error]),
        ).toEqual([
            ['DESIGN.md', true, false],
            ['src/pages/broken/DESIGN.md', false, true],
        ]);
        const broken = files[1]!;
        expect(broken.instructions).toEqual(
            '\n# Broken\n\nThe frontmatter above has an unterminated quote.\n',
        );
    });

    it('still saves instructions of a file whose frontmatter is invalid', () => {
        const projectRoot = makeProject({ broken: fixture('invalid.DESIGN.md') });
        applyDesignMdEdits(projectRoot, [
            edit({ designMdPath: 'src/pages/broken/DESIGN.md', instructions: '\n# Fixed later\n' }),
        ]);
        expect(
            fs.readFileSync(path.join(projectRoot, 'src/pages/broken/DESIGN.md'), 'utf-8'),
        ).toEqual(fixture('invalid.DESIGN.md').split('\n---\n')[0] + '\n---\n\n# Fixed later\n');
    });
});

/** DL#273: groups, every kind editable, metadata, rename / move / duplicate / delete. */
describe('board edits', () => {
    const board = () => fixture('board.DESIGN.md');

    it('edits a grouped color, motion and component fields (add / delete), name and description', () => {
        const result = applyDesignMdEdit(
            board(),
            edit({
                tokens: [
                    { kind: 'color', name: 'surface.base', value: '#f0ebe3' },
                    {
                        kind: 'animation',
                        section: 'motion',
                        name: 'quick',
                        fields: { duration: '150ms', delay: '20ms' },
                    },
                    {
                        kind: 'component',
                        name: 'button',
                        fields: { rounded: null, padding: '10px 20px' },
                    },
                ],
                meta: { name: 'Jay site', description: 'Warm, editorial.' },
            }),
        );
        expect(result).toEqual(fixture('expected-board-values.DESIGN.md'));
    });

    it('renames a token in place', () => {
        const result = applyDesignMdEdit(
            board(),
            edit({
                ops: [{ op: 'rename', kind: 'color', name: 'surface.raised', to: 'surface.card' }],
            }),
        );
        expect(result).toEqual(fixture('expected-board-rename.DESIGN.md'));
    });

    it('moves a token to another group (renaming the group key), dropping the emptied group', () => {
        const result = applyDesignMdEdit(
            board(),
            edit({
                ops: [{ op: 'rename', kind: 'color', name: 'brand.primary', to: 'accent.primary' }],
            }),
        );
        expect(result).toEqual(fixture('expected-board-move.DESIGN.md'));
    });

    it('duplicates a token next to the original', () => {
        const result = applyDesignMdEdit(
            board(),
            edit({
                ops: [
                    { op: 'duplicate', kind: 'color', name: 'surface.base', to: 'surface.sunken' },
                ],
            }),
        );
        expect(result).toEqual(fixture('expected-board-duplicate.DESIGN.md'));
    });

    it('deletes a token and its emptied group', () => {
        const result = applyDesignMdEdit(
            board(),
            edit({ ops: [{ op: 'delete', kind: 'color', name: 'brand.primary' }] }),
        );
        expect(result).toEqual(fixture('expected-board-delete.DESIGN.md'));
    });

    it('applies structural ops first, then value edits by the resulting names', () => {
        const result = applyDesignMdEdit(
            board(),
            edit({
                ops: [
                    { op: 'rename', kind: 'color', name: 'surface.raised', to: 'surface.card' },
                    { op: 'duplicate', kind: 'color', name: 'surface.card', to: 'surface.raised' },
                ],
                tokens: [
                    { kind: 'color', name: 'surface.card', value: '#fefefe' },
                    { kind: 'color', name: 'surface.raised', value: '#eeeeee' },
                ],
            }),
        );
        const frontmatter = yaml.load(result.split('\n---\n')[0]!.replace(/^---\n/, '')) as any;
        expect(frontmatter.colors.surface).toEqual({
            base: '#f9f5f2',
            card: '#fefefe',
            raised: '#eeeeee',
        });
    });

    it('rejects a rename onto an existing token, an invalid name and a second group level', () => {
        const op = (to: string) => () =>
            applyDesignMdEdit(
                board(),
                edit({ ops: [{ op: 'rename', kind: 'color', name: 'text', to }] }),
            );
        expect(op('surface.base')).toThrow('colors.surface.base already exists');
        expect(op('bad name')).toThrow('Invalid token name "bad name"');
        expect(op('a.b.c')).toThrow('Invalid token name "a.b.c"');
    });

    it('reads groups, sections and the YAML snippet of a grouped token', () => {
        const projectRoot = makeProject({ board: board() });
        const file = readDesignMdFiles(projectRoot).find(
            (entry) => entry.designMdPath === 'src/pages/board/DESIGN.md',
        )!;
        expect(
            file.tokens.map((token) => [token.section, token.name, token.group ?? null]),
        ).toEqual([
            ['colors', 'surface.base', 'surface'],
            ['colors', 'surface.raised', 'surface'],
            ['colors', 'brand.primary', 'brand'],
            ['colors', 'text', null],
            ['typography', 'body', null],
            ['motion', 'quick', null],
            ['components', 'button', null],
        ]);
        expect(file.tokens[0]!.yaml).toEqual("colors:\n  surface:\n    base: '#f9f5f2' # page");
        // A map token followed by a sibling: the snippet stops at its own last line.
        expect(file.tokens.find((token) => token.name === 'surface.raised')!.yaml).toEqual(
            "colors:\n  surface:\n    raised: '#ffffff'",
        );
    });
});
