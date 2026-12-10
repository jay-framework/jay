/**
 * Action Router for Jay Stack dev server.
 *
 * Handles HTTP requests to /_jay/actions/:actionName
 * and routes them to registered action handlers.
 */

import { Request, Response, RequestHandler } from 'express';
import {
    ActionRegistry,
    actionRegistry,
    crossOriginErrorResponse,
    DEFAULT_ACTION_BODY_LIMIT_BYTES,
    payloadTooLargeResponse,
    isCrossOriginRequest,
    isSecureRequest,
    needsSameOriginCheck,
    parseCookies,
    runPollable,
    awaitTicket,
    verifyTicket,
    peekTicketMeta,
    openStreamTicket,
    readStreamSegment,
    type ActionExecutionResult,
    type IncomingRequest,
    type RegisteredActionEntry,
    type Settled,
    type StreamSegmentEvent,
} from '@jay-framework/stack-server-runtime';
import type { HttpMethod, JayFile } from '@jay-framework/fullstack-component';
import { getDevLogger } from '@jay-framework/logger';
import Busboy from 'busboy';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

/**
 * The base path for action endpoints.
 */
export const ACTION_ENDPOINT_BASE = '/_jay/actions';

/** The base path for polled-result polls (DL#239). */
export const ACTION_RESULT_ENDPOINT_BASE = '/_jay/action-results';

/** The request header carrying the client-derived ticket on a deferrable POST (DL#239). */
const TICKET_HEADER = 'jay-action-ticket';

/** Never cache a polled 202 or any poll response (DL#239, DL#230). */
const NO_STORE = 'private, no-store';

/**
 * Options for creating the action router.
 */
export interface ActionRouterOptions {
    /**
     * The action registry to use.
     * Defaults to the global actionRegistry.
     */
    registry?: ActionRegistry;
    /** Long-request poll budget in ms (DL#239); absent → off. A poll waits up to this too. */
    actionPollAfterMs?: number;
}

/**
 * Creates the action router middleware.
 *
 * Handles requests to /_jay/actions/:actionName
 *
 * For GET requests, input is parsed from query string.
 * For POST/PUT/PATCH/DELETE, input is parsed from request body.
 *
 * @param options - Optional configuration including custom registry for testing
 *
 * @example
 * ```typescript
 * // In dev-server setup (uses default registry)
 * const actionRouter = createActionRouter();
 * app.use(ACTION_ENDPOINT_BASE, actionRouter);
 *
 * // For testing (uses isolated registry)
 * const testRegistry = new ActionRegistry();
 * const actionRouter = createActionRouter({ registry: testRegistry });
 * ```
 */
