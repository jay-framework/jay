# Design Log #259 — WebMCP Plugin Production Readiness

**Status: [Design]**. Follow-up to [DL#91](91%20-%20webmcp%20plugin%20for%20jay-stack.md).
Source: ora scan of `jay-framework.dev`, 2026-12-07. `webmcp` is the largest required check the site can
realistically pass (8 points). ora scanned all 7 bundles and found no `modelContext` registration.

## Problem

`@jay-framework/webmcp` exists, but it is not ready for production sites:

1. **Entry point**: `lib/webmcp-bridge.ts:20` checks only `navigator.modelContext`. The current WebMCP draft
   registers on `document.modelContext`, and `navigator` is a deprecated fallback.
2. **Naming**: the generic tools are kebab-case (`get-page-state`, `list-interactions`,
   `trigger-interaction`, `fill-input`). Scanners and Chrome's guidance expect one verb-led convention
   (`get_page_state`).
3. **Annotations**: there is no `readOnlyHint` on get/list tools, no `untrustedContentHint` (page state
   contains user-authored text) and no `consequentialHint`.
4. **Production**: the tools are built on `AutomationAPI` (`runtime-automation`), which the dev server
   wraps around pages. ⚠️ Not verified: whether production pages get an automation instance. Check
   before implementing.

## Design

```ts
const mc = document.modelContext ?? navigator.modelContext; // document first, navigator as fallback
if (!mc) return () => {};
mc.registerTool({
    name: 'get_page_state',
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    // …
});
```

- Rename the tools to snake_case. Semantic tools derive `<verb>_<ref>` from contract interactions
  (`click_<ref>`, `fill_<ref>`).
- Production: when the plugin is installed, its client init wraps the page with `wrapWithAutomation`.
  This is opt-in by installation, so sites without the plugin pay nothing.
- Website: install the plugin once this ships, then run `npx ax webmcp-audit` against it.

## Trade-offs

- Renaming the tools breaks anyone who scripted the kebab-case names. The plugin is pre-1.0 and
  effectively dev-only today.
