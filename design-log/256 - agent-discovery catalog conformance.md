# Design Log #256 — Agent-Discovery Catalog Conformance (ARD URNs, AI Catalog, api-catalog)

**Status: [Design]**. Follow-up to [DL#214](214%20-%20agent-discovery%20files.md),
[DL#216](216%20-%20agent-skills%20publishing.md) and [DL#217](217%20-%20static%20response%20headers.md).
Source: ora scan of `jay-framework.dev`, 2026-12-07 (score 51/C). See website DL #07.

## Decisions for the Implementer (TL;DR)

1. **Fix the ARD identifier rule** in `packages/plugins/seo-validator/lib/validate-ard.ts:24`. Today it is
   `/^urn:air:[^:\s]+:[^:\s]+:[^:\s]+$/` (three segments, any publisher). Use the spec grammar
   (ARD Appendix C): `urn:air:<publisher>:<name>[:<kind>]`, with `<publisher>` a lowercase FQDN
   (it must contain a dot).
2. **The AI Catalog alias needs `specVersion: "1.0"`.** The AI Catalog schema has a closed top level
   (`required: ["specVersion","entries"]`). ARD's top level is open, so the fix is to **put
   `specVersion` in `ard.json` too** and keep the "alias is a byte-copy" rule. Validator: error when
   `specVersion` is missing or is not `"1.0"`.
3. **`trustManifest`**: validate the shape when present (`identity` required). Warn when the identity's
   domain does not match the URN `<publisher>` (spec §4.5.1: "MUST align"). No warning when it is absent,
   because it is optional.
4. **api-catalog must carry `item` links** (RFC 9727). `buildApiCatalog`
   (`packages/plugins/agent-skills/lib/publish.ts:220`) only writes `{anchor:"/", "agent-skills":[…]}`.
   Add a catalog context `{ anchor: "<baseUrl>/.well-known/api-catalog", item: [{ href: <skills index> }] }`
   and keep any `item` entries the author already has.
5. **Serve `/.well-known/api-catalog` as
   `application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"`** in both serving paths.
   Today it is served as `application/octet-stream`, because the file has no extension (✅ verified with
   the website's `npm run serve`). Prod: `production-server/lib/serve/fetch-static-handler.ts:40`
   (special-case the exact path before the extension lookup). Dev: `stack-cli/lib/server.ts:27`
   (`setWellKnownHeaders`).
6. **Generated `llms.txt`/`robots.txt` go stale on incremental builds.** `build-pipeline.ts:715-730` (and
   `generateRobotsTxtIfAbsent`) treat an existing file **in the output dir** as author-provided. A file left
   by the *previous build* counts too, so a second `npm run build` never regenerates it. ✅ Reproduced on the
   website: after changing `site.baseUrl` and adding `/about`, the rebuilt `sitemap.xml` was correct, but
   `robots.txt` still pointed at the old host and `llms.txt` lacked `/about`. A clean `build/` fixed both.
   Fix: decide "authored" by checking **`public/<file>`** (the real author source), and always overwrite
   the output copy otherwise.

## Problem

The website shipped `urn:air:jay-framework:docs:index`. Jay's validator passed it, but ora rejected all
10 entries: "not a domain-anchored urn:air URN". The ARD and AI Catalog checks scored 0 on files that
`jay-stack validate` reported as clean. The validator encoded our earlier reading of the spec
(`<publisher>:<namespace>:<name>`, DL#214) instead of the spec's grammar.

## Spec facts (pinned from `ards-project/ard-spec`, `spec/ard.md` + `spec/schemas/*.json`)

- Identifier regex (`ard-entry.schema.json`):
  `^urn:air:[a-zA-Z0-9.-]+:(?:[a-zA-Z0-9._~!$&'()*+,;=@/-]|%[0-9a-fA-F]{2})+(:(?:…)+)?$`
- Appendix C: "`<publisher>` is the fully qualified domain name of the publisher … an identifier with
  more than three components after `urn:air:` is invalid." `/` and `.` MAY organize names.
- `ArdManifest`: `required: ["entries"]`, `additionalProperties: true`.
- `AICatalogManifest`: `required: ["specVersion","entries"]`, `specVersion` enum `["1.0"]`, closed top
  level; entry `representativeQueries` has `minItems: 2, maxItems: 5`.
- ⚠️ Upstream schema bug: `ard-entry.schema.json` names the property `TrustManifest` (capital T), but the
  prose and the CDDL use `trustManifest`. Validate the lowercase key.

## Design

```ts
// validate-ard.ts
const SEG = String.raw`(?:[A-Za-z0-9._~!$&'()*+,;=@/-]|%[0-9A-Fa-f]{2})+`;
const URN_PATTERN = new RegExp(String.raw`^urn:air:([a-z0-9-]+(?:\.[a-z0-9-]+)+):(${SEG})(?::(${SEG}))?$`);
// message: `${at}.identifier must be urn:air:<publisher-domain>:<name>[:<kind>] (e.g. urn:air:example.com:docs:index).`
```

✅ `urn:air:jay-framework.dev:docs:index`, `urn:air:example.com:skills/jay`
❌ `urn:air:jay-framework:docs:index` (publisher is not an FQDN), `urn:air:example.com:a:b:c` (four components)

When `site.baseUrl` is set, also warn if `<publisher>` is neither the baseUrl host nor a parent domain of it.

## Implementation Plan

1. `validate-ard.ts`: new URN regex and message, `specVersion` check, `trustManifest` shape and alignment
   check. Tests: the ✅/❌ cases above, a missing `specVersion`, a misaligned trust identity.
2. `agent-skills/lib/publish.ts`: `buildApiCatalog` adds or merges the `item` context. Test: the author's
   existing `item`s are preserved, and the skills index is added exactly once.
3. `fetch-static-handler.ts` + `server.ts`: linkset content-type for `/.well-known/api-catalog`. Extend
   `well-known-serving.test.ts`.
4. Agent-kit `developer/seo-guide.md` worked example: switch to the FQDN URN and add `specVersion`.

## Trade-offs

- Existing projects with three-segment, non-FQDN URNs start failing validation. That is intended: those
  catalogs are already invalid for every real consumer.
