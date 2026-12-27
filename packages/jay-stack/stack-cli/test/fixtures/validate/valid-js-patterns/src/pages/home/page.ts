import { nextSlide, restingBrand } from '../../lib/carousel';
import { makeJayStackComponent } from '@jay-framework/fullstack-component';
function Home(props, refs) {
    refs.content.onclick(() => nextSlide([0, 1]) + restingBrand().length);
}
export const page = makeJayStackComponent().withProps().withInteractive(Home);
