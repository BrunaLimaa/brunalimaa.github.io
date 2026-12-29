/**
 * <cs-cite ref="clrs" loc="§12.3">CLRS §12.3</cs-cite>
 * Footnote-style citation. `ref` must match an <li id="src-REF"> in the page's
 * Sources list (an <ol class="sources">); the number shown is that item's position.
 * The fallback text inside the element is what readers see without JS.
 */
import { bindPopover } from './popover.js';

class CsCite extends HTMLElement {
  connectedCallback() {
    if (this.dataset.ready) return;
    const ref = this.getAttribute('ref');
    const loc = this.getAttribute('loc') || '';
    const src = document.getElementById(`src-${ref}`);
    if (!src) { console.warn(`<cs-cite>: no source with id "src-${ref}"`); return; }
    this.dataset.ready = '1';
    const list = src.closest('ol');
    const n = list ? [...list.children].indexOf(src) + 1 : 0;
    const short = src.dataset.short || src.textContent.trim();
    const a = document.createElement('a');
    a.className = 'cite';
    a.href = `#src-${ref}`;
    a.textContent = `[${n}]`;
    a.setAttribute('aria-label', `Source ${n}: ${short}${loc ? `, ${loc}` : ''}`);
    this.replaceChildren(a);
    a.addEventListener('click', () => {
      src.classList.remove('is-flash'); void src.offsetWidth; src.classList.add('is-flash');
    });
    bindPopover(a, (pop) => {
      const b = document.createElement('strong');
      b.textContent = `[${n}] `;
      const s = document.createElement('span');
      s.textContent = short + (loc ? ` — ${loc}` : '');
      pop.append(b, s);
    }, { clickToggles: false });
  }
}
if (!customElements.get('cs-cite')) customElements.define('cs-cite', CsCite);
