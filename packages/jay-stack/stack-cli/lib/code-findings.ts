/**
 * Findings in component code (DL#284): one shape, one suppression, one hint, for the built-in checks and
 * for plugin validators.
 */
import {
    parseAllowDirective,
    type ParsedSource,
    type SourceFileCache,
} from '@jay-framework/compiler-shared-typescript';
import type { CodeLocation, JayHtmlValidationFinding } from '@jay-framework/compiler-shared';

export interface CodeFinding extends JayHtmlValidationFinding {
    rule: string;
    location: CodeLocation;
}

/** `jay-allow` works for these only with a `-- reason` (DL#242). */
const REASON_REQUIRED = new Set(['html/raw-sink']);

/**
 * The finding as reported, or `undefined` when a `// jay-allow` comment covers it. Only warnings can be
 * suppressed; a warning that is not gets the hint that says how.
 */
export function reportedFinding<F extends JayHtmlValidationFinding>(
    finding: F,
    sources: SourceFileCache,
): F | undefined {
    const { rule, location, severity } = finding;
    if (!rule || !location || severity === 'error') return finding;
    const suppression = sources
        .get(location.file)
        ?.suppressions.get(location.line)
        ?.find((candidate) => candidate.rule === rule);
    if (suppression && (suppression.reason || !REASON_REQUIRED.has(rule))) return undefined;
    return { ...finding, message: `${finding.message} ${suppressionHint(rule)}` };
}

function suppressionHint(rule: string): string {
    return REASON_REQUIRED.has(rule)
        ? `Suppress with // jay-allow: ${rule} -- <reason> on the same line or the line above (the reason is required).`
        : `Suppress with // jay-allow: ${rule} on the same line or the line above.`;
}

/** Markers that `jay-allow` replaced. They no longer suppress anything, so a leftover one is reported. */
const REMOVED_MARKERS: Array<{ marker: string; replacement: string }> = [
    {
        marker: 'jay-dom: allow',
        replacement:
            '// jay-allow: dom/direct-access (or dom/body-style-overflow for a scroll lock)',
    },
    { marker: 'jay-gesture: allow', replacement: '// jay-allow: gesture/swipe-touch-listener' },
    {
        marker: 'jay-inp: allow',
        replacement: '// jay-allow: inp/blocking-dialog or // jay-allow: inp/settimeout-zero-yield',
    },
    {
        marker: 'jay-validations: RAW-HTML-SINK',
        replacement: '// jay-allow: html/raw-sink -- <reason>',
    },
];

/** Comments that look like a suppression but suppress nothing. */
export function checkSuppressionComments(source: ParsedSource): JayHtmlValidationFinding[] {
    return source.comments.flatMap(({ text, line }) => {
        const location = { file: source.relativePath, line };
        const removed = REMOVED_MARKERS.find(({ marker }) => text.includes(marker));
        if (removed)
            return [
                {
                    severity: 'warning' as const,
                    message: `"${removed.marker}" no longer suppresses anything. Use ${removed.replacement}.`,
                    location,
                },
            ];
        if (parseAllowDirective(text) !== 'malformed') return [];
        return [
            {
                severity: 'warning' as const,
                message:
                    'This jay-allow comment suppresses nothing: it must name each rule, as in ' +
                    '// jay-allow: <prefix>/<rule>[, <prefix>/<rule>] [-- reason].',
                location,
            },
        ];
    });
}
