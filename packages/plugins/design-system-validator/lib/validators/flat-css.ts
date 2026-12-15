import postcss from 'postcss';
import postcssNested from 'postcss-nested';
import { ALLOW_MARK, hasAllowComment } from '../css-cascade.js';

/**
 * Parses page CSS with nesting unwrapped (`&` resolved, nested `@media` bubbled out after its parent),
 * so validators see flat rules. CSS that does not parse yields an empty sheet (no findings):
 * reporting broken CSS is not a design validator's job, and a throw would fail `jay-stack validate`.
 */
export function parseFlatCss(css: string): postcss.Root {
    try {
        const root = postcss.parse(css);
        markAllowedDeclarations(root);
        return postcss([postcssNested()]).process(root, { from: undefined }).root;
    } catch {
        return postcss.root();
    }
}

/** Unwrapping nesting can move a trailing allow comment out of its rule, so record it first. */
function markAllowedDeclarations(root: postcss.Root): void {
    root.walkDecls((decl) => {
        if (hasAllowComment(decl)) (decl.raws as Record<string, unknown>)[ALLOW_MARK] = true;
    });
}
