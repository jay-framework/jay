import { describe, it, expect } from 'vitest';
import path from 'path';
import { buildMaterialiseContext } from '../lib/materialise-context';

const pageDir = '/project/src/pages';

function page(headImports: string): string {
    return `<html><head>${headImports}</head><body><div></div></body></html>`;
}

function template(headImports: string): string {
    return `<html><head>${headImports}</head><body><div></div></body></html>`;
}

function contextFor(pageHtml: string, files: Record<string, string>) {
    return buildMaterialiseContext(pageDir, pageHtml, (absPath) => files[absPath]);
}

describe('buildMaterialiseContext (DL#289)', () => {
    const cartTemplateA = path.resolve(pageDir, 'header-a.jay-html');
    const cartTemplateB = path.resolve(pageDir, 'header-b.jay-html');

    it('should dedupe a template plugin import the page declares with the same as= alias', () => {
        const aliasedCart =
            '<script type="application/jay-headless" plugin="@acme/cart" contract="cart-indicator" as="mini-cart"></script>';
        const context = contextFor(page(aliasedCart), { [cartTemplateA]: template(aliasedCart) });

        context.options.loadTemplate(cartTemplateA);

        expect(context.errors).toEqual([]);
        expect(context.warnings).toEqual([]);
        expect(context.nestedImports()).toEqual([]);
    });

    it('should warn when two templates import the same plugin contract with different props', () => {
        const cart = (props: string) =>
            `<script type="application/jay-headless" plugin="@acme/cart" contract="cart-indicator">\n${props}\n</script>`;
        const context = contextFor(page(''), {
            [cartTemplateA]: template(cart('size: small')),
            [cartTemplateB]: template(cart('size: large')),
        });

        context.options.loadTemplate(cartTemplateA);
        context.options.loadTemplate(cartTemplateB);

        expect(context.errors).toEqual([]);
        expect(context.warnings).toEqual([
            '<jay:cart-indicator> is imported by ./header-b.jay-html and ./header-a.jay-html with different props; the page keeps the props from ./header-a.jay-html',
        ]);
        expect(context.nestedImports().map((imp) => imp.body.trim())).toEqual(['size: small']);
    });

    /**
     * Review finding (DL#289 round 1): before DL#289 every page import with template= seeded the
     * template map, keyed or not. Expected: a keyed page import with template= still resolves.
     */
    it('should resolve the template of a keyed page import with template=', () => {
        const contractPath = path.resolve(pageDir, 'hero.jay-contract');
        const keyed =
            '<script type="application/jay-headless" contract="./hero.jay-contract" key="hero" template="./hero.jay-html"></script>';
        const context = contextFor(page(keyed), { [contractPath]: 'name: Hero\n' });

        expect(context.errors).toEqual([]);
        expect(context.options.resolveTemplate('hero')).toEqual(
            path.resolve(pageDir, 'hero.jay-html'),
        );
    });

    it("should report a page's own local contract that cannot be read", () => {
        const missing =
            '<script type="application/jay-headless" contract="./missing.jay-contract"></script>';
        const context = contextFor(page(missing), {});

        expect(context.errors).toEqual([
            'cannot read contract ./missing.jay-contract imported by the page',
        ]);
    });

    /** Review finding: a path into a dot-folder (".hidden/x") was emitted without the "./" prefix. */
    it('should prefix a re-based path into a dot-folder with ./', () => {
        const headerTemplate = path.resolve(pageDir, 'header.jay-html');
        const badgeContract = path.resolve(pageDir, '.hidden/badge.jay-contract');
        const badge =
            '<script type="application/jay-headless" contract="./.hidden/badge.jay-contract"></script>';
        const context = contextFor(page(''), {
            [headerTemplate]: template(badge),
            [badgeContract]: 'name: Badge\n',
        });

        context.options.loadTemplate(headerTemplate);

        expect(context.errors).toEqual([]);
        expect(context.nestedImports()[0].attributes).toContainEqual([
            'contract',
            './.hidden/badge.jay-contract',
        ]);
    });
});
