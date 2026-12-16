import { parse } from 'node-html-parser';
import { describe, it, expect, afterEach } from 'vitest';
import { validate } from '../../lib/validators/seo-validator.js';
import type {
    JayHtmlValidationContext,
    JayHtmlHeadMeta,
    TemplatePart,
} from '@jay-framework/compiler-shared';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function s(value: string): TemplatePart[] {
    return [{ kind: 'static', value }];
}

const completeHead: JayHtmlHeadMeta = {
    title: s('Test Page'),
    meta: [{ name: 'description', content: s('Test description') }],
    links: [{ rel: 'canonical', href: s('https://example.com/test') }],
};

function makeContext(
    html: string,
    options: { wrapInMain?: boolean; head?: JayHtmlHeadMeta; filePath?: string } = {},
): JayHtmlValidationContext {
    const { wrapInMain = true, head = completeHead, filePath = 'test/page.jay-html' } = options;
    const wrapped = wrapInMain ? `<main>${html}</main>` : html;
    return {
        body: parse(wrapped),
        filePath,
        projectRoot: '/test',
        headlessImports: [],
        head,
    };
}

function makeComponentContext(html: string): JayHtmlValidationContext {
    return makeContext(html, {
        wrapInMain: false,
        filePath: 'src/components/site-header/site-header.jay-html',
        head: undefined,
    });
}

