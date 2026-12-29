/**
 * Hydration of page-level bindings: static elements, dynamic text, conditionals, forEach, nesting, head tags. DL#104 — harness in hydration-harness.ts.
 */

import { hydrationSuite, testFixture } from './hydration-harness';

// @vitest-environment node

hydrationSuite(() => {
    describe('1. Static elements', () => {
        testFixture('1-page-static-only', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Static Page');
                expect(await page.textContent('#target p')).toEqual('No dynamic content here');
                const items = await page.$$('#target li');
                expect(items).toHaveLength(2);
            },
        });
    });

    describe('2a. Phase-aware Dynamic text', () => {
        testFixture('2a-page-dynamic-text', {
            expectedViewState: {
                title: 'Hello Dynamic',
                fastCount: 10,
                interactiveCount: 20,
            },
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Hello Dynamic');
                expect(await page.textContent('#target p')).toEqual('Fast Count: 10');
                expect(await page.textContent('#target p >> nth=1')).toEqual(
                    'Interactive Count: 20',
                );
                expect(await page.textContent('#target span')).toEqual('Static text stays');
            },
        });
    });

    describe('2b. Dynamic text without contract', () => {
        testFixture('2b-page-dynamic-text-no-contract', {
            expectedViewState: { title: 'Hello Dynamic', count: 42 },
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Hello Dynamic');
                expect(await page.textContent('#target p')).toEqual('Count: 42');
                expect(await page.textContent('#target span')).toEqual('Static text stays');
            },
        });
    });

    describe('3a. Phase-aware conditionals', () => {
        testFixture('3a-page-conditional-phases', {
            expectedViewState: {
                title: 'Phase Conditionals',
                slowVisible: true,
                slowHidden: false,
                fastVisible: true,
                fastHidden: false,
                interactiveVisible: true,
                interactiveHidden: false,
            },
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Phase Conditionals');
                // Slow conditionals: resolved at build time, baked into HTML
                expect(await page.$('#target .slow-true')).toBeTruthy();
                expect(await page.$('#target .slow-false')).toBeNull();
                // Fast conditionals: resolved at SSR, static on client
                expect(await page.$('#target .fast-true')).toBeTruthy();
                expect(await page.$('#target .fast-false')).toBeNull();
                // Interactive conditionals: resolved at SSR, reactive on client
                expect(await page.$('#target .interactive-true')).toBeTruthy();
                expect(await page.$('#target .interactive-hidden')).toBeNull();
                // Mixed: slow(true) && fast(true) && interactive(true) → visible
                expect(await page.$('#target .mixed')).toBeTruthy();
            },
            interactivityChecks: async (page) => {
                // Before toggle: interactiveVisible=true, interactiveHidden=false, mixed=visible
                expect(await page.$('#target .interactive-true')).toBeTruthy();
                expect(await page.$('#target .interactive-hidden')).toBeNull();
                expect(await page.$('#target .mixed')).toBeTruthy();

                // Toggle: interactiveVisible→false, interactiveHidden→true
                await page.click('#target button');
                await page.waitForFunction(
                    () => document.querySelector('#target .interactive-hidden') !== null,
                    { timeout: 2000 },
                );
                expect(await page.$('#target .interactive-true')).toBeNull();
                expect(await page.$('#target .interactive-hidden')).toBeTruthy();
                // Mixed should also hide (interactiveVisible is now false)
                expect(await page.$('#target .mixed')).toBeNull();

                // Slow and fast conditionals should be unchanged (static)
                expect(await page.$('#target .slow-true')).toBeTruthy();
                expect(await page.$('#target .slow-false')).toBeNull();
                expect(await page.$('#target .fast-true')).toBeTruthy();
                expect(await page.$('#target .fast-false')).toBeNull();

                // Toggle back: interactiveVisible→true, interactiveHidden→false
                await page.click('#target button');
                await page.waitForFunction(
                    () => document.querySelector('#target .interactive-true') !== null,
                    { timeout: 2000 },
                );

                // Verify ordering: button must remain AFTER all conditionals
                const order = await page.evaluate(() => {
                    const children = document.querySelector('#target > div')!.children;
                    return Array.from(children).map(
                        (el) => el.className || el.tagName.toLowerCase(),
                    );
                });
                // Button should be last element
                expect(order[order.length - 1]).toBe('button');
            },
        });
    });

    describe('3b. Conditionals without contract', () => {
        testFixture('3b-page-conditional', {
            expectedViewState: { isActive: true, message: 'Conditional Test' },
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Conditional Test');
                // isActive=true → "Active" span should be visible
                const activeSpan = await page.$('#target span:text("Active")');
                expect(activeSpan).toBeTruthy();
            },
        });
    });

    describe('4a. Phase-aware forEach', () => {
        testFixture('4a-page-foreach-phases', {
            expectedViewState: {
                title: 'Phase ForEach Test',
                slowItems: [
                    { _id: 's1', label: 'Slow A' },
                    { _id: 's2', label: 'Slow B' },
                ],
                fastItems: [
                    { _id: 'f1', label: 'Fast A' },
                    { _id: 'f2', label: 'Fast B' },
                ],
                fastMixedItems: [
                    { _id: 'm1', label: 'Mixed A', count: 10 },
                    { _id: 'm2', label: 'Mixed B', count: 20 },
                ],
                interactiveItems: [
                    { _id: 'i1', label: 'Interactive A', count: 100 },
                    { _id: 'i2', label: 'Interactive B', count: 200 },
                ],
            },
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Phase ForEach Test');
                // Slow list: baked at build time, static
                const slowItems = await page.$$('#target .slow li');
                expect(slowItems).toHaveLength(2);
                expect(await slowItems[0].textContent()).toEqual('Slow A');
                expect(await slowItems[1].textContent()).toEqual('Slow B');
                // Fast list: rendered at SSR, purely static on client (no interactive children)
                const fastItems = await page.$$('#target .fast li');
                expect(fastItems).toHaveLength(2);
                expect(await fastItems[0].textContent()).toEqual('Fast A');
                expect(await fastItems[1].textContent()).toEqual('Fast B');
                // Fast mixed list: fast forEach with interactive children
                // - label is fast-only (static on client)
                // - count is fast+interactive (reactive on client)
                // - increment button is interactive ref
                const mixedItems = await page.$$('#target .fast-mixed .item');
                expect(mixedItems).toHaveLength(2);
                expect(
                    await page.textContent('#target .fast-mixed .item:nth-child(2) .label'),
                ).toEqual('Mixed A');
                expect(
                    await page.textContent('#target .fast-mixed .item:nth-child(2) .count'),
                ).toEqual('10');
                expect(
                    await page.textContent('#target .fast-mixed .item:nth-child(3) .label'),
                ).toEqual('Mixed B');
                expect(
                    await page.textContent('#target .fast-mixed .item:nth-child(3) .count'),
                ).toEqual('20');
                // Interactive list: rendered at SSR, reactive on client
                // - label, count, increment button all interactive
                const interactiveItems = await page.$$('#target .interactive .item');
                expect(interactiveItems).toHaveLength(2);
                expect(
                    await page.textContent('#target .interactive .item:nth-child(2) .label'),
                ).toEqual('Interactive A');
                expect(
                    await page.textContent('#target .interactive .item:nth-child(2) .count'),
                ).toEqual('100');
                expect(
                    await page.textContent('#target .interactive .item:nth-child(3) .label'),
                ).toEqual('Interactive B');
                expect(
                    await page.textContent('#target .interactive .item:nth-child(3) .count'),
                ).toEqual('200');
            },
            interactivityChecks: async (page) => {
                // --- Per-item increment: fast-mixed forEach ---
                // Click +1 on first fast-mixed item (count: 10 → 11)
                await page.click('#target .fast-mixed .item:nth-child(2) button');
                await page.waitForFunction(
                    () =>
                        document.querySelector('#target .fast-mixed .item:nth-child(2) .count')
                            ?.textContent === '11',
                    { timeout: 2000 },
                );
                expect(
                    await page.textContent('#target .fast-mixed .item:nth-child(2) .count'),
                ).toEqual('11');
                // Second fast-mixed item unchanged
                expect(
                    await page.textContent('#target .fast-mixed .item:nth-child(3) .count'),
                ).toEqual('20');
                // Labels unchanged (fast-only, static on client)
                expect(
                    await page.textContent('#target .fast-mixed .item:nth-child(2) .label'),
                ).toEqual('Mixed A');

                // --- Per-item increment: interactive forEach ---
                // Click +1 on second interactive item (count: 200 → 201)
                await page.click('#target .interactive .item:nth-child(3) button:text("+1")');
                await page.waitForFunction(
                    () =>
                        document.querySelector('#target .interactive .item:nth-child(3) .count')
                            ?.textContent === '201',
                    { timeout: 2000 },
                );
                expect(
                    await page.textContent('#target .interactive .item:nth-child(3) .count'),
                ).toEqual('201');
                // First interactive item unchanged
                expect(
                    await page.textContent('#target .interactive .item:nth-child(2) .count'),
                ).toEqual('100');

                // --- Add/remove interactive items ---
                await page.click('#target .interactive button:text("Add")');
                await page.waitForFunction(
                    () => document.querySelectorAll('#target .interactive .item').length === 3,
                    { timeout: 2000 },
                );
                expect(
                    await page.textContent('#target .interactive .item:nth-child(4) .label'),
                ).toEqual('Interactive C');
                expect(
                    await page.textContent('#target .interactive .item:nth-child(4) .count'),
                ).toEqual('300');

                // Remove last item
                await page.click('#target .interactive button:text("Remove")');
                await page.waitForFunction(
                    () => document.querySelectorAll('#target .interactive .item').length === 2,
                    { timeout: 2000 },
                );
                // Previous increment on second item should be preserved
                expect(
                    await page.textContent('#target .interactive .item:nth-child(3) .count'),
                ).toEqual('201');

                // --- Static lists unchanged ---
                const slowItems = await page.$$('#target .slow li');
                expect(slowItems).toHaveLength(2);
                expect(await slowItems[0].textContent()).toEqual('Slow A');
                const fastItems = await page.$$('#target .fast li');
                expect(fastItems).toHaveLength(2);
                expect(await fastItems[0].textContent()).toEqual('Fast A');
            },
        });
    });

    describe('4b. forEach without contract', () => {
        testFixture('4b-page-foreach', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('ForEach Test');
                const items = await page.$$('#target li');
                expect(items).toHaveLength(3);
                expect(await items[0].textContent()).toEqual('Alpha');
                expect(await items[1].textContent()).toEqual('Beta');
                expect(await items[2].textContent()).toEqual('Gamma');
            },
        });
    });

    describe('9. Client ViewState mismatch (DL#112)', () => {
        // Uses a KEYED headless component (key="status") that overrides SSR values
        // in its interactive constructor. This tests the mutation path:
        // render() aliases defaultViewState and mutates it via viewState[key] = ...
        testFixture('9a-page-client-viewstate-mismatch', {
            expectedViewState: {
                title: 'ViewState Mismatch Test',
                status: {
                    // Client overrides SSR values (SSR had: showBanner=false, counter=0)
                    showBanner: true,
                    bannerText: 'Client Banner',
                    counter: 5,
                },
            },
            hydrationChecks: async (page) => {
                // Title from slow phase — always present
                expect(await page.textContent('#target h1')).toEqual('ViewState Mismatch Test');

                // Banner: SSR had status.showBanner=false, but client sets it to true.
                // After hydration + reconciliation, the banner should be visible
                // with the client's text.
                await page.waitForFunction(
                    () => document.querySelector('#target .banner') !== null,
                    { timeout: 2000 },
                );
                expect(await page.$('#target .banner')).toBeTruthy();
                expect(await page.textContent('#target .banner-text')).toEqual('Client Banner');

                // Counter: SSR had 0, client sets 5
                expect(await page.textContent('#target .counter')).toEqual('Count: 5');
            },
            interactivityChecks: async (page) => {
                // Click increment: counter goes from 5 to 6
                await page.click('#target button');
                await page.waitForFunction(
                    () => document.querySelector('#target .counter')?.textContent === 'Count: 6',
                    { timeout: 2000 },
                );
                expect(await page.textContent('#target .counter')).toEqual('Count: 6');

                // Banner should still be visible
                expect(await page.$('#target .banner')).toBeTruthy();
            },
        });
    });

    describe('10a. Nested slow forEach', () => {
        testFixture('10a-nested-slow-foreach', {
            hydrationChecks: async (page) => {
                // Title renders
                expect(await page.textContent('#target h1')).toEqual('Nested Slow ForEach');

                // Both categories render with correct headings
                const headings = await page.$$('#target .category h2');
                expect(headings).toHaveLength(2);
                expect(await headings[0].textContent()).toEqual('Fruits');
                expect(await headings[1].textContent()).toEqual('Vegetables');

                // All items render under correct categories with labels and counts
                const categories = await page.$$('#target .category');
                expect(categories).toHaveLength(2);

                const fruitsItems = await categories[0].$$('.item');
                expect(fruitsItems).toHaveLength(2);
                expect(await fruitsItems[0].$eval('.label', (el) => el.textContent)).toEqual(
                    'Apple',
                );
                expect(await fruitsItems[0].$eval('.count', (el) => el.textContent)).toEqual('10');
                expect(await fruitsItems[1].$eval('.label', (el) => el.textContent)).toEqual(
                    'Banana',
                );
                expect(await fruitsItems[1].$eval('.count', (el) => el.textContent)).toEqual('20');

                const vegItems = await categories[1].$$('.item');
                expect(vegItems).toHaveLength(2);
                expect(await vegItems[0].$eval('.label', (el) => el.textContent)).toEqual('Carrot');
                expect(await vegItems[0].$eval('.count', (el) => el.textContent)).toEqual('30');
                expect(await vegItems[1].$eval('.label', (el) => el.textContent)).toEqual('Daikon');
                expect(await vegItems[1].$eval('.count', (el) => el.textContent)).toEqual('40');
            },
        });
    });

    describe('10b. Nested fast forEach', () => {
        testFixture('10b-nested-fast-foreach', {
            hydrationChecks: async (page) => {
                // Title renders
                expect(await page.textContent('#target h1')).toEqual('Nested Fast ForEach');

                // Both groups render with correct headings
                const headings = await page.$$('#target .group h2');
                expect(headings).toHaveLength(2);
                expect(await headings[0].textContent()).toEqual('Group A');
                expect(await headings[1].textContent()).toEqual('Group B');

                // Nested items render correctly
                const groups = await page.$$('#target .group');
                expect(groups).toHaveLength(2);

                const groupAItems = await groups[0].$$('li');
                expect(groupAItems).toHaveLength(2);
                expect(await groupAItems[0].textContent()).toEqual('Item A1');
                expect(await groupAItems[1].textContent()).toEqual('Item A2');

                const groupBItems = await groups[1].$$('li');
                expect(groupBItems).toHaveLength(3);
                expect(await groupBItems[0].textContent()).toEqual('Item B1');
                expect(await groupBItems[1].textContent()).toEqual('Item B2');
                expect(await groupBItems[2].textContent()).toEqual('Item B3');
            },
        });
    });

    describe('10c. Nested conditional', () => {
        testFixture('10c-nested-conditional', {
            hydrationChecks: async (page) => {
                // Title renders
                expect(await page.textContent('#target h1')).toEqual('Nested Conditional');

                // All 3 items render
                const items = await page.$$('#target .item');
                expect(items).toHaveLength(3);

                // Names render correctly
                const names = await page.$$('#target .item .name');
                expect(await names[0].textContent()).toEqual('Alpha');
                expect(await names[1].textContent()).toEqual('Beta');
                expect(await names[2].textContent()).toEqual('Gamma');

                // Active badges: Alpha(active), Beta(inactive), Gamma(active)
                const activeBadge0 = await items[0].$('.badge');
                expect(activeBadge0).toBeTruthy();
                const inactiveBadge0 = await items[0].$('.badge-off');
                expect(inactiveBadge0).toBeNull();

                const activeBadge1 = await items[1].$('.badge');
                expect(activeBadge1).toBeNull();
                const inactiveBadge1 = await items[1].$('.badge-off');
                expect(inactiveBadge1).toBeTruthy();

                const activeBadge2 = await items[2].$('.badge');
                expect(activeBadge2).toBeTruthy();
                const inactiveBadge2 = await items[2].$('.badge-off');
                expect(inactiveBadge2).toBeNull();
            },
            interactivityChecks: async (page) => {
                // Toggle Beta (inactive → active): click the second toggle button
                const buttons = await page.$$('#target .item button');
                expect(buttons).toHaveLength(3);
                await buttons[1].click();

                // Beta should now show "Active" badge
                await page.waitForFunction(
                    () => {
                        const items = document.querySelectorAll('#target .item');
                        return items[1]?.querySelector('.badge') !== null;
                    },
                    { timeout: 2000 },
                );
                const items = await page.$$('#target .item');
                expect(await items[1].$('.badge')).toBeTruthy();
                expect(await items[1].$('.badge-off')).toBeNull();

                // Alpha and Gamma unchanged
                expect(await items[0].$('.badge')).toBeTruthy();
                expect(await items[0].$('.badge-off')).toBeNull();
                expect(await items[2].$('.badge')).toBeTruthy();
                expect(await items[2].$('.badge-off')).toBeNull();
            },
        });
    });

    describe('10d. Nested combination', () => {
        testFixture('10d-nested-combination', {
            hydrationChecks: async (page) => {
                // Title renders
                expect(await page.textContent('#target h1')).toEqual('Nested Combination');

                // Both categories render
                const categories = await page.$$('#target .category');
                expect(categories).toHaveLength(2);

                // Category headings
                const headings = await page.$$('#target .category h2');
                expect(await headings[0].textContent()).toEqual('Enabled');
                expect(await headings[1].textContent()).toEqual('Disabled');

                // Slow conditional: showDetails=true for Enabled, false for Disabled
                const details0 = await categories[0].$('.details');
                expect(details0).toBeTruthy();
                const details1 = await categories[1].$('.details');
                expect(details1).toBeNull();

                // Fast conditional: isActive=true for Enabled, false for Disabled
                const active0 = await categories[0].$('.active-badge');
                expect(active0).toBeTruthy();
                const active1 = await categories[1].$('.active-badge');
                expect(active1).toBeNull();

                // Fast forEach items under each category
                const enabledItems = await categories[0].$$('li');
                expect(enabledItems).toHaveLength(2);
                expect(await enabledItems[0].textContent()).toEqual('E-One');
                expect(await enabledItems[1].textContent()).toEqual('E-Two');

                const disabledItems = await categories[1].$$('li');
                expect(disabledItems).toHaveLength(1);
                expect(await disabledItems[0].textContent()).toEqual('D-One');
            },
            interactivityChecks: async (page) => {
                // Toggle "Enabled" category: isActive true → false
                const categories = await page.$$('#target .category');
                const enabledToggle = await categories[0].$('button');
                await enabledToggle!.click();
                await page.waitForFunction(
                    () =>
                        document
                            .querySelectorAll('#target .category')[0]
                            ?.querySelector('.active-badge') === null,
                    { timeout: 2000 },
                );
                // Active badge should be gone
                expect(await categories[0].$('.active-badge')).toBeNull();
                // Items and other content should still be intact
                const enabledItems = await categories[0].$$('li');
                expect(enabledItems).toHaveLength(2);
                expect(await enabledItems[0].textContent()).toEqual('E-One');

                // Toggle "Disabled" category: isActive false → true
                const disabledToggle = await categories[1].$('button');
                await disabledToggle!.click();
                await page.waitForFunction(
                    () =>
                        document
                            .querySelectorAll('#target .category')[1]
                            ?.querySelector('.active-badge') !== null,
                    { timeout: 2000 },
                );
                // Active badge should appear
                expect(await categories[1].$('.active-badge')).toBeTruthy();
                // Items should still be intact
                const disabledItems = await categories[1].$$('li');
                expect(disabledItems).toHaveLength(1);
                expect(await disabledItems[0].textContent()).toEqual('D-One');
            },
        });
    });

    describe('10e. Conditional ref with dynamic text', () => {
        testFixture('10e-conditional-ref-with-text', {
            hydrationChecks: async (page) => {
                // Title renders
                expect(await page.textContent('#target h1')).toEqual('Conditional Ref');

                // All items render
                const items = await page.$$('#target .item');
                expect(items).toHaveLength(3);

                // In-stock items have .choice button (not .out-of-stock)
                const item0Button = await items[0].$('button.choice:not(.out-of-stock)');
                expect(item0Button).toBeTruthy();
                expect(await item0Button!.textContent()).toEqual(expect.stringContaining('Small'));

                // Out-of-stock item has .out-of-stock button
                const item1Button = await items[1].$('button.out-of-stock');
                expect(item1Button).toBeTruthy();
                expect(await item1Button!.textContent()).toEqual(expect.stringContaining('Medium'));
            },
            interactivityChecks: async (page) => {
                // Click the out-of-stock button for "Medium" — should toggle to in-stock
                const items = await page.$$('#target .item');
                const mediumButton = await items[1].$('button');
                await mediumButton!.click();
                await page.waitForFunction(
                    () => {
                        const item = document.querySelectorAll('#target .item')[1];
                        const btn = item?.querySelector('button');
                        return btn && !btn.classList.contains('out-of-stock');
                    },
                    { timeout: 2000 },
                );
                // Button should now be in-stock (no out-of-stock class)
                const updatedButton = await items[1].$('button.choice:not(.out-of-stock)');
                expect(updatedButton).toBeTruthy();
                expect(await updatedButton!.textContent()).toEqual(
                    expect.stringContaining('Medium'),
                );

                // Click the NEWLY CREATED in-stock button to toggle back to out-of-stock.
                // This tests that the create callback wires the ref correctly —
                // if the ref is missing, clicking the new button does nothing.
                await updatedButton!.click();
                await page.waitForFunction(
                    () => {
                        const item = document.querySelectorAll('#target .item')[1];
                        const btn = item?.querySelector('button');
                        return btn && btn.classList.contains('out-of-stock');
                    },
                    { timeout: 2000 },
                );
                const restoredButton = await items[1].$('button.out-of-stock');
                expect(restoredButton).toBeTruthy();
                expect(await restoredButton!.textContent()).toEqual(
                    expect.stringContaining('Medium'),
                );
            },
        });
    });

    // DL#282: everything under the panel is absent at SSR, so it is built by the hoisted create callbacks.
    describe('10f. Hoisted create callbacks', () => {
        testFixture('10f-hoisted-create', {
            hydrationChecks: async (page) => {
                expect(await page.$('#target .panel')).toBeNull();
            },
            interactivityChecks: async (page) => {
                const labels = () =>
                    page.$$eval('#target li b', (els) => els.map((_) => _.textContent));

                await page.click('#target .toggle-panel');
                await page.waitForSelector('#target .panel', { timeout: 2000 });
                expect(await page.$('#target ul')).toBeNull();

                await page.click('#target .toggle-list');
                await page.waitForSelector('#target ul', { timeout: 2000 });
                expect(await labels()).toEqual(['Square in Shapes']);
                expect(await page.$eval('#target g', (g) => g.namespaceURI)).toEqual(
                    'http://www.w3.org/2000/svg',
                );

                // A created item's ref is wired, and its nested condition toggles.
                await page.click('#target li:first-child button');
                await page.waitForSelector('#target li:first-child b', { timeout: 2000 });
                expect(await labels()).toEqual(['Circle in Shapes', 'Square in Shapes']);

                await page.click('#target .toggle-list');
                await page.waitForSelector('#target ul', { state: 'detached', timeout: 2000 });
            },
        });
    });

    describe('12a. Head tags from component (DL#127)', () => {
        testFixture('12a-page-head-tags', {
            fullHtmlChecks: (html) => {
                // Component's headTags should be in <head>
                expect(html).toMatch(/<title>My Product \| Store<\/title>/);
                expect(html).toMatch(/<meta name="description" content="A great product" \/>/);
                expect(html).toMatch(/<meta property="og:title" content="My Product" \/>/);
                expect(html).toMatch(
                    /<link rel="canonical" href="https:\/\/example\.com\/product" \/>/,
                );
                // Default "Vite + TS" title should NOT appear (replaced by component's title)
                expect(html).not.toMatch(/<title>Vite \+ TS<\/title>/);
            },
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Hello');
            },
        });
    });

    describe('13a. Empty text binding', () => {
        testFixture('13a-empty-text-binding', {
            expectedViewState: { title: 'Hello', subtitle: '' },
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target h1')).toEqual('Hello');
                expect(await page.textContent('#target .subtitle')).toEqual('');
            },
        });
    });

    /**
     * Bug: a value containing `</script>` or `<!--<script>` ended the page's inline script.
     * Found in: DL#300.
     * Expected: the page hydrates and shows the text unchanged.
     * Actual: 500, on every request, or on the cached request only for a slow value.
     */
    describe('13b. Script and comment tags in page data', () => {
        const text = 'x</script><script>y</script><!--<script>\u2028y';
        testFixture('13b-inline-script-data', {
            hydrationChecks: async (page) => {
                expect(await page.textContent('#target .slow')).toEqual(text);
                expect(await page.textContent('#target .fast')).toEqual(text);
                expect(await page.textContent('#target .carried')).toEqual(text);
                const scriptTexts = await page.evaluate(() =>
                    [...document.scripts].map((script) => script.textContent),
                );
                expect(scriptTexts.filter((script) => script === 'y')).toEqual([]);
            },
        });
    });
});
