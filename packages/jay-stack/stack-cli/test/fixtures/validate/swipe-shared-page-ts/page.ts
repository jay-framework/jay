function Page(props, refs) {
    document.querySelector('.x');
    refs.card.addEventListener('touchmove', () => {});
    return { render: () => ({}) };
}
export const page = makeJayStackComponent().withProps().withInteractive(Page);
import { makeJayStackComponent } from '@jay-framework/fullstack-component';
