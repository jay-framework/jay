/**
 * Mark the promises of a rendered ViewState as handled (DL#299).
 *
 * The server attaches its own handlers when it renders the template, which can be several awaits after
 * the fast phase created the promise. Node ends the process on a promise that rejects in between with no
 * handler. The promise itself is not changed: the template still sees the rejection.
 */
export function observeRejections(viewState: unknown): void {
    if (viewState instanceof Promise) viewState.catch(() => {});
    else if (Array.isArray(viewState)) viewState.forEach(observeRejections);
    else if (isPlainObject(viewState)) Object.values(viewState).forEach(observeRejections);
}

function isPlainObject(value: unknown): value is object {
    if (typeof value !== 'object' || value === null) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}