export function createActionRouter(options?: ActionRouterOptions): RequestHandler {
    const registry = options?.registry ?? actionRegistry;

    return async (req: Request, res: Response) => {
        // Extract action name from URL path
        // URL format: /_jay/actions/domain.actionName
        const actionName = req.path.slice(1); // Remove leading slash

        if (!actionName) {
            res.status(400).json({
                success: false,
                error: {
                    code: 'MISSING_ACTION_NAME',
                    message: 'Action name is required',
                    isActionError: false,
                },
            });
            return;
        }

        // Get the registered action to check method
        const action = registry.get(actionName);

        if (!action) {
            res.status(404).json({
                success: false,
                error: {
                    code: 'ACTION_NOT_FOUND',
                    message: `Action '${actionName}' is not registered`,
                    isActionError: false,
                },
            });
            return;
        }

        // Validate HTTP method
        const requestMethod = req.method.toUpperCase() as HttpMethod;
        if (requestMethod !== action.method) {
            res.status(405).json({
                success: false,
                error: {
                    code: 'METHOD_NOT_ALLOWED',
                    message: `Action '${actionName}' expects ${action.method}, got ${requestMethod}`,
                    isActionError: false,
                },
            });
            return;
        }

        if (isRejectedCrossOrigin(action, req)) {
            res.status(403).json(crossOriginErrorResponse(actionName));
            return;
        }

        // Parse input based on method
        let input: unknown;
        try {
            if (requestMethod === 'GET') {
                // For GET, parse input from query string
                // Query params can have a special '_input' param for complex objects
                if (req.query._input) {
                    input = JSON.parse(req.query._input as string);
                } else {
                    // Use query params directly
                    input = { ...req.query };
                    delete (input as any)._input;
                }
            } else {
                // For POST/PUT/PATCH/DELETE, use request body
                input = req.body;
            }
        } catch (parseError) {
            res.status(400).json({
                success: false,
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Failed to parse request input',
                    isActionError: false,
                },
            });
            return;
        }

        // Start request timing
        const timing = getDevLogger()?.startRequest(
            requestMethod,
            ACTION_ENDPOINT_BASE + '/' + actionName,
        );

        // Temp dir cleanup helper (DL#131)
        const tempDir = (req as any)._jayTempDir as string | undefined;
        const cleanup = () => {
            if (tempDir) cleanupTempDir(tempDir);
        };

        const incoming = action.needsRequest ? readIncomingRequest(req) : undefined;
        // withRequest actions are per-user: no response may be stored by any cache (DL#230)
        if (action.needsRequest) {
            res.set('Cache-Control', registry.getCacheHeaders(actionName)!);
        }

        // Long-request polling (DL#239): when a budget is configured and the request carries a
        // valid ticket, a request that runs past the budget is broken into an initial response plus
        // follow-up polls, instead of being held open past an upstream gateway's limit.
        const ticket = req.headers?.[TICKET_HEADER] as string | undefined;
        const budget = options?.actionPollAfterMs;
        const pollable = typeof budget === 'number' && !!ticket && verifyTicket(ticket);
        const meta = { actionName, needsSameOriginCheck: needsSameOriginCheck(action) };

        // Streaming action (DL#129): respond with NDJSON
        if (registry.isStreaming(actionName)) {
            res.setHeader('Content-Type', 'application/x-ndjson');
            res.setHeader('Transfer-Encoding', 'chunked');

            if (pollable) {
                openStreamTicket(
                    ticket!,
                    registry.executeStream(actionName, input, incoming),
                    meta,
                    budget! * 2,
                );
                await writeStreamSegment(res, actionName, ticket!, 0, budget!);
            } else {
                try {
                    const generator = registry.executeStream(actionName, input, incoming);
                    for await (const chunk of generator) {
                        res.write(JSON.stringify({ chunk }) + '\n');
                    }
                    res.write(JSON.stringify({ done: true }) + '\n');
                } catch (err: any) {
                    res.write(JSON.stringify({ error: err.message }) + '\n');
                }
            }
            cleanup();
            res.end();
            timing?.end();
            return;
        }

        if (pollable) {
            const outcome = await runPollable<ActionExecutionResult<unknown>>(
                ticket!,
                () => registry.execute(actionName, input, incoming),
                budget!,
                meta,
            );
            cleanup();
            if (outcome.kind === 'pending') {
                res.set('Cache-Control', NO_STORE);
                res.status(202).json({ pending: { ticket } });
            } else {
                // Within budget: identical to today, including GET cache headers. Only the 202 and
                // the poll delivery are no-store (DL#239 Q4).
                if (
                    requestMethod === 'GET' &&
                    outcome.settled.ok &&
                    outcome.settled.value.success
                ) {
                    const cacheHeaders = registry.getCacheHeaders(actionName);
                    if (cacheHeaders) res.set('Cache-Control', cacheHeaders);
                }
                deliverSettled(res, actionName, outcome.settled, false);
            }
            timing?.end();
            return;
        }

        // Execute the action
        const result = await registry.execute(actionName, input, incoming);
        cleanup();

        // Set cache headers for GET requests
        if (requestMethod === 'GET' && result.success) {
            const cacheHeaders = registry.getCacheHeaders(actionName);
            if (cacheHeaders) {
                res.set('Cache-Control', cacheHeaders);
            }
        }

        deliverResult(res, result);
        timing?.end();
    };
}

/** Writes a request/response ActionExecutionResult to the express response (today's mapping). */
function deliverResult(res: Response, result: ActionExecutionResult<unknown>): void {
    if (result.success === true) {
        for (const setCookie of result.setCookies ?? []) {
            res.append('Set-Cookie', setCookie);
        }
        res.status(200).json({ success: true, data: result.data });
    } else {
        const statusCode = getStatusCodeForError(result.error.code, result.error.isActionError);
        res.status(statusCode).json({ success: false, error: result.error });
    }
}

/** Unwraps a settled handler outcome; a defensive late rejection becomes a generic 500. */
function deliverSettled(
    res: Response,
    actionName: string,
    settled: Settled<ActionExecutionResult<unknown>>,
    polled: boolean,
): void {
    if (polled) res.set('Cache-Control', NO_STORE);
    if (settled.ok === false) {
        res.status(500).json({
            success: false,
            error: {
                code: 'INTERNAL_ERROR',
                message: 'Internal server error',
                isActionError: false,
            },
        });
        return;
    }
    deliverResult(res, settled.value);
}

