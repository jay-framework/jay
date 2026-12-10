import { describe, expect, it } from 'vitest';
import {
    slowRenderTransform,
    hasSlowPhaseProperties,
    discoverHeadlessInstances,
    resolveHeadlessInstances,
    SlowRenderInput,
    parseJayFile,
    generateElementFile,
    JAY_IMPORT_RESOLVER,
} from '../../lib';
import { generateServerElementFile } from '../../lib/jay-target/jay-html-compiler-server';
import { parseContract } from '../../lib';
import { Contract } from '../../lib';
import { checkValidationErrors, prettifyHtml, RuntimeMode } from '@jay-framework/compiler-shared';
import { promises } from 'node:fs';
import path from 'path';

const { readFile } = promises;

// Helper to read fixture files
function fixtureDir(folder: string): string {
    return path.resolve(__dirname, `../fixtures/slow-render/${folder}`);
}

async function readSlowRenderFixture(folder: string): Promise<{
    input: string;
    slowViewState: Record<string, unknown>;
    contract: Contract;
    expectedOutput: string;
}> {
    const dir = fixtureDir(folder);
    const [input, slowViewState, contractYaml, expectedOutput] = await Promise.all([
        readFile(path.join(dir, 'input.jay-html'), 'utf-8'),
        readFile(path.join(dir, 'slow-view-state.json'), 'utf-8').then(JSON.parse),
        readFile(path.join(dir, 'contract.yaml'), 'utf-8'),
        readFile(path.join(dir, 'expected-output.jay-html'), 'utf-8'),
    ]);
    const contract = checkValidationErrors(parseContract(contractYaml, 'contract.yaml'));
    return { input, slowViewState, contract, expectedOutput };
}

async function runSlowRenderTest(folder: string) {
    const fixture = await readSlowRenderFixture(folder);
    const input: SlowRenderInput = {
        jayHtmlContent: fixture.input,
        slowViewState: fixture.slowViewState,
        contract: fixture.contract,
    };

    const result = slowRenderTransform(input);
    expect(result.validations).toEqual([]);
    expect(prettifyHtml(result.val!.preRenderedJayHtml)).toEqual(
        prettifyHtml(fixture.expectedOutput),
    );
}

function renderSlow(body: string, value: string): string {
    const contract = checkValidationErrors(
        parseContract(
            'name: Test\ntags:\n  - tag: value\n    type: data\n    dataType: string\n    phase: slow\n',
            'contract.yaml',
        ),
    );
    const result = slowRenderTransform({
        jayHtmlContent: `<html><head><script type="application/jay-data" contract="./t.jay-contract"></script></head><body>${body}</body></html>`,
        slowViewState: { value },
        contract,
    });
    expect(result.validations).toEqual([]);
    return result.val!.preRenderedJayHtml;
}

function renderSlowText(value: string): string {
    return renderSlow('<p>{value}</p>', value).match(/<p>(.*)<\/p>/s)![1];
}

function renderSlowAttribute(value: string): string {
    return renderSlow('<p title="{value}">x</p>', value).match(/<p title="(.*)">/s)![1];
}

/** Compile a pre-rendered page (contract reference replaced by an empty inline data script). */
async function compileBothTargets(preRenderedJayHtml: string) {
    const standalone = preRenderedJayHtml.replace(
        /<script type="application\/jay-data"[^>]*><\/script>/,
        '<script type="application/jay-data">\ndata:\n</script>',
    );
    const parsed = await parseJayFile(standalone, 'Escaped', '', {}, JAY_IMPORT_RESOLVER, '');
    expect(parsed.validations).toEqual([]);
    const element = generateElementFile(parsed.val!, RuntimeMode.MainTrusted);
    const server = generateServerElementFile(parsed.val!);
    expect(element.validations).toEqual([]);
    expect(server.validations).toEqual([]);
    return { elementCode: element.val!, serverCode: server.val! };
}

