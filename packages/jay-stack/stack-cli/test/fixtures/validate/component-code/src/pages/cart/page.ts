import { scrollTop, onlyAllowed } from '../../lib';
import { makeJayStackComponent } from '@jay-framework/fullstack-component';
function Cart(props, refs) {
    const canvas = document.createElement('canvas'); // jay-allow: dom/direct-access -- offscreen export
    // jay-allow: dom/direct-access
    const hit = document.querySelector('main');
    document.querySelector('.wrong-rule'); // jay-allow: gesture/swipe-touch-listener
    (log('jay-allow: dom/direct-access'), document.querySelector('.string'));
    document.querySelector('.old'); // jay-dom: allow
    document.querySelector('.blanket'); // jay-allow
    if (!confirm('Sure?')) return; // jay-allow: inp/blocking-dialog
    alert('hi');
    refs.content.exec$((el) => scrollTop(el, canvas, hit, onlyAllowed));
}
export const page = makeJayStackComponent().withProps().withInteractive(Cart);
