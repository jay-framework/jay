import { scrollTop } from '../../lib';
import { makeJayStackComponent } from '@jay-framework/fullstack-component';
export const page = makeJayStackComponent()
    .withProps()
    .withInteractive((props, refs) => {
        refs.content.exec$((el) => scrollTop(el));
    });
