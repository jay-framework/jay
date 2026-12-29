import fs from 'fs';
import path from 'path';
import { checkValidationErrors, prettify } from '@jay-framework/compiler-shared';
import {
    readAndParseJayFile,
    readFileAndGenerateElementFile,
    readFileAndGenerateElementHydrateFile,
    readFixtureElementHydrateFile,
    fixturesRoot,
} from '../test-utils/file-utils';
import { assignCoordinates } from '../../lib';
// Imported after the package entry: loading this module first breaks the package's import cycle.
import { renderHydrate } from '../../lib/jay-target/jay-html-compiler-hydrate';
/**
 * The hydrate walker's validations before `generateElementHydrateFile` collapses identical
 * messages (DL#241) — the only place a duplicate report from the adopt and create bodies shows.
 */
async function hydrateWalkerValidations(folder: string): Promise<string[]> {
    const jayFile = checkValidationErrors(await readAndParseJayFile(folder));
    const headlessImports = jayFile.headlessImports?.filter((h) => !h.key) ?? [];
    assignCoordinates(jayFile.body, {
        headlessContractNames: new Set(headlessImports.map((h) => h.contractName)),
    });
    const { fragment } = renderHydrate(
        jayFile.types,
        jayFile.body,
        jayFile.imports,
        'Element',
        'ElementPreRender',
        'ElementRefs',
        jayFile.headlessImports,
        jayFile.contract,
    );
    return fragment.validations;
}

