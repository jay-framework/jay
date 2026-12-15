import { parse } from 'node-html-parser';
import { describe, it, expect } from 'vitest';
import { validate } from '../../lib/validators/a11y-validator.js';
import type {
    JayHtmlValidationContext,
    JayHtmlValidationFinding,
    JayHtmlHeadMeta,
    TemplatePart,
} from '@jay-framework/compiler-shared';

function s(value: string): TemplatePart[] {
    return [{ kind: 'static', value }];
}

function makeContext(html: string, head?: JayHtmlHeadMeta): JayHtmlValidationContext {
    return {
        body: parse(html),
        filePath: 'test/page.jay-html',
        projectRoot: '/test',
        headlessImports: [],
        head,
    };
}

describe('a11y-validator', () => {
    describe('img alt', () => {
        it('flags img without alt', async () => {
            const ctx = makeContext('<img src="photo.jpg" />');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<img>',
                    message: expect.stringContaining('WCAG 1.1.1'),
                }),
            ]);
        });

        it('passes img with alt', async () => {
            const ctx = makeContext('<img src="photo.jpg" alt="A photo" />');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes img with empty alt (decorative)', async () => {
            const ctx = makeContext('<img src="bg.jpg" alt="" />');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('form label association', () => {
        it('flags input without label', async () => {
            const ctx = makeContext('<input type="text" id="field" />');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<input>',
                    message: expect.stringContaining('WCAG 1.3.1'),
                }),
            ]);
        });

        it('passes input with label[for]', async () => {
            const ctx = makeContext(
                '<label for="field">Name</label><input type="text" id="field" />',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes input wrapped in label', async () => {
            const ctx = makeContext('<label>Name <input type="text" /></label>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes input with aria-label', async () => {
            const ctx = makeContext('<input type="text" aria-label="Search" />');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('ignores hidden inputs', async () => {
            const ctx = makeContext('<input type="hidden" name="csrf" />');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('ignores submit buttons', async () => {
            const ctx = makeContext('<input type="submit" value="Go" />');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('flags select without label', async () => {
            const ctx = makeContext('<select id="region"><option>US</option></select>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<select>',
                }),
            ]);
        });

        it('flags textarea without label', async () => {
            const ctx = makeContext('<textarea id="bio"></textarea>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<textarea>',
                }),
            ]);
        });

        it('flags checkbox without label', async () => {
            const ctx = makeContext('<input type="checkbox" id="agree" />');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<input>',
                    message: expect.stringContaining('WCAG 1.3.1'),
                }),
            ]);
        });

        it('passes checkbox wrapped in label', async () => {
            const ctx = makeContext('<label><input type="checkbox" /> Agree</label>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('flags radio without label', async () => {
            const ctx = makeContext('<input type="radio" name="opt" id="a" />');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<input>',
                    message: expect.stringContaining('WCAG 1.3.1'),
                }),
            ]);
        });

        it('passes radio with label[for]', async () => {
            const ctx = makeContext(
                '<label for="a">Option A</label><input type="radio" name="opt" id="a" />',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('flags empty aria-label on input', async () => {
            const ctx = makeContext('<input type="text" aria-label="" />');
            const findings = await validate(ctx);
            expect(findings).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        severity: 'error',
                        attribute: 'aria-label',
                        message: expect.stringContaining('empty aria-label'),
                    }),
                ]),
            );
        });

        it('flags aria-labelledby pointing to missing id', async () => {
            const ctx = makeContext('<input type="text" aria-labelledby="missing-id" />');
            const findings = await validate(ctx);
            expect(findings).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        severity: 'error',
                        attribute: 'aria-labelledby',
                        message: expect.stringContaining('aria-labelledby'),
                    }),
                ]),
            );
        });

        it('passes aria-labelledby when target id exists', async () => {
            const ctx = makeContext(
                '<span id="search-label">Search</span><input type="text" aria-labelledby="search-label" />',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('flags empty aria-labelledby', async () => {
            const ctx = makeContext('<input type="text" aria-labelledby="" />');
            const findings = await validate(ctx);
            expect(findings).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        severity: 'error',
                        attribute: 'aria-labelledby',
                    }),
                ]),
            );
        });
    });

    describe('multiple controls in label', () => {
        it('flags label with two inputs', async () => {
            const ctx = makeContext(
                '<label>From <input type="date" /> To <input type="date" /></label>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        severity: 'warning',
                        element: '<label>',
                        message: expect.stringContaining('form controls'),
                    }),
                ]),
            );
        });

        it('passes label with a single input', async () => {
            const ctx = makeContext('<label>Name <input type="text" /></label>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('duplicate ids', () => {
        it('flags duplicate id attributes', async () => {
            const ctx = makeContext('<div id="x"></div><span id="x"></span>');
            const findings = await validate(ctx);
            expect(findings).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        severity: 'error',
                        attribute: 'id',
                        message: expect.stringContaining('Duplicate id="x"'),
                    }),
                ]),
            );
        });

        it('passes unique ids', async () => {
            const ctx = makeContext(
                '<label for="a">A</label><input id="a" type="text" /><input id="b" type="text" aria-label="B" />',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('orphan label for', () => {
        it('flags label for without matching id', async () => {
            const ctx = makeContext('<label for="missing">Name</label>');
            const findings = await validate(ctx);
            expect(findings).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        severity: 'warning',
                        element: '<label>',
                        attribute: 'for',
                        message: expect.stringContaining('for="missing"'),
                    }),
                ]),
            );
        });

        it('passes label for with matching id', async () => {
            const ctx = makeContext(
                '<label for="field">Name</label><input type="text" id="field" />',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('button accessible name', () => {
        it('flags empty button', async () => {
            const ctx = makeContext('<button></button>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<button>',
                    message: expect.stringContaining('WCAG 4.1.2'),
                }),
            ]);
        });

        it('passes button with text', async () => {
            const ctx = makeContext('<button>Submit</button>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes button with aria-label', async () => {
            const ctx = makeContext('<button aria-label="Close"></button>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('tabindex', () => {
        it('flags positive tabindex', async () => {
            const ctx = makeContext('<button tabindex="5">Click</button>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    message: expect.stringContaining('WCAG 2.4.3'),
                }),
            ]);
        });

        it('passes tabindex="0"', async () => {
            const ctx = makeContext('<button tabindex="0">Click</button>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes tabindex="-1"', async () => {
            const ctx = makeContext('<button tabindex="-1">Click</button>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('media autoplay', () => {
        it('flags video autoplay without muted', async () => {
            const ctx = makeContext('<video autoplay src="clip.mp4"></video>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<video>',
                    message: expect.stringContaining('WCAG 1.4.2'),
                }),
            ]);
        });

        it('passes video autoplay with muted', async () => {
            const ctx = makeContext('<video autoplay muted src="clip.mp4"></video>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes video without autoplay', async () => {
            const ctx = makeContext('<video src="clip.mp4" controls></video>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('flags audio autoplay without muted', async () => {
            const ctx = makeContext('<audio autoplay src="song.mp3"></audio>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<audio>',
                }),
            ]);
        });
    });

    describe('ARIA roles', () => {
        it('flags invalid role', async () => {
            const ctx = makeContext('<div role="fancy">Content</div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<div>',
                    attribute: 'role',
                    message: expect.stringContaining('Invalid ARIA role'),
                }),
            ]);
        });

        it('passes valid role', async () => {
            const ctx = makeContext('<div role="navigation">Nav</div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes role="button"', async () => {
            const ctx = makeContext('<span role="button" tabindex="0">Click</span>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes role="none" (presentation)', async () => {
            const ctx = makeContext('<img src="spacer.gif" alt="" role="none" />');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('focusable without role', () => {
        it('flags div with tabindex="0" but no role', async () => {
            const ctx = makeContext('<div tabindex="0">Clickable</div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    element: '<div>',
                    attribute: 'role',
                    message: expect.stringContaining('focusable'),
                }),
            ]);
        });

        it('flags span with tabindex="0" but no role', async () => {
            const ctx = makeContext('<span tabindex="0">Link-like</span>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'warning',
                    element: '<span>',
                }),
            ]);
        });

        it('passes div with tabindex="0" and role', async () => {
            const ctx = makeContext('<div tabindex="0" role="button">Click me</div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes div with tabindex="-1" (programmatic focus only)', async () => {
            const ctx = makeContext('<div tabindex="-1">Modal target</div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('does not flag interactive elements without role', async () => {
            const ctx = makeContext('<button tabindex="0">OK</button>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('viewport zoom', () => {
        it('flags user-scalable=no', async () => {
            const ctx = makeContext('<div>Content</div>', {
                title: s('Test'),
                meta: [{ name: 'viewport', content: s('width=device-width, user-scalable=no') }],
                links: [],
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    message: expect.stringContaining('WCAG 1.4.4'),
                }),
            ]);
        });

        it('flags maximum-scale less than 2', async () => {
            const ctx = makeContext('<div>Content</div>', {
                title: s('Test'),
                meta: [{ name: 'viewport', content: s('width=device-width, maximum-scale=1.0') }],
                links: [],
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    message: expect.stringContaining('1.0'),
                }),
            ]);
        });

        it('passes viewport with maximum-scale=2 or higher', async () => {
            const ctx = makeContext('<div>Content</div>', {
                title: s('Test'),
                meta: [{ name: 'viewport', content: s('width=device-width, maximum-scale=5') }],
                links: [],
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes standard viewport without zoom restrictions', async () => {
            const ctx = makeContext('<div>Content</div>', {
                title: s('Test'),
                meta: [{ name: 'viewport', content: s('width=device-width, initial-scale=1') }],
                links: [],
            });
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('does not check viewport when no head info', async () => {
            const ctx = makeContext('<div>Content</div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('clean page', () => {
        it('returns no findings for accessible page', async () => {
            const ctx = makeContext(
                `<div>
                    <img src="hero.jpg" alt="Hero image" />
                    <label for="search">Search</label>
                    <input type="text" id="search" />
                    <button>Submit</button>
                    <video muted autoplay src="bg.mp4"></video>
                    <a href="/about">About us</a>
                    <div role="navigation" tabindex="0">Nav</div>
                </div>`,
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('nested interactive elements', () => {
        it('flags anchor nested inside anchor', async () => {
            const ctx = makeContext(
                '<a href="/product">Product <a href="/reviews">Reviews</a></a>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<a>',
                    message: 'Interactive <a> is nested inside <a> (WCAG 4.1.2)',
                }),
            ]);
        });

        it('flags button nested inside anchor', async () => {
            const ctx = makeContext('<a href="/product"><button>Add to cart</button></a>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<button>',
                    message: 'Interactive <button> is nested inside <a> (WCAG 4.1.2)',
                }),
            ]);
        });

        it('flags anchor nested inside button', async () => {
            const ctx = makeContext('<button><a href="/help">Help</a></button>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<a>',
                    message: 'Interactive <a> is nested inside <button> (WCAG 4.1.2)',
                }),
            ]);
        });

        it('flags input nested inside anchor', async () => {
            const ctx = makeContext(
                '<a href="/search"><input type="text" aria-label="Query" /></a>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<input>',
                }),
            ]);
        });

        it('flags element with tabindex="0" nested inside anchor', async () => {
            const ctx = makeContext('<a href="/x"><span tabindex="0" role="button">Go</span></a>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<span>',
                    message: 'Interactive <span> is nested inside <a> (WCAG 4.1.2)',
                }),
            ]);
        });

        it('flags focusable nested inside role="button" container', async () => {
            const ctx = makeContext('<div role="button"><a href="/x">Link</a></div>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    severity: 'error',
                    element: '<a>',
                    message: 'Interactive <a> is nested inside <div> (WCAG 4.1.2)',
                }),
            ]);
        });

        it('reports one finding per nested element', async () => {
            const ctx = makeContext('<a href="/a"><a href="/b"><button>Deep</button></a></a>');
            const findings = await validate(ctx);
            expect(findings).toEqual([
                expect.objectContaining({
                    element: '<a>',
                    message: 'Interactive <a> is nested inside <a> (WCAG 4.1.2)',
                }),
                expect.objectContaining({
                    element: '<button>',
                    message: 'Interactive <button> is nested inside <a> (WCAG 4.1.2)',
                }),
            ]);
        });

        it('passes anchor without href wrapping a button', async () => {
            const ctx = makeContext('<a><button>Add to cart</button></a>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes anchor containing only non-interactive content', async () => {
            const ctx = makeContext(
                '<a href="/product"><img src="thumb.jpg" alt="Product" /><span>Name</span></a>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes interactive siblings in a non-interactive container', async () => {
            const ctx = makeContext(
                '<div><a href="/product">Product</a><button>Add to cart</button></div>',
            );
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes button containing an image', async () => {
            const ctx = makeContext('<button><img src="icon.svg" alt="Close" /></button>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });

        it('passes hidden input inside an anchor', async () => {
            const ctx = makeContext('<a href="/x">Go<input type="hidden" name="csrf" /></a>');
            const findings = await validate(ctx);
            expect(findings).toEqual([]);
        });
    });

    describe('duplicate adjacent text', () => {
        it('flags adjacent elements with identical text', async () => {
            const ctx = makeContext(`
                <div>
                    <h1>Welcome</h1>
                    <h1>Welcome</h1>
                </div>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeDefined();
            expect(dup!.severity).toEqual('warning');
            expect(dup!.suggestion).toMatch(/aria-hidden/);
        });

        it('passes when one duplicate has aria-hidden', async () => {
            const ctx = makeContext(`
                <div>
                    <h1>Welcome</h1>
                    <h1 aria-hidden="true">Welcome</h1>
                </div>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeUndefined();
        });

        it('passes when one duplicate has aria-hidden="TRUE" (DL#267 follow-up)', async () => {
            const ctx = makeContext(`
                <div>
                    <h1>Welcome</h1>
                    <h1 aria-hidden="TRUE">Welcome</h1>
                </div>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeUndefined();
        });

        it('passes when the only duplicate text is inside aria-hidden=" true " (DL#267 follow-up)', async () => {
            const ctx = makeContext(`
                <div class="wrap">
                    <div class="a"><span aria-hidden=" true ">Size</span></div>
                    <div class="b"><span aria-hidden=" true ">Size</span></div>
                </div>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeUndefined();
        });

        it('still flags when one duplicate has aria-hidden="false" (DL#267 follow-up)', async () => {
            const ctx = makeContext(`
                <div>
                    <h1>Welcome</h1>
                    <h1 aria-hidden="false">Welcome</h1>
                </div>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeDefined();
        });

        it('passes when adjacent elements have different text', async () => {
            const ctx = makeContext(`
                <div>
                    <h1>Hello</h1>
                    <p>World</p>
                </div>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeUndefined();
        });

        it('flags duplicate text in nested containers', async () => {
            const ctx = makeContext(`
                <section>
                    <div>
                        <span>Click here</span>
                        <span>Click here</span>
                    </div>
                </section>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeDefined();
        });
    });

    describe('duplicate adjacent text — dynamic subtree guard (DL#184)', () => {
        it('does not flag two adjacent forEach siblings (items / loadedItems)', async () => {
            const ctx = makeContext(`
                <div class="recipes-grid">
                    <article forEach="recipes.items" trackBy="_id">{title}</article>
                    <article forEach="recipes.loadedItems" trackBy="_id">{title}</article>
                </div>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeUndefined();
        });

        it('does not flag a label next to a select whose options loop a child collection', async () => {
            const ctx = makeContext(`
                <div class="option-group">
                    <label class="option-label">{name}</label>
                    <select class="select">
                        <option forEach="choices" trackBy="choiceId">{name}</option>
                    </select>
                </div>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeUndefined();
        });

        it('does not flag adjacent if-guarded containers with descendant forEach loops', async () => {
            const ctx = makeContext(`
                <div class="product">
                    <div class="product-options" if="productPage.options">
                        <div forEach="productPage.options" trackBy="_id">{name}</div>
                    </div>
                    <div class="product-modifiers" if="productPage.modifiers">
                        <div forEach="productPage.modifiers" trackBy="_id">{name}</div>
                    </div>
                </div>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeUndefined();
        });

        it('still flags two static siblings with no dynamic directive', async () => {
            const ctx = makeContext(`
                <div class="rating">
                    <span>★</span>
                    <span>★</span>
                </div>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeDefined();
            expect(dup!.severity).toEqual('warning');
        });

        it('still flags simple same-scope siblings under a shared forEach ancestor', async () => {
            // The forEach is on the ancestor, not on the compared siblings or their
            // subtrees — each iteration renders identical text, a real duplicate.
            const ctx = makeContext(`
                <ul class="list">
                    <li forEach="items" trackBy="_id">
                        <label>{name}</label>
                        <span>{name}</span>
                    </li>
                </ul>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeDefined();
        });
    });

    describe('duplicate adjacent text — descendant aria-hidden (DL#185)', () => {
        it('does not flag when the only duplicate text is inside an aria-hidden descendant', async () => {
            const ctx = makeContext(`
                <div class="wrap">
                    <div class="a"><span aria-hidden="true">Size</span></div>
                    <div class="b"><span aria-hidden="true">Size</span></div>
                </div>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeUndefined();
        });

        it('still flags when duplicate text is visible alongside an aria-hidden decorative node', async () => {
            const ctx = makeContext(`
                <div class="wrap">
                    <div class="a"><i aria-hidden="true">✔</i>Size</div>
                    <div class="b"><i aria-hidden="true">✔</i>Size</div>
                </div>
            `);
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeDefined();
        });
    });

    describe('duplicate adjacent text — suppression (DL#185)', () => {
        it('suppresses the rule via a11y: { allow-adjacent-duplicate-text: true }', async () => {
            const ctx: JayHtmlValidationContext = {
                ...makeContext(`
                    <div>
                        <h1>Welcome</h1>
                        <h1>Welcome</h1>
                    </div>
                `),
                validationOverrides: { a11y: { 'allow-adjacent-duplicate-text': true } },
            };
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeUndefined();
        });

        it('does not suppress when the override is absent', async () => {
            const ctx: JayHtmlValidationContext = {
                ...makeContext(`
                    <div>
                        <h1>Welcome</h1>
                        <h1>Welcome</h1>
                    </div>
                `),
                validationOverrides: { a11y: {} },
            };
            const findings = await validate(ctx);
            const dup = findings.find((f) => f.message.includes('identical text'));
            expect(dup).toBeDefined();
        });
    });

    describe('aria-hidden on focusable elements (DL#267)', () => {
        const SUGGESTION =
            'aria-hidden hides the element from screen readers but not from the keyboard. ' +
            'Remove aria-hidden, move it to the decorative child, or use inert to hide the whole region. ' +
            'Suppress with a11y: { allow-aria-hidden-focusable: true }.' +
            '\nSee: agent-kit/designer/a11y-patterns.md';

        /** The finding for a reachable `<tag>`; `root` names the outermost aria-hidden element, if not itself. */
        function hiddenFocusable(tag: string, root?: string): JayHtmlValidationFinding {
            return {
                severity: 'error',
                message: root
                    ? `Focusable <${tag}> is inside aria-hidden="true" <${root}> (WCAG 4.1.2)`
                    : `Focusable <${tag}> has aria-hidden="true" (WCAG 4.1.2)`,
                suggestion: SUGGESTION,
                element: `<${tag}>`,
                attribute: 'aria-hidden',
            };
        }

        /** Only this rule's findings: other rules (labels, names) are not under test here. */
        async function ariaHiddenFindings(html: string, overrides?: Record<string, boolean>) {
            const ctx = makeContext(html);
            if (overrides) ctx.validationOverrides = { a11y: overrides };
            const findings = await validate(ctx);
            return findings.filter((f) => f.attribute === 'aria-hidden');
        }

        const inHidden = (inner: string) => `<div aria-hidden="true">${inner}</div>`;

        describe('fires on a reachable element inside aria-hidden="true"', () => {
            it.each([
                ['a[href]', '<a href="/x">x</a>', 'a'],
                ['area[href]', '<map name="m"><area href="/x" alt="x"></map>', 'area'],
                ['button', '<button>x</button>', 'button'],
                ['text input', '<input type="text" aria-label="x">', 'input'],
                ['select', '<select aria-label="x"><option>1</option></select>', 'select'],
                ['textarea', '<textarea aria-label="x"></textarea>', 'textarea'],
                [
                    'summary of details',
                    '<details><summary>More</summary><p>x</p></details>',
                    'summary',
                ],
                [
                    'summary after other content is still the summary',
                    '<details><p>x</p><summary>More</summary></details>',
                    'summary',
                ],
                ['div with tabindex="0"', '<div tabindex="0">x</div>', 'div'],
                ['contenteditable', '<div contenteditable="true">x</div>', 'div'],
                ['video with controls', '<video controls src="a.mp4"></video>', 'video'],
                ['iframe', '<iframe src="/x" title="x"></iframe>', 'iframe'],
                ['bound href', '<a href="{url}">x</a>', 'a'],
                ['invalid tabindex on a button', '<button tabindex="abc">x</button>', 'button'],
                [
                    'aria-disabled is not disabled',
                    '<button aria-disabled="true">x</button>',
                    'button',
                ],
                [
                    'nested aria-hidden="false" does not undo true',
                    '<div aria-hidden="false"><a href="/x">x</a></div>',
                    'a',
                ],
                ['Jay condition on hidden', '<button hidden="!isOpen">x</button>', 'button'],
                ['bound hidden', '<button hidden="{isClosed}">x</button>', 'button'],
                [
                    'hidden="until-found" (a condition in jay-html)',
                    '<div hidden="until-found"><a href="/x">x</a></div>',
                    'a',
                ],
                ['Jay condition on disabled', '<button disabled="isLoading">x</button>', 'button'],
                [
                    'Jay condition on disabled with tabindex="0"',
                    '<button tabindex="0" disabled="isLoading">x</button>',
                    'button',
                ],
                ['bound tabindex', '<div tabindex="{t}">x</div>', 'div'],
                [
                    'link inside a disabled fieldset',
                    '<fieldset disabled><a href="/x">x</a></fieldset>',
                    'a',
                ],
                [
                    'tabindex element inside a disabled fieldset',
                    '<fieldset disabled><div tabindex="0">x</div></fieldset>',
                    'div',
                ],
                [
                    'control in a fieldset with a Jay condition on disabled',
                    '<fieldset disabled="isLocked"><input aria-label="x"></fieldset>',
                    'input',
                ],
            ])('%s', async (_name, inner, tag) => {
                expect(await ariaHiddenFindings(inHidden(inner))).toEqual([
                    hiddenFocusable(tag, 'div'),
                ]);
            });
        });

        describe('does not fire', () => {
            const DISABLED_FORMS = ['disabled', 'disabled=""', 'disabled="disabled"'];
            const CONTROLS: [string, (attr: string) => string][] = [
                ['button', (attr) => `<button ${attr}>x</button>`],
                ['input', (attr) => `<input aria-label="x" ${attr}>`],
                ['select', (attr) => `<select aria-label="x" ${attr}><option>1</option></select>`],
                ['textarea', (attr) => `<textarea aria-label="x" ${attr}></textarea>`],
            ];
            const disabledCases = CONTROLS.flatMap(([tag, make]) =>
                DISABLED_FORMS.map((attr) => [`<${tag} ${attr}>`, inHidden(make(attr))]),
            );

            it.each([
                ['tabindex="-1"', inHidden('<a href="/x" tabindex="-1">x</a>')],
                ...disabledCases,
                [
                    'disabled button with tabindex="0"',
                    inHidden('<button disabled tabindex="0">x</button>'),
                ],
                [
                    'controls inside a disabled fieldset',
                    inHidden(
                        '<fieldset disabled><input aria-label="x"><button>y</button></fieldset>',
                    ),
                ],
                ['inside inert', inHidden('<div inert><a href="/x">x</a></div>')],
                ['inside bound inert', inHidden('<div inert="{closed}"><a href="/x">x</a></div>')],
                [
                    'inert above aria-hidden',
                    '<div inert><div aria-hidden="true"><a href="/x">x</a></div></div>',
                ],
                ['inside static hidden', inHidden('<div hidden><a href="/x">x</a></div>')],
                ['hidden="hidden" on the element', inHidden('<a href="/x" hidden="hidden">x</a>')],
                ['hidden on the element', inHidden('<button hidden>x</button>')],
                ['a without href', inHidden('<a>x</a>')],
                ['summary outside details', inHidden('<summary>x</summary>')],
                ['role without tabindex', inHidden('<div role="button">x</div>')],
                ['contenteditable="false"', inHidden('<div contenteditable="false">x</div>')],
                ['video without controls', inHidden('<video src="a.mp4" muted></video>')],
                ['hidden input', inHidden('<input type="hidden" name="x">')],
                ['aria-hidden="false"', '<div aria-hidden="false"><a href="/x">x</a></div>'],
                ['bound aria-hidden', '<div aria-hidden="{collapsed}"><a href="/x">x</a></div>'],
                ['valueless aria-hidden', '<div aria-hidden><a href="/x">x</a></div>'],
                ['aria-hidden="yes"', '<div aria-hidden="yes"><a href="/x">x</a></div>'],
                [
                    'aria-hidden on a component tag',
                    '<jay:card aria-hidden="true"><a href="/x">x</a></jay:card>',
                ],
                ['tabindex on a component tag', inHidden('<my-widget tabindex="0"></my-widget>')],
                [
                    'decorative span inside a button',
                    '<button aria-label="Close"><span aria-hidden="true">✕</span></button>',
                ],
            ])('%s', async (_name, html) => {
                expect(await ariaHiddenFindings(html)).toEqual([]);
            });
        });

        it('reports the element itself when it carries aria-hidden', async () => {
            expect(await ariaHiddenFindings('<button aria-hidden="true">x</button>')).toEqual([
                hiddenFocusable('button'),
            ]);
        });

        it('trims and lower-cases the aria-hidden value', async () => {
            expect(await ariaHiddenFindings('<button aria-hidden=" TRUE ">x</button>')).toEqual([
                hiddenFocusable('button'),
            ]);
        });

        it('names the outermost aria-hidden element once for nested aria-hidden', async () => {
            const html =
                '<section aria-hidden="true"><div aria-hidden="true"><a href="/x">x</a></div></section>';
            expect(await ariaHiddenFindings(html)).toEqual([hiddenFocusable('a', 'section')]);
        });

        it('names the outer element when the focusable also carries aria-hidden', async () => {
            const html = inHidden('<button aria-hidden="true">x</button>');
            expect(await ariaHiddenFindings(html)).toEqual([hiddenFocusable('button', 'div')]);
        });

        it('reports each reachable element under one wrapper', async () => {
            const html = inHidden('<a href="/1">One</a><button>Two</button>');
            expect(await ariaHiddenFindings(html)).toEqual([
                hiddenFocusable('a', 'div'),
                hiddenFocusable('button', 'div'),
            ]);
        });

        it('fires on a summary inside details with aria-hidden (ACT 6cfa84)', async () => {
            const html = '<details aria-hidden="true"><summary>More</summary><p>x</p></details>';
            expect(await ariaHiddenFindings(html)).toEqual([hiddenFocusable('summary', 'details')]);
        });

        it('reports only the first summary of details', async () => {
            const html = inHidden('<details><summary>A</summary><summary>B</summary></details>');
            expect(await ariaHiddenFindings(html)).toEqual([hiddenFocusable('summary', 'div')]);
        });

        it('keeps controls in the first legend of a disabled fieldset enabled', async () => {
            const html = inHidden(
                '<fieldset disabled>' +
                    '<legend><input type="checkbox" aria-label="Enable"></legend>' +
                    '<input aria-label="Name">' +
                    '</fieldset>',
            );
            expect(await ariaHiddenFindings(html)).toEqual([hiddenFocusable('input', 'div')]);
        });

        it('disables controls in a second legend of a disabled fieldset', async () => {
            const html = inHidden(
                '<fieldset disabled>' +
                    '<legend>Title</legend>' +
                    '<legend><input type="checkbox" aria-label="Enable"></legend>' +
                    '</fieldset>',
            );
            expect(await ariaHiddenFindings(html)).toEqual([]);
        });

        it('is suppressed by a11y: { allow-aria-hidden-focusable: true }', async () => {
            const html = inHidden('<a href="/x">x</a>');
            expect(await ariaHiddenFindings(html, { 'allow-aria-hidden-focusable': true })).toEqual(
                [],
            );
        });
    });
});
