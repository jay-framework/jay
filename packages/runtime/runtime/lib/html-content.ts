/**
 * The value of an `html-content` contract tag (DL#261): trusted markup, optionally with the same
 * content in other formats. A plain string means `{ html: string }`.
 *
 * Each render target reads its own format — HTML targets read `htmlOf`, the markdown target
 * (DL#257) reads `markdownOf`.
 */
export type HtmlContent = string | { html: string; markdown?: string; text?: string };

/** The HTML of an `html-content` value (`''` for `null`/`undefined`). */
export const htmlOf = (v: HtmlContent | undefined | null): string =>
    v == null ? '' : typeof v === 'string' ? v : (v.html ?? '');

/**
 * The markdown of an `html-content` value: its `markdown` when given, else its HTML as is
 * (CommonMark allows raw HTML blocks). No HTML→markdown conversion (DL#261).
 */
export const markdownOf = (v: HtmlContent | undefined | null): string =>
    v == null ? '' : typeof v === 'string' ? v : (v.markdown ?? v.html ?? '');
