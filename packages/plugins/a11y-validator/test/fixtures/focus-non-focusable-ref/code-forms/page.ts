import { makeJayComponent } from '@jay-framework/component';
import { makeJayStackComponent } from '@jay-framework/fullstack-component';

const builder = makeJayStackComponent().withProps();
export const page = builder.withInteractive((props, elements) => {
    elements.a.exec$((el) => el.focus()); // fires: refs under another name
    elements['b'].exec$((el) => el.focus()); // fires
    const { c } = elements;
    c.exec$((el) => el.focus()); // fires: destructured
    const row = elements.d.find((item) => item.id === 1);
    row?.exec$((el) => el.focus()); // fires: item in a variable
    elements.e.exec$(focusElement); // fires, at the .focus() call
    elements.f.exec$((el) => {
        el.focus(); // fires: tabIndex is set too late
        el.tabIndex = -1;
    });
    elements.g.exec$((el) => {
        const heading = el;
        heading.focus(); // fires: element alias
    });
    elements.silent.exec$((el) => other.exec$((el) => el.focus())); // another element
    elements.silent.exec$((el) => {
        el.setAttribute(`tabindex`, '-1');
        el.focus();
    });
    let changing = elements.silent;
    changing = other;
    changing.exec$((el) => el.focus()); // reassigned: unknown
    refs.silent.exec$((el) => el.focus()); // not this component's refs
});

function focusElement(target) {
    target.focus();
}

export const card = makeJayComponent(render, (props, { h }) => {
    h.exec$((el) => el.focus()); // fires: refs destructured in the parameter
});

export function notAConstructor(props, refs) {
    refs.silent.exec$((el) => el.focus());
}
