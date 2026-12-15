# 265 - JSON error responses

## Decisions for the Implementer (TL;DR)

1. **Trigger:** a request that names `application/json` in `Accept` with q ≥ that of `text/html` gets a JSON error body. `*/*` and `application/*` do not count. A tie goes to JSON. This is the same rule as `prefersMarkdown` (DL#257).
2. **Scope:** every response that goes through the error-page path: the route-miss 404, `ClientError`/`ServerError` outcomes from components and plugins, and the uncaught-exception 500. It also covers the DL#227 render-on-miss **503** (Q3). This covers prod (`main-server`, `fetch-page-handler`), `jay-fetch-handler` and the dev server. Successful pages ignore JSON negotiation and stay HTML or markdown.
   - **Mirror rule (Q3):** the JSON response mirrors the non-JSON one. If that response has a body, the JSON has a body; if it is empty (redirects), the JSON is empty too. Status and other headers (`Retry-After`, `Cache-Control`) are unchanged.
3. **JSON comes before markdown and before the designed error page.** A JSON client never gets the `pages/404` HTML.
4. **Body:** `{ "error": { status, code, title, message, url, details } }`, using the same defaults as `buildErrorViewState`. `details` stays a record and is **not** the `[{key,value}]` list the template uses. `Content-Type: application/json; charset=utf-8`.
5. **`Vary: Accept` on every error response** (HTML, plain text, markdown, JSON). The error representation now always depends on `Accept`.
6. **New surface:** `prefersJson()` plus `errorJsonBody()` / `errorJsonResponse()` in `stack-server-runtime`, and `'json'` added to `ErrorPageOptions.format`. No new config.

## Background

Our 404 is HTML: the designed `pages/404` (DL#218), or plain text when there is none. When an API client or agent sends `Accept: application/json` and hits a missing URL or an error outcome, it gets HTML it cannot parse. DL#257 already negotiates markdown for the same responses.

## Problem

Error responses ignore `Accept: application/json`. Clients have to sniff `Content-Type` or parse HTML to tell "not found" apart from other failures.

## Prior Art / Adjacent Mechanisms

| Mechanism            | File                                                                                | Effect                                                                                                                                                                 |
| -------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DL#218 error pages   | `production-server/lib/serve/render-error-page.ts:38` `renderErrorPage`             | ✅ verified: the single place prod and the fetch handler build error responses, so JSON plugs in here.                                                                 |
| DL#257 negotiation   | `stack-server-runtime/lib/markdown-negotiation.ts` `qualityOf` / `prefersMarkdown`  | ✅ verified: reuse `qualityOf` and the same tie rule.                                                                                                                  |
| `resolvePageRequest` | `production-server/lib/serve/resolve-request.ts:72`                                 | ✅ verified: returns `format` only when `siteServesMarkdown`. JSON must not depend on that, so it needs its own field.                                                 |
| Error info defaults  | `stack-server-runtime/lib/error-view-state.ts` `defaultErrorTitle/Message`          | ✅ verified: reuse them for `title`/`message`.                                                                                                                         |
| Action error JSON    | `production-server/lib/serve/fetch-action-handler.ts:68`                            | Shape `{success:false,error:{code,message,isActionError}}`. Not reused: an RPC envelope does not fit a page error. Both share the `error.code`/`error.message` naming. |
| Dev error path       | `dev-server/lib/dev-server.ts:503` `sendFallbackError`, `:529` `renderDevErrorPage` | ✅ verified: both need the JSON branch first.                                                                                                                          |

**Null hypothesis:** `prefersMarkdown` cannot be reused unchanged because it matches only `text/markdown`. `qualityOf` is private, so adding `prefersJson` next to it is a one-function addition, not a new mechanism.

## Questions and Answers

- **Q1: Only 404, or all error statuses?** All statuses that go through the error-page path. Same code path, and a JSON client calling a page that returns a 403 outcome has the same need.
- **Q2: Should a successful page honor `Accept: application/json` (return its ViewState)?** No. That is a different feature (a data API) and is out of scope.
- **Q3: Should the 503 `unavailable` response (DL#227, plain text, outside `renderErrorPage`) be JSON too?** Deferred. It is a retry signal with `Retry-After`, and its handling is written inline in three places. ❓ Confirm deferral.
  - **A (user):** If we show a body for 503 in the non-JSON case, we show it in JSON too; if the body is empty, the JSON is empty too. The 503 has a `Service Unavailable` body, so it gets a JSON body (`title: "Service Unavailable"`), keeping `Retry-After` and `Cache-Control: no-store`. It is built in exactly two places (`main-server.ts:179`, `jay-fetch-handler/lib/index.ts:125`). Both now share `serviceUnavailableResponse()` in production-server.
- **Q4: Expose the exception message in the 500 JSON?** Prod passes `message: err.message` to `renderErrorPage` today (main-server catch), and the plain-text fallback already shows it, so JSON matches that. DL#234 hid internal messages for actions. Should page 500s get the same treatment? Deferred to its own change.
  - **A (user):** Hide exceptions in both HTML and JSON 500s; they go to logs only. Three leak sites are fixed: the `main-server` catch, the dev-server catch, and `RenderPipeline`, which turned an unrecovered throw into `serverError5xx(500, err.message)`. The pipeline now returns `{ ...serverError5xx(500), cause }`. `ServerError5xx.cause?: unknown` is logged by the server (`describeErrorCause`) and never rendered, so the page shows the default 500 message. An author-supplied `serverError5xx(500, 'msg')` is still shown, since that message is intentional. See Implementation Results → Q4.

## Design

```ts
// stack-server-runtime/lib/markdown-negotiation.ts
export function prefersJson(accept: string | null | undefined): boolean; // explicit application/json, q ≥ html

// stack-server-runtime/lib/error-view-state.ts
export const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';
export function errorJsonBody(info: ErrorInfo): {
    error: { status: number; code: string; title: string; message: string; url: string; details: Record<string, unknown> };
};
export function errorJsonResponse(info: ErrorInfo): Response; // status, JSON, Vary: Accept

// production-server/lib/serve/service-unavailable.ts (Q3)
export function serviceUnavailableResponse(url: string, retryAfterSeconds: number, json: boolean): Response;

// production-server
interface ErrorPageOptions { format?: 'html' | 'markdown' | 'json'; ... }
interface PageRequest { ...; errorFormat: 'html' | 'markdown' | 'json' }
```

`resolvePageRequest` computes `errorFormat = prefersJson(accept) ? 'json' : format`. Handlers pass `errorFormat` to `renderErrorPage`, and `fetchPageRequest` receives it through its options for the outcome path. The `main-server` 500 catch has no `PageRequest`, so it calls `prefersJson(req.headers.accept)` directly. `renderErrorPage` returns `errorJsonResponse(info)` first when the format is `json`.

Dev: `sendFallbackError` and `renderDevErrorPage` check `prefersJson(res.req?.headers.accept)` first and send `errorJsonBody(info)`.

## Scope pre-mortem (not handled)

- Redirects have empty bodies, so they stay empty (mirror rule).
- JSON for successful pages → Q2, out of scope.
- `renderer-server.ts:159` internal `Not Found`: an internal slow-render endpoint that is not client-facing. Not changed.

## Implementation Plan

1. `prefersJson` and its tests (`markdown-negotiation.test.ts`).
2. `errorJsonBody` / `errorJsonResponse` and their tests.
3. `renderErrorPage` JSON branch plus `Vary: Accept` on every branch. `resolvePageRequest.errorFormat`. Wire `main-server`, `fetch-page-handler`, `jay-fetch-handler`. Tests in `main-server.test.ts` / `fetch-page-handler.test.ts` / `resolve-request.test.ts`.
4. Dev server branch plus a test.
5. Agent-kit `developer/error-pages-guide.md`: one paragraph on JSON clients.

## Examples

```http
GET /no-such-page
Accept: application/json

HTTP/1.1 404
Content-Type: application/json; charset=utf-8
Vary: Accept

{"error":{"status":404,"code":"","title":"Page Not Found","message":"The page you are looking for could not be found.","url":"/no-such-page","details":{}}}
```

✅ `Accept: application/json` → JSON · ✅ `Accept: application/json, text/html;q=0.9` → JSON
❌ `Accept: */*` → HTML (unchanged) · ❌ `Accept: text/html, application/json;q=0.5` → HTML

## Verification

- A browser (`text/html,…,*/*;q=0.8`) still gets the designed 404 HTML.
- `curl -H 'Accept: application/json'` on a missing path, in dev and prod, returns 404 with a parseable JSON body.
- A component returning `clientError4xx(403, …)` with JSON accept returns 403 JSON carrying `code`/`details`.

## Trade-offs

- Adding `Vary: Accept` to HTML error responses slightly fragments CDN caches for error pages. That is acceptable: those responses already differ by `Accept`.
- A single `{error:{…}}` envelope that does not follow RFC 9457 `application/problem+json`. Problem+json needs `type` URIs we do not have. It can be adopted later.

## Implementation Results

All phases are done, following the plan with the Q3 answer applied (503 mirrors its body as JSON).

- `stack-server-runtime`: `prefersJson` (`markdown-negotiation.ts`), `JSON_CONTENT_TYPE` / `errorJsonBody` / `errorJsonResponse(info, headers?)` (`error-view-state.ts`). The extra-headers parameter lets the 503 keep `Retry-After` / `Cache-Control`.
- `production-server`: `ErrorFormat` type, `renderErrorPage` JSON branch first, and `Vary: Accept` on the plain-text fallback and the designed HTML page (previously only when the site served markdown). `PageRequest.errorFormat` comes from `resolvePageRequest`. `FetchPageOptions.errorFormat` defaults to `format`. New `serve/service-unavailable.ts` `serviceUnavailableResponse(url, retryAfterSeconds, format)` is used by `main-server` and `jay-fetch-handler`. The `main-server` 500 catch negotiates `prefersJson(req.headers.accept)` directly.
- `jay-fetch-handler`: 404/outcome/503 use `errorFormat`. It has no exception catch, so it has no 500 path.
- `dev-server`: `sendJsonError` runs first in `sendFallbackError`, `renderDevErrorPage` and the pre-init `_renderDevErrorPage`. The plain-text fallback gets `Vary: Accept`. The designed page with markdown off gets `Vary: Accept` in `sendResponse`.
- Agent kit: a "JSON clients" section in `developer/error-pages-guide.md`.

### Deviations

- `serviceUnavailableResponse` takes an `ErrorFormat` rather than a `json: boolean`, matching `renderErrorPage`.
- The `jay-fetch-handler` 503 now sends `Content-Type: text/plain; charset=utf-8` and `Vary: Accept`. It previously sent no content type.

### Tests

- stack-server-runtime 259/259 (new: `prefersJson` table, `errorJsonBody` / `errorJsonResponse`).
- production-server 158/158 (new `json-error-responses.test.ts`: `errorFormat` negotiation, JSON instead of the designed 404, outcome fields, `Vary` on the fallback, 503 text and JSON. `fetch-page-handler.test.ts`: `ClientError` 403 → JSON).
- dev-server 825/825 (new: JSON 404 via `errorPageHandler`, browser `Accept` keeps the page). `dev-server.test.ts > simple-page hydration` failed once in a full run and passed on rerun, both alone and in the full suite. It is a flaky jsdom test unrelated to this change.
- stack-cli 334/334. jay-fetch-handler has no tests.
- Not yet verified live against a running dev or production server with `curl`.

### Q4 — exceptions hidden from 500 pages

- `full-stack-component`: `ServerError5xx.cause?: unknown` (`jay-stack-types.ts`). `render-pipeline.ts` `toPhaseOutput` puts the caught exception in `cause` with no `message`, for both the sync and async paths.
- `stack-server-runtime`: `describeErrorCause(cause)` returns the stack, falling back to the message, then `String(cause)`.
- `production-server` `fetch-page-handler`: logs `cause` (`[Server] Unhandled error rendering <path>: …`) before `renderErrorPage`. The `main-server` catch no longer passes `message: err.message`; it already logged message and stack.
- `dev-server`: the catch no longer passes `message: e.message` (the stack is already logged). `handleOtherResponseCodes` logs `cause`.
- Agent kit: `developer/error-pages-guide.md` says the exception text goes to logs only, and that returning `serverError5xx(500, msg)` is how to show a message.
- **Behavior change:** a dev 500 page no longer shows the exception message. Use the terminal log. The built-in plain-text 500 fallback now reads `Error`.
- Tests: full-stack-component 65/65 (new: sync and async throw → `{kind:'ServerError',status:500,message:undefined,cause}`). stack-server-runtime 262/262 (new: `describeErrorCause`). production-server 159/159 (new: `cause` logged; the HTML body is `Error` and the JSON message is the default, with no exception text). dev-server 825/825 (no new test for the dev catch). The `main-server` catch has no test.
