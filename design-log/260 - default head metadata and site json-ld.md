# Design Log #260 — Default Head Metadata (canonical, Open Graph) and Richer Site JSON-LD

**Status: [Implemented]**. Extends [DL#213](213%20-%20json-ld%20structured%20data%20generation.md),
[DL#127](127%20-%20SEO%20head%20injection.md) and [DL#148](148%20-%20head%20tag%20bindings.md).
Source: ora scan of `jay-framework.dev`, 2026-12-07.

## Decisions for the Implementer (TL;DR)

1. **No build-time generation.** Most pages are rendered per request (fast phase), so head defaults are
   filled **at render time**, from values the request already has: the request path, the merged head tags
   (title, description) and site config.
2. **Defaults fill gaps only, after the merge.** A new `fillDefaultHeadTags(merged, ctx)` runs on the
   output of `mergeHeadTags` (prod `production-server/lib/serve/fetch-page-handler.ts:179-182`, dev
   `stack-server-build/lib/generate-ssr-response.ts:247-251`). Any tag the template, a component or a plugin
   set wins.
3. **Site config reaches the server through the manifest**, like `siteHeadTags` does today
   (`production-server/lib/types.ts:16`, written at `production-build/lib/builder/build-pipeline.ts:667-676`):
   new `manifest.siteDefaults = { baseUrl, name, ogImage }`. The build only copies config; values are
   computed per request.
4. **Validation demands what defaults can't derive.** Title and description stay required by the existing
   SEO checks (`seo-validator/lib/validators/seo-validator.ts:259/271`, aware of component head tags via
   DL#148). New: warn when `site.baseUrl` is unset (no canonical possible), error when `site.logo`/
   `site.ogImage` is a relative path missing from `public/`.
5. **New `.jay` `site` fields**: `ogImage`, `contactPoint`, `product`. They must be added in all three
   config shapes: `stack-cli/lib/config.ts:39` (+ env mapping at `:205`), `production-server/lib/types.ts:162`,
   `stack-cli/lib/run-production.ts:20`.

## Problem

- `metadata-completeness`: the homepage had only `lang`, with no canonical URL, `og:type` or `og:image`.
  The website now hand-writes these on its homepage (website DL #07). Every Jay page needs them, and
  most of them can be derived from what the renderer already has.
- `org-schema-completeness`: the Organization JSON-LD from `generateSiteJsonLd`
  (`production-server/lib/builder/generate-site-json-ld.ts`) cannot express `contactPoint`.
- `pricing-info`: site config has no way to describe the product (`SoftwareApplication` + `offers`), so
  the website hand-writes it.
- Silent breakage: nothing checks `site.logo`. The website pointed it at `/jay-logo-spider.svg`, which
  does not exist, so the Organization logo URL was dead.

## Prior Art / Adjacent Mechanisms

| Mechanism                                                                                                             | Solves / constrains                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Head-tag merge (DL#127/#148): site tags → slow tags → fast tags → template `<head>` (`fetch-page-handler.ts:171-182`) | The precedence chain. Defaults go **after** it as gap-fillers, so they never override anything.                           |
| `manifest.siteHeadTags` (DL#213)                                                                                      | Precedent for carrying site config from build to serve. Static JSON-LD stays there (`contactPoint`, `product` extend it). |
| `markdown` plugin `headTags` (`plugins/markdown/plugin.yaml`: title, description, og:*, canonical)                    | Plugins already emit these per page; defaults must not duplicate them — handled by "fill gaps only".                      |
| SEO validator title/description/canonical checks (`seo-validator.ts:259-293`)                                         | Already demand title and description, so `og:title`/`og:description` always have a source.                                |
| `collectPublicFiles` (`stack-cli/lib/check-internal-links.ts:170`)                                                    | Reused for the `site.logo`/`ogImage` existence check.                                                                     |
| Error pages (`render-error-page.ts:66-71`)                                                                            | Same merge; **no** canonical/og:url defaults on error responses.                                                          |

**Null hypothesis (validation only, no defaults).** Demand canonical + OG in every template. Rejected for
canonical/`og:url`: they are a pure function of `baseUrl` + path, and asking every page to bind them adds
boilerplate and drift. Validation alone is kept for what can't be derived (title, description, an image).

## Design

### Render-time defaults

```ts
// production-server/lib/serve/head-defaults.ts (shared with dev via stack-server-build)
export function fillDefaultHeadTags(
  tags: HeadTag[],
  ctx: { path: string; site?: { baseUrl?: string; name?: string; ogImage?: string } },
): HeadTag[];
```

| Tag                  | Value                                                   | Added when                     |
| -------------------- | ------------------------------------------------------- | ------------------------------ |
| `link rel=canonical` | `baseUrl + path` (no query)                             | `baseUrl` set and no canonical |
| `og:url`             | the canonical href (author's if present)                | a canonical exists             |
| `og:type`            | `website`                                               | absent                         |
| `og:title`           | merged `<title>`                                        | absent                         |
| `og:description`     | merged `meta description`                               | absent                         |
| `og:site_name`       | `site.name`                                             | absent                         |
| `og:image`           | `site.ogImage ?? site.logo`, resolved against `baseUrl` | absent and a source exists     |

Trace (prod, `GET /docs/intro`): `fullViewState` built (`fetch-page-handler.ts:163-171`) → tags merged
(`:179-182`) → `fillDefaultHeadTags(headTags, { path: requestUrl.pathname, site: manifest.siteDefaults })`
→ existing preconnect split and serialization (`:183-193`) unchanged.

### New `.jay` `site` fields

```yaml
site:
  ogImage: /social.png # or absolute URL
  contactPoint: { contactType: support, url: https://github.com/jay-framework/jay/issues }
  product: # emits SoftwareApplication JSON-LD into siteHeadTags
    applicationCategory: DeveloperApplication
    offers: { price: '0', priceCurrency: USD }
```

### Validation

| Rule                                                                           | Tier           | Severity                   |
| ------------------------------------------------------------------------------ | -------------- | -------------------------- |
| `site.logo` / `site.ogImage` relative and not in `public/`                     | 1 (`validate`) | error                      |
| `site.baseUrl` unset (no canonical / og:url)                                   | 1              | warning                    |
| no `og:image` source (no `site.ogImage`, no `site.logo`, page doesn't set one) | 1              | warning                    |
| title / description missing                                                    | 1              | existing checks, unchanged |

### Scope pre-mortem

- Per-page OG images (e.g. one per blog post) stay the page's job, through a template binding or a
  component head tag. Defaults only cover the site-wide fallback.
- Query-dependent canonicals (pagination) are not derived; the page sets its own canonical.
- Twitter cards (`twitter:*`) are out of scope.

## Implementation Plan

1. `fillDefaultHeadTags` + unit tests (each table row: added when absent, untouched when present).
2. Manifest `siteDefaults` written at build; prod `fetch-page-handler.ts` and dev `generate-ssr-response.ts`
   call the helper (dev reads site config directly).
3. `site.ogImage`/`contactPoint`/`product` in the three config shapes; `generateSiteJsonLd` emits
   `contactPoint` and the `SoftwareApplication` node.
4. Validators: logo/ogImage existence, baseUrl warning, og:image source warning. Fixture projects per rule.
5. Live example: the website drops its hand-written homepage canonical/OG tags and still passes the ora
   `metadata-completeness` check.

## Verification

- `curl <site>/any-page` shows canonical + og:* without template changes; a page that sets its own
  canonical keeps it.
- `jay-stack validate` errors on the website's old `site.logo: /jay-logo-spider.svg`.
- ora `metadata-completeness`, `org-schema-completeness` and `pricing-info` pass.

## Trade-offs

- Authors who set these tags by hand keep control: page values win, and the defaults only fill gaps.
- `og:image` falls back to the logo, which is often the wrong aspect ratio; the warning nudges to
  `site.ogImage`.

## Implementation Results

Phases 1–4 implemented. Phase 5 (the website dropping its hand-written tags) happens in the website repo.

| Phase | Where                                                                                                                                         |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `stack-server-runtime/lib/head-defaults.ts` (`fillDefaultHeadTags`, `resolveSiteUrl`, `SiteHeadDefaults`); `test/head-defaults.test.ts`       |
| 2     | `manifest.siteDefaults` written in `build-pipeline.ts`; prod `fetch-page-handler.ts`; dev `generate-ssr-response.ts` (new `headDefaults` arg) |
| 3     | `generate-site-json-ld.ts`: `contactPoint` on Organization, `SoftwareApplication` node from `site.product`; `JAY_SITE_OG_IMAGE` env override  |
| 4     | `seo-validator/lib/validators/seo-project-validator.ts`: logo/ogImage existence (error), og:image source (warning), baseUrl message           |

### Deviations

1. **Helper lives in `stack-server-runtime`, not `production-server/lib/serve/`.** `stack-server-build` (dev) does
   not depend on `production-server`; both depend on `stack-server-runtime`, which already holds `mergeHeadTags`.
   `generateSiteJsonLd` now reuses its exported `resolveSiteUrl`.
2. **`siteDefaults` also carries `logo`.** The `site.ogImage ?? site.logo` fallback is done in the helper, so dev
   (which reads `.jay` directly via the new `DevServerOptions.site`, passed from `stack-cli/lib/server.ts`) and
   prod resolve it the same way. The build still only copies config.
3. **Error pages get no defaults at all** (not only no canonical/`og:url`): prod `render-error-page.ts` is untouched,
   and dev passes `headDefaults` only when `statusCode === 200`.
4. **og:image source warning is project-level only.** The project validator can't see whether every page sets its
   own `og:image`, so it warns whenever neither `site.ogImage` nor `site.logo` is set.
5. **Config shapes:** `BuildOptions.site` and `ProductionContext.site` now reuse `SiteJsonLdConfig` instead of
   re-declaring the shape; `JayConfig.site` (stack-cli) adds the three fields, typed with the exported
   `SiteContactPoint` / `SiteProduct`. `contactPoint` and `offers` accept one object or a list.
6. **Validator tests** follow the existing temp-dir style of `seo-project-validator.test.ts` rather than fixture
   folders.

### Observed behavior change

`og:type: website` and `og:title` (when a title exists) are now added to every successful page, even without
any `site` config. One dev-server full-HTML expectation (`dev-server.test.ts`, simple page) was updated for this.

### Test results

| Package              | Result    |
| -------------------- | --------- |
| stack-server-runtime | 215 / 215 |
| production-server    | 136 / 136 |
| seo-validator        | 82 / 82   |
| stack-server-build   | 64 / 64   |
| production-build     | 113 / 113 |
| dev-server           | 823 / 823 |
| stack-cli            | 333 / 333 |

`yarn build:check-types` passes. Two `hydration.test.ts` "SSR disabled > page loads without errors" cases
(8e, 8f) timed out once on a cold first run and passed on every rerun; unrelated to this change.
