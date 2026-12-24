import { makeJayStackComponent } from '@jay-framework/fullstack-component';
function interactive(props: any, refs: any) {
    refs.deleteButton.onclick(() => {
        refs.listHeading.exec$((el) => el.focus());
    });
    refs.readyHeading.exec$((el) => el.focus());
    refs.tabIndexInCallback.exec$((el) => {
        el.tabIndex = -1;
        el.focus();
    });
    refs.setAttributeInCallback.exec$((el) => {
        el.setAttribute('tabindex', '-1');
        el.focus();
    });
    refs.boundTabindex.exec$((el) => el.focus());
    refs.card.exec$((el) => el.focus());
    refs.stepHeading.exec$((el) => el.focus());
    refs.lineItems.heading.exec$((heading) => heading.focus());
    refs.rowLabel.find((row) => row.id === props.id)?.exec$((el) => el.focus());
    refs.mappedLabel.map((item) => item.exec$((el) => el.focus()));
    // refs.commentedOut.exec$((el) => el.focus());
    const text = 'refs.commentedOut.exec$((el) => el.focus())';
    refs.otherTarget.exec$((el) => {
        const next = el.nextElementSibling;
        next.focus();
    });
    refs.withOptions.exec$((el) => el.focus({ preventScroll: true }));
    refs.functionForm.exec$(function (el) {
        el.focus();
    });
    refs.missingRef.exec$((el) => el.focus());
    return text;
}
export const page = makeJayStackComponent().withProps().withInteractive(interactive);
