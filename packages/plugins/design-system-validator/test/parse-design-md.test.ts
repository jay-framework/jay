import { describe, it, expect } from 'vitest';
import { parseDesignMd } from '../lib/parse-design-md.js';
import fs from 'node:fs';
import path from 'node:path';

const basicDesign = fs.readFileSync(path.join(__dirname, 'fixtures/basic/DESIGN.md'), 'utf-8');

const componentDesign = fs.readFileSync(
    path.join(__dirname, 'fixtures/components/DESIGN.md'),
    'utf-8',
);

describe('parseDesignMd', () => {
    it('parses colors', () => {
        const tokens = parseDesignMd(basicDesign)!;
        expect(tokens.colors.primary).toEqual('#2563eb');
        expect(tokens.colors.error).toEqual('#dc2626');
    });

    it('parses typography', () => {
        const tokens = parseDesignMd(basicDesign)!;
        expect(tokens.typography['headline-lg']).toEqual({
            fontFamily: 'Inter',
            fontSize: '2.5rem',
            fontWeight: 700,
            lineHeight: 1.2,
        });
    });

    it('parses spacing as string values', () => {
        const tokens = parseDesignMd(basicDesign)!;
        expect(tokens.spacing.md).toEqual('1rem');
        expect(tokens.spacing.xs).toEqual('0.25rem');
    });

    it('parses rounded', () => {
        const tokens = parseDesignMd(basicDesign)!;
        expect(tokens.rounded.md).toEqual('0.5rem');
        expect(tokens.rounded.full).toEqual('9999px');
    });

    it('parses rules', () => {
        const tokens = parseDesignMd(basicDesign)!;
        expect(tokens.rules['max-font-weights']).toEqual(3);
        expect(tokens.rules['max-primary-buttons']).toEqual(1);
        expect(tokens.rules['require-contrast-aa']).toEqual(true);
    });

    it('resolves {token} references in components', () => {
        const tokens = parseDesignMd(componentDesign)!;
        expect(tokens.components['button-primary'].backgroundColor).toEqual('#2563eb');
        expect(tokens.components['button-primary'].textColor).toEqual('#ffffff');
        expect(tokens.components['button-primary'].rounded).toEqual('0.5rem');
        expect(tokens.components['button-primary'].padding).toEqual('0.5rem 1rem');
    });

    it('parses jay: component specs', () => {
        const tokens = parseDesignMd(componentDesign)!;
        expect(tokens.components['jay:product-card']).toBeDefined();
        expect(tokens.components['jay:product-card'].backgroundColor).toEqual('#f8fafc');
    });

    it('returns null for no frontmatter', () => {
        expect(parseDesignMd('# Just markdown')).toEqual(null);
    });

    it('returns null for empty frontmatter', () => {
        expect(parseDesignMd('---\n---\n# Empty')).toEqual(null);
    });

    it('returns empty sections for missing keys', () => {
        const tokens = parseDesignMd('---\nname: Minimal\n---\n# Minimal')!;
        expect(tokens.name).toEqual('Minimal');
        expect(tokens.colors).toEqual({});
        expect(tokens.typography).toEqual({});
        expect(tokens.spacing).toEqual({});
    });
});

/** DL#273: spec groups (one level and deeper), references in every section, `motion`. */
describe('parseDesignMd — groups and references', () => {
    const grouped = fs.readFileSync(path.join(__dirname, 'fixtures/grouped/DESIGN.md'), 'utf-8');

    it('flattens groups to dot paths and records each token group', () => {
        const tokens = parseDesignMd(grouped)!;
        expect(Object.keys(tokens.colors)).toEqual([
            'surface.base',
            'surface.raised',
            'brand.primary',
            'brand.hover',
            'text',
            'link',
            'loop-a',
            'loop-b',
            'missing',
            'whole-group',
        ]);
        expect(Object.keys(tokens.typography)).toEqual(['heading.h1', 'body']);
        expect(tokens.spacing).toEqual({ md: '16px', 'scale.lg': '24px' });
        expect(tokens.groups).toEqual({
            'colors.surface.base': 'surface',
            'colors.surface.raised': 'surface',
            'colors.brand.primary': 'brand',
            'colors.brand.hover': 'brand',
            'typography.heading.h1': 'heading',
            'spacing.scale.lg': 'scale',
        });
    });

    it('resolves references in every section, following chains', () => {
        const tokens = parseDesignMd(grouped)!;
        expect(tokens.colors['brand.hover']).toEqual('#e2552d');
        expect(tokens.colors.link).toEqual('#e2552d');
        expect(tokens.typography.body).toEqual({ fontFamily: 'Inter', fontSize: '16px' });
        expect(tokens.rounded.card).toEqual('12px');
        expect(tokens.components.button).toEqual({
            backgroundColor: '#e2552d',
            typography: '{typography.body}',
        });
        expect(tokens.rawComponents.button.backgroundColor).toEqual('{colors.brand.primary}');
    });

    it('records unknown, cyclic and group references and leaves them as written', () => {
        const tokens = parseDesignMd(grouped)!;
        expect(tokens.colors.missing).toEqual('{colors.nope}');
        expect(tokens.refProblems).toEqual([
            // Reported with the reference written at that token, not the chain link that closed the loop.
            { path: 'colors.loop-a', ref: '{colors.loop-b}', reason: 'cycle' },
            { path: 'colors.loop-b', ref: '{colors.loop-a}', reason: 'cycle' },
            { path: 'colors.missing', ref: '{colors.nope}', reason: 'unknown' },
            { path: 'colors.whole-group', ref: '{colors.surface}', reason: 'group' },
        ]);
    });

    it('reads the spec motion section (timingFunction as easing) and description', () => {
        const tokens = parseDesignMd(grouped)!;
        expect(tokens.animations.quick).toEqual({
            duration: '100ms',
            easing: 'cubic-bezier(0.2, 0, 0, 1)',
            delay: '20ms',
        });
        expect(tokens.description).toEqual('Grouped tokens with references.');
    });
});
