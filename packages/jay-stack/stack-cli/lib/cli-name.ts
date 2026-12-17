// Side-effect free on purpose: importing cli.ts or index.ts parses argv (DL#275).
export const CLI_NAME = 'jay-stack';

export const KNOWN_SUBCOMMANDS = [
    'dev',
    'build',
    'serve',
    'rebuild',
    'cleanup',
    'validate',
    'sync',
    'validate-plugin',
    'setup',
    'agent-kit',
    'action',
    'run',
    'params',
];
