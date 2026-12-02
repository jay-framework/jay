import { readdirSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';
import {
    maskSource,
    type ProjectValidatorFn,
    type ProjectValidationFinding,
} from '@jay-framework/compiler-shared';

/**
 * DL#243 — JS motion that ignores prefers-reduced-motion (`behavior: 'smooth'`, `element.animate(`).
 * File-level: a file with a `matchMedia(...prefers-reduced-motion...)` call in code passes, so the fix
 * and the escape hatch are the same thing. Comments and string text are masked before matching, so
 * neither triggers a warning nor counts as a gate. Not suppressible by key.
 */

const SOURCE_FILE = /\.(ts|tsx|js|jsx|mjs)$/;
const EXCLUDED = /(\.d\.ts$|\.test\.|\.spec\.|(^|\/)(test|__tests__|node_modules|dist)\/)/;

/**
 * Matched against masked code; strings keep only their delimiters, so a quoted key (`'behavior':`)
 * and the value are read back from the raw text.
 */
const SMOOTH_BEHAVIOR = /(?:(?<![\w$])behavior|(['"])[^'"\n]*\1)\s*:\s*(['"`])/g;
const ANIMATE_CALL = /\.animate\s*\(/g;
const MATCH_MEDIA_CALL = /(?<![\w$])matchMedia\s*\(/g;

const SUGGESTION =
    "Check window.matchMedia('(prefers-reduced-motion: reduce)').matches and use behavior: 'instant' / skip the animation when it is true. See design-system-validator agent-kit/designer/reduced-motion.md.";

export const validateReducedMotionJs: ProjectValidatorFn = ({ projectRoot }) => {
    const srcDir = join(projectRoot, 'src');
    if (!existsSync(srcDir)) return [];
    return listSourceFiles(srcDir)
        .map((relative) =>
            checkJsMotionSource(`src/${relative}`, readFileSync(join(srcDir, relative), 'utf-8')),
        )
        .filter((finding): finding is ProjectValidationFinding => finding != null);
};

function listSourceFiles(srcDir: string): string[] {
    return (readdirSync(srcDir, { recursive: true }) as string[])
        .map((file) => file.split('\\').join('/'))
        .filter((file) => SOURCE_FILE.test(file) && !EXCLUDED.test(file))
        .sort();
}

interface Source {
    raw: string;
    masked: string;
}

export function checkJsMotionSource(
    file: string,
    text: string,
): ProjectValidationFinding | undefined {
    const source: Source = { raw: text, masked: maskSource(text) };
    if (hasReducedMotionGate(source)) return undefined;
    const trigger = firstTrigger(source);
    if (!trigger) return undefined;
    return {
        severity: 'warning',
        file,
        message: `[reduced-motion/js-motion] line ${lineNumberAt(text, trigger.index)}: ${trigger.label} runs motion without checking prefers-reduced-motion`,
        suggestion: SUGGESTION,
    };
}

function hasReducedMotionGate({ raw, masked }: Source): boolean {
    return [...masked.matchAll(MATCH_MEDIA_CALL)].some((match) => {
        const openParen = match.index + match[0].length - 1;
        const argumentsText = raw.slice(openParen, closingParenIndex(masked, openParen));
        return argumentsText.includes('prefers-reduced-motion');
    });
}

function firstTrigger(source: Source): { index: number; label: string } | undefined {
    const smooth = [...source.masked.matchAll(SMOOTH_BEHAVIOR)]
        .filter((match) => isBehaviorKey(source, match))
        .filter((match) => quotedValueAt(source, match.index + match[0].length - 1) === 'smooth')
        .map((match) => ({ index: match.index, label: "behavior: 'smooth'" }));
    const animate = [...source.masked.matchAll(ANIMATE_CALL)].map((match) => ({
        index: match.index,
        label: '.animate(',
    }));
    return [...smooth, ...animate].sort((a, b) => a.index - b.index)[0];
}

/** The key is the bare word `behavior`, or a quoted key whose raw text is `behavior`. */
function isBehaviorKey({ raw }: Source, match: RegExpMatchArray): boolean {
    if (!match[1]) return true;
    return quotedValueAt({ raw, masked: match.input ?? '' }, match.index ?? 0) === 'behavior';
}

/** Raw text between the quote at `openQuote` and the next matching delimiter in the masked text. */
function quotedValueAt({ raw, masked }: Source, openQuote: number): string {
    const closeQuote = masked.indexOf(masked[openQuote], openQuote + 1);
    return closeQuote < 0 ? '' : raw.slice(openQuote + 1, closeQuote);
}

function closingParenIndex(masked: string, openParen: number): number {
    let depth = 0;
    for (let index = openParen; index < masked.length; index++) {
        if (masked[index] === '(') depth++;
        else if (masked[index] === ')' && --depth === 0) return index;
    }
    return masked.length;
}

function lineNumberAt(text: string, index: number): number {
    return text.slice(0, index).split('\n').length;
}
