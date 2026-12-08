// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { createActionRouter, createActionResultRouter } from '../lib/action-router';
import {
    ActionRegistry,
    actionRegistry,
    issueSeed,
    __resetPolledStore,
} from '@jay-framework/stack-server-runtime';
import { mkDevServer } from '../lib';
import { JayRollupConfig } from '@jay-framework/vite-plugin';
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeJayAction, makeJayStream } from '@jay-framework/fullstack-component';

const BUDGET = 20;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function ticket(counter = 0): string {
    return `${issueSeed()}.${counter}`;
}

function req(overrides: Partial<any> = {}) {
    return { method: 'POST', path: '/t.slow', query: {}, body: {}, headers: {}, ...overrides };
}

/** Mock express response that captures json, status, headers, and NDJSON writes. */
function res() {
    const r: any = {
        statusCode: 200,
        headers: {} as Record<string, string>,
        body: null as any,
        written: [] as string[],
        ended: false,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(data: any) {
            this.body = data;
            return this;
        },
        set(h: string, v: string) {
            this.headers[h.toLowerCase()] = v;
            return this;
        },
        setHeader(h: string, v: string) {
            this.headers[h.toLowerCase()] = v;
            return this;
        },
        append(h: string, v: string) {
            this.headers[h.toLowerCase()] = v;
            return this;
        },
        write(s: string) {
            this.written.push(s);
            return true;
        },
        end() {
            this.ended = true;
            return this;
        },
    };
    return r;
}

function ndjsonLines(r: ReturnType<typeof res>): any[] {
    return r.written
        .join('')
        .split('\n')
        .filter((l: string) => l.trim())
        .map((l: string) => JSON.parse(l));
}

describe('dev action router — deferral (DL#239)', () => {
    let registry: ActionRegistry;
    let runs: number;

    beforeEach(() => {
        __resetPolledStore();
        runs = 0;
        registry = new ActionRegistry();
        registry.register(
            makeJayAction('t.slow').withHandler(async (input: { ms: number }) => {
                runs++;
                await sleep(input.ms);
                return 'late';
            }),
        );
        registry.registerStream(
            makeJayStream('t.ticker').withHandler(async function* (input: { n: number }) {
                for (let i = 0; i < input.n; i++) {
                    await sleep(10);
                    yield i;
                }
            }),
        );
    });

    async function pollUntilDone(t: string) {
        const resultRouter = createActionResultRouter({ registry, actionPollAfterMs: BUDGET });
        for (let i = 0; i < 100; i++) {
            const r = res();
            await resultRouter(
                req({ method: 'GET', path: `/${t}`, query: {} }) as any,
                r as any,
                () => {},
            );
            if (r.statusCode !== 202) return r;
            await sleep(5);
        }
        throw new Error('poll never completed');
    }

    it('returns 200 directly when the handler beats the budget', async () => {
        const router = createActionRouter({ registry, actionPollAfterMs: BUDGET });
        const r = res();
        await router(
            req({
                path: '/t.slow',
                body: { ms: 0 },
                headers: { 'jay-action-ticket': ticket() },
            }) as any,
            r as any,
            () => {},
        );
        expect(r.statusCode).toBe(200);
        expect(r.body).toEqual({ success: true, data: 'late' });
    });

    it('returns 202 past the budget, then delivers on poll', async () => {
        const t = ticket();
        const router = createActionRouter({ registry, actionPollAfterMs: BUDGET });
        const r = res();
        await router(
            req({ path: '/t.slow', body: { ms: 100 }, headers: { 'jay-action-ticket': t } }) as any,
            r as any,
            () => {},
        );
        expect(r.statusCode).toBe(202);
        expect(r.body).toEqual({ pending: { ticket: t } });
        expect(r.headers['cache-control']).toBe('private, no-store');

        const done = await pollUntilDone(t);
        expect(done.statusCode).toBe(200);
        expect(done.body).toEqual({ success: true, data: 'late' });
    });

    it('runs the handler once across a re-POST (attach)', async () => {
        const t = ticket();
        const router = createActionRouter({ registry, actionPollAfterMs: BUDGET });
        for (const _ of [0, 1]) {
            const r = res();
            await router(
                req({
                    path: '/t.slow',
                    body: { ms: 80 },
                    headers: { 'jay-action-ticket': t },
                }) as any,
                r as any,
                () => {},
            );
            expect(r.statusCode).toBe(202);
        }
        await pollUntilDone(t);
        expect(runs).toBe(1);
    });

    it('404s an unknown ticket on the result route', async () => {
        const resultRouter = createActionResultRouter({ registry, actionPollAfterMs: BUDGET });
        const r = res();
        await resultRouter(
            req({ method: 'GET', path: `/${ticket()}`, query: {} }) as any,
            r as any,
            () => {},
        );
        expect(r.statusCode).toBe(404);
        expect(r.body.error.code).toBe('RESULT_NOT_FOUND');
    });

    it('does not poll without a budget', async () => {
        const router = createActionRouter({ registry });
        const r = res();
        await router(
            req({
                path: '/t.slow',
                body: { ms: 0 },
                headers: { 'jay-action-ticket': ticket() },
            }) as any,
            r as any,
            () => {},
        );
        expect(r.statusCode).toBe(200);
    });

    it('streams resumable segments and reassembles chunks', async () => {
        const t = ticket();
        const router = createActionRouter({ registry, actionPollAfterMs: BUDGET });
        const first = res();
        await router(
            req({ path: '/t.ticker', body: { n: 5 }, headers: { 'jay-action-ticket': t } }) as any,
            first as any,
            () => {},
        );

        const chunks: number[] = [];
        let events = ndjsonLines(first);
        let done = false;
        const resultRouter = createActionResultRouter({ registry, actionPollAfterMs: BUDGET });
        for (let guard = 0; guard < 100 && !done; guard++) {
            for (const e of events) {
                if ('chunk' in e) chunks.push(e.chunk);
                else if (e.done) done = true;
                else if (e.error) throw new Error('stream error');
            }
            if (done) break;
            const r = res();
            await resultRouter(
                req({
                    method: 'GET',
                    path: `/${t}`,
                    query: { from: String(chunks.length) },
                }) as any,
                r as any,
                () => {},
            );
            events = ndjsonLines(r);
        }
        expect(done).toBe(true);
        expect(chunks).toEqual([0, 1, 2, 3, 4]);
    });
});

