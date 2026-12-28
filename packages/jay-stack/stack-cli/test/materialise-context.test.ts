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
});
