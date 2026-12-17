import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { CLI_NAME, KNOWN_SUBCOMMANDS } from '../lib/cli-name';
import { findCliInvocations } from '../lib/find-cli-invocations';

// DL#275 — the installed command is `jay-stack` (with `jay-stack-cli` as an alias); docs and
// library code must show `jay-stack`.

const packageRoot = path.resolve(__dirname, '..');

function listFiles(dir: string, extension: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) return listFiles(fullPath, extension);
        return entry.name.endsWith(extension) ? [fullPath] : [];
    });
}

function tokensByFile(files: string[]): Record<string, string[]> {
    const result: Record<string, string[]> = {};
    for (const file of files) {
        const tokens = findCliInvocations(fs.readFileSync(file, 'utf8'));
        if (tokens.length) result[path.relative(packageRoot, file)] = [...new Set(tokens)];
    }
    return result;
}

describe('findCliInvocations', () => {
    it('matches jay-stack* commands followed by a subcommand, and nothing else', () => {
        const text = fs.readFileSync(
            path.join(packageRoot, 'test/fixtures/cli-bin-name/negative.md'),
            'utf8',
        );
        expect(findCliInvocations(text)).toEqual([
            'jay-stack-tool',
            'jay-stackx',
            'jay-stack-cli',
            'jay-stack',
        ]);
    });
});

describe('CLI bin name', () => {
    it('installs both jay-stack and the jay-stack-cli alias', () => {
        const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
        expect(Object.keys(pkg.bin ?? {}).sort()).toEqual(['jay-stack', 'jay-stack-cli']);
        expect(CLI_NAME).toBe('jay-stack');
        expect(Object.keys(pkg.bin ?? {})).toEqual(expect.arrayContaining([CLI_NAME]));
    });

    it('KNOWN_SUBCOMMANDS matches the commands registered in cli.ts', () => {
        const cliSource = fs.readFileSync(path.join(packageRoot, 'lib/cli.ts'), 'utf8');
        const registered = [...cliSource.matchAll(/\.command\('([a-z-]+)/g)].map((m) => m[1]);
        expect(registered.sort()).toEqual([...KNOWN_SUBCOMMANDS].sort());
    });

    it('docs (README + agent-kit-template) invoke only jay-stack', () => {
        const files = [
            path.join(packageRoot, 'README.md'),
            ...listFiles(path.join(packageRoot, 'agent-kit-template'), '.md'),
        ];
        const byFile = tokensByFile(files);
        const tokens = [...new Set(Object.values(byFile).flat())].sort();
        const offenders = Object.fromEntries(
            Object.entries(byFile).filter(([, fileTokens]) =>
                fileTokens.some((token) => token !== CLI_NAME),
            ),
        );
        expect({ tokens, offenders }).toEqual({ tokens: ['jay-stack'], offenders: {} });
    });

    it('library code never prints a jay-stack-cli invocation', () => {
        const byFile = tokensByFile(listFiles(path.join(packageRoot, 'lib'), '.ts'));
        const offenders = Object.entries(byFile)
            .filter(([, tokens]) => tokens.includes('jay-stack-cli'))
            .map(([file]) => file);
        expect(offenders).toEqual([]);
    });
});
