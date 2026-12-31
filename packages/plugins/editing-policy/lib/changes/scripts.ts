import { HTMLElement } from 'node-html-parser';
import { align } from './align.js';
import { chainKey, isExecutableScript, parseJayHtml, POLICY_ATTR, tagSignature } from './parts.js';
import { codeAttributes } from './script-url.js';

// Changed scripts, which are `code` (DL#291). A changed script counts as removed and added. An address such
// as `javascript:…` counts as a script.

export function hasExecutableScript(source: string): boolean {
    return parseJayHtml(source)
        .querySelectorAll('*')
        .some((el) => scriptKeys(el).length > 0);
}

/** The code that an element holds itself, as comparable strings. */
function scriptKeys(el: HTMLElement): string[] {
    if (isExecutableScript(el)) return [`${tagSignature(el)} ${el.rawText.trim()}`];
    return codeAttributes(el);
}

/**
 * The chains of the parts in which a script was added, removed or changed. `known` maps a chain to the
 * one to judge it with.
 */
export function changedScriptChains(
    base: HTMLElement,
    cand: HTMLElement,
    known: (chain: string[]) => string[],
): Map<string, string[]> {
    const scripts = (root: HTMLElement) =>
        root
            .querySelectorAll('*')
            .flatMap((el) => scriptKeys(el).map((key) => ({ key, chain: known(chainAround(el)) })));
    const [b, c] = [scripts(base), scripts(cand)];
    const alignment = align(
        b.map((s) => s.key),
        c.map((s) => s.key),
    );
    const changed = alignment
        ? alignment.hunks.flatMap((h) => [
              ...h.removed.map((i) => b[i]),
              ...h.added.map((i) => c[i]),
          ])
        : [...b, ...c];
    return new Map(changed.map(({ chain }) => [chainKey(chain), chain]));
}

function chainAround(el: HTMLElement): string[] {
    const name = el.getAttribute(POLICY_ATTR);
    const around = el.parentNode ? chainAround(el.parentNode) : [];
    return name ? [...around, name] : around;
}
