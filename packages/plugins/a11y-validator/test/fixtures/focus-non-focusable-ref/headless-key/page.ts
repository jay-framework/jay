import { makeJayStackComponent } from '@jay-framework/fullstack-component';
function interactive(props: any, refs: any) {
    refs.product.title.exec$((el) => el.focus());
    refs.summary.title.exec$((el) => el.focus());
}
export const page = makeJayStackComponent().withProps().withInteractive(interactive);
