import { errorJsonResponse } from '@jay-framework/stack-server-runtime';
import type { ErrorFormat } from './render-error-page';

/**
 * The render-on-miss `503` (DL#227): retryable and never cached. A JSON-negotiated request gets the
 * same response with a JSON body (DL#265 Q3); every other format keeps the plain-text body.
 */
export function serviceUnavailableResponse(
    url: string,
    retryAfterSeconds: number,
    format: ErrorFormat,
): Response {
    const headers = {
        'Retry-After': String(retryAfterSeconds),
        'Cache-Control': 'no-store',
        Vary: 'Accept',
    };
    if (format === 'json') return errorJsonResponse({ status: 503, url }, headers);
    return new Response('Service Unavailable', {
        status: 503,
        headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
    });
}
