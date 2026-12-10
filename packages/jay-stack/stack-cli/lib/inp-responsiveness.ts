/**
 * INP responsiveness checks on a page's interactive constructor (Design Log #249).
 *
 * No TypeScript AST: `maskSource` blanks comments and string / template / regex text
 * (offsets and newlines kept), then balanced-bracket matching finds the constructor body
 * and call arguments.
 */

import { maskSource } from '@jay-framework/compiler-shared';

export { maskSource };

const INP_SUPPRESS_COMMENT = 'jay-inp: allow';
const GUIDE_POINTER = 'See agent-kit/developer/responsiveness-guide.md';
const SUPPRESS_HINT = `Suppress with // ${INP_SUPPRESS_COMMENT} on the same line.`;

interface Span {
    start: number;
    end: number;
}

interface Finding {
    index: number;
    message: string;
}

/** INP warnings for a component source; only the `.withInteractive(...)` constructor is scanned. */
export function findInpWarnings(source: string, componentFileName: string): string[] {
    const masked = maskSource(source);
    const rawLines = source.split('\n');
    const findings = findInteractiveSpans(masked).flatMap((span) => [
        ...findBlockingDialogs(masked, span),
        ...findZeroTimeouts(masked, span),
    ]);
    return uniqueByIndex(findings)
        .sort((a, b) => a.index - b.index)
        .map((finding) => ({ ...finding, line: lineNumberAt(masked, finding.index) }))
        .filter((finding) => !rawLines[finding.line - 1].includes(INP_SUPPRESS_COMMENT))
        .map((finding) => `${componentFileName}:${finding.line} — ${finding.message}`);
}

// --- Rules ---

