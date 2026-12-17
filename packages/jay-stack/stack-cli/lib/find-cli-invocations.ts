import { KNOWN_SUBCOMMANDS } from './cli-name';

// Longest first so `validate-plugin` is preferred over its prefix `validate` (DL#275).
const subcommandAlternation = [...KNOWN_SUBCOMMANDS].sort((a, b) => b.length - a.length).join('|');

// The lookbehind skips package names (`@jay-framework/jay-stack-cli`), paths and compound words
// (`compiler-jay-stack`); requiring a subcommand skips prose ("the jay-stack framework").
const invocationPattern = new RegExp(
    `(?<![\\w/@-])(jay-stack[\\w-]*)\\s+(${subcommandAlternation})\\b`,
    'g',
);

export function findCliInvocations(text: string): string[] {
    return [...text.matchAll(invocationPattern)].map((match) => match[1]);
}
