# Script Tags in Jay-HTML

## Default Rule

Use `page.ts` with `makeJayStackComponent` for all page behavior — animations, interactions, data fetching, DOM manipulation. Do not write inline `<script>` tags for page logic.

## When Scripts Are Needed

Some third-party tools provide script snippets that must be included as-is:

- **Analytics**: Google Analytics, Google Tag Manager, Meta Pixel
- **Tag managers**: GTM containers, consent management platforms
- **Chat widgets**: Intercom, Drift, Zendesk
- **A/B testing**: Optimizely, VWO

These scripts cannot be rewritten as `page.ts` components — they are third-party code meant to run as provided.

## How to Include Scripts

Put the script in the `<head>` and add `jay-script="allow"`:

```html
<!-- External script -->
<script src="https://www.googletagmanager.com/gtag/js?id=G-XXXXX" async jay-script="allow"></script>

<!-- Inline bootstrap snippet (e.g., GTM configuration) -->
<script jay-script="allow">
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    dataLayer.push(arguments);
  }
  gtag('js', new Date());
  gtag('config', 'G-XXXXX');
</script>
```

Without `jay-script="allow"`, `jay-stack validate` reports an **error** for inline and external scripts.

## What Is Not Supported

**Local script imports** are never allowed, even with `jay-script="allow"`:

```html
<!-- Error: always rejected -->
<script src="./my-script.js"></script>
<script src="../lib/utils.js" jay-script="allow"></script>
```

Move local script logic into `page.ts`.

**Scripts in the `<body>`** are an error (`SCRIPT-IN-BODY`), even with `jay-script="allow"`. Move them to the
`<head>`. JSON-LD belongs in the `<head>` too.

**In a project with an editing policy,** adding, changing or removing a script needs the `code` right.

## Placement and Performance

Choose how the script loads by its priority:

| In the `<head>`         | When to use                                       |
| ----------------------- | ------------------------------------------------- |
| `async`                 | Should load early without blocking (analytics)    |
| `defer`                 | Needs the DOM, or is not critical (chat widgets)  |
| without `async`/`defer` | Avoid for external scripts: blocks page rendering |

```html
<head>
  <script
    src="https://www.googletagmanager.com/gtag/js?id=G-XXXXX"
    async
    jay-script="allow"
  ></script>
  <script src="https://cdn.example.com/chat-widget.js" defer jay-script="allow"></script>
</head>
```

## Per-Route Consideration

Not every page needs every script. Consider whether a third-party script is needed on all pages or only specific routes. Place scripts only on the pages that need them to avoid unnecessary loading.