/** Writes one polled stream segment as NDJSON (DL#239): chunk lines, then resume/done/error. */
async function writeStreamSegment(
    res: Response,
    actionName: string,
    ticket: string,
    from: number,
    budget: number,
): Promise<void> {
    const segment = readStreamSegment(ticket, from, budget, budget * 2);
    if (!segment) {
        res.write(JSON.stringify({ error: 'RESULT_NOT_FOUND' }) + '\n');
        return;
    }
    for await (const event of segment) {
        res.write(serializeSegmentEvent(event) + '\n');
    }
}

function serializeSegmentEvent(event: StreamSegmentEvent<unknown>): string {
    switch (event.kind) {
        case 'chunk':
            return JSON.stringify({ chunk: event.chunk });
        case 'done':
            return JSON.stringify({ done: true });
        case 'resume':
            return JSON.stringify({ resume: true });
        case 'error':
            return JSON.stringify({
                error: event.error instanceof Error ? event.error.message : String(event.error),
            });
    }
}

/**
 * The polled-result poll handler (DL#239), mounted at ACTION_RESULT_ENDPOINT_BASE. Delivers a
 * value ticket as JSON (202 while running, final on settle) or a stream ticket as one NDJSON
 * segment from `?from=<cursor>`. Unknown / expired / bad-MAC → 404 RESULT_NOT_FOUND.
 */
export function createActionResultRouter(options?: ActionRouterOptions): RequestHandler {
    const registry = options?.registry ?? actionRegistry;
    const budget = options?.actionPollAfterMs ?? 0;

    return async (req: Request, res: Response) => {
        const ticket = req.path.slice(1); // strip leading '/'
        res.set('Cache-Control', NO_STORE);

        if (!ticket || !verifyTicket(ticket)) {
            res.status(404).json(resultNotFound());
            return;
        }

        const meta = peekTicketMeta(ticket);
        if (
            meta?.needsSameOriginCheck &&
            isCrossOriginRequest({
                secFetchSite: req.headers['sec-fetch-site'] as string | undefined,
                origin: req.headers.origin,
                requestOrigin: `${req.protocol}://${req.headers.host}`,
            })
        ) {
            res.status(403).json(crossOriginErrorResponse(meta.actionName));
            return;
        }

        const from = Number((req.query.from as string | undefined) ?? '0');
        const segment = readStreamSegment(
            ticket,
            Number.isFinite(from) ? from : 0,
            budget,
            budget * 2,
        );
        if (segment) {
            res.setHeader('Content-Type', 'application/x-ndjson');
            res.setHeader('Transfer-Encoding', 'chunked');
            for await (const event of segment) {
                res.write(serializeSegmentEvent(event) + '\n');
            }
            res.end();
            return;
        }

        const outcome = await awaitTicket<ActionExecutionResult<unknown>>(ticket, budget);
        if (outcome.kind === 'unknown') {
            res.status(404).json(resultNotFound());
        } else if (outcome.kind === 'pending') {
            res.status(202).json({ pending: { ticket } });
        } else {
            deliverSettled(res, outcome.meta.actionName, outcome.settled, true);
        }
    };
}

function resultNotFound() {
    return {
        success: false,
        error: {
            code: 'RESULT_NOT_FOUND',
            message: 'Action result is no longer available',
            isActionError: false,
        },
    };
}

/**
 * Whether a withRequest call came from another origin and must be rejected (DL#230, DL#234).
 */
function isRejectedCrossOrigin(action: RegisteredActionEntry, req: Request): boolean {
    return (
        needsSameOriginCheck(action) &&
        isCrossOriginRequest({
            secFetchSite: req.headers['sec-fetch-site'] as string | undefined,
            origin: req.headers.origin,
            requestOrigin: `${req.protocol}://${req.headers.host}`,
        })
    );
}

function readIncomingRequest(req: Request): IncomingRequest {
    return {
        cookies: parseCookies(req.headers.cookie),
        secure: isSecureRequest(req.protocol, req.headers['x-forwarded-proto'] as string),
    };
}

/**
 * Determines HTTP status code based on error type.
 */
