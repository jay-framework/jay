/**
 * Source masking for regex-based checks over JS/TS text (no AST).
 * Lives here so jay-stack-cli and validator plugins (which must not depend on jay-stack-cli)
 * share one masker.
 */

/** Chars after which a `/` starts a regex literal rather than a division. */
const REGEX_PRECEDERS = new Set([...'(,=:[!&|?{};+-*%<>~^']);

/** Keywords after which a `/` starts a regex literal (`return /re/`). */
const KEYWORDS_BEFORE_EXPRESSION = new Set([
    'return',
    'typeof',
    'instanceof',
    'in',
    'of',
    'new',
    'delete',
    'void',
    'throw',
    'case',
    'do',
    'else',
    'yield',
    'await',
]);

/**
 * Blanks comment, string, template-text and regex-body characters with spaces.
 * Delimiters, template `${...}` code and newlines are kept, so offsets and line numbers match.
 */
export function maskSource(source: string): string {
    return new SourceMasker(source).mask();
}

class SourceMasker {
    private readonly out: string[];
    private i = 0;
    private inTemplateText = false;
    /** Brace depth inside each open template `${`, innermost last. */
    private readonly templateBraceDepths: number[] = [];
    private lastCodeChar = '';

    constructor(private readonly source: string) {
        // One slot per UTF-16 unit, matching `source[i]`; spreading would merge surrogate pairs.
        this.out = source.split('');
    }

    mask(): string {
        while (this.i < this.source.length) {
            if (this.inTemplateText) this.stepTemplateText();
            else this.stepCode();
        }
        return this.out.join('');
    }

    private stepCode(): void {
        const char = this.source[this.i];
        const next = this.source[this.i + 1];
        if (char === '/' && next === '/') return this.blankUntil('\n');
        if (char === '/' && next === '*') return this.blankBlockComment();
        if (char === '"' || char === "'") return this.blankQuoted(char);
        if (char === '/' && this.slashStartsRegex()) return this.blankRegex();
        if (char === '`') {
            this.inTemplateText = true;
        } else if (char === '{' && this.templateBraceDepths.length) {
            this.templateBraceDepths[this.templateBraceDepths.length - 1]++;
        } else if (char === '}' && this.templateBraceDepths.length) {
            const top = this.templateBraceDepths.length - 1;
            if (this.templateBraceDepths[top] === 0) {
                this.templateBraceDepths.pop();
                this.inTemplateText = true;
            } else this.templateBraceDepths[top]--;
        }
        if (!/\s/.test(char)) this.lastCodeChar = char;
        this.i++;
    }

    private slashStartsRegex(): boolean {
        if (this.followsPostfixIncrement()) return false;
        if (this.lastCodeChar === '' || REGEX_PRECEDERS.has(this.lastCodeChar)) return true;
        const before = this.source.slice(Math.max(0, this.i - 12), this.i);
        const word = /([A-Za-z_$][\w$]*)\s*$/.exec(before)?.[1];
        return word !== undefined && KEYWORDS_BEFORE_EXPRESSION.has(word);
    }

    /** `a++ / 2` and `a-- / 2` divide: a postfix `++`/`--` ends an operand. */
    private followsPostfixIncrement(): boolean {
        let end = this.i - 1;
        while (end >= 0 && /\s/.test(this.source[end])) end--;
        const operator = this.source.slice(end - 1, end + 1);
        return operator === '++' || operator === '--';
    }

    private stepTemplateText(): void {
        const char = this.source[this.i];
        if (char === '`') {
            this.inTemplateText = false;
            this.lastCodeChar = '`';
            this.i++;
        } else if (char === '$' && this.source[this.i + 1] === '{') {
            this.inTemplateText = false;
            this.templateBraceDepths.push(0);
            this.lastCodeChar = '{';
            this.i += 2;
        } else if (char === '\\') {
            this.blank(this.i);
            this.blank(this.i + 1);
            this.i += 2;
        } else {
            this.blank(this.i);
            this.i++;
        }
    }

    private blankUntil(terminator: string): void {
        while (this.i < this.source.length && this.source[this.i] !== terminator) {
            this.blank(this.i++);
        }
    }

    private blankBlockComment(): void {
        const end = this.source.indexOf('*/', this.i + 2);
        const stop = end < 0 ? this.source.length : end + 2;
        while (this.i < stop) this.blank(this.i++);
    }

    private blankQuoted(quote: string): void {
        this.i++;
        while (this.i < this.source.length && this.source[this.i] !== quote) {
            if (this.source[this.i] === '\n') break;
            if (this.source[this.i] === '\\') this.blank(this.i++);
            this.blank(this.i++);
        }
        this.i++;
        this.lastCodeChar = quote;
    }

    private blankRegex(): void {
        this.i++;
        let inClass = false;
        while (this.i < this.source.length && this.source[this.i] !== '\n') {
            const char = this.source[this.i];
            if (char === '/' && !inClass) break;
            if (char === '[') inClass = true;
            else if (char === ']') inClass = false;
            if (char === '\\') this.blank(this.i++);
            this.blank(this.i++);
        }
        this.i++;
        this.lastCodeChar = '/';
    }

    private blank(index: number): void {
        if (index < this.out.length && this.out[index] !== '\n') this.out[index] = ' ';
    }
}
