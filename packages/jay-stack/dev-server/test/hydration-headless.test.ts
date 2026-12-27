/**
 * Hydration of headless component instances: static, conditional, forEach and slowForEach placements, keyed headless. DL#104 — harness in hydration-harness.ts.
 */

import { hydrationSuite, testFixture } from './hydration-harness';
import type { Page } from 'playwright';

// @vitest-environment node

hydrationSuite(() => {
    // Test 5 (slowForEach without contract) removed — covered by 4a's slow forEach with contract.
    // Without a contract, slow render resolves nothing (DL#108), so slowForEach doesn't unroll.

    describe('5a. Headless — static placement', () => {
        testFixture('5a-page-headless-static', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Headless Test');
                expect(await page.textContent('#target .label')).toEqual('Item 1');
                expect(await page.textContent('#target .value')).toEqual('10');
            },
            interactivityChecks: async (page) => {
                // Initial value
                expect(await page.textContent('#target .value')).toEqual('10');
                // Click increment button
                await page.click('#target button');
                // Value should increase
                await page.waitForFunction(
                    () => {
                        return document.querySelector('#target .value')?.textContent === '11';
                    },
                    { timeout: 2000 },
                );
                expect(await page.textContent('#target .value')).toEqual('11');

                // DL#128: Verify automation API captures non-keyed instance ViewState
                const viewState = await page.evaluate(() => {
                    return (window as any).__jay?.automation?.getPageState()?.viewState;
                });
                expect(viewState).toBeDefined();
                expect(viewState.__headlessInstances).toBeDefined();
                const instKeys = Object.keys(viewState.__headlessInstances);
                expect(instKeys.length).toBeGreaterThan(0);
                const instVS = viewState.__headlessInstances[instKeys[0]];
                expect(instVS.label).toEqual('Item 1');
                expect(instVS.value).toEqual(11);
            },
        });
    });

    describe('5b. Headless — under condition', () => {
        testFixture('5b-page-headless-conditional', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Conditional Headless');
                // showWidget=true initially → widget visible
                expect(await page.textContent('#target .label')).toEqual('Item 1');
                expect(await page.textContent('#target .value')).toEqual('10');
                // "Widget hidden" text should NOT be visible
                expect(await page.$('#target p')).toBeNull();
            },
            interactivityChecks: async (page) => {
                // Widget increment button works
                expect(await page.textContent('#target .value')).toEqual('10');
                await page.click('#target .widget button');
                await page.waitForFunction(
                    () => {
                        return document.querySelector('#target .value')?.textContent === '11';
                    },
                    { timeout: 2000 },
                );
                expect(await page.textContent('#target .value')).toEqual('11');

                // Toggle: hide widget
                await page.click('button:text("Toggle")');
                await page.waitForFunction(
                    () => {
                        return document.querySelector('#target p')?.textContent === 'Widget hidden';
                    },
                    { timeout: 2000 },
                );
                expect(await page.$('#target .widget')).toBeNull();
                expect(await page.textContent('#target p')).toEqual('Widget hidden');

                // Toggle: show widget again
                await page.click('button:text("Toggle")');
                await page.waitForFunction(
                    () => {
                        return document.querySelector('#target .widget') !== null;
                    },
                    { timeout: 2000 },
                );
                expect(await page.$('#target .widget')).toBeTruthy();
            },
        });
    });

    describe('5c. Headless — under forEach (nested in wrapper div)', () => {
        // forEach widget is fast-only (no slow phase) — no need for slow render cache.
        // Widget is inside <div class="card"><strong>{name}</strong><jay:widget>...
        // This tests coordinate resolution when headless instance has intermediate
        // wrapper elements between the forEach item root and the jay:xxx tag.
        testFixture('5c-page-headless-foreach', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('ForEach Headless');
                // Each card has a <strong> with the item name and a .widget div
                const cards = await page.$$('#target .card');
                expect(cards).toHaveLength(3);
                expect(await cards[0].textContent()).toContain('Item 1');
                expect(await cards[1].textContent()).toContain('Item 2');
                expect(await cards[2].textContent()).toContain('Item 3');
                // Widget values from fast phase
                const widgets = await page.$$('#target .widget');
                expect(widgets).toHaveLength(3);
                expect(await widgets[0].textContent()).toContain('10');
                expect(await widgets[1].textContent()).toContain('20');
                expect(await widgets[2].textContent()).toContain('30');
            },
            interactivityChecks: async (page) => {
                // Click the second widget's increment button
                const buttons = await page.$$('#target .widget button');
                expect(buttons).toHaveLength(3);
                await buttons[1].click();
                // Second widget's value should change from 20 to 21
                await page.waitForFunction(
                    () => {
                        const values = document.querySelectorAll('#target .widget .value');
                        return values[1]?.textContent === '21';
                    },
                    { timeout: 2000 },
                );
                let values = await page.$$('#target .widget .value');
                expect(await values[0].textContent()).toEqual('10'); // unchanged
                expect(await values[1].textContent()).toEqual('21'); // incremented
                expect(await values[2].textContent()).toEqual('30'); // unchanged

                // Add a new item
                await page.click('button:text("Add Item")');
                await page.waitForFunction(
                    () => {
                        return document.querySelectorAll('#target .widget').length === 4;
                    },
                    { timeout: 2000 },
                );
                let widgets = await page.$$('#target .widget');
                expect(widgets).toHaveLength(4);
                // New item should have label "Item 4" and value 40
                expect(await widgets[3].textContent()).toContain('Item 4');
                expect(await widgets[3].textContent()).toContain('40');

                // Remove last item
                await page.click('button:text("Remove Last")');
                await page.waitForFunction(
                    () => {
                        return document.querySelectorAll('#target .widget').length === 3;
                    },
                    { timeout: 2000 },
                );
                widgets = await page.$$('#target .widget');
                expect(widgets).toHaveLength(3);

                // Previous items should still have their state
                values = await page.$$('#target .widget .value');
                expect(await values[1].textContent()).toEqual('21'); // still incremented
            },
        });
    });

    describe('5d. Headless — under slowForEach', () => {
        testFixture('5d-page-headless-slow-foreach', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('SlowForEach Headless');
                const widgets = await page.$$('#target .widget');
                expect(widgets).toHaveLength(2);
                expect(await widgets[0].textContent()).toContain('Item 1');
                expect(await widgets[0].textContent()).toContain('10');
                expect(await widgets[1].textContent()).toContain('Item 2');
                expect(await widgets[1].textContent()).toContain('20');
            },
            interactivityChecks: async (page) => {
                const widgets = await page.$$('#target .widget');
                expect(await widgets[0].textContent()).toContain('10');
                await page.click('#target .widget button');
                await page.waitForFunction(
                    () => {
                        const values = document.querySelectorAll('#target .widget .value');
                        return values[0]?.textContent === '11';
                    },
                    { timeout: 2000 },
                );
                const updatedWidgets = await page.$$('#target .widget');
                expect(await updatedWidgets[0].textContent()).toContain('11');
            },
        });
    });

    describe('5d2. Headless — under slowForEach with wrapper div', () => {
        // Same as 5d but <jay:widget> is wrapped in <div class="card">,
        // matching the fake-shop pattern where a wrapper element sits between
        // the forEach item boundary and the headless instance.
        testFixture('5d2-page-headless-slow-foreach-wrapped', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('SlowForEach Headless');
                const widgets = await page.$$('#target .widget');
                expect(widgets).toHaveLength(2);
                expect(await widgets[0].textContent()).toContain('Item 1');
                expect(await widgets[0].textContent()).toContain('10');
                expect(await widgets[1].textContent()).toContain('Item 2');
                expect(await widgets[1].textContent()).toContain('20');
            },
            interactivityChecks: async (page) => {
                const widgets = await page.$$('#target .widget');
                expect(await widgets[0].textContent()).toContain('10');
                await page.click('#target .widget button');
                await page.waitForFunction(
                    () => {
                        const values = document.querySelectorAll('#target .widget .value');
                        return values[0]?.textContent === '11';
                    },
                    { timeout: 2000 },
                );
                const updatedWidgets = await page.$$('#target .widget');
                expect(await updatedWidgets[0].textContent()).toContain('11');
            },
        });
    });

    describe('5e. Headless — under forEach with wrapper + preceding sections', () => {
        // Reproduces fake-shop pattern: multiple sections before the forEach,
        // headless instance inside <div class="card"><strong>{name}</strong><jay:widget>.
        // Tests that coordinates are correct when forEach is not the first child.
        // Also verifies forEach carry forward reaches the interactive constructor.
        testFixture('5e-page-headless-foreach-nested', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Nested ForEach Test');
                // Static section should be present
                expect(await page.textContent('#target .section h2')).toEqual('Static Section');
                // Widgets inside forEach cards
                const widgets = await page.$$('#target .widget');
                expect(widgets).toHaveLength(2);
                expect(await widgets[0].textContent()).toContain('10');
                expect(await widgets[1].textContent()).toContain('20');
                // Item names in <strong> tags
                const names = await page.$$('#target .card strong');
                expect(names).toHaveLength(2);
                expect(await names[0].textContent()).toEqual('Alpha');
                expect(await names[1].textContent()).toEqual('Beta');
            },
            interactivityChecks: async (page) => {
                // Click the first widget's increment button (itemId="1" → step=1)
                const buttons = await page.$$('#target .widget button');
                expect(buttons).toHaveLength(2);
                await buttons[0].click();
                await page.waitForFunction(
                    () => {
                        const values = document.querySelectorAll('#target .widget .value');
                        return values[0]?.textContent === '11';
                    },
                    { timeout: 2000 },
                );
                let values = await page.$$('#target .widget .value');
                expect(await values[0].textContent()).toEqual('11'); // 10 + step 1
                expect(await values[1].textContent()).toEqual('20'); // unchanged

                // Click the second widget's increment button (itemId="2" → step=2)
                // This verifies carry forward reaches the correct instance:
                // if carry forward is missing, step defaults to 1 and value becomes 21.
                // With correct carry forward (itemId="2"), step=2 and value becomes 22.
                await buttons[1].click();
                await page.waitForFunction(
                    () => {
                        const values = document.querySelectorAll('#target .widget .value');
                        return values[1]?.textContent === '22';
                    },
                    { timeout: 2000 },
                );
                values = await page.$$('#target .widget .value');
                expect(await values[1].textContent()).toEqual('22'); // 20 + step 2
            },
        });
    });

    describe('5f. Headless — two static instances with different props', () => {
        // Two <jay:widget> instances in different parent scopes with different props.
        // Both must get their own fast ViewState and carryForward —
        // the __headlessInstances key must be unique per instance.
        testFixture('5f-page-headless-two-instances', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Two Instances Test');
                const widgets = await page.$$('#target .widget');
                expect(widgets).toHaveLength(2);
                // First widget: itemId="1" → label "Item 1", value 10
                expect(await widgets[0].textContent()).toContain('Item 1');
                expect(await widgets[0].textContent()).toContain('10');
                // Second widget: itemId="3" → label "Item 3", value 30
                expect(await widgets[1].textContent()).toContain('Item 3');
                expect(await widgets[1].textContent()).toContain('30');
            },
            interactivityChecks: async (page) => {
                // Click the second widget's increment button
                const buttons = await page.$$('#target .widget button');
                expect(buttons).toHaveLength(2);
                await buttons[1].click();
                // Second widget's value should change from 30 to 31
                await page.waitForFunction(
                    () => {
                        const values = document.querySelectorAll('#target .widget .value');
                        return values[1]?.textContent === '31';
                    },
                    { timeout: 2000 },
                );
                const values = await page.$$('#target .widget .value');
                expect(await values[0].textContent()).toEqual('10'); // first unchanged
                expect(await values[1].textContent()).toEqual('31'); // second incremented
            },
        });
    });

    describe('5g. Headless — code-backed coded region typed instance props (DL#190)', () => {
        // Code-backed coded region instance (widget: .jay-contract + .ts). Two <jay:widget> instances
        // pass enum/number/boolean props both statically (status="warning" count="5" active="false")
        // and via {binding} from page fast ViewState (status="{reqStatus}" ...). Verifies instance
        // props are coerced to their declared type at the single serialization source
        // (normalizeAndResolveInstanceProps): the serialized __headlessInstances is typed, SSR DOM
        // and client hydration agree with no `adoptBase … not found` warning, and — because coded-region
        // client interactivity works — the post-hydration __headlessInstances holds typed values.
        // The child template gates icons on the enum (status), text on the number (count), and a
        // flag on the boolean (active) — all three coercions drive rendering.
        testFixture('5g-page-headless-typed-props', {
            ssrChecks: (html) => {
                // Static widget A: status=warning → [!]; count=5; active=false → no ACTIVE.
                // Bound widget B: status={reqStatus}=success → [OK]; count={reqCount}=9;
                // active={reqActive}=true → ACTIVE. These only render correctly if the
                // enum/number/boolean props were coerced from their attribute/binding strings
                // before the instance ViewState was rendered.
                expect(html).toMatch(/\[!\]/);
                expect(html).toMatch(/Count: 5/);
                expect(html).toMatch(/\[OK\]/);
                expect(html).toMatch(/Count: 9/);
                // active=false on widget A → exactly one ACTIVE (widget B). A pre-DL#190 string
                // "false" is truthy → a second ACTIVE would render, and the client (reading the same
                // serialized ViewState) would hit `adoptBase … not found` for the active-gated span.
                expect(html.match(/ACTIVE/g)?.length).toEqual(1);
            },
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Typed Props');
                const widgets = await page.$$('#target .widget');
                expect(widgets).toHaveLength(2);
                // Widget A: warning icon (status enum coerced), Count 5, no ACTIVE flag.
                expect(await widgets[0].textContent()).toContain('[!]');
                expect(await widgets[0].textContent()).toContain('Count: 5');
                expect(await widgets[0].$('.active-flag')).toBeNull();
                // Widget B: OK icon (status enum coerced), Count 9, ACTIVE flag.
                expect(await widgets[1].textContent()).toContain('[OK]');
                expect(await widgets[1].textContent()).toContain('Count: 9');
                expect(await widgets[1].$('.active-flag')).not.toBeNull();
                // The serialized __headlessInstances the client hydrated against holds typed
                // values (number count, numeric enum status) — not the raw attribute strings.
                const instances = await page.evaluate(
                    () =>
                        (window as any).__jay?.automation?.getPageState()?.viewState
                            ?.__headlessInstances,
                );
                const values = Object.values(instances ?? {}) as Array<Record<string, unknown>>;
                const counts = values.map((v) => v.count).sort();
                expect(counts).toEqual([5, 9]);
                for (const v of values) {
                    expect(typeof v.count).toEqual('number');
                    expect(typeof v.status).toEqual('number');
                }
            },
            interactivityChecks: async (page) => {
                // Widget A's +1 button increments its typed count 5 → 6 (stays a number).
                const buttons = await page.$$('#target .widget button');
                expect(buttons).toHaveLength(2);
                await buttons[0].click();
                await page.waitForFunction(
                    () =>
                        document
                            .querySelectorAll('#target .widget .count')[0]
                            ?.textContent?.includes('6'),
                    { timeout: 2000 },
                );
                const counts = await page.$$('#target .widget .count');
                expect(await counts[0].textContent()).toContain('Count: 6');
                expect(await counts[1].textContent()).toContain('Count: 9'); // second unchanged
            },
        });
    });

    describe('5h. Headless — region nested in a region, ref-less instances of several contracts (DL#268)', () => {
        // A ref-less <jay:widget> (auto-ref AR0) precedes a ref-less <jay:shelf> (also AR0) that has a free ref
        // and hosts a ref-less <jay:gallery> iterating `$parent.products`. Before DL#268 the page referenced an
        // undeclared `refAr0FreeRefManager` and hydrate threw — nothing on the page was interactive.
        testFixture('5h-page-headless-nested-region', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Nested Region Test');
                const names = await page.$$eval('#target .gallery figure', (els) =>
                    els.map((el) => el.textContent),
                );
                expect(names).toEqual(['Soap', 'Cream', 'Serum']);
                expect(await page.textContent('#target .gallery .index')).toEqual('0');
            },
            interactivityChecks: async (page) => {
                await page.click('#target .gallery button');
                await page.waitForFunction(
                    () => document.querySelector('#target .gallery .index')?.textContent === '1',
                    { timeout: 2000 },
                );
                await page.click('#target .widget button');
                await page.waitForFunction(
                    () => document.querySelector('#target .widget .value')?.textContent === '11',
                    { timeout: 2000 },
                );
            },
        });
    });

    describe('6a. Key-based headless component', () => {
        // Page uses key-based headless inclusion (key="headless" on the script tag)
        // instead of instance-based <jay:xxx> pattern.
        // Headless component has slow (label), fast+interactive (count), and interactive ref (increment).
        testFixture('6a-page-with-keyed-headless', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Keyed Headless Test');
                // label from slow phase, count from fast phase
                expect(await page.textContent('#target .label')).toEqual('Keyed Headless');
                expect(await page.textContent('#target .count')).toEqual('10');
            },
            interactivityChecks: async (page) => {
                // Click +1 button → count should increment
                expect(await page.textContent('#target .count')).toEqual('10');
                await page.click('#target .widget button');
                await page.waitForFunction(
                    () => document.querySelector('#target .count')?.textContent === '11',
                    { timeout: 2000 },
                );
                expect(await page.textContent('#target .count')).toEqual('11');
                // label should stay the same (slow, static)
                expect(await page.textContent('#target .label')).toEqual('Keyed Headless');
            },
        });
    });

    /**
     * Bug: a page with its own page.jay-contract (and no page.ts) freezes the text and `if`
     * bindings of a key-based headless component after interaction (DL#236).
     * Expected: {headless.message}, if="headless.isActive" and aria-invalid all follow the
     * headless component's interactive ViewState.
     * Actual: aria-invalid updates, but the text and the conditional keep their SSR values.
     */
    const keyedHeadlessToggleChecks = {
        hydrationChecks: async (page: Page) => {
            expect(await page.textContent('#target .message')).toEqual('idle');
            expect(await page.$('#target .active')).toBeNull();
            expect(await page.getAttribute('#target .field', 'aria-invalid')).toEqual('false');
        },
        interactivityChecks: async (page: Page) => {
            await page.click('#target button');
            await page.waitForFunction(
                () =>
                    document.querySelector('#target .field')?.getAttribute('aria-invalid') ===
                    'true',
                { timeout: 2000 },
            );
            expect(await page.textContent('#target .message')).toEqual('active');
            expect(await page.textContent('#target .active')).toEqual('on');
        },
    };

    describe('6b. Key-based headless — page has its own contract and no page.ts (DL#236)', () => {
        testFixture('6b-page-keyed-headless-with-page-contract', keyedHeadlessToggleChecks);
    });

    describe('6c. Key-based headless — page without a contract (DL#236 control)', () => {
        testFixture('6c-page-keyed-headless-no-page-contract', keyedHeadlessToggleChecks);
    });

    describe('7. Fast-only page with headless instance (no slow phase)', () => {
        // Page has withFastRender + withInteractive but NO withSlowlyRender.
        // Tests that the unified pipeline discovers and renders headless instances
        // without a slow phase (DL#109).
        testFixture('7-page-fast-only', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Fast Only Page');
                const widgets = await page.$$('#target .widget');
                expect(widgets).toHaveLength(1);
                expect(await widgets[0].textContent()).toContain('10');
            },
            interactivityChecks: async (page) => {
                const buttons = await page.$$('#target .widget button');
                expect(buttons).toHaveLength(1);
                await buttons[0].click();
                await page.waitForFunction(
                    () => {
                        const values = document.querySelectorAll('#target .widget .value');
                        return values[0]?.textContent === '11';
                    },
                    { timeout: 2000 },
                );
                const values = await page.$$('#target .widget .value');
                expect(await values[0].textContent()).toEqual('11');
            },
        });
    });

    describe('14a. Instance with nested slow+fast sub-contract', () => {
        testFixture('14a-instance-nested-slow-fast', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Spotlight Test');
                // Slow-phase fields must survive the merge with fast-phase fields
                expect(await page.textContent('#target .name')).toEqual('Product vase');
                expect(await page.getAttribute('#target .image', 'src')).toContain(
                    'https://example.com/vase.jpg',
                );
                // Fast-phase field
                expect(await page.textContent('#target .price')).toEqual('$99.00');
            },
        });
    });
});
