import { DevServerOptions, mkDevServer } from '../lib';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import path from 'path';
import http from 'node:http';
import { Request, Response } from 'express';

// @vitest-environment node

/**
 * DL#218 — dev-server error pages. The reserved top-level `404/` and `5xx/` folders are not
 * navigable routes; `errorPageHandler(status)` compiles the resolved error page on the fly and
 * injects the `error` ViewState (exact → family → plain text).
 */
describe('dev server error pages (DL#218)', () => {
    function optionsForDir(directory: string, httpServer?: http.Server): DevServerOptions {
        return {
            serverBase: '/',
            pagesRootFolder: path.resolve(__dirname, directory),
            projectRootFolder: path.resolve(__dirname, directory),
            jayRollupConfig: {
                tsConfigFilePath: path.resolve(__dirname, '../../../tsconfig.json'),
            } as JayRollupConfig,
            httpServer,
        } as DevServerOptions;
    }

    it('does not register reserved status folders as navigable routes', async () => {
        const httpServer = http.createServer();
        const devServer = await mkDevServer(optionsForDir('./error-pages', httpServer));
        try {
            const paths = devServer.routes.map((r) => r.path);
            expect(paths).toContain('/');
            expect(paths).not.toContain('/404');
            expect(paths).not.toContain('/5xx');
        } finally {
            await devServer.viteServer.close();
        }
    });

    it('renders the branded 404 page with status 404 for an unmatched path', async () => {
        const httpServer = http.createServer();
        const devServer = await mkDevServer(optionsForDir('./error-pages', httpServer));
        try {
            const { status, body } = await invoke(
                devServer.errorPageHandler(404),
                '/this-page-does-not-exist',
            );
            expect(status).toBe(404);
            expect(body).toMatch(/404 — Page Not Found/);
            expect(body).toMatch(/could not be found/);
            expect(body).toMatch(/<title>Page Not Found<\/title>/);
        } finally {
            await devServer.viteServer.close();
        }
    });

    it('falls back from an exact status to the 5xx family page', async () => {
        const httpServer = http.createServer();
        const devServer = await mkDevServer(optionsForDir('./error-pages', httpServer));
        try {
            const { status, body } = await invoke(devServer.errorPageHandler(503), '/boom');
            expect(status).toBe(503);
            expect(body).toMatch(/503 — Service Unavailable/);
        } finally {
            await devServer.viteServer.close();
        }
    });

    // DL#265 — a JSON client gets a JSON body, never the designed page.
    it('answers Accept: application/json with a JSON error body', async () => {
        const httpServer = http.createServer();
        const devServer = await mkDevServer(optionsForDir('./error-pages', httpServer));
        try {
            const { status, body, headers } = await invoke(
                devServer.errorPageHandler(404),
                '/this-page-does-not-exist',
                'application/json',
            );
            expect(status).toBe(404);
            expect(headers).toEqual({
                'Content-Type': 'application/json; charset=utf-8',
                Vary: 'Accept',
            });
            expect(JSON.parse(body)).toEqual({
                error: {
                    status: 404,
                    code: '',
                    title: 'Page Not Found',
                    message: 'The page you are looking for could not be found.',
                    url: '/this-page-does-not-exist',
                    details: {},
                },
            });
        } finally {
            await devServer.viteServer.close();
        }
    });

    it('keeps the designed page for a browser Accept header', async () => {
        const httpServer = http.createServer();
        const devServer = await mkDevServer(optionsForDir('./error-pages', httpServer));
        try {
            const { status, body } = await invoke(
                devServer.errorPageHandler(404),
                '/this-page-does-not-exist',
                'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            );
            expect(status).toBe(404);
            expect(body).toMatch(/404 — Page Not Found/);
        } finally {
            await devServer.viteServer.close();
        }
    });
});

/** Drive an Express handler with a mock req/res, capturing the final status and body. */
function invoke(
    handler: (req: Request, res: Response, next: () => void) => unknown,
    urlPath: string,
    accept?: string,
): Promise<{ status: number; body: string; headers: Record<string, string> }> {
    return new Promise((resolve, reject) => {
        const req = {
            method: 'GET',
            originalUrl: urlPath,
            url: urlPath,
            path: urlPath,
            params: {},
            headers: { host: 'localhost', ...(accept && { accept }) },
        } as unknown as Request;

        let statusCode = 200;
        const headers: Record<string, string> = {};
        const finish = (body: string) => resolve({ status: statusCode, body, headers });
        const res = {
            req,
            statusCode,
            status: (code: number) => {
                statusCode = code;
                return res;
            },
            type: () => res,
            set: (fields: Record<string, string> | string, value?: string) => {
                if (typeof fields === 'string') headers[fields] = value!;
                else Object.assign(headers, fields);
                return res;
            },
            setHeader: () => res,
            getHeader: () => undefined,
            send: (data: string) => {
                finish(data ?? '');
                return res;
            },
            end: (data?: string) => {
                finish(data ?? '');
                return res;
            },
            get headersSent() {
                return false;
            },
        } as unknown as Response;

        try {
            void handler(req, res, () => reject(new Error('unexpected next()')));
        } catch (err) {
            reject(err);
        }
    });
}
