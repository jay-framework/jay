import type { SourceComment } from './comments';

/** One rule allowed by a `// jay-allow: <prefix>/<rule>[, …] [-- reason]` comment (DL#284). */
export interface Suppression {
    rule: string;
    reason?: string;
}

const STARTS_AS_DIRECTIVE = /^\s*jay-allow(?![\w-])/;
const DIRECTIVE =
    /^\s*jay-allow:\s*([\w-]+\/[\w-]+(?:\s*,\s*[\w-]+\/[\w-]+)*)\s*(?:--\s*(.*?)\s*)?$/;

/** Reads a comment's text. `undefined` when it is not a `jay-allow` comment at all. */
export function parseAllowDirective(commentText: string): Suppression[] | 'malformed' | undefined {
    if (!STARTS_AS_DIRECTIVE.test(commentText)) return undefined;
    const match = DIRECTIVE.exec(commentText);
    if (!match) return 'malformed';
    const reason = match[2] || undefined;
    return match[1].split(',').map((rule) => ({ rule: rule.trim(), ...(reason && { reason }) }));
}

/** Suppressions by the 1-based line they cover. */
export function suppressionsByLine(
    comments: readonly SourceComment[],
): ReadonlyMap<number, readonly Suppression[]> {
    const byLine = new Map<number, Suppression[]>();
    for (const { text, subjectLine } of comments) {
        const directive = parseAllowDirective(text);
        if (!directive || directive === 'malformed') continue;
        byLine.set(subjectLine, [...(byLine.get(subjectLine) ?? []), ...directive]);
    }
    return byLine;
}
