// Fixture for DL#279: widget.ts wins over page.ts, so this call is never read.
import { makeJayStackComponent } from '@jay-framework/fullstack-component';
function interactive(props: any, refs: any) {
    refs.title.exec$((el) => el.focus());
    refs.title.exec$((el) => el.focus());
}
export const page = makeJayStackComponent().withProps().withInteractive(interactive);
