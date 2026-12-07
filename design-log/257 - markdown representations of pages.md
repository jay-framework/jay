# Design Log #257 — Markdown Representations of Pages

**Status: [Design]**. Child of [DL#212](212%20-%20agent-readability%20of%20generated%20sites.md).
Source: ora scan of `jay-framework.dev`, 2026-12-07. Six failing checks share one missing capability.

## Problem

Agents that land on a Jay page can only get HTML. The failing ora checks:

| Check | Missing |
| --- | --- |
| `markdown-negotiation` | `Accept: text/markdown` still returns HTML; no `/llms.md`/`/index.md` |
| `markdown-negotiation-vary` | no `Vary: Accept` (got `accept-encoding`) |
| `markdown-url-fallback` | no `/index.md`, no `/<page>.md` twins |
| `markdown-link-alternate` | no `<link rel="alternate" type="text/markdown">` |
| `link-headers-discovery` | no RFC 8288 `Link:` response headers |
| `agent-friendly-404` | 404 status is correct, but there is no markdown body |

Together they are worth about 8 points.

## Questions and Answers

**Q1. Where does the markdown come from?**
Two sources, in order: (a) pages whose content is markdown already (`@jay-framework/markdown`, as on the
website's `/docs/*` and `/design-log/*`) serve their source plus frontmatter (`title`, `description`,
`canonical`); (b) other pages get an HTML→markdown conversion of the **server-rendered `<main>`**
(fallback: `<body>` minus `nav`/`header`/`footer`), done at build time next to the slow-phase render.
That keeps request-time cost at zero.

**Q2. Build-time or request-time?**
Build-time artifacts (`<instance>.md` beside the rendered HTML), served by the same resolver. The
`ArtifactStore` already enumerates instances (sitemap, llms.txt).

**Q3. Bot-UA sniffing (`agent-ua-markdown`)?**
No. It is a bonus check, User-Agent sniffing is spoofable and goes against the Accept-header contract,
and we already serve markdown when it is asked for.

## Design

| Request | Response |
| --- | --- |
| `GET /x` with `Accept: text/markdown` preferred over html | `200 text/markdown; charset=utf-8`, `Vary: Accept` |
| `GET /x` with `Accept: text/html` or `*/*` | HTML (unchanged) + `Vary: Accept` |
| `GET /x.md`, `GET /index.md` | `200 text/markdown` |
| any page | `Link: </x.md>; rel="alternate"; type="text/markdown", </sitemap.xml>; rel="sitemap", </llms.txt>; rel="describedby"; type="text/markdown"`, plus the same `<link rel="alternate">` in `<head>` |
| unknown path + `Accept: text/markdown` | `404 text/markdown`: `# Not found` + links to `/llms.txt` and `/sitemap.xml` |

Serving hooks: the `production-server/lib/serve` resolver (negotiation + `.md` suffix), `jay-fetch-handler`,
the wix-deploy `build-entry.ts` handler (same resolver, see wix DL #61), and the dev server for parity.
Opt-out: `.jay` `site.markdown: false`.

## Implementation Plan

1. Build: emit `<instance>.md` (markdown pages: source; others: converted `<main>`) and record it in the manifest.
2. Serve: negotiation, `.md` suffix, `Vary: Accept` and `Link` header in `resolveRequest`/`fetchPageRequest`.
3. Head: inject `<link rel="alternate" type="text/markdown">` for routes that have a `.md` artifact.
4. 404: a markdown body when markdown is accepted.
5. Validation (tier-2): every indexable instance has a non-empty `.md` that starts with an H1.

## Trade-offs

- Doubles the per-instance artifact count (markdown is small).
- HTML→markdown quality depends on semantic markup, which Jay's a11y validators already push.
