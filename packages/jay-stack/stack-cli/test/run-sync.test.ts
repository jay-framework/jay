import { describe, it, expect } from 'vitest';
import path from 'path';
import { promises as fsp, readFileSync } from 'fs';
import { parse as parseHtml } from 'node-html-parser';
import {
    parseJayFile,
    JAY_IMPORT_RESOLVER,
    generateElementFile,
    generateServerElementFile,
} from '@jay-framework/compiler-jay-html';
import { RuntimeMode, GenerateTarget } from '@jay-framework/compiler-shared';
import { syncPageContent, resolveTargets, narrowScopeBlock, renderImport } from '../lib/run-sync';
import { extractScopeBlock } from '../lib/scope-css';

/** Read a file synchronously, returning undefined when it does not exist (test template loader). */
function readFileSyncSafe(filePath: string): string | undefined {
    try {
        return readFileSync(filePath, 'utf-8');
    } catch {
        return undefined;
    }
}

describe('syncPageContent (DL#196)', () => {
    const syncDir = path.resolve('./test/fixtures/validate/region-sync');

    async function parseSyncPage(fixturePath: string) {
        const jayFile = path.join(syncDir, fixturePath);
        const content = await fsp.readFile(jayFile, 'utf-8');
        const dirname = path.dirname(jayFile);
        const parsed = await parseJayFile(
            content,
            path.basename(jayFile.replace('.jay-html', '')),
            dirname,
            {},
            JAY_IMPORT_RESOLVER,
            syncDir,
        );
        expect(parsed.validations).toHaveLength(0);
        return { content, jayHtml: parsed.val!, dirname };
    }

    it('re-flattens unmarked drift, preserves override facets, and injects @scope CSS', async () => {
        const { content, jayHtml, dirname } = await parseSyncPage('page.jay-html');
        const result = syncPageContent(content, dirname, jayHtml, readFileSyncSafe);

        expect(result.errors).toEqual([]);
        expect(result.regions).toEqual(1);
        expect(result.changed).toBe(true);

        const out = parseHtml(result.content);
        const heading = out.querySelector('.card-heading')!;
        const body = out.querySelector('.card-body')!;

        // The `override="class"` heading keeps the page's class and marker.
        expect(heading.getAttribute('class')).toEqual('card-heading featured');
        expect(heading.getAttribute('override')).toEqual('class');
        // The unmarked <p> is re-flattened back to the source template text.
        expect(body.textContent).toEqual('Default body');

        // The region's @scope CSS block was injected (the page had none).
        const style = out.querySelector('style')!.textContent;
        expect(extractScopeBlock(style, '.promo')).not.toBeUndefined();
    });

    /**
     * Bug: sync corrupts a page `<style>` whose CSS contains `<…>` text, e.g. `syntax: '<angle>'`.
     * Found in: share-ds QA re-run — after the agent placed a design-system Button and ran
     * `jay-stack sync`, the starter home page gained a stray `</angle>` inside its `<style>`, so the
     * page CSS no longer parsed (design-system card previews dropped the site CSS).
     * Expected: the merged CSS is written back as raw text — `'<angle>'` kept, no `</angle>` added.
     * Actual: `set_content(string)` re-parses the CSS as HTML and serializes `<angle>…</angle>`.
     */
    it('should keep `<…>` text in the page <style> as raw CSS when merging @scope CSS', async () => {
        const { content, dirname } = await parseSyncPage('page.jay-html');
        const propertyRule = "@property --border-angle { syntax: '<angle>'; inherits: false; }";
        const withStyle = content.replace('</head>', `<style>${propertyRule}</style>\n</head>`);
        const parsed = await parseJayFile(
            withStyle,
            'page',
            dirname,
            {},
            JAY_IMPORT_RESOLVER,
            syncDir,
        );
        const result = syncPageContent(withStyle, dirname, parsed.val!, readFileSyncSafe);

        expect(result.content.includes('</angle>')).toBe(false);
        const styles = parseHtml(result.content).querySelectorAll('style');
        expect(styles).toHaveLength(1);
        const collapse = (css: string) => css.replace(/\s+/g, ' ').trim();
        const [handAuthored, ...regionBlocks] = styles[0].textContent.trim().split(/\n\s*\n/);
        expect(collapse(handAuthored)).toEqual(collapse(propertyRule.replace(/([{;])\s*/g, '$1 ')));
        expect(regionBlocks.length).toBeGreaterThan(0);
        expect(extractScopeBlock(styles[0].textContent, '.promo')).not.toBeUndefined();
    });

    /**
     * Guard for the create path of the `<angle>` fix above: when the page has no `<style>` yet, sync
     * inserts a whole `<style>…</style>` element, whose content the parser keeps as raw text.
     * Replacing that with `set_content(css)` would re-parse the CSS as HTML (`<angle></angle>`).
     */
    it('should keep `<…>` text as raw CSS when sync creates the page <style>', async () => {
        const { content, jayHtml, dirname } = await parseSyncPage('page.jay-html');
        const propertyRule = "@property --border-angle { syntax: '<angle>'; inherits: false; }";
        const readTemplateWithAngle = (filePath: string) =>
            readFileSyncSafe(filePath)?.replace('<style>', `<style>\n    ${propertyRule}`);
        const result = syncPageContent(content, dirname, jayHtml, readTemplateWithAngle);

        expect(result.content.includes('</angle>')).toBe(false);
        const styles = parseHtml(result.content).querySelectorAll('style');
        expect(styles).toHaveLength(1);
        expect(styles[0].textContent.includes(`syntax: '<angle>'`)).toBe(true);
        expect(extractScopeBlock(styles[0].textContent, '.promo')).not.toBeUndefined();
    });

    it('coalesces same-template instances into one selector-list @scope block', async () => {
        const { content, jayHtml, dirname } = await parseSyncPage('two-cards.jay-html');
        const result = syncPageContent(content, dirname, jayHtml, readFileSyncSafe);

        expect(result.errors).toEqual([]);
        expect(result.regions).toEqual(2);

        const style = parseHtml(result.content).querySelector('style')!.textContent;
        // One coalesced block scopes both refs; extraction answers per-member from that block.
        const blocks = style.match(/@scope/g) ?? [];
        expect(blocks).toHaveLength(1);
        expect(extractScopeBlock(style, '.cardStarter')).toEqual(
            extractScopeBlock(style, '.cardPro'),
        );
        // DL#206 — the component CSS is emitted verbatim inside `@scope (.<ref>) { … }`; the region's real
        // roots are descendants of the `display:contents` scope-anchor wrapper, so a root rule (`.card`)
        // matches as an ordinary descendant. No `:scope` rewrite (the old root-matching fix is removed).
        const starter = extractScopeBlock(style, '.cardStarter')!;
        expect(starter.includes(':scope')).toBe(false);
        expect(/(^|[\s{,])\.card\s*\{/.test(starter)).toBe(true);
    });

    it('is idempotent after coalescing — a re-synced coalesced page reports no change', async () => {
        const { content, jayHtml, dirname } = await parseSyncPage('two-cards.jay-html');
        const first = syncPageContent(content, dirname, jayHtml, readFileSyncSafe);
        expect(first.changed).toBe(true); // separate/absent blocks → coalesced

        const reparsed = await parseJayFile(
            first.content,
            'two-cards',
            dirname,
            {},
            JAY_IMPORT_RESOLVER,
            syncDir,
        );
        expect(reparsed.validations).toHaveLength(0);
        const second = syncPageContent(first.content, dirname, reparsed.val!, readFileSyncSafe);
        expect(second.changed).toBe(false);
    });

    it('appends only the missing member when the page already scopes one ref', async () => {
        const { content, jayHtml, dirname } = await parseSyncPage('two-cards-one-scoped.jay-html');
        const result = syncPageContent(content, dirname, jayHtml, readFileSyncSafe);

        const style = parseHtml(result.content).querySelector('style')!.textContent;
        // The hand-scoped .cardStarter (with its override) is untouched; only .cardPro is appended,
        // re-narrowed to just that member — never re-duplicating .cardStarter.
        const starter = extractScopeBlock(style, '.cardStarter')!;
        expect(starter.includes('rebeccapurple')).toBe(true);
        expect(starter.includes('cardPro')).toBe(false);
        const pro = extractScopeBlock(style, '.cardPro')!;
        expect(pro.includes('rebeccapurple')).toBe(false);
        expect(pro.includes('cardStarter')).toBe(false);
    });

    it('overwrites an unmarked stale CSS block, coalescing both refs into one canonical block', async () => {
        const { content, jayHtml, dirname } = await parseSyncPage('two-cards-stale-css.jay-html');
        const result = syncPageContent(content, dirname, jayHtml, readFileSyncSafe);

        const style = parseHtml(result.content).querySelector('style')!.textContent;
        // The stale, unmarked `.cardStarter` block is unmarked drift: sync overwrites it, coalescing both
        // refs into one canonical block. DL#206 — the canonical form emits the component CSS verbatim
        // (root rule `.card` kept), not the old root→`:scope` rewrite.
        const blocks = style.match(/@scope/g) ?? [];
        expect(blocks).toHaveLength(1);
        const starter = extractScopeBlock(style, '.cardStarter')!;
        expect(starter).toEqual(extractScopeBlock(style, '.cardPro'));
        expect(starter.includes(':scope')).toBe(false);
        expect(/(^|[\s{,])\.card\s*\{/.test(starter)).toBe(true);
    });

    it('is idempotent — a synced page reports no further change', async () => {
        const { content, jayHtml, dirname } = await parseSyncPage('page.jay-html');
        const first = syncPageContent(content, dirname, jayHtml, readFileSyncSafe);

        // Re-parse the synced output and sync again — nothing should change the second time.
        const reparsed = await parseJayFile(
            first.content,
            'page',
            dirname,
            {},
            JAY_IMPORT_RESOLVER,
            syncDir,
        );
        expect(reparsed.validations).toHaveLength(0);
        const second = syncPageContent(first.content, dirname, reparsed.val!, readFileSyncSafe);
        expect(second.changed).toBe(false);
    });
});

describe('narrowScopeBlock — DL#203 preserves the `to (…)` donut on re-narrowing', () => {
    it('re-narrows the selector list while keeping the `to (…)` boundary intact', () => {
        const block = `@scope (.cardStarter, .cardPro) to (.cta) {\n  .card-heading { color: black; }\n}`;
        const narrowed = narrowScopeBlock(block, ['.cardPro']);
        expect(narrowed).toEqual(
            `@scope (.cardPro) to (.cta) {\n  .card-heading { color: black; }\n}`,
        );
    });

    it('leaves a plain block (no `to`) correctly narrowed', () => {
        const block = `@scope (.a, .b) {\n  .x { color: red; }\n}`;
        expect(narrowScopeBlock(block, ['.a'])).toEqual(`@scope (.a) {\n  .x { color: red; }\n}`);
    });
});

describe('resolveTargets — discovery scoping (DL#196)', () => {
    const root = path.resolve('./test/fixtures/validate/region-sync-scope');
    const pagesDir = path.join(root, 'src', 'pages');
    const componentsDir = path.join(root, 'src', 'components');
    const rel = (files: string[]) => files.map((f) => path.relative(root, f)).sort();

    it('scans only pagesBase + componentsBase, never the build/ output tree', async () => {
        const files = await resolveTargets(root, [pagesDir, componentsDir], undefined, false);

        // The flattened page copy under build/ must never be swept in — that was the sync bug.
        expect(rel(files)).toEqual([
            path.join('src', 'components', 'card.jay-html'),
            path.join('src', 'pages', 'nested', 'page.jay-html'),
            path.join('src', 'pages', 'page.jay-html'),
        ]);
    });

    it('an explicit target resolves to that single page, ignoring scan dirs', async () => {
        const files = await resolveTargets(root, [pagesDir], 'src/pages/page.jay-html', false);
        expect(files).toEqual([path.resolve(root, 'src/pages/page.jay-html')]);
    });
});

/**
 * Bug: sync flattens a design-system element's template body into the page but drops the template's own
 * head imports, so a nested headless component used inside the template body has no import on the page.
 * Found in: an editor generated a page embedding a header component that nests a cart indicator.
 * Expected: after sync the page head also carries the template's headless imports needed by the flattened
 * body — plugin imports verbatim (YAML props body kept), relative contract/template paths re-based from the
 * template's folder to the page's folder, no duplicates of imports the page already has — nested
 * design-system regions resolve without the page pre-declaring them, and the synced page compiles cleanly.
 * Actual: the page head is unchanged; compiling the synced page fails with
 * "<jay:cart-indicator> does not match any imported headless contract or headful component".
 */
describe('syncPageContent — nested headless imports of flattened templates', () => {
    const syncDir = path.resolve('./test/fixtures/validate/region-sync');

    async function parsePage(content: string, fileName: string) {
        return parseJayFile(content, fileName, syncDir, {}, JAY_IMPORT_RESOLVER, syncDir);
    }

    async function syncFixture(fileName: string) {
        const content = await fsp.readFile(path.join(syncDir, `${fileName}.jay-html`), 'utf-8');
        const parsed = await parsePage(content, fileName);
        expect(parsed.validations).toEqual([]);
        return syncPageContent(content, syncDir, parsed.val!, readFileSyncSafe);
    }

    function headlessImports(html: string) {
        return parseHtml(html).querySelectorAll('head script[type="application/jay-headless"]');
    }

    function importsForContract(html: string, contract: string) {
        return headlessImports(html).filter((s) => s.getAttribute('contract') === contract);
    }

    it('should add the template plugin import to the page head verbatim, keeping its YAML body', async () => {
        const result = await syncFixture('header-cart-page');

        expect(result.errors).toEqual([]);
        const cart = importsForContract(result.content, 'cart-indicator');
        expect(cart).toHaveLength(1);
        expect(cart[0].getAttribute('plugin')).toEqual('@acme/cart');
        expect(cart[0].textContent.trim()).toEqual('size: small');
    });

    it('should re-base relative contract/template paths from the template folder to the page folder', async () => {
        const result = await syncFixture('header-page');

        expect(result.errors).toEqual([]);
        expect(importsForContract(result.content, '../badge/badge.jay-contract')).toHaveLength(0);
        expect(
            importsForContract(result.content, './components/badge/badge.jay-contract'),
        ).toHaveLength(1);
        const logo = importsForContract(result.content, './components/logo/logo.jay-contract');
        expect(logo).toHaveLength(1);
        expect(logo[0].getAttribute('template')).toEqual('./components/logo/logo.jay-html');
    });

    it('should not duplicate a nested import the page already declares', async () => {
        const result = await syncFixture('header-page-declares-badge');

        expect(result.errors).toEqual([]);
        expect(
            importsForContract(result.content, './components/badge/badge.jay-contract'),
        ).toHaveLength(1);
    });

    it('should flatten a nested design-system region the page did not pre-declare', async () => {
        const result = await syncFixture('header-page');

        expect(result.errors).toEqual([]);
        const logo = parseHtml(result.content).querySelector('a.logo');
        // Re-flattened from the logo template, not left as the header template's stale authored copy.
        expect(logo?.getAttribute('class')).toEqual('logo');
        expect(logo?.textContent).toEqual('{brand}');
    });

    it('should produce a page that compiles with no "does not match any imported" error', async () => {
        const result = await syncFixture('header-page');
        const reparsed = await parsePage(result.content, 'header-page');
        expect(reparsed.validations).toEqual([]);

        const client = generateElementFile(
            reparsed.val!,
            RuntimeMode.MainTrusted,
            GenerateTarget.jay,
        );
        const server = generateServerElementFile(reparsed.val!);
        expect([...client.validations, ...server.validations]).toEqual([]);
    });
    async function compileValidations(content: string, fileName: string) {
        const reparsed = await parsePage(content, fileName);
        if (reparsed.validations.length > 0) return reparsed.validations;
        const client = generateElementFile(
            reparsed.val!,
            RuntimeMode.MainTrusted,
            GenerateTarget.jay,
        );
        const server = generateServerElementFile(reparsed.val!);
        return [...client.validations, ...server.validations];
    }

    it('should leave an already synced page unchanged on a second sync (idempotent)', async () => {
        const first = await syncFixture('header-page');
        const reparsed = await parsePage(first.content, 'header-page');
        const second = syncPageContent(first.content, syncDir, reparsed.val!, readFileSyncSafe);

        expect(second.errors).toEqual([]);
        expect(second.changed).toBe(false);
        expect(second.content).toEqual(first.content);
    });

    it('should carry an as= aliased import and flatten the aliased region', async () => {
        const result = await syncFixture('aliased-header-page');

        expect(result.errors).toEqual([]);
        const logo = importsForContract(result.content, './components/logo/logo.jay-contract');
        expect(logo).toHaveLength(1);
        expect(logo[0].getAttribute('as')).toEqual('brand-logo');
        expect(logo[0].getAttribute('template')).toEqual('./components/logo/logo.jay-html');
        expect(parseHtml(result.content).querySelector('a.logo')?.textContent).toEqual('{brand}');
        expect(await compileValidations(result.content, 'aliased-header-page')).toEqual([]);
    });

    /**
     * The page imports `badge` from components/badge without template=; the header template imports a
     * different `badge` contract with template=. The conflict check runs before the template map grows,
     * so the template's template= must not fill the map for the page's tag.
     */
    it('should report a tag conflict and not flatten through the conflicting template import', async () => {
        const result = await syncFixture('conflict-header-page');

        expect(result.errors).toEqual([
            '<jay:badge> is imported by ./components/conflict-header/conflict-header.jay-html from ./components/other-badge/badge.jay-contract but the page already imports it from ./components/badge/badge.jay-contract — use as= to rename one',
        ]);
        expect(parseHtml(result.content).querySelector('.other-badge')).toBeNull();
        expect(
            importsForContract(result.content, './components/other-badge/badge.jay-contract'),
        ).toHaveLength(0);
    });

    it('should warn about and skip a keyed import in a template', async () => {
        const result = await syncFixture('keyed-header-page');

        expect(result.errors).toEqual([]);
        expect(result.warnings).toEqual([
            'template ./components/keyed-header/keyed-header.jay-html declares keyed import key="badgeData"; keyed imports are not carried into pages',
        ]);
        expect(
            importsForContract(result.content, './components/badge/badge.jay-contract'),
        ).toHaveLength(0);
    });

    it('should carry imports three levels deep and produce a compiling page', async () => {
        const result = await syncFixture('section-page');

        expect(result.errors).toEqual([]);
        const card = importsForContract(
            result.content,
            './components/deep-card/deep-card.jay-contract',
        );
        const button = importsForContract(
            result.content,
            './components/button/button.jay-contract',
        );
        expect(card.map((s) => s.getAttribute('template'))).toEqual([
            './components/deep-card/deep-card.jay-html',
        ]);
        expect(button.map((s) => s.getAttribute('template'))).toEqual([
            './components/button/button.jay-html',
        ]);
        expect(parseHtml(result.content).querySelector('button.button')?.textContent).toEqual(
            '{label}',
        );
        expect(await compileValidations(result.content, 'section-page')).toEqual([]);
    });

    it('should compile a page that keeps an unused keyless import', async () => {
        const content = await fsp.readFile(
            path.join(syncDir, 'unused-import-page.jay-html'),
            'utf-8',
        );
        expect(await compileValidations(content, 'unused-import-page')).toEqual([]);
    });

    it('should keep a multi-line YAML props body intact', async () => {
        const result = await syncFixture('props-header-page');

        expect(result.errors).toEqual([]);
        const cart = importsForContract(result.content, 'cart-indicator');
        expect(cart).toHaveLength(1);
        expect(
            cart[0].textContent
                .trim()
                .split('\n')
                .map((line) => line.trim()),
        ).toEqual(['size: small', 'color: gold']);
    });

    it('should flatten a nested region the page imports without template= when the template adds it', async () => {
        const result = await syncFixture('header-page-logo-no-template');

        expect(result.errors).toEqual([]);
        expect(parseHtml(result.content).querySelector('a.logo')?.textContent).toEqual('{brand}');
        expect(
            importsForContract(result.content, './components/logo/logo.jay-contract'),
        ).toHaveLength(1);
    });
});

describe('renderImport — attribute escaping (DL#289 review)', () => {
    it('should escape &, < and " so the parser reads back the original values', () => {
        const values = { plugin: '@acme/a&amp;b', contract: 'x<y', as: 'say "hi" &quot;' };
        const html = renderImport({
            tagName: 'x',
            identity: 'plugin:x',
            attributes: [['type', 'application/jay-headless'], ...Object.entries(values)],
            body: '',
            fromTemplate: '/t.jay-html',
        });

        const script = parseHtml(`<head>${html}</head>`).querySelector('script')!;
        for (const [name, value] of Object.entries(values)) {
            expect(script.getAttribute(name)).toEqual(value);
        }
    });
});