/**
 * DL#263 V3 — under a dev base the action, deferred-result and freeze endpoints answer at the
 * prefixed path (Vite strips the base before jay's handlers), and not at the unprefixed one.
 */
describe('dev action and freeze endpoints under a dev base (DL#263)', () => {
    async function startUnderBase() {
        const app = express();
        const httpServer = http.createServer(app);
        const buildFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'jay-dl251-v3-'));
        const fixtureDir = path.resolve(__dirname, './simple-page');
        const served: string[] = [];
        app.use((req, res, next) => {
            res.on('finish', () => {
                if (res.statusCode < 400 && served[served.length - 1] !== req.originalUrl) {
                    served.push(req.originalUrl);
                }
            });
            next();
        });
        const devServer = await mkDevServer({
            pagesRootFolder: fixtureDir,
            projectRootFolder: fixtureDir,
            buildFolder,
            publicBaseUrlPath: '/x/',
            jayRollupConfig: {
                tsConfigFilePath: path.resolve(__dirname, '../../../tsconfig.json'),
            } as JayRollupConfig,
            logLevel: 'silent',
            httpServer,
            actionPollAfterMs: BUDGET,
        });
        app.use(devServer.server);
        await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
        const origin = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
        return {
            origin,
            served,
            close: async () => {
                httpServer.closeAllConnections();
                await new Promise((resolve) => httpServer.close(resolve));
                await devServer.viteServer.close();
                fs.rmSync(buildFolder, { recursive: true, force: true });
            },
        };
    }

    it('serves actions, polled results and freeze under /x/ only', async () => {
        actionRegistry.register(
            makeJayAction('dl251.slow').withHandler(async (input: { ms: number }) => {
                await sleep(input.ms);
                return 'late';
            }),
        );
        const server = await startUnderBase();
        try {
            const t = ticket();
            const action = await fetch(`${server.origin}/x/_jay/actions/dl251.slow`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Jay-Action-Ticket': t },
                body: JSON.stringify({ ms: 100 }),
            });
            let result = await fetch(`${server.origin}/x/_jay/action-results/${t}`);
            while (result.status === 202) {
                await sleep(10);
                result = await fetch(`${server.origin}/x/_jay/action-results/${t}`);
            }
            const freezeBody = JSON.stringify({ route: '/x/', viewState: { a: 1 } });
            const freezeInit = {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: freezeBody,
            };
            const freeze = await fetch(`${server.origin}/x/_jay/freeze`, freezeInit);
            const unprefixedFreeze = await fetch(`${server.origin}/_jay/freeze`, freezeInit);

            expect(action.status).toEqual(202);
            expect(await result.json()).toEqual({ success: true, data: 'late' });
            expect(freeze.status).toEqual(200);
            expect(unprefixedFreeze.status).toEqual(404);
            expect(server.served).toEqual([
                '/x/_jay/actions/dl251.slow',
                `/x/_jay/action-results/${t}`,
                '/x/_jay/freeze',
            ]);
        } finally {
            await server.close();
        }
    });
});
