import { createRoute, type JayRoute } from '@jay-framework/stack-route-scanner';
import { describe, expect, it } from 'vitest';
import { RouteTable, type RouteScan } from '../lib/route-table';

const page = (route: string, compPath = ''): JayRoute =>
    createRoute(route, `/pages${route}/page.jay-html`, compPath);
const pluginPage = (route: string): JayRoute =>
    createRoute(route, `/plugins/ed${route}/page.jay-html`, '');
const scanOf = (...routes: JayRoute[]): RouteScan => ({ routes, errorRoutes: new Map() });

/** A table whose scans finish when the test says so. */
function mkTable(...initial: JayRoute[]) {
    const scans: { finish: (scan: RouteScan) => void; fail: (error: Error) => void }[] = [];
    const reloaded: string[][] = [];
    const changes: string[][] = [];
    const table = new RouteTable(scanOf(...initial), {
        pagesRootFolder: '/pages',
        scan: () => new Promise((finish, fail) => scans.push({ finish, fail })),
        toDevServerRoute: (fsRoute) => ({ path: fsRoute.rawRoute, handler: () => {}, fsRoute }),
        reloadPages: (patterns) => reloaded.push(patterns),
    });
    const paths = () => table.routes.map((route) => route.path);
    table.onChanged(() => changes.push(paths()));
    return { table, scans, reloaded, changes, paths };
}

const nextTick = () => new Promise((resolve) => setImmediate(resolve));

describe('RouteTable', () => {
    it('should keep unchanged entries, replace changed ones, and reload old and new project pages', async () => {
        const { table, scans, reloaded, changes } = mkTable(
            page('/a'),
            page('/b'),
            pluginPage('/p'),
        );
        const { routes } = table;
        const [a, b] = routes;

        const rescan = table.rescan();
        scans[0].finish(scanOf(page('/a'), page('/c'), pluginPage('/p')));
        await rescan;

        expect(table.routes).toBe(routes);
        expect(routes[0]).toBe(a);
        expect(routes.includes(b)).toBe(false);
        expect(changes).toEqual([['/a', '/c', '/p']]);
        expect(reloaded).toEqual([['/a', '/b', '/c']]);
    });

    it('should replace an entry whose component appeared', async () => {
        const { table, scans } = mkTable(page('/a'));
        const rescan = table.rescan();
        scans[0].finish(scanOf(page('/a', '/pages/a/page.ts')));
        await rescan;
        expect(table.routes[0].fsRoute.compPath).toBe('/pages/a/page.ts');
    });

    it('should not notify or reload when nothing changed', async () => {
        const { table, scans, reloaded, changes } = mkTable(page('/a'));
        const rescan = table.rescan();
        scans[0].finish(scanOf(page('/a')));
        await rescan;
        expect([changes, reloaded]).toEqual([[], []]);
    });

    it('should run calls made during a rescan once more after it', async () => {
        const { table, scans, paths } = mkTable();
        const first = table.rescan();
        const second = table.rescan();
        const third = table.rescan();
        await nextTick();
        expect(scans.length).toBe(1);

        scans[0].finish(scanOf(page('/old')));
        await first;
        await nextTick();
        expect(scans.length).toBe(2);
        scans[1].finish(scanOf(page('/new')));
        await Promise.all([second, third]);

        expect(paths()).toEqual(['/new']);
        expect(scans.length).toBe(2);
    });

    it('should keep the table when a scan fails, and run the next one', async () => {
        const { table, scans, paths } = mkTable(page('/a'));
        const failing = table.rescan();
        const next = table.rescan();
        scans[0].fail(new Error('folder removed'));
        await expect(failing).rejects.toThrow('folder removed');
        expect(paths()).toEqual(['/a']);

        await nextTick();
        scans[1].finish(scanOf(page('/b')));
        await next;
        expect(paths()).toEqual(['/b']);
    });
});
