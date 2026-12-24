function Page(props, refs) {
    refs.save.onclick(async () => {
        document.querySelector('.x');
        if (!confirm('Save?')) return;
        setTimeout(() => recompute(), 0);
    });
    return { render: () => ({}) };
}
export const page = makeJayStackComponent().withProps().withInteractive(Page);
declare function recompute(): void;
import { makeJayStackComponent } from '@jay-framework/fullstack-component';
