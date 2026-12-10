# Design Log #256 — Agent-Discovery Catalog Conformance (ARD URNs, AI Catalog, api-catalog)

**Status: [Implemented]** (2026-12-07, see Implementation Results). Follow-up to [DL#214](214%20-%20agent-discovery%20files.md),
[DL#216](216%20-%20agent-skills%20publishing.md) and [DL#217](217%20-%20static%20response%20headers.md).
Source: ora scan of `jay-framework.dev`, 2026-12-07 (score 51/C). See website DL #07.

## Decisions for the Implementer (TL;DR)

1. **Fix the ARD identifier rule** in `packages/plugins/seo-validator/lib/validate-ard.ts:24`. Today it is
   `/^urn:air:[^:\s]+:[^:\s]+:[^:\s]+$/` (three segments, any publisher). Use the spec grammar
   (ARD Appendix C): `urn:air:<publisher>:<name>[:<kind>]`, with `<publisher>` a lowercase FQDN
   (it must contain a dot). Lowercase-only is stricter than the spec's `[a-zA-Z0-9.-]` on purpose (DNS is
   case-insensitive; one spelling per publisher); the error message says so.
2. **`specVersion: "1.0"` is required only when the AI Catalog alias exists.** The AI Catalog schema has
   a closed top level (`required: ["specVersion","entries"]`); ARD's top level is open and does not
   require it. So: when `ai-catalog.json` is present, error if `specVersion` is missing or not `"1.0"`;
   when only `ard.json` exists, warn (recommend adding it so the alias can stay a byte-copy). The
   "alias is a byte-copy of `ard.json`" rule stays.
3. **`trustManifest`**: validate the shape when present (`identity` required). Warn when the identity's
   domain does not match the URN `<publisher>` (spec §4.5.1: "MUST align"). No warning when it is absent,
   because it is optional.
4. **api-catalog must carry `item` links** (RFC 9727). `buildApiCatalog`
   (`packages/plugins/agent-skills/lib/publish.ts:220-241`) only writes `{anchor:"/", "agent-skills":[…]}`.
   Add a catalog context `{ anchor: "<baseUrl>/.well-known/api-catalog", item: [{ href: <skills index> }] }`
   and keep any `item` entries the author already has.
5. **Serve `/.well-known/api-catalog` as
   `application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"`** in both serving paths.
   Today it is served as `application/octet-stream`, because the file has no extension (✅ verified with
   the website's `npm run serve`; ✅ `fetch-static-handler.ts:40` falls back to octet-stream). Prod:
   `packages/jay-stack/production-server/lib/serve/fetch-static-handler.ts:40` (special-case the exact
   path before the extension lookup). Dev: `packages/jay-stack/stack-cli/lib/server.ts:27`
   (`setWellKnownHeaders`, match `filePath` ending in `${path.sep}.well-known${path.sep}api-catalog`).
6. **Stale files across builds — wipe `build/v<version>/`, not just two files.**
   `buildVersion` reuses `build/v<version>/frontend/` and never empties it
   (`packages/jay-stack/production-build/lib/builder/build-pipeline.ts:136` only `mkdir`s). Two symptoms:
   - generated `robots.txt`/`llms.txt` are never regenerated: `generateRobotsTxtIfAbsent`
     (`production-server/lib/builder/generate-robots-txt.ts:16`) and the llms.txt block
     (`build-pipeline.ts:715-730`) treat _any_ existing output file as author-provided, including one
     left by the previous build;
   - a file deleted from `public/` lingers in `frontend/` (the copy at `build-pipeline.ts:686-689` only
     adds).

   ✅ Reproduced on the website: after changing `site.baseUrl` and adding `/about`, the rebuilt
   `sitemap.xml` was correct, but `robots.txt` still pointed at the old host and `llms.txt` lacked
   `/about`. A clean `build/` fixed both.

   The same staleness hits `backend/` (the version folder is reused as a whole):
   - instances are enumerated by scanning `*.cache.json` in each route's folder
     (`production-server/lib/serve/artifact-store.ts:251-261`, DL#227). A dynamic-route instance that
     `loadParams` no longer returns (a deleted post) keeps its cache file, so it is still served and
     still listed in `sitemap.xml`/`llms.txt`;
   - `computeBuildHash` hashes every file under `build/v<version>/` (`build-pipeline.ts:115-122`, DL#150),
     so leftovers from older builds change `sourceHash`, the client/server deploy key.

   **Fix: wipe the whole version folder, `build/v<version>/`, at the start of `buildVersion`**
   (`fs.rm(buildDir, { recursive: true, force: true })` before the `mkdir`s at `build-pipeline.ts:135-136`).
   A full build is then a function of the sources only. Other versions under `build/` are untouched.
   ✅ Verified safe: no step in `production-build/lib/builder/*` reads a previous build's output; every
   read is of project sources or a file written earlier in the same build (vite manifests,
   `instance-client-build.ts:56`, `server-element-compile.ts:216`, `shared-chunks-build.ts:89`).

   **Decide "authored" from `public/<file>`, not the output**, for `robots.txt` and `llms.txt`. After the
   wipe the output check would work for a full build, but the incremental `rebuild`
   (`production-server/lib/invalidation/rebuild.ts:129-134`) regenerates `llms.txt` unconditionally and
   **overwrites an author's `public/llms.txt`**. One helper, `isAuthoredPublicFile(projectRoot, name)`,
   used by `buildVersion`, `generateRobotsTxtIfAbsent` and `rebuild`, gives one rule for both paths.

   Not changed: `rebuild` stays in place (it updates single instances of a live version), and the
   `cleanup` command (`cleanupOrphanedFiles`, `rebuild.ts:210`) keeps handling its orphans.
   ⚠️ Running a full `build` of the same version under a live server was already unsafe (files are
   overwritten mid-flight); the wipe makes the gap longer. Staging into a temp folder and renaming is
   deferred until that workflow is needed.

## Problem

The website shipped `urn:air:jay-framework:docs:index`. Jay's validator passed it, but ora rejected all
10 entries: "not a domain-anchored urn:air URN". The ARD and AI Catalog checks scored 0 on files that
`jay-stack validate` reported as clean. The validator encoded our earlier reading of the spec
(`<publisher>:<namespace>:<name>`, DL#214) instead of the spec's grammar. The agent-kit worked example
(`stack-cli/agent-kit-template/developer/seo-guide.md:180`, `urn:air:acme:weather:node`, and the rule text
at `:192`) teaches the same wrong form.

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
const URN_PATTERN = new RegExp(
  String.raw`^urn:air:([a-z0-9-]+(?:\.[a-z0-9-]+)+):(${SEG})(?::(${SEG}))?$`,
);
// message: `${at}.identifier must be urn:air:<publisher-domain>:<name>[:<kind>] with a lowercase
//           publisher domain (e.g. urn:air:example.com:docs:index).`
```

✅ `urn:air:jay-framework.dev:docs:index`, `urn:air:example.com:skills/jay`
❌ `urn:air:jay-framework:docs:index` (publisher is not an FQDN), `urn:air:example.com:a:b:c` (four
components), `urn:air:Example.com:docs` (uppercase publisher)

When `site.baseUrl` is set, also warn if `<publisher>` is neither the baseUrl host nor a parent domain of it.

## Implementation Plan

1. `validate-ard.ts`: new URN regex and message, `specVersion` check (error with alias, warning without),
   `trustManifest` shape and alignment check. Tests: the ✅/❌ cases above, a missing `specVersion` with
   and without the alias, a misaligned trust identity.
2. `agent-skills/lib/publish.ts`: `buildApiCatalog` adds or merges the `item` context. Test: the author's
   existing `item`s are preserved, and the skills index is added exactly once.
3. `fetch-static-handler.ts` + `server.ts`: linkset content-type for `/.well-known/api-catalog`. Extend
   `well-known-serving.test.ts`.
4. `build-pipeline.ts`: wipe `build/v<version>/` at the start of `buildVersion`; `isAuthoredPublicFile`
   used by the build, `generateRobotsTxtIfAbsent` and `rebuild`. Tests (fixture project, two builds in a
   row): change `site.baseUrl` and add a route between builds → `robots.txt` and `llms.txt` reflect the
   second build; delete a `public/` file → gone from `frontend/`; drop a dynamic-route instance from
   `loadParams` → its `*.cache.json` is gone and it is not in `sitemap.xml`; same sources twice → same
   `sourceHash`; an author `public/robots.txt`/`llms.txt` wins on both builds **and** after a `rebuild`.
5. Agent-kit `developer/seo-guide.md` (`:180`, `:192`): switch to the FQDN URN grammar and add
   `specVersion`.

## Verification

- `jay-stack validate` on the website rejects `urn:air:jay-framework:docs:index` and accepts
  `urn:air:jay-framework.dev:docs:index`.
- `curl -I <site>/.well-known/api-catalog` shows the linkset content type, in dev and prod.
- Re-running the ora scan: ARD, AI Catalog and api-catalog checks pass.

## Trade-offs

- Existing projects with three-segment, non-FQDN URNs start failing validation. That is intended: those
  catalogs are already invalid for every real consumer.
- Wiping the version folder drops the previous build's slow-render cache, including instances added at
  serve time by render-on-miss (DL#227). A full build re-renders every instance anyway; render-on-miss
  re-adds the rest on first request.
- Wiping makes a same-version build under a live server unavailable for longer (see TL;DR 6).

## Implementation Results (2026-12-07)

All five plan steps landed. `yarn build`, `yarn build:check-types` and root `yarn test` pass.

1. **Validator** — `validate-ard.ts`: URN regex as designed; `validateArdDocument(doc, { hasAlias, baseUrl })`;
   `checkArdFiles(projectRoot, { baseUrl })`, with `seo-project-validator.ts` passing `site.baseUrl`. New exports
   `ardPublisher()` and `trustIdentityDomain()`. seo-validator 97/97.
   - `trustManifest.identity` is a string (`ard.cddl`: "SPIFFE, DID, or FQDN URI"). The domain comes from
     `spiffe://`/`https://` hosts, `did:web:`, or a bare FQDN. Forms with no domain (`did:key:…`) are not
     alignment-checked. "Align" = the identity domain equals the publisher or is a subdomain of it.
   - The baseUrl check accepts a publisher equal to the host or a parent of it (`www.example.com` → `example.com`).
2. **api-catalog** — `buildApiCatalog` is exported and takes `baseUrl`. It puts the catalog context
   `{ anchor: "<baseUrl>/.well-known/api-catalog", item: [...] }` first and keeps the `anchor: "/"`
   `agent-skills` context. Without `site.baseUrl` the anchor/href are root-relative. **Deviation:**
   `PublishSkillsOptions.baseUrl` is new, and `command.ts` reads `.jay` `site.baseUrl` itself because
   `ConsoleContext` does not carry site config. agent-skills 12/12.
3. **Content type** — prod: exact-path check in `fetchStaticFile`, exported as `API_CATALOG_CONTENT_TYPE`.
   Dev: `setWellKnownHeaders`. Tests: production-server 132/132, stack-cli 334/334.
4. **Build** — `fs.rm(buildDir)` before the `mkdir`s. New `production-server/lib/builder/authored-public-file.ts`
   (`isAuthoredPublicFile`, exported). **Signature change:**
   `generateRobotsTxtIfAbsent(projectRoot, outputPath, baseUrl)`. `rebuild` skips llms.txt when
   `public/llms.txt` exists. New `production-build/test/two-builds.test.ts` + fixture
   `test/fixtures/two-builds-project/` cover every case in the plan; production-build 119/119. ✅ Verified the
   test fails (3 cases) with the wipe removed.
   - **Finding (test-only):** `loadPageModule` (`build-pipeline.ts:338-341`) uses `import()` on a fixed
     `backend/server/...` path, so a second `buildVersion` in the **same process** reuses the first build's page
     module (Node's ESM cache). The CLI runs one build per process, so this is not a product bug today. The
     fixture reads its posts from `posts.json` at render time rather than editing `page.ts` between builds.
     If in-process re-builds become a workflow (e.g. a build server), that import needs cache-busting.
5. **Agent-kit** — `developer/seo-guide.md`: FQDN URN grammar, `specVersion`, `trustManifest`, baseUrl warning.
   Also updated `agent-skills/agent-kit/developer/publish-skills-guide.md` (api-catalog `item` + content type).

Not done here: the Verification steps against the live website (`jay-stack validate`, `curl -I`, ora re-scan)
need the website repo and a deploy.
