# Design Log #259 — WebMCP Plugin Production Readiness

**Status: [Implemented]**. Follow-up to [DL#91](91%20-%20webmcp%20plugin%20for%20jay-stack.md).
Source: ora scan of `jay-framework.dev`, 2026-12-07. `webmcp` is the largest required check the site can
realistically pass (8 points). ora scanned all 7 bundles and found no `modelContext` registration.

## Decisions for the Implementer (TL;DR)

1. **WebMCP is on in production whenever the plugin is installed.** Installing `@jay-framework/webmcp` is
   the opt-in; there is no extra config.
2. **Production has no automation today, so the plugin never registers.** ✅ Verified: `enableAutomation` is
   only set by the dev server (`dev-server/lib/dev-server.ts:1138/1221/1243`); the production hydration
   entry (`production-build/lib/builder/hydration-entry-gen.ts:85-100`) never calls `wrapWithAutomation`
   or fires `jay:automation-ready`, and the plugin's client init waits for that event
   (`plugins/webmcp/lib/init.ts`). This, not `navigator` vs `document`, is the main reason nothing registered.
3. **The build turns automation on, driven by a plugin manifest flag.** New `PluginManifest.automation?: true`
   (`compiler-shared/lib/plugin-resolution.ts:48`); `webmcp/plugin.yaml` sets it. When any installed plugin
   sets it, `generateRouteHydrationEntry` wraps the page with `wrapWithAutomation`, registers
   `AUTOMATION_CONTEXT`, sets `window.__jay.automation` and dispatches `jay:automation-ready`, mirroring the
   dev path (`stack-server-build/lib/generate-client-script.ts:420-438`) **without** the dev-only freeze
   script (`buildFreezeScript`, `:181`).
4. **`document.modelContext` first**, `navigator.modelContext` as fallback (`lib/webmcp-bridge.ts:20`).
5. **snake_case, verb-led tool names** and **annotations** (`readOnlyHint`, `untrustedContentHint`).

## Problem

`@jay-framework/webmcp` exists, but it does nothing on production sites:

1. **No automation in production** (TL;DR 2). The plugin's tools are built on `AutomationAPI`
   (`runtime-automation`), which only the dev server wires up.
2. **Entry point**: `lib/webmcp-bridge.ts:20` checks only `navigator.modelContext`. The current WebMCP draft
   registers on `document.modelContext`, and `navigator` is a deprecated fallback.
3. **Naming**: the generic tools are kebab-case (`get-page-state`, `list-interactions`,
   `trigger-interaction`, `fill-input`, `lib/generic-tools.ts:42/65/88/130`). Scanners and Chrome's guidance
   expect one verb-led convention (`get_page_state`).
4. **Annotations**: there is no `readOnlyHint` on get/list tools, no `untrustedContentHint` (page state
   contains user-authored text) and no `consequentialHint`.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                        | Solves / constrains                                                                                                                                                                                                                    |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `global: true` in `webmcp/plugin.yaml` (`PluginManifest.global`) | Already loads the plugin's client init on every page. Does not create automation.                                                                                                                                                      |
| Dev client script (`generate-client-script.ts:407-438`)          | The exact wrap/register/dispatch sequence to mirror. The freeze script is dev tooling (DL#127/#128) and stays dev-only.                                                                                                                |
| Production client-init discovery (`build-pipeline.ts:232-260`)   | Already loads each plugin's manifest/client module; reading the new flag goes here. ⚠️ It skips local plugins (`if (pluginInit.isLocal) continue`), so a local webmcp plugin would not trigger automation either. Out of scope; noted. |

**Null hypotheses rejected:**

- _Always wrap in production._ Every site would pay for `runtime-automation` in its bundle. Rejected.
- _Hardcode "if plugin `webmcp` is installed"._ Couples the framework to one plugin. The manifest flag is one
  boolean and lets other plugins (analytics, test harnesses) opt in the same way.
- _The plugin wraps the page itself in its client init._ It can't: client init runs before hydration and
  never sees the page instance (`hydration-entry-gen.ts:86`).

## Design

```yaml
# plugins/webmcp/plugin.yaml
name: webmcp
global: true
automation: true # the build wraps pages with AutomationAPI in production
```

```js
// generated route hydration entry, when automation is required
const pageComp = hydrateCompositeJayComponent(/* … */);
const instance = pageComp({});
const wrapped = wrapWithAutomation(instance, { initialViewState: viewState, trackByMap });
registerGlobalContext(AUTOMATION_CONTEXT, wrapped.automation);
window.__jay = window.__jay || {};
window.__jay.automation = wrapped.automation;
window.dispatchEvent(new Event('jay:automation-ready'));
return wrapped;
```

```ts
// webmcp-bridge.ts
const mc = document.modelContext ?? navigator.modelContext; // document first, navigator as fallback
if (!mc) return () => {};
mc.registerTool({
  name: 'get_page_state',
  annotations: { readOnlyHint: true, untrustedContentHint: true },
  // …
});
```

- Generic tools: `get_page_state`, `list_interactions`, `trigger_interaction`, `fill_input`. Semantic tools
  derive `<verb>_<ref>` from contract interactions (`click_<ref>`, `fill_<ref>`).
- Order is safe: client inits run first (`hydration-entry-gen.ts:86`), so the plugin's
  `jay:automation-ready` listener is registered before the entry dispatches it.

### Scope pre-mortem

- Local (non-npm) plugins with `automation: true` are not detected (existing `isLocal` skip). Deferred.
- `consequentialHint` needs per-interaction knowledge of side effects; not derivable from contracts today.
  Deferred to a contract-level annotation DL if needed.

## Implementation Plan

1. `PluginManifest.automation` + parse; `webmcp/plugin.yaml` sets it.
2. `build-pipeline.ts`: compute `needsAutomation` from installed plugins; pass to
   `generateRouteHydrationEntry`. Fixture test of the generated entry with and without the flag.
3. `webmcp-bridge.ts` + `webmcp-types.ts`: `document.modelContext` first; snake_case names; annotations.
   Update tests and the plugin's agent-kit docs.
4. Live example: install the plugin on the website, run a production build, run `npx ax webmcp-audit`.

## Verification

- A production build with the plugin installed registers the four generic tools on `document.modelContext`.
- A production build without the plugin contains no `runtime-automation` import.
- ora's `webmcp` check passes on the website.

## Trade-offs

- Sites with the plugin ship `runtime-automation` in production. That is what installing it asks for.
- Renaming the tools breaks anyone who scripted the kebab-case names. The plugin is pre-1.0 and was
  effectively dev-only.

## Implementation Results

Implemented as designed in plan steps 1–3, plus two fixes the live check (step 4) found.

- **Manifest flag**: `PluginManifest.automation` (`compiler-shared/lib/plugin-resolution.ts`),
  `PluginWithInit.automation` (`stack-server-runtime/lib/plugin-init-discovery.ts`),
  `webmcp/plugin.yaml` sets it.
- **Hydration entry**: `generateRouteHydrationEntry({ enableAutomation })` emits the wrap / register /
  `window.__jay.automation` / `jay:automation-ready` sequence after the client inits, with no freeze
  script. Passed to route and error-page entries (`InstanceBuildContext.enableAutomation`).
  Fixtures: `production-build/test/fixtures/hydration-entry/{with,without}-automation.entry.ts.txt`.
- **webmcp**: `document.modelContext ?? navigator.modelContext`; `get_page_state`,
  `list_interactions`, `trigger_interaction`, `fill_input`; semantic `click_|fill_|toggle_<snake_ref>`
  (`toKebab` → `toSnake`). Annotations: get/list `{ readOnlyHint, untrustedContentHint }`,
  trigger/fill/semantic `{ untrustedContentHint }` (they return the ViewState).
- **Docs**: agent-kit `plugin/plugin-structure.md` gained a "Page-wide Flags" section (`global`,
  `automation`). The plugin has no README of its own.

### Deviations

1. **Automation is detected before the shared chunks, from plugin.yaml alone.** The design put the check in
   client-init discovery (`build-pipeline.ts:232-260`). But every `@jay-framework/*` import in the route
   bundle is external (`instance-client-build.ts:42`) and resolved through the import map built from the
   shared chunks (step 0d), which run before that discovery. The first live build failed in the browser
   with `Failed to resolve module specifier "@jay-framework/runtime-automation"`. Now
   `discoverAutomationPlugins()` runs before step 0d and adds `@jay-framework/runtime-automation` to the
   shared chunks when any npm plugin sets the flag. It no longer also requires the plugin to export a
   `_clientInit`, which matches TL;DR 3 ("when any installed plugin sets it").
2. **Shared-chunk manifest prefix bug (pre-existing).** `parseViteManifest` matched chunks by
   `outputBase.startsWith(varName)`, so `runtime_automation-<hash>.js` was mapped to
   `@jay-framework/runtime` and the import map pointed `runtime` at the wrong file. It now uses the Vite
   manifest entry `name`, with a `${varName}-` prefix as fallback. Regression test:
   `production-build/test/shared-chunks-build.test.ts`.

### Verification

- Tests: production-build 116/116, webmcp 68/68, stack-server-runtime 205/205, compiler-shared 134/134;
  `tsc` clean in all four.
- Live: `examples/jay-stack/fake-shop` (has the plugin installed) → `jay-stack-cli build --no-minify` logs
  `Automation enabled by: webmcp`; `jay-stack-cli serve` + headless Chromium with a stub
  `document.modelContext`: on `/cart` and `/products`, `window.__jay.automation` is set and the four
  generic tools register with the annotations above; `get_page_state` returns the products ViewState.
  Nothing registered on `navigator.modelContext`.
- Not done: `npx ax webmcp-audit` / ora re-scan of `jay-framework.dev`. The website is not in this repo; run
  it after the plugin is released and installed there.
