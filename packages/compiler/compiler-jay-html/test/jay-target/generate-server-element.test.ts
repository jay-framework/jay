import { prettify } from '@jay-framework/compiler-shared';
import { UNSUPPORTED_TARGET_PARENT_MESSAGE } from '../../lib/expressions/expression-compiler';
import {
    readFileAndGenerateServerElementFile,
    readFixtureServerElementFile,
    readFileAndGenerateElementHydrateFile,
    readFileAndGenerateElementFile,
} from '../test-utils/file-utils';

describe('generate jay-html server element', () => {
    describe('basics', () => {
        it('for simple file with dynamic text', async () => {
            const folder = 'basics/simple-dynamic-text';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        // DL#257: `jay-markdown` is read by the markdown target only; HTML targets strip it.
        it('strips the jay-markdown attribute', async () => {
            const folder = 'basics/jay-markdown-stripped';
            const file = await readFileAndGenerateServerElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureServerElementFile(folder));
        });

        it('for html-content binding', async () => {
            const folder = 'basics/html-content-binding';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        /**
         * Bug: a slow (non-interactive) html-content binding on a page with interactive bindings
         *   failed to compile for the server target.
         * Found in: DL#261 implementation (server emit site trace).
         * Expected: the value is emitted raw through `htmlOf`, with no coordinate.
         * Actual: "html-content binding {body} must be the sole child…" — the phase-aware coordinate
         *   logic dropped the text fragment before the html-content check.
         */
        it('for a slow html-content binding on a page with interactive bindings', async () => {
            const folder = 'basics/html-content-slow-binding';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        // DL#261: toClientViewState projects html-content (page, nested forEach, headless instances).
        it('for html-content projection to the client ViewState', async () => {
            const folder = 'contracts/page-with-html-content-projection';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        /**
         * Bug: an invalid binding expression in an attribute crashes the SSR compile.
         * Found in: review of the string-escaping fix, Design Log #250 (pre-existing on main).
         * Expected: the server target reports the parse failure as a validation, the same message
         *   the element target reports for the same binding.
         * Actual: `TypeError: doParse(...) is not a function or its return value is not iterable` —
         *   the `template` parse fallback is a bare RenderFragment, not the `[fragment, isDynamic]` tuple.
         */
        it('reports an invalid attribute binding as a validation instead of throwing', async () => {
            const folder = 'basics/invalid-attribute-binding';
            const elementFile = await readFileAndGenerateElementFile(folder);
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(elementFile.validations).toHaveLength(1);
            expect(elementFile.validations[0]).toMatch(
                /^Failed to parse expression \[\{title \^= \\'x\\'\}\]/,
            );
            expect(serverFile.validations).toEqual(elementFile.validations);
        });

        /**
         * Bug: an invalid binding in any server render site either crashes the SSR compile
         *   (template sites) or is silently dropped (`class`, boolean attributes, `if`).
         * Found in: Design Log #253.
         * Expected: the server target returns no output and the element target's validation.
         * Actual: a TypeError, or rendered output with no validation.
         */
        describe.each([
            'invalid-text-binding',
            'invalid-text-binding-with-entity',
            'invalid-class-binding',
            'invalid-property-binding',
            'invalid-boolean-attribute-binding',
            'invalid-boolean-property-binding',
            'invalid-if-condition',
        ])('reports the element validation for %s', (fixture) => {
            const folder = `basics/${fixture}`;

            it('with the same message as the element target and no output', async () => {
                const elementFile = await readFileAndGenerateElementFile(folder);
                const serverFile = await readFileAndGenerateServerElementFile(folder);
                expect(elementFile.validations).toHaveLength(1);
                expect(elementFile.validations[0]).toMatch(/^Failed to parse expression \[/);
                expect(serverFile.validations).toEqual(elementFile.validations);
                expect(serverFile.val).toEqual('');
            });
        });

        it('reports an invalid style binding as a validation with no output', async () => {
            const serverFile = await readFileAndGenerateServerElementFile(
                'basics/invalid-style-binding',
            );
            expect(serverFile.validations).toHaveLength(1);
            expect(serverFile.validations[0]).toMatch(
                /^Failed to parse expression \[color: \{title \^= 'x'\}\]/,
            );
            expect(serverFile.val).toEqual('');
        });

        /**
         * Bug: the element target dropped the parse failure of an invalid style binding.
         * Found in: Design Log #253 implementation; fixed by Design Log #298.
         * Expected: one `Failed to parse expression` validation, equal to the server's.
         * Actual (before #298): none — `renderStyleAttribute` destructured the `styleDeclarations`
         *   fallback RenderFragment, took the static `cssText` branch and discarded its validations.
         */
        it('reports the same invalid style binding validation in the element target', async () => {
            const folder = 'basics/invalid-style-binding';
            const elementFile = await readFileAndGenerateElementFile(folder);
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(elementFile.validations).toHaveLength(1);
            expect(serverFile.validations).toEqual(elementFile.validations);
        });

        describe('reports every invalid binding in a file (DL#296)', () => {
            const firstMessageOfX = /^Failed to parse expression \[\{title \^= \\'x\\'\}\]/;

            /**
             * Bug: the server target stops at the first invalid binding.
             * Found in: Design Log #296.
             * Expected: every invalid binding is reported, equal to the element target's list.
             * Actual: only the first message — the DL#253 throw aborts the render.
             */
            it('reports an invalid text and an invalid class binding', async () => {
                const folder = 'basics/invalid-two-bindings';
                const elementFile = await readFileAndGenerateElementFile(folder);
                const serverFile = await readFileAndGenerateServerElementFile(folder);
                expect(elementFile.validations).toHaveLength(2);
                expect(serverFile.validations).toEqual(elementFile.validations);
                expect(serverFile.val).toEqual('');
            });

            /**
             * Bug: sole text children are parsed 2–3 times; each binding must report once.
             * Found in: Design Log #296 (criterion 2).
             * Expected: the element target's validations, one per binding.
             * Actual: only the first message (throw).
             */
            describe.each([
                'invalid-two-text-bindings-server',
                'invalid-mixed-text-binding',
                'invalid-pre-text-binding',
                'invalid-text-binding-in-foreach',
                'invalid-async-text-binding',
                'invalid-async-data-jay-dynamic-static-child',
                'invalid-same-binding-two-places',
            ])('%s', (fixture) => {
                it('reports the element validations once per binding', async () => {
                    const folder = `basics/${fixture}`;
                    const elementFile = await readFileAndGenerateElementFile(folder);
                    const serverFile = await readFileAndGenerateServerElementFile(folder);
                    expect(serverFile.validations).toEqual(elementFile.validations);
                    expect(serverFile.val).toEqual('');
                });
            });

            it('reports two identical bindings at two places twice', async () => {
                const serverFile = await readFileAndGenerateServerElementFile(
                    'basics/invalid-same-binding-two-places',
                );
                expect(serverFile.validations).toHaveLength(2);
                expect(serverFile.validations[0]).toEqual(serverFile.validations[1]);
            });

            /**
             * Bug: a data-jay-dynamic binding and its same-binding text child are one source
             *   location and must report once (Design Log #296, TL;DR 7).
             * Expected: exactly one text-style message.
             * Actual (before DL#296): one message by throw; this pins the location key.
             */
            describe.each([
                'invalid-data-jay-dynamic-static-child',
                'invalid-data-jay-dynamic-same-child',
                'invalid-async-data-jay-dynamic-same-child',
            ])('%s', (fixture) => {
                it('reports exactly one message', async () => {
                    const serverFile = await readFileAndGenerateServerElementFile(
                        `basics/${fixture}`,
                    );
                    expect(serverFile.validations).toHaveLength(1);
                    expect(serverFile.validations[0]).toMatch(firstMessageOfX);
                    expect(serverFile.val).toEqual('');
                });
            });

            /**
             * Bug: validations threaded on fragments before the first invalid binding are lost.
             * Found in: Design Log #296 (Problem 2).
             * Expected: the unknown-field message, then the parse failure.
             * Actual: only the parse failure — the catch returns only the thrown validations.
             */
            it('keeps an earlier unknown-field validation before an invalid binding', async () => {
                const folder = 'basics/unknown-field-before-invalid-binding';
                const elementFile = await readFileAndGenerateElementFile(folder);
                const serverFile = await readFileAndGenerateServerElementFile(folder);
                expect(serverFile.validations).toHaveLength(2);
                expect(serverFile.validations[0]).toEqual(
                    'the data field [nosuch] not found in Jay data',
                );
                expect(serverFile.validations[1]).toMatch(
                    /^Failed to parse expression \[\{title \^= \\'y\\'\}\]: /,
                );
                expect(serverFile.validations).toEqual(elementFile.validations);
                expect(serverFile.val).toEqual('');
            });

            describe('$parent bindings', () => {
                it.each([
                    ['parent-binding-top-level', 1],
                    ['parent-binding-two-places', 2],
                    ['parent-binding-sole-text', 1],
                    ['parent-binding-data-jay-dynamic-same-child', 1],
                ])('%s reports the message once per binding', async (fixture, count) => {
                    const serverFile = await readFileAndGenerateServerElementFile(
                        `basics/${fixture}`,
                    );
                    expect(serverFile.validations).toEqual(
                        new Array(count).fill(UNSUPPORTED_TARGET_PARENT_MESSAGE),
                    );
                    expect(serverFile.val).toEqual('');
                });
            });
        });

        /**
         * Bug: the server target dropped non-parse validations (unknown fields) of a successful
         *   parse, so it rendered a file the element target rejects.
         * Found in: Design Log #297 (Problem).
         * Expected: the element target's unknown-field message, once per binding, and empty output.
         * Actual (before DL#297): no validations and a rendered body.
         */
        describe('unknown-field bindings (DL#297)', () => {
            const unknownMissing = /^the data field \[missing\] not found in Jay data/;

            it('reports an unknown-field attribute binding like the element target', async () => {
                const folder = 'basics/server-unknown-field-binding';
                const elementFile = await readFileAndGenerateElementFile(folder);
                const serverFile = await readFileAndGenerateServerElementFile(folder);
                expect(serverFile.validations).toEqual(elementFile.validations);
                expect(serverFile.validations).toHaveLength(1);
                expect(serverFile.validations[0]).toMatch(unknownMissing);
                expect(serverFile.val).toEqual('');
            });

            it.each([
                'server-unknown-field-text',
                // Unquoted `{missing ? a}` on purpose: `{missing ? 'a' : ''}` is not class-expression grammar (DL#297 deviation 3).
                'server-unknown-field-class',
                'server-unknown-field-style',
                'server-unknown-field-forEach-sole-text',
                'server-unknown-field-forEach-attribute',
            ])('%s reports the element target message once', async (fixture) => {
                const folder = `basics/${fixture}`;
                const elementFile = await readFileAndGenerateElementFile(folder);
                const serverFile = await readFileAndGenerateServerElementFile(folder);
                expect(serverFile.validations).toEqual(elementFile.validations);
                expect(serverFile.validations).toHaveLength(1);
                expect(serverFile.validations[0]).toMatch(unknownMissing);
                expect(serverFile.val).toEqual('');
            });

            it('reports an unknown-field condition once', async () => {
                const folder = 'basics/server-unknown-field-if-only';
                const serverFile = await readFileAndGenerateServerElementFile(folder);
                expect(serverFile.validations).toEqual([
                    'the data field [nosuch] not found in Jay data',
                ]);
                expect(serverFile.val).toEqual('');
            });

            it('reports only the $parent message for a $parent binding to an unknown field', async () => {
                const folder = 'basics/parent-and-unknown-field';
                const serverFile = await readFileAndGenerateServerElementFile(folder);
                expect(serverFile.validations).toEqual([UNSUPPORTED_TARGET_PARENT_MESSAGE]);
                expect(serverFile.val).toEqual('');
            });

            /**
             * Known gap (DL#297 Implementation Results): the server target never parses headless
             * instance props (it reads the instance ViewState by key), so no choke point sees them.
             * Expected: the element target's message. Actual: none, and the file renders.
             */
            it.fails(
                'reports a headless prop bound to an unknown field like the element target',
                async () => {
                    const folder = 'contracts/server-unknown-field-headless-prop';
                    const elementFile = await readFileAndGenerateElementFile(folder);
                    const serverFile = await readFileAndGenerateServerElementFile(folder);
                    expect(elementFile.validations.length).toBeGreaterThan(0);
                    expect(serverFile.validations).toEqual(elementFile.validations);
                    expect(serverFile.val).toEqual('');
                },
            );
        });

        it('for composite with dynamic text', async () => {
            const folder = 'basics/composite';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('for refs with dynamic text', async () => {
            const folder = 'basics/refs';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('for style bindings with dynamic values', async () => {
            const folder = 'basics/style-bindings';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('for attributes with dynamic bindings', async () => {
            const folder = 'basics/attributes';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('for attributes with multi-line values', async () => {
            const folder = 'basics/multiline-attribute';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('for phase-aware dynamic text (only interactive bindings get jay-coordinate)', async () => {
            const folder = 'basics/phase-aware-dynamic-text';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('for phase-aware conditionals (only interactive conditions get jay-coordinate)', async () => {
            const folder = 'basics/phase-aware-conditionals';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        // DL#244 P1 — `{!flag}` and `{a . b}` are interactive text: adopted by coordinate, not frozen.
        it('for text binding forms (DL#244)', async () => {
            const folder = 'basics/text-binding-forms';
            const file = await readFileAndGenerateServerElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureServerElementFile(folder));
        });

        // DL#262 — whitespace inside `<pre>` is written as is, after a newline the browser drops.
        it('for preformatted text (DL#262)', async () => {
            const folder = 'basics/preformatted';
            const file = await readFileAndGenerateServerElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureServerElementFile(folder));
        });

        it('for literal braces (DL#262)', async () => {
            const folder = 'basics/literal-braces';
            const file = await readFileAndGenerateServerElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureServerElementFile(folder));
        });
    });

    describe('conditions', () => {
        it('for basic if/else conditions', async () => {
            const folder = 'conditions/conditions';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('for headless enum conditions', async () => {
            const folder = 'contracts/page-using-counter';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });
    });

    describe('collections', () => {
        it('for basic forEach', async () => {
            const folder = 'collections/collections';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('for forEach on nested optional path emits ?? [] guard', async () => {
            const folder = 'collections/foreach-nested-optional';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        // DL#193 Phase 2c — a `$parent` binding inside a forEach climbs to the page scope. On the
        // server the whole tree renders in one `renderToStream`, so `vs` is lexically in scope
        // inside the loop body: `$parent.listTitle` emits `vs.listTitle` while `name` uses the loop
        // item var `vs1.name`.
        it('renders $parent bindings inside a forEach on the server target (DL#193)', async () => {
            const folder = 'collections/foreach-parent-binding';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        // DL#243 Q11 — the texts around a dropped template comment render as one text.
        it('renders texts separated by a template comment as one text (DL#243)', async () => {
            const folder = 'basics/comment-between-texts';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('renders dynamic text beside an interactive conditional (DL#242)', async () => {
            const folder = 'conditions/text-beside-conditional';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        // DL#242 — mixed content (dynamic text among element siblings) hydrates positionally, so its
        // element children carry coordinates, matching the hydrate target.
        it('emits coordinates for element siblings of mixed-content dynamic text (DL#242)', async () => {
            const folder = 'basics/mixed-content-dynamic-text';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('emits coordinates for a dynamic-attribute parent with mixed content and a ref (DL#242)', async () => {
            const folder = 'basics/dynamic-attr-with-child-ref';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('emits item-root coordinates for forEach items holding dynamic text', async () => {
            const folder = 'collections/foreach-text-item';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        // DL#241 G1 — forEach / if over `$parent` resolve lexically on the server target.
        it('renders forEach and if over $parent on the server target (DL#241)', async () => {
            const folder = 'collections/foreach-parent-collection';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });
    });

    describe('headless instances', () => {
        it('for simple headless instance', async () => {
            const folder = 'contracts/page-with-headless-instance';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        // DL#244 P3 — loose text in a headless instance body is wrapped with the element (three targets).
        it('for loose text in a headless instance body (DL#244)', async () => {
            const folder = 'contracts/headless-instance-loose-text';
            const file = await readFileAndGenerateServerElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureServerElementFile(folder));
        });

        // DL#241 — region-body `$parent` bindings resolve lexically to the enclosing scope var, and
        // every adopted node carries a jay-coordinate (matching the hydrate target).
        it('for $parent bindings in a region body (DL#241)', async () => {
            const folder = 'contracts/page-with-region-parent-binding';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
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
        it('server-renders boolean attributes bound to headless data inside and outside forEach (DL#235)', async () => {
            const folder = 'contracts/boolean-attributes-headless';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('for headless instance inside forEach', async () => {
            const folder = 'contracts/page-with-headless-in-foreach';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        // DL#196 — a coded (`src=`) headless region: SSR renders each `<jay:card>` region from the
        // flattened, source-owned card template (no slot/override anchors). Card view state is cast
        // as `CardViewState` at the region boundary.
        it('for coded region (DL#196)', async () => {
            const folder = 'contracts/page-with-coded-region';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        // DL#196 under repetition: SSR emits each repeated coded card region inside the `for..of`
        // item loop, bound to the item view state (`heading: vs1.title`).
        it('for coded region under a parent forEach (DL#196)', async () => {
            const folder = 'contracts/page-with-coded-region-foreach';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('for headless instance with forEach in template', async () => {
            const folder = 'contracts/page-with-headless-foreach-template';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            // Must contain a for loop iterating the words array — not a direct field access
            expect(serverFile.val).toMatch(/for \(const \w+ of/);
            expect(serverFile.val).toMatch(/\.words/);
            expect(serverFile.val).toMatch(/\.text\b/);
        });

        // DL#183 — when the page body root IS a headless instance (<jay:contract>),
        // the server target must route it through renderServerElement (headless detection)
        // instead of emitting a literal <jay:...> element bound to the empty page ViewState.
        it('for root headless instance (DL#183)', async () => {
            const folder = 'contracts/page-with-root-headless-instance';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            // (a) no validations (previously: "[SSR] the data field [price] not found")
            expect(serverFile.validations).toEqual([]);
            // (b) no literal <jay:...> tag leaks into the stream
            expect(serverFile.val).not.toMatch(/<jay:/);
            // (c) reads the instance from __headlessInstances and binds children to it
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        // DL#196 — a no-code structural passthrough region (jay-html + contract, no .ts)
        // renders via an identity passthrough that echoes raw string props. The server
        // element coerces those strings to the declared contract types (enum via the
        // numeric enum reverse-map, number via Number, boolean via === 'true') so the
        // SSR HTML matches the client's coerced prop getter.
        it('for no-code structural passthrough instance — coerces passthrough props by dataType (DL#196)', async () => {
            const folder = 'contracts/page-with-structural-badge';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });
    });

    describe('slowForEach', () => {
        it('for slowForEach with dynamic bindings on element', async () => {
            const folder = 'collections/slow-for-each-dynamic-bindings';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });
    });

    describe('async', () => {
        it('for async simple types', async () => {
            const folder = 'async/async-simple-types';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('for async objects', async () => {
            const folder = 'async/async-objects';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('for async arrays', async () => {
            const folder = 'async/async-arrays';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(await prettify(serverFile.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        // DL#244 P2 — an async group is one STATIC among adoptDynamicElement children (main and forEach item).
        it('for async groups among dynamic children (DL#244)', async () => {
            const folder = 'async/async-among-dynamic';
            const file = await readFileAndGenerateServerElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureServerElementFile(folder));
        });

        // DL#299 — a when-* block works without its siblings: one placeholder per group, an empty one for a missing block.
        it.each([
            'async-resolved-only',
            'async-rejected-only',
            'async-split-parents',
            'async-resolved-only-among-dynamic',
        ])('for %s (DL#299)', async (name) => {
            const folder = `async/${name}`;
            const file = await readFileAndGenerateServerElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureServerElementFile(folder));
        });

        // DL#301 — groups in a table, a paragraph, a select and an svg take no wrapper.
        it('for async-in-table (DL#301)', async () => {
            const folder = 'async/async-in-table';
            const file = await readFileAndGenerateServerElementFile(folder);
            expect(file.validations).toEqual([]);
            expect(await prettify(file.val)).toEqual(await readFixtureServerElementFile(folder));
        });

        it('reports two sibling blocks for one state of a property (DL#299)', async () => {
            const file = await readFileAndGenerateServerElementFile('async/async-duplicate-blocks');
            expect(file.validations).toEqual([
                'when-resolved="p1" is used on more than one sibling element. Wrap them in one element with when-resolved="p1"',
            ]);
        });
    });

    // DL#183 — the SSR-emitted coordinates for a root headless instance must match the
    // coordinates the hydrate target adopts, or hydration mis-wires (see #99 / #93).
    describe('cross-target coordinate alignment (DL#183)', () => {
        it('root headless instance: SSR jay-coordinate values equal hydrate adoption coordinates', async () => {
            const folder = 'contracts/page-with-root-headless-instance';
            const serverFile = await readFileAndGenerateServerElementFile(folder);
            const hydrateFile = await readFileAndGenerateElementHydrateFile(folder);
            expect(serverFile.validations).toEqual([]);
            expect(hydrateFile.validations).toEqual([]);

            // Prettify both so quote style is normalized before extraction.
            const serverSrc = await prettify(serverFile.val);
            const hydrateSrc = await prettify(hydrateFile.val);

            const collect = (source: string, re: RegExp): string[] => {
                const out = new Set<string>();
                for (const m of source.matchAll(re)) out.add(m[1]);
                return [...out].sort();
            };

            // Element coordinates emitted by the SSR stream.
            const serverCoords = collect(serverSrc, /jay-coordinate="([^"]+)"/g);
            // Element coordinates the hydrate target adopts. adoptText takes its coordinate last
            // (`adoptText(accessor, 'coord')`, DL#242); the positional form has none.
            const hydrateCoords = [
                ...new Set([
                    ...collect(hydrateSrc, /adopt(?:Element|DynamicElement)\('([^']+)'/g),
                    ...collect(hydrateSrc, /adoptText\([^']*?,\s*'([^']+)'\s*\)/g),
                ]),
            ].sort();
            expect(serverCoords).toEqual(hydrateCoords);

            // The headless instance key must match on both sides.
            const serverKey = serverSrc.match(/__headlessInstances\?\.\['([^']+)'\]/)?.[1];
            const hydrateKey = hydrateSrc.match(
                /makeHeadlessInstanceComponent\([\s\S]*?,\s*'([^']+)',/,
            )?.[1];
            expect(serverKey).toBeDefined();
            expect(serverKey).toEqual(hydrateKey);
        });

        // DL#243 — every coordinate the hydrate target resolves through a coordinate comment (a text
        // `…/tN`, a conditional that may be absent at SSR) must be written as `<!--jc:COORD-->` by the
        // server. Text coordinates match exactly; the server also marks non-interactive conditionals.
        for (const folder of [
            'conditions/text-beside-conditional',
            'basics/comment-between-texts',
            'basics/mixed-content-dynamic-text',
            'basics/dynamic-attr-with-child-ref',
            'basics/phase-aware-conditionals',
            'collections/conditional-in-foreach',
            'basics/text-binding-forms',
            'basics/preformatted',
            'basics/literal-braces',
            'async/async-among-dynamic',
            'async/async-resolved-only-among-dynamic',
            'contracts/headless-instance-loose-text',
        ]) {
            it(`${folder}: hydrate coordinate comments are written by the server (DL#243)`, async () => {
                const serverSrc = await prettify(
                    (await readFileAndGenerateServerElementFile(folder)).val,
                );
                const hydrateSrc = await prettify(
                    (await readFileAndGenerateElementHydrateFile(folder)).val,
                );
                const all = (source: string, re: RegExp) =>
                    [...new Set([...source.matchAll(re)].map((m) => m[1]))].sort();
                const serverComments = all(serverSrc, /<!--jc:([^-]+)-->/g);
                const hydrateTexts = all(
                    hydrateSrc,
                    /adoptText\([\s\S]*?'([^']+\/t\d+)'\s*,?\s*\)/g,
                );
                const hydrateConditionals = all(
                    hydrateSrc,
                    /hydrateConditional\([\s\S]*?,\s*'([^']+)',?\s*\)/g,
                );

                expect(serverComments.filter((c) => /\/t\d+$/.test(c))).toEqual(hydrateTexts);
                expect(hydrateConditionals.filter((c) => !serverComments.includes(c))).toEqual([]);
            });
        }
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
            const generated = await readFileAndGenerateServerElementFile(folder);
            expect(generated.validations).toEqual([]);
            expect(await prettify(generated.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });

        it('should escape a quoted static part of a dynamic style attribute', async () => {
            const folder = 'basics/style-with-quoted-static-part';
            const generated = await readFileAndGenerateServerElementFile(folder);
            expect(generated.validations).toEqual([]);
            expect(await prettify(generated.val)).toEqual(
                await readFixtureServerElementFile(folder),
            );
        });
    });
});