const DIALOG_CALL = /(?<![\w.$])(?:window\.)?(?:alert|confirm|prompt)\s*\(/g;
/** `) {` or `): ReturnType {` on the same statement — a method declaration, not a call. */
const DECLARATION_AFTER_PARAMS = /^\s*(?::[^{;\n]*)?\{/;
/** After one of these, a name can only start an expression (`ok ? confirm(…)`, `= confirm(…)`). */
const EXPRESSION_OPERATORS = new Set([...'?:=(&|!+-*/%<>[']);

function findBlockingDialogs(masked: string, span: Span): Finding[] {
    return matchesInSpan(masked, span, DIALOG_CALL)
        .filter((match) => !isMethodDeclaration(masked, match))
        .map((match) => {
            const callee = match[0].replace(/\s*\($/, '');
            return {
                index: match.index,
                message:
                    `inp/blocking-dialog: "${callee}(" blocks the main thread and hurts INP; ` +
                    `use an in-app dialog driven by ViewState. ${SUPPRESS_HINT} ${GUIDE_POINTER}`,
            };
        });
}

function isMethodDeclaration(masked: string, match: RegExpExecArray): boolean {
    if (EXPRESSION_OPERATORS.has(previousCodeChar(masked, match.index))) return false;
    const openParen = match.index + match[0].length - 1;
    const closeParen = findClosingBracket(masked, openParen);
    return DECLARATION_AFTER_PARAMS.test(masked.slice(closeParen + 1));
}

function previousCodeChar(text: string, index: number): string {
    return text[previousCodeIndex(text, index)] ?? '';
}

function previousCodeIndex(text: string, index: number): number {
    let i = index - 1;
    while (i >= 0 && /\s/.test(text[i])) i--;
    return i;
}

const SET_TIMEOUT_CALL = /(?<![\w$])setTimeout\s*\(/g;

function findZeroTimeouts(masked: string, span: Span): Finding[] {
    return matchesInSpan(masked, span, SET_TIMEOUT_CALL)
        .filter((match) => {
            const openParen = match.index + match[0].length - 1;
            const closeParen = findClosingBracket(masked, openParen);
            const args = splitTopLevelArguments(masked.slice(openParen + 1, closeParen));
            return args.length >= 2 && args[1].trim() === '0';
        })
        .map((match) => ({
            index: match.index,
            message:
                'inp/settimeout-zero-yield: setTimeout(…, 0) queues behind all other tasks; ' +
                `yield with scheduler.yield() (with fallback). ${SUPPRESS_HINT} ${GUIDE_POINTER}`,
        }));
}

function uniqueByIndex(findings: Finding[]): Finding[] {
    const seen = new Set<number>();
    return findings.filter((f) => !seen.has(f.index) && seen.add(f.index));
}

function matchesInSpan(masked: string, span: Span, pattern: RegExp): RegExpExecArray[] {
    const text = masked.slice(0, span.end);
    const matches: RegExpExecArray[] = [];
    pattern.lastIndex = span.start;
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
        matches.push(match);
    }
    return matches;
}

// --- Interactive constructor resolution ---

const WITH_INTERACTIVE = /\.withInteractive\s*\(/g;
const IDENTIFIER_ONLY = /^\s*([A-Za-z_$][\w$]*)\s*$/;

/**
 * The source spans of the constructors passed to every `.withInteractive(...)` call.
 * An inline argument is its own span; a bare name is resolved to a function or const in the file.
 * Unresolvable arguments are skipped.
 */
export function findInteractiveSpans(masked: string): Span[] {
    const spans: Span[] = [];
    for (const call of masked.matchAll(WITH_INTERACTIVE)) {
        const openParen = call.index! + call[0].length - 1;
        const closeParen = findClosingBracket(masked, openParen);
        const name = IDENTIFIER_ONLY.exec(masked.slice(openParen + 1, closeParen))?.[1];
        const span = name
            ? findNamedFunctionSpan(masked, name)
            : { start: openParen + 1, end: closeParen };
        if (span) spans.push(span);
    }
    return spans;
}

function findNamedFunctionSpan(masked: string, name: string): Span | undefined {
    const escapedName = name.replace(/\$/g, '\\$');
    const declaration = new RegExp(`(?:async\\s+)?function\\s+${escapedName}\\s*[<(]`).exec(masked);
    if (declaration) {
        const body = findFunctionBody(masked, declaration.index + declaration[0].length - 1);
        return body && { start: declaration.index, end: body.end };
    }
    const variable = new RegExp(`\\b(?:const|let|var)\\s+${escapedName}(?![\\w$])`).exec(masked);
    if (!variable) return undefined;
    const valueStart = findInitializerStart(masked, variable.index + variable[0].length);
    if (valueStart === undefined) return undefined;
    const body = findFunctionValueBody(masked, valueStart);
    return body && { start: variable.index, end: body.end };
}

/** Index just after the `=` that starts a declaration's value, skipping a type annotation. */
function findInitializerStart(masked: string, from: number): number | undefined {
    let depth = 0;
    for (let i = from; i < masked.length; i++) {
        const char = masked[i];
        if ('([{<'.includes(char)) depth++;
        else if (')]}'.includes(char) || (char === '>' && masked[i - 1] !== '=')) depth--;
        else if (char === ';') return undefined;
        else if (char === '=' && depth === 0 && masked[i + 1] !== '>' && masked[i + 1] !== '=')
            return i + 1;
    }
    return undefined;
}

/** Body of `function (...) {...}` or an arrow, starting at a declaration's value. */
function findFunctionValueBody(masked: string, valueStart: number): Span | undefined {
    const value = /^\s*(?:async\s+)?/.exec(masked.slice(valueStart))!;
    const start = valueStart + value[0].length;
    if (masked.startsWith('function', start)) return findFunctionBody(masked, start);
    return findArrowBody(masked, start);
}

/** From a point before the parameter list: the `{...}` body after the parameters. */
function findFunctionBody(masked: string, from: number): Span | undefined {
    const paramsOpen = masked.indexOf('(', from);
    if (paramsOpen < 0) return undefined;
    const bodyOpen = findBodyOpenAfterReturnType(
        masked,
        findClosingBracket(masked, paramsOpen) + 1,
    );
    if (bodyOpen === undefined) return undefined;
    return { start: bodyOpen, end: findClosingBracket(masked, bodyOpen) };
}

/**
 * The body's `{` after a parameter list, skipping a return-type annotation such as
 * `: { render: () => {} }` or `: Ret<{ a: number }>`. A `{` right after `:`, `|`, `&`, `,` or `=>`
 * starts an object type, not the body.
 */
function findBodyOpenAfterReturnType(masked: string, from: number): number | undefined {
    let depth = 0;
    for (let i = from; i < masked.length; i++) {
        const char = masked[i];
        if (char === '{' && depth === 0 && !startsObjectType(masked, i)) return i;
        if ('([{<'.includes(char)) depth++;
        else if (')]}'.includes(char) || (char === '>' && masked[i - 1] !== '=')) depth--;
        else if (char === ';') return undefined;
    }
    return undefined;
}

function startsObjectType(masked: string, braceIndex: number): boolean {
    const previousIndex = previousCodeIndex(masked, braceIndex);
    const previous = masked[previousIndex] ?? '';
    if (':|&,'.includes(previous)) return true;
    return previous === '>' && masked[previousIndex - 1] === '=';
}

const ARROW_PARAMS = /^(?:\([^]*?\)|[A-Za-z_$][\w$]*)/;

/**
 * An arrow's body: a `{...}` block, or an expression that ends at the first `;` or line break
 * outside brackets (or the end of the file).
 */
function findArrowBody(masked: string, start: number): Span | undefined {
    if (!ARROW_PARAMS.test(masked.slice(start))) return undefined;
    const paramsEnd = masked[start] === '(' ? findClosingBracket(masked, start) + 1 : start;
    const arrow = findArrowAfterReturnType(masked, paramsEnd);
    if (arrow === undefined) return undefined;
    const bodyStart = arrow + 2 + /^\s*/.exec(masked.slice(arrow + 2))![0].length;
    if (masked[bodyStart] === '{')
        return { start: bodyStart, end: findClosingBracket(masked, bodyStart) };
    return { start: bodyStart, end: findExpressionEnd(masked, bodyStart) };
}

/** The constructor's `=>`, skipping any `=>` inside a return type such as `: { render: () => {} }`. */
function findArrowAfterReturnType(masked: string, from: number): number | undefined {
    let depth = 0;
    for (let i = from; i < masked.length; i++) {
        const char = masked[i];
        if (depth === 0 && masked.startsWith('=>', i)) return i;
        if ('([{<'.includes(char)) depth++;
        else if (')]}'.includes(char) || (char === '>' && masked[i - 1] !== '=')) depth--;
        else if (char === ';') return undefined;
    }
    return undefined;
}

function findExpressionEnd(masked: string, start: number): number {
    let depth = 0;
    for (let i = start; i < masked.length; i++) {
        const char = masked[i];
        if ('([{'.includes(char)) depth++;
        else if (')]}'.includes(char)) {
            if (depth === 0) return i;
            depth--;
        } else if (depth === 0 && (char === ';' || char === '\n')) return i;
    }
    return masked.length;
}

// --- Bracket helpers ---

const CLOSING: Record<string, string> = { '(': ')', '{': '}', '[': ']' };

function findClosingBracket(text: string, openIndex: number): number {
    const open = text[openIndex];
    const close = CLOSING[open];
    let depth = 0;
    for (let i = openIndex; i < text.length; i++) {
        if (text[i] === open) depth++;
        else if (text[i] === close && --depth === 0) return i;
    }
    return text.length;
}

function splitTopLevelArguments(argumentText: string): string[] {
    const args: string[] = [];
    let depth = 0;
    let current = '';
    for (const char of argumentText) {
        if ('([{'.includes(char)) depth++;
        else if (')]}'.includes(char)) depth--;
        if (char === ',' && depth === 0) {
            args.push(current);
            current = '';
        } else current += char;
    }
    if (current.trim() || args.length) args.push(current);
    return args;
}

function lineNumberAt(text: string, index: number): number {
    let line = 1;
    for (let i = 0; i < index; i++) if (text[i] === '\n') line++;
    return line;
}
