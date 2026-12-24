import { makeJayStackComponent } from '@jay-framework/fullstack-component';
function pageConstructor(props, refs) {
    refs.title.exec$((el) => el.focus()); // the page <h1> can take focus; the card's <h2> is not refs.title
    refs.subtitle.exec$((el) => el.focus()); // the page <h2> only
    refs.note.exec$((el) => el.focus()); // only inside the card: not a page ref
}
export const page = makeJayStackComponent().withProps().withInteractive(pageConstructor);
