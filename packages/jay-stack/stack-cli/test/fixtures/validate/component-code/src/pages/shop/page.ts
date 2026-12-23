import { scrollTop } from '../../lib';

export const page = makeJayStackComponent().withInteractive((props, refs) => {
    refs.content.exec$((el) => scrollTop(el));
});