export function getStatusCodeForError(code: string, isActionError: boolean): number {
    // ActionErrors are business logic errors - use 422 (Unprocessable Entity)
    if (isActionError) {
        return 422;
    }

    // Map system error codes to HTTP status codes
    switch (code) {
        case 'ACTION_NOT_FOUND':
            return 404;
        case 'INVALID_INPUT':
        case 'VALIDATION_ERROR':
            return 400;
        case 'UNAUTHORIZED':
            return 401;
        case 'FORBIDDEN':
            return 403;
        case 'PAYLOAD_TOO_LARGE':
            return 413;
        case 'INTERNAL_ERROR':
        default:
            return 500;
    }
}

/**
 * Options for the action body parser middleware.
 */
export interface ActionBodyParserOptions {
    /** Build folder for temp file storage (DL#131) */
    buildFolder: string;
    /** Action registry to check for acceptsFiles (default: global actionRegistry) */
    registry?: ActionRegistry;
    /** Cap on a JSON action request body in UTF-8 bytes (DL#234; default 1 MiB) */
    actionBodyLimitBytes?: number;
}

/**
 * Reconstruct nested objects from multipart field names like `extraFiles.attachment_1_0`
 * (emitted by buildFormData for Record<string, Blob> values). Mutates `body` in place.
 */
function mergeDottedMultipartKeys(body: Record<string, any>): void {
    const keys = Object.keys(body);
    for (const key of keys) {
        if (!key.includes('.')) continue;
        const val = body[key];
        delete body[key];
        const parts = key.split('.');
        let cur: any = body;
        for (let i = 0; i < parts.length - 1; i++) {
            const p = parts[i]!;
            const next = cur[p];
            if (typeof next !== 'object' || next === null || Array.isArray(next)) {
                cur[p] = {};
            }
            cur = cur[p];
        }
        cur[parts[parts.length - 1]!] = val;
    }
}

/**
 * Parse a multipart/form-data request using busboy (DL#131).
 * File fields are written to a temp directory and returned as JayFile objects.
 * The `_json` field contains JSON-serialized text data.
 */
function parseMultipart(
    req: Request,
    tempDir: string,
): Promise<{ body: Record<string, any>; tempDir: string }> {
    return new Promise((resolve, reject) => {
        fs.mkdirSync(tempDir, { recursive: true });

        const files: Record<string, JayFile | JayFile[]> = {};
        let jsonData: Record<string, any> = {};
        let fileCount = 0;
        let errored = false;
        const pendingWrites: Promise<void>[] = [];

        const bb = Busboy({
            headers: req.headers,
        });

        bb.on('file', (fieldname, stream, info) => {
            if (errored) return;
            fileCount++;

            const filename = info.filename || `upload-${fileCount}`;
            const tempPath = path.join(tempDir, `${fileCount}-${filename}`);
            let size = 0;

            const writeStream = fs.createWriteStream(tempPath);
            stream.pipe(writeStream);

            stream.on('data', (data: Buffer) => {
                size += data.length;
            });

            pendingWrites.push(
                new Promise<void>((resolveWrite, rejectWrite) => {
                    writeStream.on('close', () => {
                        const jayFile: JayFile = {
                            name: filename,
                            type: info.mimeType,
                            size,
                            path: tempPath,
                        };

                        // Support multiple files on same field name
                        if (files[fieldname]) {
                            const existing = files[fieldname];
                            if (Array.isArray(existing)) {
                                existing.push(jayFile);
                            } else {
                                files[fieldname] = [existing, jayFile];
                            }
                        } else {
                            files[fieldname] = jayFile;
                        }
                        resolveWrite();
                    });
                }),
            );
        });

        bb.on('field', (fieldname, value) => {
            if (errored) return;
            if (fieldname === '_json') {
                try {
                    jsonData = JSON.parse(value);
                } catch {
                    errored = true;
                    reject(new Error('Invalid JSON in _json field'));
                }
            }
        });

        bb.on('close', () => {
            if (errored) return;
            // Wait for all file write streams to finish before resolving
            Promise.all(pendingWrites)
                .then(() => {
                    const body: Record<string, any> = { ...jsonData, ...files };
                    mergeDottedMultipartKeys(body);
                    resolve({ body, tempDir });
                })
                .catch((err) => reject(err));
        });

        bb.on('error', (err: Error) => {
            if (!errored) {
                errored = true;
                reject(err);
            }
        });

        req.pipe(bb);
    });
}

/**
 * Clean up a temp directory and all its contents.
 */
