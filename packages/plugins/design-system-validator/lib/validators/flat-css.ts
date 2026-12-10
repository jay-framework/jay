import postcss from 'postcss';
import postcssNested from 'postcss-nested';

/**
 * Parses page CSS with nesting unwrapped (`&` resolved, nested `@media` bubbled out after its parent),
 * so validators see flat rules. CSS that does not parse yields an empty sheet (no findings):
 * reporting broken CSS is not a design validator's job, and a throw would fail `jay-stack validate`.
 */
export function parseFlatCss(css: string): postcss.Root {
    try {
        return postcss([postcssNested()]).process(css, { from: undefined }).root;
    } catch {
        return postcss.root();
    }
}
