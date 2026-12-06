import fs from 'node:fs';
import path from 'node:path';

const FIXTURES_DIR = path.resolve(__dirname, 'fixtures');
/** Gitignored (`tmp`): the dev server writes generated files into the project it serves. */
const TMP_DIR = path.join(FIXTURES_DIR, 'tmp');
const STACK_CLI_TSCONFIG = path.resolve(__dirname, '../tsconfig.json');

/**
 * Copies `fixtures/<name>` into a fresh folder under `fixtures/tmp/` (inside the repo so Vite
 * resolves `@jay-framework/*` from the workspace) and returns its absolute path.
 */
export function copyFixtureProject(name: string): string {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    const projectDir = fs.mkdtempSync(path.join(TMP_DIR, `${name}-`));
    fs.cpSync(path.join(FIXTURES_DIR, name), projectDir, { recursive: true });
    fs.writeFileSync(
        path.join(projectDir, 'tsconfig.json'),
        JSON.stringify({ extends: STACK_CLI_TSCONFIG }),
    );
    return projectDir;
}