function cleanupTempDir(dir: string): void {
    try {
        fs.rmSync(dir, { recursive: true, force: true });
    } catch {
        // Best effort cleanup
    }
}

/**
 * Express middleware to parse request body for action requests.
 * Supports JSON (default) and multipart/form-data (for actions with .withFiles()).
 * Should be applied before the action router.
 */
export function actionBodyParser(options: ActionBodyParserOptions): RequestHandler {
    const { buildFolder, registry: reg } = options;
    const registryToUse = reg ?? actionRegistry;
    const limitBytes = options.actionBodyLimitBytes ?? DEFAULT_ACTION_BODY_LIMIT_BYTES;

    return (req: Request, res: Response, next) => {
        // Only parse for action routes
        if (!req.path.startsWith(ACTION_ENDPOINT_BASE)) {
            next();
            return;
        }

        // Skip body parsing for GET requests
        if (req.method === 'GET') {
            next();
            return;
        }

        // A cross-origin withRequest call is rejected by the router; read no body for it (DL#230)
        const routedAction = registryToUse.get(req.path.slice(ACTION_ENDPOINT_BASE.length + 1));
        if (routedAction && isRejectedCrossOrigin(routedAction, req)) {
            next();
            return;
        }

        const contentType = req.headers['content-type'] || '';

        // Multipart/form-data: parse with busboy (DL#131)
        if (contentType.startsWith('multipart/form-data')) {
            const actionName = req.path.slice(ACTION_ENDPOINT_BASE.length + 1);
            const action = registryToUse.get(actionName);

            if (!action?.acceptsFiles) {
                res.status(400).json({
                    success: false,
                    error: {
                        code: 'FILES_NOT_ACCEPTED',
                        message: `Action '${actionName}' does not accept file uploads. Use .withFiles() on the action builder.`,
                        isActionError: false,
                    },
                });
                return;
            }

            const requestId = crypto.randomUUID();
            const tempDir = path.join(buildFolder, '.tmp', 'actions', requestId);

            parseMultipart(req, tempDir)
                .then(({ body, tempDir: td }) => {
                    req.body = body;
                    // Attach cleanup function for the action router to call after handler
                    (req as any)._jayTempDir = td;
                    next();
                })
                .catch((err) => {
                    cleanupTempDir(tempDir);
                    res.status(400).json({
                        success: false,
                        error: {
                            code: 'MULTIPART_PARSE_ERROR',
                            message: err.message,
                            isActionError: false,
                        },
                    });
                });
            return;
        }

        // Default: parse JSON body
        parseJsonBody(req, res, next, limitBytes);
    };
}

/**
 * Collects a JSON body, counting UTF-8 bytes (DL#234). Over the limit it responds 413 once,
 * stops reading, and closes the request instead of draining the rest of the body.
 */
function parseJsonBody(req: Request, res: Response, next: () => void, limitBytes: number): void {
    if (declaredLengthExceeds(req, limitBytes)) {
        rejectTooLarge(req, res, limitBytes);
        return;
    }

    const chunks: Buffer[] = [];
    let receivedBytes = 0;
    let rejected = false;

    req.on('data', (chunk: Buffer) => {
        if (rejected) return;
        receivedBytes += chunk.length;
        if (receivedBytes > limitBytes) {
            rejected = true;
            chunks.length = 0;
            rejectTooLarge(req, res, limitBytes);
            return;
        }
        chunks.push(chunk);
    });

    req.on('end', () => {
        if (rejected) return;
        const body = Buffer.concat(chunks).toString('utf8');
        try {
            req.body = body ? JSON.parse(body) : {};
        } catch {
            res.status(400).json({
                success: false,
                error: {
                    code: 'INVALID_JSON',
                    message: 'Invalid JSON in request body',
                    isActionError: false,
                },
            });
            return;
        }
        next();
    });
}

/** Whether a valid `Content-Length` already exceeds the limit; invalid values are left to the byte counter. */
function declaredLengthExceeds(req: Request, limitBytes: number): boolean {
    const declared = req.headers['content-length'];
    if (typeof declared !== 'string' || !/^\d+$/.test(declared.trim())) return false;
    return Number(declared) > limitBytes;
}

function rejectTooLarge(req: Request, res: Response, limitBytes: number): void {
    res.once('finish', () => req.destroy());
    res.set('Connection', 'close');
    res.status(413).json(payloadTooLargeResponse(limitBytes));
}
