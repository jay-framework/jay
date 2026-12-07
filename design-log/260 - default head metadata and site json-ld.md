# Design Log #260 — Default Head Metadata (canonical, Open Graph) and Richer Site JSON-LD

**Status: [Design]**. Extends [DL#213](213%20-%20json-ld%20structured%20data%20generation.md).
Source: ora scan of `jay-framework.dev`, 2026-12-07.

## Problem

- `metadata-completeness`: the homepage had only `lang`, with no canonical URL, `og:type` or `og:image`.
  The website now hand-writes these on its homepage (website DL #07). Every Jay page needs them, and
  they can be derived from `site.baseUrl` + route + `headMeta`.
- `org-schema-completeness`: the Organization JSON-LD from `generateSiteJsonLd`
  (`production-server/lib/builder/generate-site-json-ld.ts`) cannot express `contactPoint`.
- `pricing-info`: site config has no way to describe the product (`SoftwareApplication` + `offers`), so
  the website hand-writes it.
- Silent breakage: nothing checks `site.logo`. The website pointed it at `/jay-logo-spider.svg`, which
  does not exist, so the Organization logo URL was dead.

## Design

1. **Generate defaults at build** for every indexable instance, unless the page already sets them:
   `<link rel="canonical" href="<baseUrl><path>">`, `og:type=website`, `og:url`, `og:title`/`og:description`
   (from `<title>` and the meta description), `og:site_name=site.name`, `og:image=site.ogImage ?? site.logo`.
2. **New `.jay` `site` fields**:
   ```yaml
   site:
     ogImage: https://…/social.png
     contactPoint: { contactType: support, url: https://github.com/jay-framework/jay/issues }
     product: # emits SoftwareApplication JSON-LD
       applicationCategory: DeveloperApplication
       offers: { price: "0", priceCurrency: USD }
   ```
3. **Validation**: tier-1 error when `site.logo` or `site.ogImage` is a relative path that does not exist
   in `public/`. Tier-2 warning when a rendered page has no canonical URL.

## Trade-offs

- Authors who set these tags by hand keep control: page values win, and the defaults only fill gaps.
