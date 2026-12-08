export function droppedBackwardWriteMessage(reader: string, writer: string): string {
    return (
        `[jay reactive] reaction ${reader} was re-triggered by reaction ${writer} during the same flush ` +
        'and will not re-run until it is triggered again: reactions run once per flush, in creation order. ' +
        'Derive the value with createMemo (or pass a getter to createSignal) instead of setting it from an effect, ' +
        'or create the writing reaction before the reading one.'
    );
}
