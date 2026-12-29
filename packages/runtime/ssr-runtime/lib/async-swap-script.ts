import { inlineScriptJson } from './escape';

/**
 * Generate an inline `<script>` that swaps a pending async placeholder
 * with resolved/rejected HTML content.
 *
 * The generated script finds the element with `jay-async="id:pending"`, parses the new HTML and
 * replaces the placeholder with its first node. It parses inside a `<template>`, which keeps
 * `<tr>`, `<td>` and `<option>` that a `<div>` would drop, and inside an `<svg>` when the
 * placeholder is an SVG element, so the new node gets the SVG namespace (DL#301).
 */
export function asyncSwapScript(id: string, html: string): string {
    return `<script>(function(){var t=document.querySelector('[jay-async="${id}:pending"]');if(t){var d=document.createElement('template'),s=t.namespaceURI==='http://www.w3.org/2000/svg',h=${inlineScriptJson(html)};d.innerHTML=s?'<svg>'+h+'</svg>':h;var n=d.content.firstChild;t.replaceWith(s?n.firstChild:n);}window.__jay&&window.__jay.hydrateAsync&&window.__jay.hydrateAsync('${id}');})()</script>`;
}
