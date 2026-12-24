import { makeJayStackComponent } from '@jay-framework/fullstack-component';
function widget(props: any, refs: any) {
    refs.title.exec$((el) => el.focus());
}
export const page = makeJayStackComponent().withProps().withInteractive(widget);
