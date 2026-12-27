import { describe, it, expect } from 'vitest';
import path from 'path';
import * as fs from 'fs';

/**
 * Every page in the smoke-test example must be reachable from the index page and exercised by
 * smoke.test.ts. Runs without a dev server, so a forgotten registration fails in milliseconds.
 */
const PROJECT_ROOT = path.resolve(__dirname, '..');
const PAGES_DIR = path.join(PROJECT_ROOT, 'src/pages');
// Error pages are rendered for failing routes, not linked or visited directly
const ERROR_PAGES = new Set(['404', '504', '5xx']);

function pageRoutes(dir = PAGES_DIR): string[] {
    const routes: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const pageDir = path.join(dir, entry.name);
        const relative = path.relative(PAGES_DIR, pageDir).split(path.sep);
        if (ERROR_PAGES.has(relative[0])) continue;
        if (fs.existsSync(path.join(pageDir, 'page.jay-html'))) {
            // A dynamic route ([slug]) is matched by its static prefix
            const staticSegments = relative.filter((segment) => !segment.startsWith('['));
            routes.push(`/${staticSegments.join('/')}/`);
        }
        routes.push(...pageRoutes(pageDir));
    }
    return routes.sort();
}

describe('smoke-test pages registration', () => {
    const routes = pageRoutes();

    it('finds the pages', () => {
        expect(routes.length).toBeGreaterThan(0);
    });

    it('links every page from the index page', () => {
        const index = fs.readFileSync(path.join(PAGES_DIR, 'page.jay-html'), 'utf8');
        const unlinked = routes.filter((route) => !index.includes(`href="${route}`));
        expect(unlinked).toEqual([]);
    });

    it('visits every page in smoke.test.ts', () => {
        const smokeTest = fs.readFileSync(path.join(PROJECT_ROOT, 'test/smoke.test.ts'), 'utf8');
        const untested = routes.filter((route) => !smokeTest.includes(route));
        expect(untested).toEqual([]);
    });
});
