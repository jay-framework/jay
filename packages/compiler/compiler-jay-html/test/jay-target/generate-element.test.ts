import {
    readFixtureElementFile,
    readFixtureFile,
    readFixtureFileRaw,
} from '../test-utils/file-utils';
import { readFileAndGenerateElementFile } from '../test-utils/file-utils';
import { prettify, RuntimeMode } from '@jay-framework/compiler-shared';

describe('generate jay-html element', () => {
    describe('basics', () => {
        it('for simple file with dynamic text', async () => {
            const folder = 'basics/simple-dynamic-text';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        /**
         * Bug: the element target drops the parse failure of an invalid style binding.
         * Found in: Design Log #296 (recorded as an `it.fails` by Design Log #253).
         * Expected: one `Failed to parse expression` validation and no `style` entry on the div.
         * Actual: no validation; the raw binding is emitted as `style: {cssText: ...}`.
         */
        it('reports an invalid style binding as a validation and emits no style', async () => {
            const folder = 'basics/invalid-style-binding';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toHaveLength(1);
            expect(elementFile.validations[0]).toMatch(
                /^Failed to parse expression \[color: \{title \^= 'x'\}\]/,
            );
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for simple file with static text', async () => {
            const folder = 'basics/simple-static-text';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for text with apostrophe', async () => {
            const folder = 'basics/text-with-apostrophe';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for html entities in text', async () => {
            const folder = 'basics/html-entities';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#257: `jay-markdown` is read by the markdown target only; HTML targets strip it.
        it('strips the jay-markdown attribute', async () => {
            const folder = 'basics/jay-markdown-stripped';
            const file = await readFileAndGenerateElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for html-content binding', async () => {
            const folder = 'basics/html-content-binding';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for an empty element', async () => {
            const folder = 'basics/empty-element';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for different data types', async () => {
            const folder = 'basics/data-types';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for a composition of divs', async () => {
            const folder = 'basics/composite';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for composition of divs 2', async () => {
            const folder = 'basics/composite 2';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for styles', async () => {
            const folder = 'basics/styles';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for styles with URLs containing single quotes', async () => {
            const folder = 'basics/styles-with-urls';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for style bindings', async () => {
            const folder = 'basics/style-bindings';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('refs', async () => {
            const folder = 'basics/refs';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('with different attributes and properties', async () => {
            const folder = 'basics/attributes';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('with different view state input types', async () => {
            const folder = 'basics/dynamic-text-input-types';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('whitespace collapsing and handling', async () => {
            const folder = 'basics/whitespace-and-text';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('head links injection', async () => {
            const folder = 'basics/head-links';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });
    });

    describe('conditions', () => {
        it('for conditional', async () => {
            const folder = 'conditions/conditions';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for conditional with refs', async () => {
            const folder = 'conditions/conditions-with-refs';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for conditional with the same ref on different branches', async () => {
            const folder = 'conditions/conditions-with-repeated-ref';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for enums and conditions', async () => {
            const folder = 'conditions/conditions-with-enum';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });
    });

    describe('collections', () => {
        it('for collections', async () => {
            const folder = 'collections/collections';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for collections with refs', async () => {
            const folder = 'collections/collection-with-refs';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#193 Capability A — `$parent` text/attribute bindings inside a forEach compile
        // to a widened closure (`(vs1, _p1) => _p1.field`) and a `dependsOnParent` forEach flag.
        it('for a $parent binding inside a forEach', async () => {
            const folder = 'collections/foreach-parent-binding';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#193 Capability A — `$parent.$parent` in a nested forEach flags BOTH loops so the
        // grandparent change reaches the inner leaf.
        it('for a $parent.$parent binding inside nested forEach', async () => {
            const folder = 'collections/foreach-parent-binding-grandparent';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#243 Q11 — template comments are dropped by the parser; the texts around them are merged
        // into one text node, as the browser builds them.
        it('for texts separated by a template comment (DL#243)', async () => {
            const folder = 'basics/comment-between-texts';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for dynamic text beside an interactive conditional (DL#242)', async () => {
            const folder = 'conditions/text-beside-conditional';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for forEach items whose root holds dynamic text', async () => {
            const folder = 'collections/foreach-text-item';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#241 G1 — `forEach="$parent.x"` and `if="$parent.x"` widen their getter closures
        // (`(vs1, _p1) => _p1.tags`) so the runtime can supply the parent chain.
        it('for forEach and if getters over $parent', async () => {
            const folder = 'collections/foreach-parent-collection';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#193 Capability A — `$parent` at the root scope (no enclosing forEach/with-data)
        // is a compile-time error.
        it('reports $parent used at the root scope with no parent', async () => {
            const folder = 'basics/parent-at-root';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([
                '$parent used but there is no parent scope 1 level(s) up',
            ]);
        });

        it('for collections with repeated refs', async () => {
            const folder = 'collections/collection-with-repeating-refs';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for nested collections with refs in variants', async () => {
            const folder = 'collections/nested-collection-with-refs-in-variants';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for collections with conditions', async () => {
            const folder = 'collections/collections-with-conditions';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for nested arrays with students', async () => {
            const folder = 'collections/nested-arrays-with-students';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for nested collections with repeating refs', async () => {
            const folder = 'collections/nested-collection-with-repeating-refs';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for duplicate ref names in different branches', async () => {
            const folder = 'collections/duplicate-ref-different-branches';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for duplicate ref names where only one is used', async () => {
            const folder = 'collections/duplicate-ref-only-one-used';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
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
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        /**
         * DL#226 companion (the reuse case): binding the SAME imported ref
         * (`form.firstName.input`) on two elements in one scope is ONE ref, so it must yield
         * exactly ONE const (`refInput`) reused by both usages — not two consts. Guards against the
         * identity-based disambiguation over-firing and splitting a genuinely-shared ref.
         */
        it('reuses a single ref const when the same imported ref is bound twice (DL#226)', async () => {
            const folder = 'contracts/reused-ref-same-import';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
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
        it('renders boolean attributes bound to headless data inside and outside forEach (DL#235)', async () => {
            const folder = 'contracts/boolean-attributes-headless';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for pre-rendered slow arrays with slowForEach', async () => {
            const folder = 'collections/slow-for-each';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });
    });

    describe('components', () => {
        describe('for main trusted environment (running in main window, component is not sandboxed)', () => {
            const importerMode: RuntimeMode = RuntimeMode.MainTrusted;
            it('for simple refs', async () => {
                const folder = 'components/counter';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-trusted'),
                );
            });

            it('nesting components in other components', async () => {
                const folder = 'components/component-in-component';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-trusted'),
                );
            }, 10000);

            it('kebab-case component names resolve to camelCase imports', async () => {
                const folder = 'components/kebab-case-component';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-trusted'),
                );
            });

            it('headless instance with forEach in template resolves bindings correctly', async () => {
                const folder = 'contracts/page-with-headless-foreach-template';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
            });

            it('keyed headless used as inline element produces validation error', async () => {
                const folder = 'contracts/page-with-keyed-headless-element';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations.length).toBeGreaterThan(0);
                expect(elementFile.validations[0]).toMatch(/cannot be used as an inline element/);
            });

            it('keyed headless used as <jay:keyName> (key as tag) produces validation error', async () => {
                const folder = 'contracts/page-with-keyed-headless-as-tag';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations.length).toBeGreaterThan(0);
                expect(elementFile.validations[0]).toMatch(/cannot be used as an inline element/);
            });

            it('dynamic nesting components in other components', async () => {
                const folder = 'components/dynamic-component-in-component';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-trusted'),
                );
            });

            it('recursive-components', async () => {
                const folder = 'components/recursive-components';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-trusted'),
                );
            });

            it('recursive-components-2', async () => {
                const folder = 'components/recursive-components-2';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-trusted'),
                );
            });

            it('tree', async () => {
                const folder = 'components/tree';
                const elementFile = await readFileAndGenerateElementFile(folder, {
                    importerMode,
                    givenFile: 'tree-node',
                });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-trusted'),
                );
            });
        });

        describe('for main sandboxed environment (running in main window, component is sandboxed)', () => {
            const importerMode: RuntimeMode = RuntimeMode.MainSandbox;
            it('for simple refs', async () => {
                const folder = 'components/counter';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-sandbox'),
                );
            });

            it('nesting components in other components', async () => {
                const folder = 'components/component-in-component';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-sandbox'),
                );
            });

            it('dynamic nesting components in other components', async () => {
                const folder = 'components/dynamic-component-in-component';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-sandbox'),
                );
            });

            it('recursive-components', async () => {
                const folder = 'components/recursive-components';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-sandbox'),
                );
            });

            it('recursive-components-2', async () => {
                const folder = 'components/recursive-components-2';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-sandbox'),
                );
            });

            it('tree', async () => {
                const folder = 'components/tree';
                const elementFile = await readFileAndGenerateElementFile(folder, {
                    importerMode,
                    givenFile: 'tree-node',
                });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-sandbox'),
                );
            });

            // DL#193 Phase 4 — a $parent binding inside a forEach renders main-side even
            // when sandboxed: the main-sandbox output carries the same `_p1` closure
            // bindings (`da`/`dt` with `_p1.listTitle`) and the `dependsOnParent` forEach
            // flag as the trusted output. The worker only tracks the collection skeleton.
            it('$parent binding inside a forEach (DL#193)', async () => {
                const folder = 'collections/foreach-parent-binding';
                const elementFile = await readFileAndGenerateElementFile(folder, { importerMode });
                expect(elementFile.validations).toEqual([]);
                expect(await prettify(elementFile.val)).toEqual(
                    await readFixtureFile(folder, 'generated-element-main-sandbox'),
                );
            });
        });
    });

    describe('html namespaces', () => {
        it('for simple svg', async () => {
            const folder = 'html-namespaces/simple-svg';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for simple mathml', async () => {
            const folder = 'html-namespaces/simple-mathml';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });
    });

    describe('linked contract', () => {
        it('generate element file with linked contract', async () => {
            const folder = 'contracts/page-using-counter';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(
                await prettify(await readFixtureFileRaw(folder, 'page-using-counter.jay-html.ts')),
            );
        });

        it('generate element file with headless component instance (inline template)', async () => {
            const folder = 'contracts/page-with-headless-instance';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(
                await prettify(
                    await readFixtureFileRaw(folder, 'page-with-headless-instance.jay-html.ts'),
                ),
            );
        });

        // DL#196 — a no-code (structural) region flattens the component template into the page as a
        // source-owned region backed by `makePassthroughHeadlessInstanceComponent`. The page mounts it
        // via `childComp(_HeadlessBadge0, propsGetter, ref)`; the prop getter coerces static attribute
        // values to the declared prop types (enum → member, number → literal, boolean → literal).
        it('generate element file with no-code structural passthrough region — passthrough childComp + coerced static props (DL#196)', async () => {
            const folder = 'contracts/page-with-structural-badge';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#196 — a coded (`src=`) headless region: the card template is flattened into the page as
        // source-owned markup and compiled to `makeHeadlessInstanceComponent(renderFn, card, coord)`.
        // Both `<jay:card>` regions share the single `card` logic import; each mounts its own `childComp`.
        it('generate element file with coded region (DL#196)', async () => {
            const folder = 'contracts/page-with-coded-region';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#196 under repetition: parent repeats a coded card region via forEach. The flattened render
        // fn is hoisted once; the `childComp` and its collection ref (`refRichCards()`) live inside the
        // forEach item callback, with a keyed coordinate function.
        it('generate element file with coded region under a parent forEach (DL#196)', async () => {
            const folder = 'contracts/page-with-coded-region-foreach';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#198 Design D — a free ref (a region-body element ref NOT declared by the region's contract,
        // here `<button ref="dismiss">`) is re-emitted on the region boundary as a typed event source. The
        // region's render manager lists it (`['cardAction', 'dismiss']`), the factory receives the free-ref
        // names (`makeHeadlessInstanceComponent(..., ['dismiss'])`), and the page keeps `plainCard` a plain
        // component ref while wiring a per-region FreeReferenceManager (`refPlainCardFreeRefManager`) via
        // `setFreeRefManager` and handing it to `childComp` — so `refs.plainCard.dismiss.onclick` resolves
        // as a boundary event source. The author `card.ts` is untouched.
        it('generate element file with a region free ref as a boundary event source (DL#198)', async () => {
            const folder = 'contracts/page-with-free-ref';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#241 — a region body binding `$parent` (text, attribute, `if`, `forEach`) compiles to
        // widened closures, and the region mount site splices the enclosing scope as the reserved
        // `__parentContext` prop (`vs` at the page, `vs1` for a region inside a page forEach).
        it('generate element file with $parent bindings in a region body (DL#241)', async () => {
            const folder = 'contracts/page-with-region-parent-binding';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#241 V1 — a page field bound inside a region body without `$parent` names the fix.
        it('suggests $parent for a page field bound in a region body (DL#241)', async () => {
            const folder = 'contracts/page-with-region-missing-parent';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([
                'the data field [stockLabel] not found in Jay data — it is defined in the enclosing scope; reach it with $parent.stockLabel',
                'forEach directive - failed to resolve forEach type [forEach=images] — it is defined in the enclosing scope; reach it with $parent.images',
            ]);
        });

        // DL#241 — a region body reaches only the scope enclosing the `<jay:X>` tag.
        it('reports $parent climbing past the scope enclosing a region (DL#241)', async () => {
            const folder = 'contracts/page-with-region-parent-binding-too-deep';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([
                '<jay:gallery> body uses $parent 2 levels up; a region body can only reach the scope enclosing the <jay:gallery> tag ($parent.x)',
            ]);
        });

        // DL#198 Design D (Case 1) — a COLLECTION of regions: a coded region (`<jay:card ref="region">`)
        // repeated under a page forEach, whose body carries a free ref (`<button ref="dismiss">`). The
        // region ref is a compCollection nested under the forEach child manager; its per-region
        // FreeReferenceManager declares `dismiss` as an elementCollection (one dismiss per region) and is
        // registered via `(cardsRefManager.get('region') as ComponentCollectionRefImpl<...>).setFreeRefManager`.
        // Each forEach item's `childComp` receives that shared manager, so `refs.region.dismiss` reaches
        // every card as a boundary event source.
        it('generate element file with a collection of regions each carrying a free ref (DL#198 Case 1)', async () => {
            const folder = 'contracts/page-with-free-ref-collection';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#198 Design D (Case 2) — a free ref (`<button ref="dismiss">`) that lives inside the region's
        // OWN internal forEach. The ref is hoisted out of the forEach child manager to the top level of the
        // region's combined manager as an elementCollection (so `getPublicAPI()` exposes `dismiss` flat for
        // the driver), while `refDismiss()` is still invoked inside the forEach (coordinate/viewState come
        // from the construction context). The page keeps `region` a single component ref but declares its
        // FreeReferenceManager's `dismiss` as an elementCollection (one per list item), cast via
        // `ComponentRefsImpl` — so `refs.region.dismiss` fires per item as a boundary event source.
        it('generate element file with a free ref inside a region-internal forEach (DL#198 Case 2)', async () => {
            const folder = 'contracts/page-with-free-ref-in-foreach';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#268 — a ref-less region nested in a ref-less region: the inner region's auto ref is a component
        // ref of the outer region, NOT a free ref (no FreeRefManager for the outer region).
        it('generate element file with a region nested inside a region (DL#268)', async () => {
            const folder = 'contracts/page-with-nested-region';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#268 — ref-less regions of different contracts both get the `AR0` placeholder; their page refs are
        // contract-qualified (`galleryAr0`, `cardAr0`) so the card's FreeRefManager is declared, not dropped.
        it('generate element file with ref-less regions of different contracts (DL#268)', async () => {
            const folder = 'contracts/page-with-auto-ref-regions';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('generate element file with headless component instance inside forEach', async () => {
            const folder = 'contracts/page-with-headless-in-foreach';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(
                await prettify(
                    await readFixtureFileRaw(folder, 'page-with-headless-in-foreach.jay-html.ts'),
                ),
            );
        });

        it('generate element file with headless component instance with multiple children', async () => {
            const folder = 'contracts/page-with-headless-multi-child';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(
                await prettify(
                    await readFixtureFileRaw(folder, 'page-with-headless-multi-child.jay-html.ts'),
                ),
            );
        });

        it('generate element file with linked contract with sub-contracts', async () => {
            const folder = 'contracts/page-using-named-counter';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(
                await prettify(
                    await readFixtureFileRaw(folder, 'page-using-named-counter.jay-html.ts'),
                ),
            );
        });
    });

    describe('async rendering', () => {
        it('for async simple types', async () => {
            const folder = 'async/async-simple-types';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for async objects', async () => {
            const folder = 'async/async-objects';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('for async arrays', async () => {
            const folder = 'async/async-arrays';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#244 P2 — an async group is one STATIC among adoptDynamicElement children (main and forEach item).
        it('for async groups among dynamic children (DL#244)', async () => {
            const folder = 'async/async-among-dynamic';
            const file = await readFileAndGenerateElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#244 P1 — `{!flag}` and `{a . b}` are interactive text: adopted by coordinate, not frozen.
        it('for text binding forms (DL#244)', async () => {
            const folder = 'basics/text-binding-forms';
            const file = await readFileAndGenerateElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#262 — `<pre>` children are elements, and whitespace inside `<pre>` is content.
        it('for preformatted text (DL#262)', async () => {
            const folder = 'basics/preformatted';
            const file = await readFileAndGenerateElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#262 — `&#123;` / `&#125;` are literal braces, not a binding.
        it('for literal braces (DL#262)', async () => {
            const folder = 'basics/literal-braces';
            const file = await readFileAndGenerateElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementFile(folder));
        });

        // DL#244 P3 — loose text in a headless instance body is wrapped with the element (three targets).
        it('for loose text in a headless instance body (DL#244)', async () => {
            const folder = 'contracts/headless-instance-loose-text';
            const file = await readFileAndGenerateElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureElementFile(folder));
        });
    });

    describe('recursive HTML', () => {
        it('simple tree with array recursion', async () => {
            const folder = 'recursive-html/simple-tree';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('indirect recursion through container', async () => {
            const folder = 'recursive-html/indirect-recursion';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('indirect recursion through container 2', async () => {
            const folder = 'recursive-html/indirect-recursion-2';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('nested btree with accessor recursion and with-data', async () => {
            const folder = 'recursive-html/nested-btree';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('tree with conditional recursion', async () => {
            const folder = 'recursive-html/tree-with-conditional';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('nested comments thread', async () => {
            const folder = 'recursive-html/nested-comments';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('linked list with single optional child', async () => {
            const folder = 'recursive-html/linked-list';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('binary tree with multiple optional children', async () => {
            const folder = 'recursive-html/binary-tree';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('should report error when nested recursion missing context switch', async () => {
            // Test that we catch when someone tries to access nested properties
            // without using <with-data> or forEach to switch context
            const folder = 'recursive-html/nested-without-context';
            const elementFile = await readFileAndGenerateElementFile(folder);

            // Should have validation errors
            expect(elementFile.validations.length).toBeGreaterThan(0);

            // Should report that 'name' property is not found in root ViewState
            // (because we're trying to access tree.name without switching context to tree)
            const nameError = elementFile.validations.find(
                (v) => v.includes('name') && v.includes('not found'),
            );
            expect(nameError).toBeDefined();
            expect(nameError).toContain('the data field [name] not found in Jay data');

            // Should also report that 'children' property is not found
            const childrenError = elementFile.validations.find(
                (v) => v.includes('children') && v.includes('not found'),
            );
            expect(childrenError).toBeDefined();
            expect(childrenError).toContain('the data field [children] not found in Jay data');
        });

        it('two with-data, conditions and refs', async () => {
            // Test that <with-data> at the root level generates proper code wrapped in de()
            const folder = 'recursive-html/two-with-data';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
        });
        it('with-data at root of body', async () => {
            // Test that <with-data> at the root level generates proper code wrapped in de()
            const folder = 'recursive-html/with-data-at-root';
            const elementFile = await readFileAndGenerateElementFile(folder);
            expect(elementFile.validations).toEqual([]);
            expect(await prettify(elementFile.val)).toEqual(await readFixtureElementFile(folder));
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
            const generated = await readFileAndGenerateElementFile(folder);
            expect(generated.validations).toEqual([]);
            expect(await prettify(generated.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('should escape a single quote in a headless component prop value', async () => {
            const folder = 'contracts/headless-prop-with-quote';
            const generated = await readFileAndGenerateElementFile(folder);
            expect(generated.validations).toEqual([]);
            expect(await prettify(generated.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('should escape a single quote in a headfull component prop value', async () => {
            const folder = 'components/prop-with-quote';
            const generated = await readFileAndGenerateElementFile(folder);
            expect(generated.validations).toEqual([]);
            expect(await prettify(generated.val)).toEqual(await readFixtureElementFile(folder));
        });

        it('should escape a quoted static part of a dynamic style attribute', async () => {
            const folder = 'basics/style-with-quoted-static-part';
            const generated = await readFileAndGenerateElementFile(folder);
            expect(generated.validations).toEqual([]);
            expect(await prettify(generated.val)).toEqual(await readFixtureElementFile(folder));
        });
    });
});