/** String literals emitted as static text: `e('h1', {}, ['…'])` children or server `w('…')` text writes. */
function extractStaticTexts(code: string): string[] {
    const elementTexts = [...code.matchAll(/e\('h1', \{\}, \[\s*'([^']*)'\]\)/g)].map((m) => m[1]);
    const serverTexts = [...code.matchAll(/w\('([^<' ][^']*)'\)/g)].map((m) => m[1]);
    return [...elementTexts, ...serverTexts];
}

describe('Slow Render Transform', () => {
    describe('Text Binding Resolution', () => {
        it('should resolve simple slow text bindings', async () => {
            await runSlowRenderTest('text-bindings');
        });

        it('should preserve fast phase bindings', async () => {
            await runSlowRenderTest('fast-bindings-preserved');
        });

        it('should handle mixed text with multiple bindings', async () => {
            await runSlowRenderTest('mixed-text-bindings');
        });

        it('should resolve slow bindings in mixed content (wrap is in assignCoordinates, not slow render)', async () => {
            await runSlowRenderTest('mixed-content-dynamic-text');
        });
    });

    describe('Attribute Binding Resolution', () => {
        it('should resolve slow bindings in attributes', async () => {
            await runSlowRenderTest('attribute-slow-bindings');
        });

        it('should preserve fast bindings in attributes', async () => {
            await runSlowRenderTest('attribute-fast-preserved');
        });

        it('should resolve empty string attribute values (not skip them as falsy)', async () => {
            await runSlowRenderTest('attribute-empty-string');
        });

        /**
         * Bug: a slow-phase binding on a boolean attribute was string-substituted.
         * Found in: design-log/235 - boolean attributes and fresh-project validation.md
         * Expected: a resolved slow condition makes the attribute present (true) or removes it (false);
         *   condition syntax (`checked="accepted"`, `!accepted`, `locked || busy`) resolves too.
         * Actual: `checked="{accepted}"` became `checked="false"` (= checked in HTML) and the condition
         *   forms were left unresolved even though their data is gone after the slow phase.
         */
        it('should resolve slow bindings on boolean attributes to presence/absence (DL#235)', async () => {
            await runSlowRenderTest('boolean-attribute-slow-bindings');
        });

        /**
         * Bug: an element with a valueless attribute crashed the transform when another attribute was resolved.
         * Expected: `<input multiple disabled="value">` keeps `multiple` bare.
         * Actual: "Cannot read properties of null (reading 'replace')" — node-html-parser stores a valueless
         *   attribute as `null` in `rawAttributes`, and `serializeRawAttributes` called `.replace` on it.
         */
        it('should keep valueless attributes when re-serializing resolved attributes', () => {
            const inputTag = (body: string) => renderSlow(body, 'x').match(/<input[^>]*>/)![0];
            expect(inputTag('<input multiple disabled="value">')).toEqual(
                '<input multiple disabled>',
            );
            expect(inputTag('<input multiple title="{value}">')).toEqual(
                '<input multiple title="x">',
            );
        });
    });

    describe('Style Binding Resolution', () => {
        it('should resolve slow bindings in style attributes', async () => {
            await runSlowRenderTest('style-bindings');
        });
    });

    describe('Conditional (if) Handling', () => {
        it('should remove element when slow condition is false', async () => {
            await runSlowRenderTest('conditional-false');
        });

        it('should keep element and remove if when slow condition is true', async () => {
            await runSlowRenderTest('conditional-true');
        });

        it('should preserve fast conditionals', async () => {
            await runSlowRenderTest('conditional-fast-preserved');
        });

        it('should handle complex conditions with logical operators and comparisons', async () => {
            await runSlowRenderTest('conditional-complex');
        });

        it('should resolve slow enum comparisons (e.g., productType == PHYSICAL)', async () => {
            await runSlowRenderTest('conditional-enum-comparison');
        });
    });

    describe('forEach Array Handling', () => {
        it('should preserve fast arrays', async () => {
            await runSlowRenderTest('foreach-fast-preserved');
        });
    });

    describe('Component and Recursive Handling', () => {
        it('should preserve recursive regions with fast phase data', async () => {
            await runSlowRenderTest('recursive-preserved');
        });

        it('should preserve headless component references and resolve slow bindings', async () => {
            await runSlowRenderTest('headless-preserved');
        });
    });

    /**
     * Bug: slow-phase bindings were spliced into the pre-rendered jay-html as raw text, so a plain
     * `string` slow value containing markup became live HTML, and a literal `&amp;` in an attribute
     * with a slow binding was decoded to a bare `&`.
     * Found in: design-log/242 - html-string xss sanitization.md (Problem rows 6, 6b, 6d)
     * Expected: non-html-content slow text is escaped; slow attribute values escape `&` and `"` once;
     *   html-content slow text stays raw (trusted markup).
     * Actual: `<img src=x onerror=alert(1)>` was emitted as an element; `A &amp; {name}` became `A & x<y`.
     */
    describe('Slow value escaping (DL#242)', () => {
        it('escapes a plain string slow value containing markup', async () => {
            await runSlowRenderTest('slow-string-markup-escaped');
        });

        it('escapes a quote in a slow attribute value', async () => {
            await runSlowRenderTest('slow-attribute-quote-escaped');
        });

        it('does not double-escape an attribute with a literal entity and a slow binding', async () => {
            const fixture = await readSlowRenderFixture('slow-attribute-literal-entity');
            const result = slowRenderTransform({
                jayHtmlContent: fixture.input,
                slowViewState: fixture.slowViewState,
                contract: fixture.contract,
            });
            expect(result.validations).toEqual([]);
            expect(result.val!.preRenderedJayHtml).toMatch(/<span title="A &amp; x<y">/);
        });

        /**
         * Round-6 review: which characters each mode escapes, one test per character.
         * Text mode escapes `&`, `<`, `>` and the braces (DL#262); attribute mode escapes `&` and `"` only.
         */
        const textCases: Array<[string, string]> = [
            ['&', '&amp;'],
            ['<', '&lt;'],
            ['>', '&gt;'],
            ['{', '&#123;'],
            ['}', '&#125;'],
            ['"', '"'],
            ["'", "'"],
            ['\\', '\\'],
        ];
        it.each(textCases)('text mode writes %j as %j', (character, expected) => {
            expect(renderSlowText(`a${character}b`)).toEqual(`a${expected}b`);
        });

        const attributeCases: Array<[string, string]> = [
            ['&', '&amp;'],
            ['"', '&quot;'],
            ['<', '<'],
            ['>', '>'],
            ["'", "'"],
            ['\\', '\\'],
        ];
        it.each(attributeCases)('attribute mode writes %j as %j', (character, expected) => {
            expect(renderSlowAttribute(`a${character}b`)).toEqual(`a${expected}b`);
        });

        /**
         * Bug: node-html-parser `setAttribute` re-serializes every attribute of the element through
         * `quoteAttribute`, which drops all backslashes.
         * Found in: design-log/242 - html-string xss sanitization.md (Problem row 6b, round-6 review)
         * Expected: backslashes in the slow value and in the element's literal attributes are kept.
         * Actual: `title="C:\docs\a.txt"` became `C:docsa.txt` and `pattern="\d+"` became `d+`.
         */
        it('keeps backslashes in slow attribute values and in sibling literal attributes', async () => {
            await runSlowRenderTest('slow-attribute-backslash');
        });

        it('keeps html-content slow value raw', async () => {
            await runSlowRenderTest('slow-html-content-raw');
        });

        // DL#261: an object html-content value inlines its `html` (not `[object Object]`).
        it('inlines the html of an object html-content slow value', async () => {
            await runSlowRenderTest('slow-html-content-object');
        });

        /**
         * Bug: a slow value was written into the pre-rendered jay-html with its braces raw, so the
         * compile that follows read `{ … }` in the value as a binding.
         * Found in: design-log/262 - preformatted text and literal braces.md (decision 8)
         */
        it('compiles a slow code sample in a <pre> as literal text, whitespace and braces kept', async () => {
            const preRendered = renderSlow('<pre>{value}</pre>', 'interface X {\n  a: string;\n}');
            const { elementCode, serverCode } = await compileBothTargets(preRendered);
            expect(
                [...elementCode.matchAll(/e\('pre', \{\}, \[\s*'([^']*)'\]\)/g)].map((m) => m[1]),
            ).toEqual(['interface X \\u007B\\n \\x20a: string;\\n\\u007D']);
            expect([...serverCode.matchAll(/w\('(interface[^']*)'\)/g)].map((m) => m[1])).toEqual([
                'interface X &#123;\\n \\x20a: string;\\n&#125;',
            ]);
        });

        it('compiles escaped slow text without double-escape or re-decode', async () => {
            const escapedOutput = (await readSlowRenderFixture('slow-string-markup-escaped'))
                .expectedOutput;
            const { elementCode, serverCode } = await compileBothTargets(escapedOutput);
            const literalText = '<img src=x onerror=alert(1)>';
            expect(extractStaticTexts(elementCode)).toEqual([literalText]);
            expect(extractStaticTexts(serverCode)).toEqual(['&lt;img src=x onerror=alert(1)&gt;']);
            expect(serverCode).not.toMatch(/&amp;lt;/);
            expect(elementCode).not.toMatch(/e\('img'/);
        });
    });
});

describe('hasSlowPhaseProperties', () => {
    it('should return true when contract has slow properties', () => {
        const contractYaml = `
name: TestContract
tags:
  - tag: title
    type: data
    dataType: string
    phase: slow
`;
        const result = parseContract(contractYaml, 'test.jay-contract');
        expect(hasSlowPhaseProperties(result.val)).toBe(true);
    });

    it('should return true when contract has properties without explicit phase (defaults to slow)', () => {
        const contractYaml = `
name: TestContract
tags:
  - tag: title
    type: data
    dataType: string
`;
        const result = parseContract(contractYaml, 'test.jay-contract');
        expect(hasSlowPhaseProperties(result.val)).toBe(true);
    });

    it('should return false when all properties are fast or interactive', () => {
        const contractYaml = `
name: TestContract
tags:
  - tag: count
    type: data
    dataType: number
    phase: fast
  - tag: selected
    type: data
    dataType: boolean
    phase: fast+interactive
`;
        const result = parseContract(contractYaml, 'test.jay-contract');
        expect(hasSlowPhaseProperties(result.val)).toBe(false);
    });

    it('should return false for undefined contract', () => {
        expect(hasSlowPhaseProperties(undefined)).toBe(false);
    });
});

describe('Relative Path Resolution', () => {
    it('should resolve relative contract paths to absolute when sourceDir is provided', () => {
        const input: SlowRenderInput = {
            jayHtmlContent: `<!DOCTYPE html>
<html>
<head>
    <script type="application/jay-data" contract="./page.jay-contract"></script>
</head>
<body><h1>{title}</h1></body>
</html>`,
            slowViewState: { title: 'Test' },
            sourceDir: '/project/src/pages/home',
        };

        const result = slowRenderTransform(input);
        expect(result.validations).toEqual([]);
        expect(result.val!.preRenderedJayHtml).toContain(
            'contract="/project/src/pages/home/page.jay-contract"',
        );
    });

    it('should resolve relative headless component paths to absolute', () => {
        const input: SlowRenderInput = {
            jayHtmlContent: `<!DOCTYPE html>
<html>
<head>
    <script type="application/jay-headless" src="./header.ts"></script>
</head>
<body><h1>Test</h1></body>
</html>`,
            slowViewState: {},
            sourceDir: '/project/src/pages/home',
        };

        const result = slowRenderTransform(input);
        expect(result.validations).toEqual([]);
        expect(result.val!.preRenderedJayHtml).toContain('src="/project/src/pages/home/header.ts"');
    });

    it('should resolve relative CSS link paths to absolute', () => {
        const input: SlowRenderInput = {
            jayHtmlContent: `<!DOCTYPE html>
<html>
<head>
    <link rel="stylesheet" href="./styles.css">
</head>
<body><h1>Test</h1></body>
</html>`,
            slowViewState: {},
            sourceDir: '/project/src/pages/home',
        };

        const result = slowRenderTransform(input);
        expect(result.validations).toEqual([]);
        expect(result.val!.preRenderedJayHtml).toContain(
            'href="/project/src/pages/home/styles.css"',
        );
    });

    it('should not modify paths when sourceDir is not provided', () => {
        const input: SlowRenderInput = {
            jayHtmlContent: `<!DOCTYPE html>
<html>
<head>
    <script type="application/jay-data" contract="./page.jay-contract"></script>
</head>
<body><h1>Test</h1></body>
</html>`,
            slowViewState: {},
        };

        const result = slowRenderTransform(input);
        expect(result.validations).toEqual([]);
        expect(result.val!.preRenderedJayHtml).toContain('contract="./page.jay-contract"');
    });

    it('should not modify absolute paths', () => {
        const input: SlowRenderInput = {
            jayHtmlContent: `<!DOCTYPE html>
<html>
<head>
    <script type="application/jay-data" contract="/absolute/path/page.jay-contract"></script>
</head>
<body><h1>Test</h1></body>
</html>`,
            slowViewState: {},
            sourceDir: '/project/src/pages/home',
        };

        const result = slowRenderTransform(input);
        expect(result.validations).toEqual([]);
        expect(result.val!.preRenderedJayHtml).toContain(
            'contract="/absolute/path/page.jay-contract"',
        );
    });
});

describe('Headless Contract Support', () => {
    it('should resolve bindings from headless contracts', () => {
        // Simulate a headless component with its own contract
        const headlessContract = checkValidationErrors(
            parseContract(
                `
name: product-search
tags:
  - tag: category-name
    type: data
    dataType: string
  - tag: is-searching
    type: variant
    dataType: boolean
    phase: fast+interactive
`,
                'product-search.jay-contract',
            ),
        );

        const input: SlowRenderInput = {
            jayHtmlContent: `<!DOCTYPE html>
<html>
<head>
    <script type="application/jay-headless" plugin="test-plugin" contract="product-search" key="productSearch"></script>
</head>
<body>
    <div>
        <span>{productSearch.categoryName}</span>
        <span>{productSearch.isSearching}</span>
    </div>
</body>
</html>`,
            slowViewState: {
                productSearch: {
                    categoryName: 'Electronics',
                    isSearching: false,
                },
            },
            headlessContracts: [
                {
                    key: 'productSearch',
                    contract: headlessContract,
                },
            ],
        };

        const result = slowRenderTransform(input);
        expect(result.validations).toEqual([]);

        // categoryName is slow (default) - should be resolved
        expect(result.val!.preRenderedJayHtml).toContain('>Electronics</span>');

        // isSearching is fast+interactive - should be preserved as binding
        expect(result.val!.preRenderedJayHtml).toContain('{productSearch.isSearching}');
    });
});

describe('Missing Slow-Phase Data Handling', () => {
    /**
     * Expected Behavior for Missing Slow-Phase Data:
     *
     * When a slow-phase binding references a field that is undefined or null in the data:
     * 1. A validation error is added (fails the build)
     * 2. The binding is replaced with "undefined" string (makes issue visible in output)
     *
     * This distinguishes between truly missing values (undefined/null) and valid
     * falsy values (0, '', false) which should be rendered normally.
     *
     * Rationale:
     * - Missing slow-phase data is a data-layer bug that should fail the build
     * - Rendering "undefined" makes the issue visible during development
     * - Valid falsy values like 0 or '' should work correctly
     */

    it('should fail validation and render "undefined" for undefined slow-phase field', () => {
        const contract = checkValidationErrors(
            parseContract(
                `
name: TestContract
tags:
  - tag: title
    type: data
    dataType: string
  - tag: description
    type: data
    dataType: string
`,
                'test.jay-contract',
            ),
        );

        const input: SlowRenderInput = {
            jayHtmlContent: `<!DOCTYPE html>
<html>
<body>
    <h1>{title}</h1>
    <p>{description}</p>
</body>
</html>`,
            slowViewState: {
                title: 'Hello World',
                // description is undefined (missing from data)
            },
            contract,
        };

        const result = slowRenderTransform(input);

        // Should have validation error for missing field
        expect(result.validations.length).toBe(1);
        expect(result.validations[0]).toContain('description');
        expect(result.validations[0]).toContain('undefined');

        // title should be resolved
        expect(result.val!.preRenderedJayHtml).toContain('<h1>Hello World</h1>');

        // description should be "undefined", NOT left as {description}
        expect(result.val!.preRenderedJayHtml).toContain('<p>undefined</p>');
        expect(result.val!.preRenderedJayHtml).not.toContain('{description}');
    });

    it('should fail validation and render "undefined" for null slow-phase field', () => {
        const contract = checkValidationErrors(
            parseContract(
                `
name: TestContract
tags:
  - tag: subtitle
    type: data
    dataType: string
`,
                'test.jay-contract',
            ),
        );

        const input: SlowRenderInput = {
            jayHtmlContent: `<!DOCTYPE html><html><body><span>{subtitle}</span></body></html>`,
            slowViewState: {
                subtitle: null,
            },
            contract,
        };

        const result = slowRenderTransform(input);

        // Should have validation error for null field
        expect(result.validations.length).toBe(1);
        expect(result.validations[0]).toContain('subtitle');
        expect(result.validations[0]).toContain('null');

        // null should be replaced with "undefined"
        expect(result.val!.preRenderedJayHtml).toContain('<span>undefined</span>');
        expect(result.val!.preRenderedJayHtml).not.toContain('{subtitle}');
    });

    it('should fail validation and render "undefined" for missing nested sub-contract field', () => {
        const contract = checkValidationErrors(
            parseContract(
                `
name: TestContract
tags:
  - tag: author
    type: sub-contract
    tags:
      - tag: name
        type: data
        dataType: string
      - tag: bio
        type: data
        dataType: string
`,
                'test.jay-contract',
            ),
        );

        const input: SlowRenderInput = {
            jayHtmlContent: `<!DOCTYPE html><html><body>
    <span class="name">{author.name}</span>
    <span class="bio">{author.bio}</span>
</body></html>`,
            slowViewState: {
                author: {
                    name: 'Jane Doe',
                    // bio is missing
                },
            },
            contract,
        };

        const result = slowRenderTransform(input);

        // Should have validation error for missing nested field
        expect(result.validations.length).toBe(1);
        expect(result.validations[0]).toContain('author.bio');

        expect(result.val!.preRenderedJayHtml).toContain('<span class="name">Jane Doe</span>');
        expect(result.val!.preRenderedJayHtml).toContain('<span class="bio">undefined</span>');
        expect(result.val!.preRenderedJayHtml).not.toContain('{author.bio}');
    });

    it('should fail validation and render "undefined" for missing image sub-contract', () => {
        const contract = checkValidationErrors(
            parseContract(
                `
name: TestContract
tags:
  - tag: product
    type: sub-contract
    tags:
      - tag: name
        type: data
        dataType: string
      - tag: image
        type: sub-contract
        tags:
          - tag: url
            type: data
            dataType: string
          - tag: altText
            type: data
            dataType: string
`,
                'test.jay-contract',
            ),
        );

        const input: SlowRenderInput = {
            jayHtmlContent: `<!DOCTYPE html><html><body>
    <h1>{product.name}</h1>
    <img src="{product.image.url}" alt="{product.image.altText}" />
</body></html>`,
            slowViewState: {
                product: {
                    name: 'Widget',
                    // image is entirely missing
                },
            },
            contract,
        };

        const result = slowRenderTransform(input);

        // Should have 2 validation errors (url and altText both missing)
        expect(result.validations.length).toBe(2);
        expect(result.validations.some((v) => v.includes('product.image.url'))).toBe(true);
        expect(result.validations.some((v) => v.includes('product.image.altText'))).toBe(true);

        const html = result.val!.preRenderedJayHtml;

        expect(html).toContain('<h1>Widget</h1>');
        // Missing nested object should result in "undefined" attributes
        expect(html).toContain('src="undefined"');
        expect(html).toContain('alt="undefined"');
        // Key assertion: binding placeholders should NOT remain
        expect(html).not.toContain('{product.image.url}');
        expect(html).not.toContain('{product.image.altText}');
    });

    it('should correctly render valid falsy values (0, empty string, false)', () => {
        const contract = checkValidationErrors(
            parseContract(
                `
name: TestContract
tags:
  - tag: count
    type: data
    dataType: number
  - tag: label
    type: data
    dataType: string
  - tag: isActive
    type: data
    dataType: boolean
`,
                'test.jay-contract',
            ),
        );

        const input: SlowRenderInput = {
            jayHtmlContent: `<!DOCTYPE html><html><body>
    <span class="count">{count}</span>
    <span class="label">{label}</span>
    <span class="active">{isActive}</span>
</body></html>`,
            slowViewState: {
                count: 0, // valid falsy value
                label: '', // valid falsy value (empty string)
                isActive: false, // valid falsy value
            },
            contract,
        };

        const result = slowRenderTransform(input);

        // No validation errors - these are valid falsy values, not missing data
        expect(result.validations).toEqual([]);

        const html = result.val!.preRenderedJayHtml;

        // All values should be rendered correctly
        expect(html).toContain('<span class="count">0</span>');
        expect(html).toContain('<span class="label"></span>');
        expect(html).toContain('<span class="active">false</span>');

        // No binding placeholders should remain
        expect(html).not.toContain('{count}');
        expect(html).not.toContain('{label}');
        expect(html).not.toContain('{isActive}');
    });
});

describe('Headless Instance Discovery and Resolution (Two-Pass Pipeline)', () => {
    const productCardContract = checkValidationErrors(
        parseContract(
            `
name: product-card
tags:
  - tag: name
    type: data
    dataType: string
  - tag: price
    type: data
    dataType: string
  - tag: stock-count
    type: data
    dataType: number
    phase: fast+interactive
  - tag: add to cart
    type: interactive
    elementType: HTMLButtonElement
`,
            'product-card.jay-contract',
        ),
    );

    describe('discoverHeadlessInstances', () => {
        it('should discover instances with static props and correct coordinates', () => {
            const jayHtml = `<!DOCTYPE html>
<html>
<head>
    <script type="application/jay-headless" plugin="wix-stores" contract="product-card"></script>
</head>
<body>
    <jay:product-card productId="prod-123">
        <h2>{name}</h2>
        <span>{price}</span>
    </jay:product-card>
    <jay:product-card productId="prod-456">
        <h2>{name}</h2>
        <span>{price}</span>
    </jay:product-card>
</body>
</html>`;

            const { instances } = discoverHeadlessInstances(jayHtml);

            expect(instances).toEqual([
                {
                    contractName: 'product-card',
                    props: { productId: 'prod-123' },
                    coordinate: ['product-card:AR0'],
                },
                {
                    contractName: 'product-card',
                    props: { productId: 'prod-456' },
                    coordinate: ['product-card:AR1'],
                },
            ]);
        });

        it('should discover static instances and forEach instances separately', () => {
            const jayHtml = `<!DOCTYPE html>
<html>
<head></head>
<body>
    <jay:product-card productId="prod-static">
        <h2>{name}</h2>
    </jay:product-card>
    <div forEach="products" trackBy="_id">
        <jay:product-card productId="{_id}">
            <h2>{name}</h2>
        </jay:product-card>
    </div>
</body>
</html>`;

            const { instances, forEachInstances } = discoverHeadlessInstances(jayHtml);

            // Static instance goes to instances
            expect(instances).toEqual([
                {
                    contractName: 'product-card',
                    props: { productId: 'prod-static' },
                    coordinate: ['product-card:AR0'],
                },
            ]);

            // forEach instance goes to forEachInstances with prop bindings
            expect(forEachInstances).toEqual([
                {
                    contractName: 'product-card',
                    forEachPath: 'products',
                    trackBy: '_id',
                    propBindings: { productId: '{_id}' },
                    coordinateSuffix: 'product-card:AR0',
                },
            ]);
        });

        it('should discover forEach instances with correct context for nested forEach', () => {
            const jayHtml = `<!DOCTYPE html>
<html>
<head></head>
<body>
    <div forEach="categories" trackBy="id">
        <div forEach="items" trackBy="_id">
            <jay:product-card productId="{_id}">
                <h2>{name}</h2>
            </jay:product-card>
        </div>
    </div>
</body>
</html>`;

            const { instances, forEachInstances } = discoverHeadlessInstances(jayHtml);

            expect(instances).toEqual([]);

            // Nested forEach uses the innermost forEach context
            expect(forEachInstances).toEqual([
                {
                    contractName: 'product-card',
                    forEachPath: 'items',
                    trackBy: '_id',
                    propBindings: { productId: '{_id}' },
                    coordinateSuffix: 'product-card:AR0',
                },
            ]);
        });

        it('should discover instances with unresolved prop bindings', () => {
            const jayHtml = `<!DOCTYPE html>
<html>
<head></head>
<body>
    <jay:product-card productId="prod-123">
        <h2>{name}</h2>
    </jay:product-card>
    <jay:product-card productId="{dynamicId}">
        <h2>{name}</h2>
    </jay:product-card>
</body>
</html>`;

            const { instances } = discoverHeadlessInstances(jayHtml);

            // Both instances discovered — bindings are resolved at fast render time
            expect(instances).toEqual([
                {
                    contractName: 'product-card',
                    props: { productId: 'prod-123' },
                    coordinate: ['product-card:AR0'],
                },
                {
                    contractName: 'product-card',
                    props: { productId: '{dynamicId}' },
                    coordinate: ['product-card:AR1'],
                },
            ]);
        });

        it('should discover instances after slow forEach unrolling with trackBy coordinates', () => {
            // Simulate Pass 1 output: forEach was unrolled into slowForEach items
            const jayHtml = `<!DOCTYPE html>
<html>
<head></head>
<body>
    <div slowForEach="products" jayIndex="0" jayTrackBy="p1">
        <jay:product-card productId="prod-123">
            <h2>{name}</h2>
        </jay:product-card>
    </div>
    <div slowForEach="products" jayIndex="1" jayTrackBy="p2">
        <jay:product-card productId="prod-456">
            <h2>{name}</h2>
        </jay:product-card>
    </div>
</body>
</html>`;

            const { instances } = discoverHeadlessInstances(jayHtml);

            // Coordinates use jayTrackBy as coordinate base (matches assignCoordinates — no child index)
            expect(instances).toEqual([
                {
                    contractName: 'product-card',
                    props: { productId: 'prod-123' },
                    coordinate: ['p1', 'product-card:AR0'],
                },
                {
                    contractName: 'product-card',
                    props: { productId: 'prod-456' },
                    coordinate: ['p2', 'product-card:AR0'],
                },
            ]);
        });

        it('should use only jayTrackBy values in coordinate prefix (no wrapper element index)', () => {
            // jay:product-card is inside a <div class="product-card"> wrapper,
            // not a direct child of the slowForEach div. The wrapper's positional
            // index is NOT included — only jayTrackBy values, matching the element target.
            const jayHtml = `<!DOCTYPE html>
<html>
<head></head>
<body>
    <div slowForEach="products" jayIndex="0" jayTrackBy="p1">
        <div class="product-card">
            <jay:product-card productId="prod-123">
                <h2>{name}</h2>
            </jay:product-card>
        </div>
    </div>
    <div slowForEach="products" jayIndex="1" jayTrackBy="p2">
        <div class="product-card">
            <jay:product-card productId="prod-456">
                <h2>{name}</h2>
            </jay:product-card>
        </div>
    </div>
</body>
</html>`;

            const { instances } = discoverHeadlessInstances(jayHtml);

            // Coordinate uses only jayTrackBy — no wrapper div index
            expect(instances).toEqual([
                {
                    contractName: 'product-card',
                    props: { productId: 'prod-123' },
                    coordinate: ['p1', 'product-card:AR0'],
                },
                {
                    contractName: 'product-card',
                    props: { productId: 'prod-456' },
                    coordinate: ['p2', 'product-card:AR0'],
                },
            ]);
        });

        it('should camelCase prop names', () => {
            const jayHtml = `<!DOCTYPE html>
<html>
<head></head>
<body>
    <jay:product-card product-id="prod-123" category-name="electronics">
        <h2>{name}</h2>
    </jay:product-card>
</body>
</html>`;

            const { instances } = discoverHeadlessInstances(jayHtml);

            expect(instances).toEqual([
                {
                    contractName: 'product-card',
                    props: { productId: 'prod-123', categoryName: 'electronics' },
                    coordinate: ['product-card:AR0'],
                },
            ]);
        });
    });

    describe('resolveHeadlessInstances', () => {
        // Helper: run discovery first to embed ref attributes, then resolve
        function discoverAndResolve(
            jayHtml: string,
            instanceData: Parameters<typeof resolveHeadlessInstances>[1],
            importResolver?: Parameters<typeof resolveHeadlessInstances>[2],
        ) {
            const { preRenderedJayHtml } = discoverHeadlessInstances(jayHtml);
            return resolveHeadlessInstances(preRenderedJayHtml, instanceData, importResolver);
        }

        it('should resolve slow bindings inside headless instances', () => {
            const jayHtml = `<!DOCTYPE html>
<html>
<head>
    <script type="application/jay-headless" plugin="wix-stores" contract="product-card"></script>
</head>
<body>
    <jay:product-card productId="prod-123">
        <h2>{name}</h2>
        <span class="price">{price}</span>
    </jay:product-card>
</body>
</html>`;

            const result = discoverAndResolve(jayHtml, [
                {
                    coordinate: ['product-card:AR0'],
                    contract: productCardContract,
                    slowViewState: { name: 'Widget A', price: '$29.99' },
                },
            ]);

            expect(result.validations).toEqual([]);
            expect(prettifyHtml(result.val!)).toEqual(
                prettifyHtml(`<!DOCTYPE html>
<html>
<head>
    <script type="application/jay-headless" plugin="wix-stores" contract="product-card"></script>
</head>
<body>
    <jay:product-card productId="prod-123" ref="AR0">
        <div><h2>Widget A</h2><span class="price">$29.99</span></div>
    </jay:product-card>
</body>
</html>`),
            );
        });

        it('should preserve fast/interactive bindings inside headless instances', () => {
            const jayHtml = `<!DOCTYPE html>
<html>
<head></head>
<body>
    <jay:product-card productId="prod-123">
        <h2>{name}</h2>
        <span class="stock">{stockCount}</span>
    </jay:product-card>
</body>
</html>`;

            const result = discoverAndResolve(jayHtml, [
                {
                    coordinate: ['product-card:AR0'],
                    contract: productCardContract,
                    slowViewState: { name: 'Widget A' },
                },
            ]);

            expect(result.validations).toEqual([]);
            expect(prettifyHtml(result.val!)).toEqual(
                prettifyHtml(`<!DOCTYPE html>
<html>
<head></head>
<body>
    <jay:product-card productId="prod-123" ref="AR0">
        <div><h2>Widget A</h2><span class="stock">{stockCount}</span></div>
    </jay:product-card>
</body>
</html>`),
            );
        });

        it('should resolve multiple instances by coordinate', () => {
            const jayHtml = `<!DOCTYPE html>
<html>
<head></head>
<body>
    <jay:product-card productId="prod-123">
        <h2>{name}</h2>
    </jay:product-card>
    <jay:product-card productId="prod-456">
        <h2>{name}</h2>
    </jay:product-card>
</body>
</html>`;

            const result = discoverAndResolve(jayHtml, [
                {
                    coordinate: ['product-card:AR0'],
                    contract: productCardContract,
                    slowViewState: { name: 'Widget A' },
                },
                {
                    coordinate: ['product-card:AR1'],
                    contract: productCardContract,
                    slowViewState: { name: 'Widget B' },
                },
            ]);

            expect(result.validations).toEqual([]);
            expect(prettifyHtml(result.val!)).toEqual(
                prettifyHtml(`<!DOCTYPE html>
<html>
<head></head>
<body>
    <jay:product-card productId="prod-123" ref="AR0">
        <h2>Widget A</h2>
    </jay:product-card>
    <jay:product-card productId="prod-456" ref="AR1">
        <h2>Widget B</h2>
    </jay:product-card>
</body>
</html>`),
            );
        });

        it('should resolve instances after slow forEach unrolling using trackBy coordinates', () => {
            // Simulate Pass 1 output: forEach was unrolled
            const jayHtml = `<!DOCTYPE html>
<html>
<head></head>
<body>
    <div slowForEach="products" jayIndex="0" jayTrackBy="p1">
        <jay:product-card productId="prod-123">
            <h2>{name}</h2>
            <span>{price}</span>
        </jay:product-card>
    </div>
    <div slowForEach="products" jayIndex="1" jayTrackBy="p2">
        <jay:product-card productId="prod-456">
            <h2>{name}</h2>
            <span>{price}</span>
        </jay:product-card>
    </div>
</body>
</html>`;

            const result = discoverAndResolve(jayHtml, [
                {
                    coordinate: ['p1', 'product-card:AR0'],
                    contract: productCardContract,
                    slowViewState: { name: 'Widget A', price: '$29.99' },
                },
                {
                    coordinate: ['p2', 'product-card:AR0'],
                    contract: productCardContract,
                    slowViewState: { name: 'Widget B', price: '$49.99' },
                },
            ]);

            expect(result.validations).toEqual([]);
            expect(prettifyHtml(result.val!)).toEqual(
                prettifyHtml(`<!DOCTYPE html>
<html>
<head></head>
<body>
    <div slowForEach="products" jayIndex="0" jayTrackBy="p1">
        <jay:product-card productId="prod-123" ref="AR0">
            <div><h2>Widget A</h2><span>$29.99</span></div>
        </jay:product-card>
    </div>
    <div slowForEach="products" jayIndex="1" jayTrackBy="p2">
        <jay:product-card productId="prod-456" ref="AR0">
            <div><h2>Widget B</h2><span>$49.99</span></div>
        </jay:product-card>
    </div>
</body>
</html>`),
            );
        });

        it('should skip instances inside preserved forEach', () => {
            const jayHtml = `<!DOCTYPE html>
<html>
<head></head>
<body>
    <jay:product-card productId="prod-static">
        <h2>{name}</h2>
    </jay:product-card>
    <div forEach="products" trackBy="_id">
        <jay:product-card productId="{_id}">
            <h2>{name}</h2>
        </jay:product-card>
    </div>
</body>
</html>`;

            const result = discoverAndResolve(jayHtml, [
                {
                    coordinate: ['product-card:AR0'],
                    contract: productCardContract,
                    slowViewState: { name: 'Static Widget' },
                },
            ]);

            expect(result.validations).toEqual([]);
            expect(prettifyHtml(result.val!)).toEqual(
                prettifyHtml(`<!DOCTYPE html>
<html>
<head></head>
<body>
    <jay:product-card productId="prod-static" ref="AR0">
        <h2>Static Widget</h2>
    </jay:product-card>
    <div forEach="products" trackBy="_id">
        <jay:product-card productId="{_id}">
            <h2>{name}</h2>
        </jay:product-card>
    </div>
</body>
</html>`),
            );
        });

        it('full two-pass pipeline: page bindings + instance bindings', () => {
            // Step 1: Page has a slow title + a headless instance
            const pageContract = checkValidationErrors(
                parseContract(
                    `
name: MyPage
tags:
  - tag: page-title
    type: data
    dataType: string
    phase: slow
`,
                    'page.jay-contract',
                ),
            );

            const input: SlowRenderInput = {
                jayHtmlContent: `<!DOCTYPE html>
<html>
<head>
    <script type="application/jay-headless" plugin="wix-stores" contract="product-card"></script>
    <script type="application/jay-data" contract="./page.jay-contract"></script>
</head>
<body>
    <h1>{pageTitle}</h1>
    <jay:product-card productId="prod-123">
        <article>
            <h2>{name}</h2>
            <span class="price">{price}</span>
            <span class="stock">{stockCount}</span>
        </article>
    </jay:product-card>
</body>
</html>`,
                slowViewState: { pageTitle: 'Our Products' },
                contract: pageContract,
            };

            // Pass 1: resolve page bindings
            const pass1 = slowRenderTransform(input);
            expect(pass1.validations).toEqual([]);
            const pass1Html = pass1.val!.preRenderedJayHtml;

            // Discover instances (also embeds ref attributes)
            const { instances, preRenderedJayHtml: discoveredHtml } =
                discoverHeadlessInstances(pass1Html);
            expect(instances).toEqual([
                {
                    contractName: 'product-card',
                    props: { productId: 'prod-123' },
                    coordinate: ['product-card:AR0'],
                },
            ]);

            // Pass 2: resolve instance bindings using discovered coordinate
            const pass2 = resolveHeadlessInstances(discoveredHtml, [
                {
                    coordinate: instances[0].coordinate,
                    contract: productCardContract,
                    slowViewState: { name: 'Ceramic Vase', price: '$34.99' },
                },
            ]);

            expect(pass2.validations).toEqual([]);
            expect(prettifyHtml(pass2.val!)).toEqual(
                prettifyHtml(`<!DOCTYPE html>
<html>
<head>
    <script type="application/jay-headless" plugin="wix-stores" contract="product-card"></script>
    <script type="application/jay-data" contract="./page.jay-contract"></script>
</head>
<body>
    <h1>Our Products</h1>
    <jay:product-card productId="prod-123" ref="AR0">
        <article>
            <h2>Ceramic Vase</h2>
            <span class="price">$34.99</span>
            <span class="stock">{stockCount}</span>
        </article>
    </jay:product-card>
</body>
</html>`),
            );
        });
    });

    describe('No contract (DL#108)', () => {
        it('leaves text bindings unresolved without contract', () => {
            const input: SlowRenderInput = {
                jayHtmlContent: '<html><body><h1>{title}</h1><p>{subtitle}</p></body></html>',
                slowViewState: { title: 'Hello World', subtitle: 'Welcome' },
            };

            const result = slowRenderTransform(input);
            expect(result.validations).toEqual([]);
            // Without a contract, slow render resolves nothing — bindings pass through
            expect(prettifyHtml(result.val!.preRenderedJayHtml)).toEqual(
                prettifyHtml('<html><body><h1>{title}</h1><p>{subtitle}</p></body></html>'),
            );
        });

        it('leaves forEach unrolled without contract', () => {
            const input: SlowRenderInput = {
                jayHtmlContent:
                    '<html><body><div forEach="items" trackBy="id"><span>{name}</span></div></body></html>',
                slowViewState: {
                    items: [
                        { id: '1', name: 'Alpha' },
                        { id: '2', name: 'Beta' },
                    ],
                },
            };

            const result = slowRenderTransform(input);
            expect(result.validations).toEqual([]);
            // Without a contract, forEach is not slow — stays as forEach for SSR
            expect(prettifyHtml(result.val!.preRenderedJayHtml)).toEqual(
                prettifyHtml(
                    '<html><body><div forEach="items" trackBy="id"><span>{name}</span></div></body></html>',
                ),
            );
        });
    });
});
