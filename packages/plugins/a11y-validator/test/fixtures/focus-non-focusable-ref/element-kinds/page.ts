import { makeJayStackComponent } from '@jay-framework/fullstack-component';
function interactive(props: any, refs: any) {
    refs.button.exec$((el) => el.focus());
    refs.disabledButton.exec$((el) => el.focus());
    refs.conditionallyDisabled.exec$((el) => el.focus());
    refs.link.exec$((el) => el.focus());
    refs.linkWithoutHref.exec$((el) => el.focus());
    refs.field.exec$((el) => el.focus());
    refs.hiddenField.exec$((el) => el.focus());
    refs.summary.exec$((el) => el.focus());
    refs.editable.exec$((el) => el.focus());
    refs.notEditable.exec$((el) => el.focus());
    refs.frame.exec$((el) => el.focus());
    refs.videoWithControls.exec$((el) => el.focus());
    refs.videoWithoutControls.exec$((el) => el.focus());
    refs.zeroTabindex.exec$((el) => el.focus());
    refs.invalidTabindex.exec$((el) => el.focus());
}
export const page = makeJayStackComponent().withProps().withInteractive(interactive);