describe('seo-validator', () => {
    describe('img alt attribute', () => {
        it('flags img without alt', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><img src="photo.jpg" width="100" height="100" loading="eager" fetchpriority="high" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    element: '<img>',
                    attribute: 'alt',
                }),
            ]);
        });

        it('passes img with alt', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><img src="photo.jpg" alt="A photo" width="100" height="100" loading="eager" fetchpriority="high" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes img with empty alt (decorative)', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><img src="bg.jpg" alt="" width="100" height="100" loading="eager" fetchpriority="high" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('anchor text', () => {
        it('flags empty anchor without aria-label', async () => {
            const ctx = makeContext('<div><h1>Title</h1><a href="/about"></a></div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    element: '<a>',
                }),
            ]);
        });

        it('passes anchor with text', async () => {
            const ctx = makeContext('<div><h1>Title</h1><a href="/about">About us</a></div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes empty anchor with aria-label', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><a href="/home" aria-label="Go home"></a></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes anchor containing img', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><a href="/"><img src="logo.png" alt="Home" width="50" height="50" loading="eager" fetchpriority="high" /></a></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('heading hierarchy', () => {
        it('flags missing h1', async () => {
            const ctx = makeContext('<div><h2>Subtitle</h2><p>Content</p></div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    element: '<h1>',
                    message: expect.stringContaining('no <h1>'),
                }),
            ]);
        });

        it('flags multiple h1 elements', async () => {
            const ctx = makeContext('<div><h1>First</h1><h1>Second</h1></div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    message: expect.stringContaining('2 <h1>'),
                }),
            ]);
        });

        it('flags skipped heading levels', async () => {
            const ctx = makeContext('<div><h1>Title</h1><h3>Skipped h2</h3></div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    message: expect.stringContaining('h1> followed by <h3'),
                }),
            ]);
        });

        it('passes proper heading hierarchy', async () => {
            const ctx = makeContext('<div><h1>Title</h1><h2>Section</h2><h3>Sub</h3></div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('image dimensions (CLS)', () => {
        it('flags img without width/height', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><img src="photo.jpg" alt="photo" loading="eager" fetchpriority="high" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    element: '<img>',
                    attribute: 'width',
                    message: expect.stringContaining('CLS'),
                }),
            ]);
        });

        it('passes img with width and height', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><img src="photo.jpg" alt="photo" width="800" height="600" loading="eager" fetchpriority="high" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes img with inline style dimensions', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><img src="photo.jpg" alt="photo" style="width: 100%; height: auto;" loading="eager" fetchpriority="high" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes img with srcset (responsive)', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><img src="photo.jpg" alt="photo" srcset="photo-400.jpg 400w, photo-800.jpg 800w" sizes="(max-width: 600px) 400px, 800px" loading="eager" fetchpriority="high" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('image lazy loading', () => {
        it('flags img without loading attribute', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><img src="photo.jpg" alt="photo" width="100" height="100" fetchpriority="high" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    element: '<img>',
                    attribute: 'loading',
                }),
            ]);
        });

        it('passes img with loading="lazy"', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><img src="photo.jpg" alt="photo" width="100" height="100" loading="lazy" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes img with loading="eager"', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><img src="hero.jpg" alt="hero" width="1200" height="600" loading="eager" fetchpriority="high" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('fetchpriority', () => {
        it('flags page with large images but no fetchpriority="high"', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><img src="photo.jpg" alt="photo" width="800" height="600" loading="eager" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    element: '<img>',
                    attribute: 'fetchpriority',
                    message: expect.stringContaining('fetchpriority'),
                }),
            ]);
        });

        it('passes when an image has fetchpriority="high"', async () => {
            const ctx = makeContext(
                '<div><h1>Title</h1><img src="photo.jpg" alt="photo" width="100" height="100" loading="eager" fetchpriority="high" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('does not flag pages with no images', async () => {
            const ctx = makeContext('<div><h1>Title</h1><p>No images here</p></div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('main landmark', () => {
        it('flags page without main element', async () => {
            const ctx = makeContext('<div><h1>Title</h1><p>Content</p></div>', {
                wrapInMain: false,
            });
            const findings = await validate(ctx);
            expect(findings).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        severity: 'warning',
                        element: '<main>',
                        message: expect.stringContaining('no <main>'),
                    }),
                ]),
            );
        });

        it('passes page with main element', async () => {
            const ctx = makeContext('<div><h1>Title</h1><p>Content</p></div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('markdown twin landmarks (DL#257)', () => {
        const page = (html: string) => makeContext(html, { wrapInMain: false });
        const elements = (findings: Awaited<ReturnType<typeof validate>>) =>
            findings.map((f) => `${f.severity} ${f.element} ${f.attribute ?? ''}`.trim());

        it('says the markdown twin repeats the chrome when there is no <main>', async () => {
            const findings = await validate(page('<div><h1>Title</h1></div>'));
            expect(findings.map((f) => f.message)).toEqual([
                "Page has no <main> landmark — helps search engines identify primary content, and without it the page's markdown twin holds the whole page, menu and footer included",
            ]);
        });

        it('warns on more than one <main>', async () => {
            const findings = await validate(
                page('<div><main><h1>A</h1></main><main>B</main></div>'),
            );
            expect(findings.map((f) => f.message)).toEqual([
                'Page has 2 <main> elements — HTML allows one visible <main>',
            ]);
        });

        it('warns on <main> under if or forEach', async () => {
            const findings = await validate(
                page('<div><div if="ready"><main><h1>A</h1></main></div></div>'),
            );
            expect(elements(findings)).toEqual(['warning <main>']);
            expect(findings[0].message).toEqual(
                '<main> is inside an if/forEach — when it is not rendered, the page markdown twin is empty',
            );
        });

        it('warns on unmarked <aside> outside <main>, once per page', async () => {
            const findings = await validate(
                page(
                    '<div><main><h1>A</h1><aside>toc</aside></main><aside>x</aside><aside>y</aside></div>',
                ),
            );
            expect(elements(findings)).toEqual(['warning <aside> jay-markdown']);
            expect(findings[0].message).toEqual(
                '2 <aside> elements outside <main> have no jay-markdown mark — included in the page markdown twin by default',
            );
        });

        it('accepts marked <aside> elements', async () => {
            const findings = await validate(
                page(
                    '<div><main><h1>A</h1></main><aside jay-markdown="include">bio</aside><aside jay-markdown="exclude">ad</aside></div>',
                ),
            );
            expect(findings).toEqual([]);
        });

        it('errors on an invalid jay-markdown value', async () => {
            const findings = await validate(
                makeContext('<h1>A</h1><div jay-markdown="hide">x</div>'),
            );
            expect(elements(findings)).toEqual(['error <div> jay-markdown']);
            expect(findings[0].message).toEqual('Invalid jay-markdown="hide" on <div>');
        });
    });

    describe('head metadata', () => {
        it('flags missing title', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: undefined,
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    element: '<title>',
                }),
            ]);
        });

        it('suppresses missing title when component provides it', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: undefined,
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [],
                },
            });
            ctx.headlessImports = [
                { contractName: 'product-page', providedHeadTags: ['title', 'meta:description'] },
            ];
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('flags missing meta description', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: { title: s('Page'), meta: [], links: [] },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    element: '<meta>',
                    message: expect.stringContaining('description'),
                }),
            ]);
        });

        it('flags relative canonical URL', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: s('Page'),
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [{ rel: 'canonical', href: s('/products') }],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    message: expect.stringContaining('absolute'),
                }),
            ]);
        });

        it('passes absolute canonical URL', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: s('Page'),
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [{ rel: 'canonical', href: s('https://example.com/products') }],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('skips canonical check when href has binding', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: s('Page'),
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [
                        {
                            rel: 'canonical',
                            href: [
                                { kind: 'binding', value: 'siteUrl' },
                                { kind: 'static', value: '/products' },
                            ],
                        },
                    ],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('does not warn when canonical is absent', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: s('Page'),
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('flags noindex in robots meta', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: s('Page'),
                    meta: [
                        { name: 'description', content: s('Desc') },
                        { name: 'robots', content: s('noindex, nofollow') },
                    ],
                    links: [],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    message: expect.stringContaining('noindex'),
                }),
            ]);
        });

        it('passes with complete head metadata', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('clean page', () => {
        it('returns no findings for well-structured page', async () => {
            const ctx = makeContext(
                `<div>
                    <h1>Product Page</h1>
                    <img src="hero.jpg" alt="Hero image" width="1200" height="600" loading="eager" fetchpriority="high" />
                    <h2>Details</h2>
                    <a href="/more">Learn more</a>
                    <h3>Specs</h3>
                    <p>Some content</p>
                </div>`,
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('CSS @import external URL', () => {
        it('flags @import url() with https', async () => {
            const ctx = makeContext(
                `<style>@import url('https://fonts.googleapis.com/css2?family=Inter');</style>
                <h1>Title</h1>`,
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([
                {
                    severity: 'warning',
                    message:
                        'CSS @import of external URL "https://fonts.googleapis.com/css2?family=Inter" creates a chained blocking request that delays page rendering',
                    suggestion:
                        'Move this to a <link rel="stylesheet" href="..."> tag in the HTML <head> instead. This allows the browser preload scanner to discover both resources in parallel. If intentional, suppress with seo: { allow-css-import: true } in <script type="application/jay-validations">. See agent-kit/designer/validation-guide.md',
                    element: '<style>',
                },
            ]);
        });

        it('flags @import string with http', async () => {
            const ctx = makeContext(
                `<style>@import 'http://example.com/styles.css';</style>
                <h1>Title</h1>`,
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([
                {
                    severity: 'warning',
                    message:
                        'CSS @import of external URL "http://example.com/styles.css" creates a chained blocking request that delays page rendering',
                    suggestion:
                        'Move this to a <link rel="stylesheet" href="..."> tag in the HTML <head> instead. This allows the browser preload scanner to discover both resources in parallel. If intentional, suppress with seo: { allow-css-import: true } in <script type="application/jay-validations">. See agent-kit/designer/validation-guide.md',
                    element: '<style>',
                },
            ]);
        });

        it('does not flag relative @import', async () => {
            const ctx = makeContext(
                `<style>@import './reset.css'; @import '../tokens/colors.css';</style>
                <h1>Title</h1>`,
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('flags @import in linked CSS files', async () => {
            const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-test-'));
            const cssContent = `@import url('https://fonts.googleapis.com/css2?family=Inter');\nbody { margin: 0; }`;
            fs.writeFileSync(path.join(tmpDir, 'theme.css'), cssContent, 'utf-8');

            const ctx: JayHtmlValidationContext = {
                body: parse(
                    `<main><link rel="stylesheet" href="./theme.css"><h1>Title</h1></main>`,
                ),
                filePath: 'page.jay-html',
                projectRoot: tmpDir,
                headlessImports: [],
                head: completeHead,
            };

            const findings = await validate(ctx);
            expect(findings).toEqual([
                {
                    severity: 'warning',
                    message:
                        'CSS @import of external URL "https://fonts.googleapis.com/css2?family=Inter" creates a chained blocking request that delays page rendering',
                    suggestion:
                        'Move this to a <link rel="stylesheet" href="..."> tag in the HTML <head> instead. This allows the browser preload scanner to discover both resources in parallel. If intentional, suppress with seo: { allow-css-import: true } in <script type="application/jay-validations">. See agent-kit/designer/validation-guide.md',
                    element: '<link href="./theme.css">',
                },
            ]);

            fs.rmSync(tmpDir, { recursive: true, force: true });
        });
    });

    describe('external stylesheet preconnect', () => {
        it('flags external stylesheet without preconnect', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: s('Page'),
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [
                        {
                            rel: 'stylesheet',
                            href: s('https://fonts.googleapis.com/css2?family=Inter&display=swap'),
                        },
                    ],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    message: expect.stringContaining('preconnect'),
                }),
            ]);
        });

        it('passes when preconnect exists for external stylesheet', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: s('Page'),
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [
                        { rel: 'preconnect', href: s('https://fonts.googleapis.com') },
                        {
                            rel: 'stylesheet',
                            href: s('https://fonts.googleapis.com/css2?family=Inter&display=swap'),
                        },
                    ],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('does not flag local stylesheets', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: s('Page'),
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [{ rel: 'stylesheet', href: s('/styles/theme.css') }],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('font display=swap', () => {
        it('flags Google Fonts URL without display=swap', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: s('Page'),
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [
                        { rel: 'preconnect', href: s('https://fonts.googleapis.com') },
                        {
                            rel: 'stylesheet',
                            href: s('https://fonts.googleapis.com/css2?family=Inter'),
                        },
                    ],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    message: expect.stringContaining('display=swap'),
                }),
            ]);
        });

        it('passes Google Fonts URL with display=swap', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: s('Page'),
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [
                        { rel: 'preconnect', href: s('https://fonts.googleapis.com') },
                        {
                            rel: 'stylesheet',
                            href: s('https://fonts.googleapis.com/css2?family=Inter&display=swap'),
                        },
                    ],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('flags Typekit URL without display=swap', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: s('Page'),
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [
                        { rel: 'preconnect', href: s('https://use.typekit.net') },
                        {
                            rel: 'stylesheet',
                            href: s('https://use.typekit.net/abc123.css'),
                        },
                    ],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    message: expect.stringContaining('display=swap'),
                }),
            ]);
        });

        it('does not flag non-font external stylesheets for display=swap', async () => {
            const ctx = makeContext('<div><h1>Title</h1></div>', {
                head: {
                    title: s('Page'),
                    meta: [{ name: 'description', content: s('Desc') }],
                    links: [
                        { rel: 'preconnect', href: s('https://cdn.example.com') },
                        {
                            rel: 'stylesheet',
                            href: s('https://cdn.example.com/styles.css'),
                        },
                    ],
                },
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('component detection (DL#170)', () => {
        it('skips h1 check for components', async () => {
            const ctx = makeComponentContext('<div><h3>Section</h3></div>');
            const findings = await validate(ctx);
            expect(findings.find((f) => f.message.includes('<h1>'))).toBeUndefined();
        });

        it('skips main landmark check for components', async () => {
            const ctx = makeComponentContext('<div><h1>Header</h1></div>');
            const findings = await validate(ctx);
            expect(findings.find((f) => f.message.includes('<main>'))).toBeUndefined();
        });

        it('skips title check for components', async () => {
            const ctx = makeComponentContext('<div>Content</div>');
            const findings = await validate(ctx);
            expect(findings.find((f) => f.message.includes('<title>'))).toBeUndefined();
        });

        it('skips meta description check for components', async () => {
            const ctx = makeComponentContext('<div>Content</div>');
            const findings = await validate(ctx);
            expect(
                findings.find((f) => f.message.includes('meta name="description"')),
            ).toBeUndefined();
        });

        it('skips fetchpriority check for components', async () => {
            const ctx = makeComponentContext(
                '<div><img src="icon.png" alt="icon" width="20" height="20" loading="lazy" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings.find((f) => f.message.includes('fetchpriority'))).toBeUndefined();
        });

        it('still checks img alt for components', async () => {
            const ctx = makeComponentContext(
                '<div><img src="photo.jpg" width="100" height="100" loading="lazy" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings.find((f) => f.message.includes('alt'))).toBeDefined();
        });
    });

    describe('fetchpriority with no large images (DL#170)', () => {
        it('does not warn when page has no images', async () => {
            const ctx = makeContext('<div><h1>Text Only Page</h1><p>Content</p></div>');
            const findings = await validate(ctx);
            expect(findings.find((f) => f.message.includes('fetchpriority'))).toBeUndefined();
        });

        it('does not warn when page has only video', async () => {
            const ctx = makeContext(
                '<div><h1>Video Page</h1><video autoplay muted><source src="hero.mp4" /></video></div>',
            );
            const findings = await validate(ctx);
            expect(findings.find((f) => f.message.includes('fetchpriority'))).toBeUndefined();
        });

        it('does not warn when page has only small images', async () => {
            const ctx = makeContext(
                '<div><h1>Page</h1><img src="icon.png" alt="icon" width="20" height="20" loading="lazy" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings.find((f) => f.message.includes('fetchpriority'))).toBeUndefined();
        });

        it('warns when page has large image without fetchpriority', async () => {
            const ctx = makeContext(
                '<div><h1>Page</h1><img src="hero.jpg" alt="hero" width="800" height="600" loading="eager" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings.find((f) => f.message.includes('fetchpriority'))).toBeDefined();
        });

        it('warns when image has no dimensions (assumed large)', async () => {
            const ctx = makeContext(
                '<div><h1>Page</h1><img src="photo.jpg" alt="photo" loading="eager" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings.find((f) => f.message.includes('fetchpriority'))).toBeDefined();
        });
    });

    describe('lazy images and LCP (DL#274)', () => {
        const lazyHighTag =
            '<img src="photo.jpg" alt="photo" width="800" height="600" loading="lazy" fetchpriority="high" />';

        function lazyHighFinding(imgTag: string) {
            return {
                severity: 'warning',
                message: `Image has both fetchpriority="high" and loading="lazy": ${imgTag}`,
                suggestion:
                    'Use fetchpriority="high" only on the above-the-fold LCP image, with loading="eager". ' +
                    'Below-the-fold images keep loading="lazy" and no fetchpriority. ' +
                    'If intentional, suppress with seo: { allow-lazy-fetchpriority: true } in <script type="application/jay-validations">. ' +
                    'See agent-kit/designer/validation-guide.md',
                element: imgTag,
                attribute: 'fetchpriority',
            };
        }

        it('does not warn about LCP when every large image is lazy', async () => {
            const ctx = makeContext(
                '<div><h1>Page</h1><img src="hero.jpg" alt="hero" width="800" height="600" loading="lazy" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('does not warn about LCP for a lazy image with no dimensions', async () => {
            const ctx = makeContext(
                '<div><h1>Page</h1><img src="photo.jpg" alt="photo" srcset="photo-400.jpg 400w" sizes="400px" loading="lazy" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('still warns about LCP for an eager large image without fetchpriority', async () => {
            const ctx = makeContext(
                '<div><h1>Page</h1><img src="hero.jpg" alt="hero" width="800" height="600" loading="eager" /></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    element: '<img>',
                    attribute: 'fetchpriority',
                    message:
                        'No image has fetchpriority="high" — the LCP image should be prioritized',
                }),
            ]);
        });

        it('warns when one image has fetchpriority="high" and loading="lazy"', async () => {
            const ctx = makeContext(`<div><h1>Page</h1>${lazyHighTag}</div>`);
            const findings = await validate(ctx);
            expect(findings).toEqual([
                lazyHighFinding(
                    '<img src="photo.jpg" alt="photo" width="800" height="600" loading="lazy" fetchpriority="high" >',
                ),
            ]);
        });

        it('suppresses the lazy + fetchpriority warning with allow-lazy-fetchpriority', async () => {
            const ctx: JayHtmlValidationContext = {
                ...makeContext(`<div><h1>Page</h1>${lazyHighTag}</div>`),
                validationOverrides: { seo: { 'allow-lazy-fetchpriority': true } },
            };
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes the AIditor below-the-fold gallery (8 lazy 600x600 images)', async () => {
            const items = Array.from(
                { length: 8 },
                (_, i) =>
                    `<li><img src="/p/${i}.jpg" alt="Product ${i}" width="600" height="600" loading="lazy" /></li>`,
            ).join('');
            const ctx = makeContext(`<div><h1>Products</h1><ul>${items}</ul></div>`);
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });
});

/** Design Log #249 — content-visibility: auto needs contain-intrinsic-size. */
describe('content-visibility-without-intrinsic-size', () => {
    function cssFindings(css: string, suppressed = false) {
        const ctx: JayHtmlValidationContext = {
            ...makeContext('<h1>Title</h1>'),
            css,
            validationOverrides: suppressed
                ? { seo: { 'allow-content-visibility-without-size': true } }
                : undefined,
        };
        const findings = validate(ctx) as Awaited<ReturnType<typeof validate>>;
        return findings.filter((f) => f.message.includes('content-visibility'));
    }

    function expected(selector: string) {
        return {
            severity: 'warning',
            message: `content-visibility-without-intrinsic-size: ${selector} uses content-visibility: auto without contain-intrinsic-size — scrollbar jumps and layout shift`,
            suggestion:
                'Add contain-intrinsic-size: auto <px>. ' +
                'Suppress with seo: { allow-content-visibility-without-size: true } in <script type="application/jay-validations">. ' +
                'See agent-kit/designer/jay-html-styling.md',
        };
    }

    it('flags content-visibility: auto with no intrinsic size', () => {
        expect(cssFindings('.a{content-visibility:auto}')).toEqual([expected('.a')]);
    });

    it.each([
        '.a{content-visibility:auto;contain-intrinsic-size:auto 300px}',
        '.a{content-visibility:auto;contain-intrinsic-block-size:300px}',
        '.a{content-visibility:var(--cv)}',
        ':root{--cv: auto}',
        '.a{content-visibility:visible}',
    ])('does not flag %s', (css) => {
        expect(cssFindings(css)).toEqual([]);
    });

    it('flags rules nested in @media', () => {
        expect(
            cssFindings('@media (min-width:600px){ .list > li { content-visibility: auto; } }'),
        ).toEqual([expected('.list > li')]);
    });

    it('is not unbalanced by braces in CSS strings or comments', () => {
        expect(cssFindings('.a{content:"}"} /* } */ .b{content-visibility:auto}')).toEqual([
            expected('.b'),
        ]);
    });

    it('matches property names and values case-insensitively', () => {
        expect(cssFindings('.A{CONTENT-VISIBILITY:AUTO}')).toEqual([expected('.A')]);
        expect(cssFindings('.a{Content-Visibility:Auto;Contain-Intrinsic-Size:auto 10px}')).toEqual(
            [],
        );
    });

    /** Bug: `auto !important` was not recognised as `auto`, so the rule stayed silent. */
    it('treats !important values like plain values', () => {
        expect(cssFindings('.a{content-visibility:auto !important}')).toEqual([expected('.a')]);
        expect(
            cssFindings(
                '.a{content-visibility:auto!important;contain-intrinsic-size:10px !important}',
            ),
        ).toEqual([]);
    });

    it('can be suppressed', () => {
        expect(cssFindings('.a{content-visibility:auto}', true)).toEqual([]);
    });

    it('points to an existing guide', () => {
        const guide = /See agent-kit\/(\S+)$/.exec(expected('.a').suggestion)![1];
        expect(
            fs.existsSync(
                path.resolve(
                    __dirname,
                    '../../../../jay-stack/stack-cli/agent-kit-template',
                    guide,
                ),
            ),
        ).toBe(true);
    });
});
