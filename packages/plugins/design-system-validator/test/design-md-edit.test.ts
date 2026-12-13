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
                        typography: { fontFamily: 'Lora', fontWeight: '600' },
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
                tokens: [{ kind: 'typography', name: 'body', typography: { fontWeight: '500' } }],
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
    it('reads raw token values, typography fields and the body', () => {
        const projectRoot = makeProject();
        const [file] = readDesignMdFiles(projectRoot);

        expect(file!.designMdPath).toEqual('DESIGN.md');
        expect(file!.label).toEqual('Onsko');
        expect(file!.instructions).toEqual(
            '\n# Onsko design system\n\nUse warm neutrals. Never use pure black.\n',
        );
        const editable = file!.tokens
            .filter((token) => token.editable)
            .map(({ kind, name, value, typography }) => ({ kind, name, value, typography }));
        expect(editable).toEqual([
            { kind: 'color', name: 'bg-primary', value: '#faf7f2', typography: undefined },
            { kind: 'color', name: 'bg-surface', value: '#ffffff', typography: undefined },
            { kind: 'color', name: 'text-primary', value: '#1c1917', typography: undefined },
            {
                kind: 'color',
                name: 'accent',
                value: '{colors.text-primary}',
                typography: undefined,
            },
            {
                kind: 'typography',
                name: 'heading',
                value: undefined,
                typography: {
                    fontFamily: 'Poppins',
                    fontSize: '32px',
                    fontWeight: '700',
                    lineHeight: '1.2',
                },
            },
            {
                kind: 'typography',
                name: 'body',
                value: undefined,
                typography: { fontFamily: 'Inter, sans-serif', fontSize: '16px' },
            },
            { kind: 'spacing', name: 'sm', value: '8px', typography: undefined },
            { kind: 'spacing', name: 'md', value: '16px', typography: undefined },
            { kind: 'rounded', name: 'none', value: '0', typography: undefined },
            { kind: 'rounded', name: 'card', value: '12px', typography: undefined },
        ]);
        const readOnly = file!.tokens
            .filter((token) => !token.editable)
            .map(({ kind, name, value }) => ({ kind, name, value }));
        expect(readOnly).toEqual([
            { kind: 'breakpoint', name: 'mobile', value: '600px' },
            {
                kind: 'component',
                name: 'button-primary',
                value: 'backgroundColor: {colors.accent}; rounded: 12px',
            },
        ]);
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
                tokens: [
                    { kind: 'typography', name: 'body', typography: { fontFamily: FONT_STACK } },
                ],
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
                        typography: { fontFamily: 'Inter, sans-serif' },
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
            ['color', 'brand', false, true],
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
