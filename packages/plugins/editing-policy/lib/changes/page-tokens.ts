import path from 'path';
import { HTMLElement } from 'node-html-parser';
import {
    type DesignTokens,
    isColorProperty,
    isRadiusProperty,
    isSpacingProperty,
    isTypographyProperty,
    matchColor,
    matchRounded,
    matchSpacing,
    matchTypographyProperty,
    parseDesignMd,
    resolveVarReferences,
    rootVariables,
    type TypographyToken,
} from '@jay-framework/design-system-validator/design-tokens';
import { parseJayHtml } from './parts.js';
import { Tree } from './types.js';

export type TokenVerdict = 'token' | 'other' | 'unknown';

/**
 * Checks values against the design tokens of a page (DL#289 Q17): the nearest `DESIGN.md`, with the
 * variables of the page's own CSS and its linked stylesheets. It is stricter than the validator, which
 * lets pass what it can't read: here only a value that is a token for certain is one.
 */
export interface PageTokens {
    /** `unknown`: there is no `DESIGN.md`. */
    check(property: string, value: string): TokenVerdict;
}

export function pageTokens(tree: Tree, page: string): PageTokens {
    let found: { tokens?: DesignTokens; variables: Map<string, string> } | undefined;
    const load = () =>
        (found ??= {
            tokens: findTokens(tree, page),
            variables: rootVariables(pageCss(tree, page)),
        });
    return {
        check(property, value) {
            const { tokens, variables } = load();
            if (!tokens) return 'unknown';
            return isToken(property, resolveVarReferences(value, variables).trim(), tokens)
                ? 'token'
                : 'other';
        },
    };
}

function findTokens(tree: Tree, page: string): DesignTokens | undefined {
    for (let dir = path.posix.dirname(page); ; dir = path.posix.dirname(dir)) {
        const file = path.posix.join(dir, 'DESIGN.md');
        if (tree.has(file)) return parseDesignMd(tree.read(file)) ?? undefined;
        if (dir === '.' || dir === '/') return undefined;
    }
}

function pageCss(tree: Tree, page: string): string[] {
    const root = parseJayHtml(tree.read(page));
    const linked = (el: HTMLElement): string[] => {
        const href = el.getAttribute('href') ?? '';
        const file = path.posix.join(path.posix.dirname(page), href);
        return el.getAttribute('rel') === 'stylesheet' && tree.has(file) ? [tree.read(file)] : [];
    };
    return root
        .querySelectorAll('link, style')
        .flatMap((el) => (el.rawTagName.toLowerCase() === 'link' ? linked(el) : [el.rawText]))
        .filter(parses);
}

function parses(css: string): boolean {
    try {
        rootVariables([css]);
        return true;
    } catch {
        return false;
    }
}

const READABLE_COLOR = /^(#[0-9a-f]{3}|#[0-9a-f]{6}|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\))$/i;
const TYPOGRAPHY_FIELDS: Record<string, keyof TypographyToken> = {
    'font-family': 'fontFamily',
    'font-size': 'fontSize',
    'font-weight': 'fontWeight',
    'line-height': 'lineHeight',
    'letter-spacing': 'letterSpacing',
};

/** `value` has its variables resolved; one that is left is not defined. */
function isToken(property: string, value: string, tokens: DesignTokens): boolean {
    if (value.includes('var(')) return false;
    if (isColorProperty(property)) {
        const same = (token: string) => token.toLowerCase() === value.toLowerCase();
        if (Object.values(tokens.colors).some(same)) return true;
        return READABLE_COLOR.test(value) && matchColor(value, tokens.colors).matches;
    }
    if (isSpacingProperty(property)) return matchSpacing(value, tokens.spacing).matches;
    if (isRadiusProperty(property)) return matchRounded(value, tokens.rounded).matches;
    if (isTypographyProperty(property)) {
        const field = TYPOGRAPHY_FIELDS[property];
        const defined = Object.values(tokens.typography).some((t) => t[field] != null);
        return defined && matchTypographyProperty(property, value, tokens.typography).matches;
    }
    return false;
}
