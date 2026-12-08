import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setupWebMCP } from '../lib';
import { createMockAutomation, createMockModelContext, cartInteractions } from './helpers';
import type { ModelContextContainer } from '../lib';
import type { Interaction } from '@jay-framework/runtime-automation';

describe('WebMCP Bridge', () => {
    let originalDocumentContext: ModelContextContainer | undefined;
    let originalNavigatorContext: ModelContextContainer | undefined;

    beforeEach(() => {
        originalDocumentContext = document.modelContext;
        originalNavigatorContext = navigator.modelContext;
    });

    afterEach(() => {
        (document as any).modelContext = originalDocumentContext;
        (navigator as any).modelContext = originalNavigatorContext;
    });

    it('should gracefully no-op when modelContext is absent', () => {
        (document as any).modelContext = undefined;
        (navigator as any).modelContext = undefined;
        const automation = createMockAutomation();

        const cleanup = setupWebMCP(automation);

        expect(cleanup).toBeInstanceOf(Function);
        cleanup(); // should not throw
    });

    it('should register on document.modelContext before navigator.modelContext', () => {
        const documentMc = createMockModelContext();
        const navigatorMc = createMockModelContext();
        (document as any).modelContext = documentMc;
        (navigator as any).modelContext = navigatorMc;

        setupWebMCP(createMockAutomation());

        expect([...documentMc._tools.keys()]).toEqual([
            'get_page_state',
            'list_interactions',
            'trigger_interaction',
            'fill_input',
        ]);
        expect(navigatorMc._tools.size).toBe(0);
    });

    it('should fall back to navigator.modelContext', () => {
        const mc = createMockModelContext();
        (document as any).modelContext = undefined;
        (navigator as any).modelContext = mc;

        setupWebMCP(createMockAutomation());

        expect(mc._tools.size).toBe(4);
    });

    it('should register generic and semantic tools', () => {
        const mc = createMockModelContext();
        (document as any).modelContext = mc;
        const automation = createMockAutomation({
            interactions: [
                {
                    refName: 'btn',
                    items: [
                        {
                            coordinate: ['btn'],
                            element: document.createElement('button'),
                            events: ['click'],
                        },
                    ],
                },
            ],
        });

        setupWebMCP(automation);

        // 4 generic + 1 semantic
        expect(mc._tools.has('get_page_state')).toBe(true);
        expect(mc._tools.has('list_interactions')).toBe(true);
        expect(mc._tools.has('trigger_interaction')).toBe(true);
        expect(mc._tools.has('fill_input')).toBe(true);
        expect(mc._tools.has('click_btn')).toBe(true);
    });

    it('should register semantic tools from cart interactions', () => {
        const mc = createMockModelContext();
        (document as any).modelContext = mc;
        const automation = createMockAutomation({ interactions: cartInteractions() });

        setupWebMCP(automation);

        // 4 generic + 6 semantic = 10
        expect(mc._tools.size).toBe(10);
        expect(mc._tools.has('click_decrease_btn')).toBe(true);
        expect(mc._tools.has('click_increase_btn')).toBe(true);
        expect(mc._tools.has('click_remove_btn')).toBe(true);
        expect(mc._tools.has('fill_name_input')).toBe(true);
        expect(mc._tools.has('fill_price_input')).toBe(true);
        expect(mc._tools.has('click_add_btn')).toBe(true);
    });

    it('should cleanup all tools via unregisterTool', () => {
        const mc = createMockModelContext();
        (document as any).modelContext = mc;
        const automation = createMockAutomation({
            interactions: [
                {
                    refName: 'btn',
                    items: [
                        {
                            coordinate: ['btn'],
                            element: document.createElement('button'),
                            events: ['click'],
                        },
                    ],
                },
            ],
        });

        const cleanup = setupWebMCP(automation);
        expect(mc._tools.size).toBe(5); // 4 generic + 1 semantic

        cleanup();
        expect(mc._tools.size).toBe(0);
    });

    it('should regenerate semantic tools when interactions change', () => {
        const mc = createMockModelContext();
        (document as any).modelContext = mc;

        // Start with 2 forEach items
        const interactions: Interaction[] = [
            {
                refName: 'removeBtn',
                items: [
                    {
                        coordinate: ['item-1', 'removeBtn'],
                        element: document.createElement('button'),
                        events: ['click'],
                    },
                    {
                        coordinate: ['item-2', 'removeBtn'],
                        element: document.createElement('button'),
                        events: ['click'],
                    },
                ],
            },
        ];
        const automation = createMockAutomation({ interactions });

        setupWebMCP(automation);

        const tool1 = mc._tools.get('click_remove_btn')!;
        expect(tool1.inputSchema.properties.coordinate.enum).toEqual([
            'item-1/removeBtn',
            'item-2/removeBtn',
        ]);

        // Simulate adding item-3
        interactions[0].items.push({
            coordinate: ['item-3', 'removeBtn'],
            element: document.createElement('button'),
            events: ['click'],
        });
        (automation as any)._notifyStateChange();

        const tool2 = mc._tools.get('click_remove_btn')!;
        expect(tool2.inputSchema.properties.coordinate.enum).toEqual([
            'item-1/removeBtn',
            'item-2/removeBtn',
            'item-3/removeBtn',
        ]);
    });

    it('should not regenerate semantic tools when only viewState changes', () => {
        const mc = createMockModelContext();
        (document as any).modelContext = mc;

        const automation = createMockAutomation({
            interactions: [
                {
                    refName: 'btn',
                    items: [
                        {
                            coordinate: ['btn'],
                            element: document.createElement('button'),
                            events: ['click'],
                        },
                    ],
                },
            ],
        });

        setupWebMCP(automation);

        // Track registerTool call count
        const callCount = (mc.registerTool as any).mock.calls.length;

        // Trigger state change but interactions haven't changed
        (automation as any)._notifyStateChange();

        // No new registerTool calls
        expect((mc.registerTool as any).mock.calls.length).toBe(callCount);
    });

    it('should expose window.webmcp.tools() console API', () => {
        const mc = createMockModelContext();
        (document as any).modelContext = mc;
        const automation = createMockAutomation({
            interactions: [
                {
                    refName: 'btn',
                    items: [
                        {
                            coordinate: ['btn'],
                            element: document.createElement('button'),
                            events: ['click'],
                        },
                    ],
                },
            ],
        });

        setupWebMCP(automation);

        const webmcp = (window as any).webmcp;
        expect(webmcp).toBeDefined();
        expect(webmcp.tools).toBeInstanceOf(Function);

        const tools = webmcp.tools();
        expect(tools.length).toBe(5); // 4 generic + 1 semantic
        expect(tools.map((t: any) => t.name)).toContain('get_page_state');
        expect(tools.map((t: any) => t.name)).toContain('click_btn');
    });

    it('should remove window.webmcp on cleanup', () => {
        const mc = createMockModelContext();
        (document as any).modelContext = mc;
        const automation = createMockAutomation();

        const cleanup = setupWebMCP(automation);
        expect((window as any).webmcp).toBeDefined();

        cleanup();
        expect((window as any).webmcp).toBeUndefined();
    });
});