describe('generate jay-html element hydrate', () => {
    // DL#282 — each create body is declared once and referenced by the enclosing create bodies.
    describe('hoisted create callbacks (DL#282)', () => {
        it.each([
            ['nested conditionals', 'conditions/hoisted-nested-conditionals'],
            [
                'if > forEach > if, with refs and $parent bindings',
                'collections/hoisted-foreach-in-conditional',
            ],
            // The region's consts stay in its own render function. The instance name differs between
            // copies, so the enclosing body is repeated, not shared.
            ['a region inside a conditional', 'contracts/page-with-region-in-conditional'],
        ])('for %s', async (_name, folder) => {
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });
    });

    describe('basics', () => {
        it('for simple file with dynamic text', async () => {
            const folder = 'basics/simple-dynamic-text';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#257: `jay-markdown` is read by the markdown target only; HTML targets strip it.
        it('strips the jay-markdown attribute', async () => {
            const folder = 'basics/jay-markdown-stripped';
            const file = await readFileAndGenerateElementHydrateFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementHydrateFile(folder));
        });

        it('for html-content binding', async () => {
            const folder = 'basics/html-content-binding';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for composite with dynamic text', async () => {
            const folder = 'basics/composite';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for refs with dynamic text', async () => {
            const folder = 'basics/refs';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for attributes with dynamic bindings only', async () => {
            const folder = 'basics/attributes';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for style bindings (dynamic style properties are adopted)', async () => {
            const folder = 'basics/style-bindings';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for dynamic attribute parent with child ref', async () => {
            const folder = 'basics/dynamic-attr-with-child-ref';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for mixed content dynamic text (adoptText by position, DL#102)', async () => {
            const folder = 'basics/mixed-content-dynamic-text';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for phase-aware dynamic text (only interactive bindings adopted)', async () => {
            const folder = 'basics/phase-aware-dynamic-text';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for phase-aware conditionals (only interactive conditions adopted)', async () => {
            const folder = 'basics/phase-aware-conditionals';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        /**
         * Regression guard (Design Log #253): the hydrate target keeps the non-throwing
         * `parseServerCondition` for non-interactive conditions, so an invalid one is a
         * validation, not an uncaught exception.
         */
        it('reports an invalid non-interactive if condition as a validation without throwing', async () => {
            const folder = 'basics/hydrate-invalid-non-interactive-condition';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toHaveLength(1);
            expect(hydrateFile.validations[0]).toMatch(
                /^Failed to parse expression \[slowFlag ==\]/,
            );
        });

        /**
         * Bug: the hydrate target dropped invalid attribute binding validations (Design Log #298).
         * Expected: exactly one `Failed to parse expression` validation per invalid binding, on
         *   every hydrate branch, never duplicated by the forEach / if create bodies.
         * Actual (before #298): 0 — `renderDynamicAttributes` kept only fragments with a dynamic
         *   import, and the walker filtered or rebuilt fragments without their validations.
         */
        describe('invalid attribute bindings (DL#298)', () => {
            const titleStyleError = /^Failed to parse expression \[color: \{title \^= 'x'\}\]/;
            const nameStyleError = /^Failed to parse expression \[color: \{name \^= 'x'\}\]/;

            it.each([
                ['a nested static element (!needsAdoption)', 'basics/invalid-style-binding-static'],
                [
                    'a root with a ref and static text (ref fallback)',
                    'basics/invalid-style-binding-root-ref',
                ],
                ['a root with dynamic text (simple adoptText)', 'basics/invalid-style-binding'],
                [
                    'a nested element with dynamic text (simple adoptText)',
                    'basics/invalid-style-binding-nested-text',
                ],
                [
                    'a parent with an interactive forEach child (adoptDynamicElement)',
                    'basics/invalid-style-binding-dynamic-children',
                ],
                [
                    'an interactive conditional root (create body is the single source)',
                    'basics/invalid-style-binding-interactive-condition',
                ],
                [
                    'a non-interactive conditional child (guarded adoption)',
                    'basics/invalid-style-binding-non-interactive-condition',
                ],
            ])('reports an invalid style binding once on %s', async (_name, folder) => {
                const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
                expect(hydrateFile.validations).toHaveLength(1);
                expect(hydrateFile.validations[0]).toMatch(titleStyleError);
            });

            it('reports one validation per forEach item root (text and non-text)', async () => {
                const hydrateFile = await readFileAndGenerateElementHydrateFile(
                    'basics/invalid-style-binding-foreach',
                );
                expect(hydrateFile.validations).toHaveLength(2);
                expect(hydrateFile.validations[0]).toMatch(
                    /^Failed to parse expression \[color: \{name \^= 'x'\}\]/,
                );
                expect(hydrateFile.validations[1]).toMatch(
                    /^Failed to parse expression \[color: \{name \^= 'y'\}\]/,
                );
            });

            // The forEach / if create body is the single source for its subtree, so the adopt
            // walk must not report the same binding again.
            it.each([
                ['forEach item roots', 'basics/invalid-style-binding-foreach', 2],
                [
                    'a nested element in a forEach item',
                    'basics/invalid-style-binding-foreach-nested',
                    1,
                ],
                [
                    'an interactive conditional root',
                    'basics/invalid-style-binding-interactive-condition',
                    1,
                ],
            ])('does not duplicate the validation for %s', async (_name, folder, count) => {
                expect(await hydrateWalkerValidations(folder)).toHaveLength(count);
            });

            it.each([
                'basics/invalid-class-binding',
                'basics/invalid-attribute-binding',
                'basics/invalid-property-binding',
                'basics/invalid-boolean-attribute-binding',
                'basics/invalid-boolean-property-binding',
            ])('reports the same validations as the element target for %s', async (folder) => {
                const elementFile = await readFileAndGenerateElementFile(folder);
                const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
                expect(elementFile.validations).toHaveLength(1);
                expect(hydrateFile.validations).toEqual(elementFile.validations);
            });
        });

        // DL#244 P1 — `{!flag}` and `{a . b}` are interactive text: adopted by coordinate, not frozen.
        it('for text binding forms (DL#244)', async () => {
            const folder = 'basics/text-binding-forms';
            const file = await readFileAndGenerateElementHydrateFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementHydrateFile(folder));
        });

        // DL#262 — whitespace text inside `<pre>` is kept by the server, so it takes a STATIC position.
        it('for preformatted text (DL#262)', async () => {
            const folder = 'basics/preformatted';
            const file = await readFileAndGenerateElementHydrateFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementHydrateFile(folder));
        });

        it('for literal braces (DL#262)', async () => {
            const folder = 'basics/literal-braces';
            const file = await readFileAndGenerateElementHydrateFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementHydrateFile(folder));
        });

        // DL#244 P2 — an async group is one STATIC among adoptDynamicElement children (main and forEach item).
        it('for async groups among dynamic children (DL#244)', async () => {
            const folder = 'async/async-among-dynamic';
            const file = await readFileAndGenerateElementHydrateFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementHydrateFile(folder));
        });

        // DL#299 — a when-* block works without its siblings: one placeholder per group, an empty one for a missing block.
        it.each([
            'async-resolved-only',
            'async-rejected-only',
            'async-split-parents',
            'async-resolved-only-among-dynamic',
        ])('for %s (DL#299)', async (name) => {
            const folder = `async/${name}`;
            const file = await readFileAndGenerateElementHydrateFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementHydrateFile(folder));
        });

        // DL#301 — groups in a table, a paragraph, a select and an svg take no wrapper.
        it('for async-in-table (DL#301)', async () => {
            const folder = 'async/async-in-table';
            const file = await readFileAndGenerateElementHydrateFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementHydrateFile(folder));
        });
    });

    describe('conditions', () => {
        // DL#282 — create bodies use the element target's renderer, so an SVG child keeps its namespace.
        it('for an SVG child with if / forEach (DL#282)', async () => {
            const folder = 'conditions/conditional-svg-child';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('reports <recurse> in a create body as unsupported (DL#282)', async () => {
            const hydrateFile = await readFileAndGenerateElementHydrateFile(
                'conditions/conditional-recursive-region',
            );
            expect(hydrateFile.validations).toEqual([
                `<recurse ref="treeItem"> is not supported inside an interactive if or forEach of a hydrated page`,
            ]);
        });

        it('for basic if/else conditions', async () => {
            const folder = 'conditions/conditions';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for conditions with refs', async () => {
            const folder = 'conditions/conditions-with-refs';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for conditions with static sibling containing dynamic content', async () => {
            const folder = 'conditions/conditions-with-static-sibling';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });
    });

    describe('collections', () => {
        it('for basic forEach', async () => {
            const folder = 'collections/collections';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for forEach with dynamic class on item element', async () => {
            const folder = 'collections/foreach-dynamic-class';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#193 Capability A — `$parent` bindings inside a forEach emit `dependsOnParent`
        // on hydrateForEach so a parent-only change re-runs item leaves during hydration.
        it('for a $parent binding inside a forEach', async () => {
            const folder = 'collections/foreach-parent-binding';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#193 Capability A — `$parent.$parent` forces both nested hydrateForEach loops.
        it('for a $parent.$parent binding inside nested forEach', async () => {
            const folder = 'collections/foreach-parent-binding-grandparent';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#243 Q11 — texts around a dropped template comment are one text node: one adoptText (or
        // STATIC), and a span with `{a}<!-- -->{b}` is element-only text again.
        it('for texts separated by a template comment (DL#243)', async () => {
            const folder = 'basics/comment-between-texts';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#242 — inside adoptDynamicElement every significant text child takes a position: dynamic
        // text is adopted positionally (positional `adoptText(accessor)`), static text is a STATIC placeholder — on a
        // regular element and on a forEach item root, beside interactive conditionals.
        it('for dynamic text beside an interactive conditional (DL#242)', async () => {
            const folder = 'conditions/text-beside-conditional';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // A forEach item root holding dynamic text directly (text only, with a dynamic attr, mixed with
        // an element child) adopts that text at the item root coordinate — per-child rendering
        // emitted nothing for a bare text node, leaving `adoptItem = () => []`.
        it('for forEach items whose root holds dynamic text', async () => {
            const folder = 'collections/foreach-text-item';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#241 G1 — hydrateForEach / hydrateConditional getters over `$parent` are widened.
        it('for forEach and if getters over $parent', async () => {
            const folder = 'collections/foreach-parent-collection';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // Regression: a non-interactive (slow/fast) conditional inside a forEach item must
        // guard against the item ViewState (vs1), not the page ViewState (viewState). The
        // adopt callback receives the item so `...(vs1.name ? [...] : [])` is emitted —
        // previously it wrongly emitted `...(viewState.name ? ...)`, so adoptElement targeted
        // a coordinate that wasn't in the DOM and hydration warned "coordinate not found".
        it('for non-interactive conditional inside forEach', async () => {
            const folder = 'collections/conditional-in-foreach';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });
    });

    describe('duplicate refs', () => {
        it('for headless contract with duplicate ref names', async () => {
            const folder = 'collections/duplicate-ref-only-one-used';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for same ref name in different branches', async () => {
            const folder = 'collections/duplicate-ref-different-branches';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        /**
         * Bug: boolean attributes bound to keyed headless (plugin) data rendered wrong.
         * Found in: design-log/235 - boolean attributes and fresh-project validation.md
         * Expected: `checked="ch.accepted"` / `checked="selected"` (documented condition syntax) and the
         *   single-binding form `checked="{selected}"` compile to a boolean property (dp) on the client and
         *   a present/absent attribute in SSR; `disabled="{ch.accepted}"` is the condition `ch.accepted`.
         * Actual: `checked` was a template-style PROPERTY — the condition form was emitted as a literal
         *   static attribute (always checked) and SSR wrote `checked="false"` (= checked) for the curly form;
         *   `disabled="{…}"` was a client parse error while SSR accepted it.
         */
        it('hydrates boolean attributes bound to headless data inside and outside forEach (DL#235)', async () => {
            const folder = 'contracts/boolean-attributes-headless';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        /**
         * DL#226: non-repeated sibling sub-contracts that each expose a leaf interactive tag with
         * the same name (`input`), all bound on one page, must each get a DISTINCT ref const
         * (`refInput` / `refInput2` / `refInput3`) rather than colliding on one `refInput` — which
         * previously produced `const [..., [refInput]] = ReferencesManager.for(...)` x3 and the
         * esbuild error "The symbol \"refInput\" has already been declared", so the page never
         * hydrated. Fixed by identifying refs by their full template path in
         * RefNameGenerator.newConstantName.
         * See design-log/226 - interactive ref const name collides across sibling sub-contracts.md
         */
        it('generates a unique ref const per non-repeated sibling sub-contract (DL#226)', async () => {
            const folder = 'contracts/duplicate-ref-sibling-inputs';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        /**
         * DL#226 companion (the reuse case): binding the SAME imported ref
         * (`form.firstName.input`) on two elements in one scope is ONE ref, so it must yield
         * exactly ONE const (`refInput`) reused by both usages — not two consts.
         */
        it('reuses a single ref const when the same imported ref is bound twice (DL#226)', async () => {
            const folder = 'contracts/reused-ref-same-import';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });
    });

    describe('components', () => {
        it('for counter component', async () => {
            const folder = 'components/counter';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for component in component', async () => {
            const folder = 'components/component-in-component';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('kebab-case component names resolve to camelCase imports', async () => {
            const folder = 'components/kebab-case-component';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // Note: keyed headless validation is tested in generate-element.test.ts (standard compiler).
        // The hydrate compiler has the same validation but the test resolver doesn't support
        // keyed headless plugin resolution in the hydrate fixture setup.
    });

    describe('headless instances', () => {
        it('headless instance with forEach in template resolves bindings', async () => {
            const folder = 'contracts/page-with-headless-foreach-template';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            // Must contain hydrateForEach for the words array — not a direct adoptText
            expect(hydrateFile.val).toMatch(/hydrateForEach|forEach/);
            expect(hydrateFile.val).toMatch(/\.words/);
        });

        it('for page-level headless component', async () => {
            const folder = 'contracts/page-using-counter';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for simple headless instance', async () => {
            const folder = 'contracts/page-with-headless-instance';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#244 P3 — loose text in a headless instance body is wrapped with the element (three targets).
        it('for loose text in a headless instance body (DL#244)', async () => {
            const folder = 'contracts/headless-instance-loose-text';
            const file = await readFileAndGenerateElementHydrateFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementHydrateFile(folder));
        });

        // DL#196 — a coded (`src=`) headless region flattens the card template into the page and hydrates
        // it via `makeHeadlessInstanceComponent(renderFn, card, coord)`. The two `<jay:card>` regions carry
        // the card body as source-owned markup (no slots/overrides); each hydrates its own `childComp`.
        it('for coded region (DL#196)', async () => {
            const folder = 'contracts/page-with-coded-region';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#196 under repetition: the parent repeats a coded card region via forEach. The flattened
        // render fn is hoisted once; each item mounts its own `childComp(_HeadlessCard0, …, refRichCards())`
        // with a keyed coordinate function, wiring its own collection ref.
        it('for coded region under a parent forEach (DL#196)', async () => {
            const folder = 'contracts/page-with-coded-region-foreach';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#196 — a no-code structural passthrough region hydrates via the inline
        // identity passthrough and the prop getter carries the coerced static prop
        // values (enum member, number literal, boolean literal), matching the SSR.
        it('for no-code structural passthrough instance — coerced static props (DL#196)', async () => {
            const folder = 'contracts/page-with-structural-badge';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for headless instance inside forEach', async () => {
            const folder = 'contracts/page-with-headless-in-foreach';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for headless instance as root element', async () => {
            const folder = 'contracts/page-with-headless-root-instance';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
        });

        it('for headless instance inside keyed headless forEach', async () => {
            const folder = 'contracts/headless-instance-in-keyed-foreach';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#198 Design D (D-4 hydrate parity) — the hydrate twin of the element-target free-ref tests. The
        // adopt render function lists the free ref in the region's ReferencesManager, the factory receives the
        // free-ref names (`makeHeadlessInstanceComponent(..., ['dismiss'])`), the page wires a per-region
        // FreeReferenceManager via `setFreeRefManager`, and `childCompHydrate` (and, for conditionals/list
        // additions, `childComp`) receives it — so `refs.<region>.<freeRef>` survives hydration.
        it('for a region free ref as a boundary event source (DL#198 D-1)', async () => {
            const folder = 'contracts/page-with-free-ref';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#241 — `$parent` bindings in a region body are adopted (classified interactive even though
        // the region's own contract does not list them), and childCompHydrate receives `__parentContext`.
        it('for $parent bindings in a region body (DL#241)', async () => {
            const folder = 'contracts/page-with-region-parent-binding';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('reports $parent climbing past the scope enclosing a region once (DL#241)', async () => {
            const folder = 'contracts/page-with-region-parent-binding-too-deep';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([
                '<jay:gallery> body uses $parent 2 levels up; a region body can only reach the scope enclosing the <jay:gallery> tag ($parent.x)',
            ]);
        });

        it('for a collection of regions each carrying a free ref (DL#198 Case 1)', async () => {
            const folder = 'contracts/page-with-free-ref-collection';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#268 — nested region: the inner region's auto ref is not a free ref of the outer region.
        it('for a region nested inside a region (DL#268)', async () => {
            const folder = 'contracts/page-with-nested-region';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        // DL#268 — ref-less regions of different contracts get distinct, contract-qualified page refs.
        it('for ref-less regions of different contracts (DL#268)', async () => {
            const folder = 'contracts/page-with-auto-ref-regions';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('for a free ref inside a region-internal forEach (DL#198 Case 2)', async () => {
            const folder = 'contracts/page-with-free-ref-in-foreach';
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(hydrateFile.validations).toEqual([]);
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });
    });
    /**
     * Bug: string values containing a single quote (or a backslash) in jay-html are interpolated
     * into single-quoted JS literals without escaping, so the generated code does not compile
     * (`'the product's'`) or silently changes the value (`'a \ b'` evaluates to `a  b`).
     * Found in: design-log/250 - compiler string literal escaping.md
     * Expected: every static value is emitted as a JS literal that evaluates to the authored text.
     * Actual: component props and `value`-style properties emit an unescaped `'`; text and
     * attribute values drop `\`; SSR static attributes keep a raw `"` inside `attr="..."`;
     * React static attributes keep a raw `"` inside `{"..."}`.
     */
    describe('string literal escaping (DL#250)', () => {
        it('should escape quotes and backslashes in static text and attribute values', async () => {
            const folder = 'basics/string-literal-escaping';
            const generated = await readFileAndGenerateElementHydrateFile(folder);
            expect(generated.validations).toEqual([]);
            expect(await prettify(generated.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('should escape a single quote in a headless component prop value', async () => {
            const folder = 'contracts/headless-prop-with-quote';
            const generated = await readFileAndGenerateElementHydrateFile(folder);
            expect(generated.validations).toEqual([]);
            expect(await prettify(generated.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('should escape a single quote in a headfull component prop value', async () => {
            const folder = 'components/prop-with-quote';
            const generated = await readFileAndGenerateElementHydrateFile(folder);
            expect(generated.validations).toEqual([]);
            expect(await prettify(generated.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });

        it('should escape a quoted static part of a dynamic style attribute', async () => {
            const folder = 'basics/style-with-quoted-static-part';
            const generated = await readFileAndGenerateElementHydrateFile(folder);
            expect(generated.validations).toEqual([]);
            expect(await prettify(generated.val)).toEqual(
                await readFixtureElementHydrateFile(folder),
            );
        });
    });
    /**
     * Bug: the hydrate walker ignored `<with-data>`, so its body resolved against the page's
     *   root type — `forEach="."` under `<with-data accessor="tree">` failed as "not an array".
     * Found in: DL#298 review — hydrate now surfaces subtree validations it used to drop, which
     *   exposed this on the documented recursive-menu pattern.
     * Expected: 0 validations, matching the element target.
     * Actual: "forEach directive - resolved forEach type is not an array [forEach=.]".
     */
    describe('with-data scope (DL#298)', () => {
        it('resolves forEach="." against the with-data accessor type', async () => {
            const hydrateFile = await readFileAndGenerateElementHydrateFile(
                'recursive-html/indirect-recursion-2',
            );
            expect(hydrateFile.validations).toEqual([]);
        });

        /**
         * Bug: returning only the element target's validations for a `<with-data>` subtree
         *   dropped its adoption code, so `menuItem` was neither registered nor adopted while the
         *   refs type still declared it.
         * Found in: DL#298 review round 2.
         * Expected: the subtree's ref is registered and adopted, as before DL#298.
         * Actual: `ReferencesManager.for(options, [], ...)` and `adoptElement('S0/0', {}, [])`.
         */
        it('keeps adopting refs inside the with-data subtree', async () => {
            const hydrateFile = await readFileAndGenerateElementHydrateFile(
                'recursive-html/indirect-recursion-2',
            );
            expect(await prettify(hydrateFile.val)).toEqual(
                await readFixtureElementHydrateFile('recursive-html/indirect-recursion-2'),
            );
        });
    });

    /**
     * DL#298: a page clean on the element target must not fail on the hydrate target, except
     * the pages using `<recurse>`, which a hydrated page does not support (each reports why).
     */
    describe('validation parity with the element target (DL#298)', () => {
        const hydrateUnsupportedRecursion = new Set([
            'conditions/conditional-recursive-region',
            'recursive-html/binary-tree',
            'recursive-html/indirect-recursion',
            'recursive-html/linked-list',
            'recursive-html/nested-comments',
            'recursive-html/simple-tree',
            'recursive-html/tree-with-conditional',
            'recursive-html/with-data-at-root',
        ]);

        // Pages that need a project around them (their plugin) do not compile standalone.
        const needsProject = new Set(['plugin-styles/src/components/child']);
        const skipped = (folder: string) =>
            hydrateUnsupportedRecursion.has(folder) || needsProject.has(folder);

        it.skip.each(fixtureFolders().filter(skipped))('%s', () => {});

        it.for(fixtureFolders().filter((folder) => !skipped(folder)))(
            '%s',
            async (folder, context) => {
                const elementFile = await readFileAndGenerateElementFile(folder);
                // Only pages clean on the element target are in scope for parity.
                if (elementFile.validations.length > 0) context.skip();
                const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
                expect(hydrateFile.validations).toEqual([]);
            },
        );
    });
});

/** Every fixture folder holding a `<folder-name>.jay-html` page. */
function fixtureFolders(directory = fixturesRoot(), relativePath = ''): string[] {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        if (!entry.isDirectory()) return [];
        const folder = relativePath ? `${relativePath}/${entry.name}` : entry.name;
        const fullPath = path.join(directory, entry.name);
        const isPage = fs.existsSync(path.join(fullPath, `${entry.name}.jay-html`));
        return [...(isPage ? [folder] : []), ...fixtureFolders(fullPath, folder)];
    });
}
