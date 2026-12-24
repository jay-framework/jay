export const scrollTop = () => document.querySelector('main').scrollTo(0, 0);

export function onlyAllowed(el, html) {
    el.innerHTML = html; // jay-allow: html/raw-sink
    el.innerHTML = html; // jay-allow: html/raw-sink -- build-time constant
    legacy(el);
    legacy(el); // jay-allow: code-plugin/no-legacy
    forbidden(el); // jay-allow: code-plugin/no-forbidden
}
