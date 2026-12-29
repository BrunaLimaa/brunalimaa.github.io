/**
 * <cs-term def="Plain-English definition.">word</cs-term>
 * A term with a definition popover (hover, focus, or tap). Without JS the word
 * reads normally; the definition is also kept in a visually-hidden span so it is
 * reachable by screen readers that skip tooltips.
 */
import { bindPopover } from './popover.js';

class CsTerm extends HTMLElement {
  connectedCallback() {
    if (this.dataset.ready) return;
    this.dataset.ready = '1';
    const def = this.getAttribute('def') || '';
    const word = this.textContent.trim();
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'term';
    btn.setAttribute('aria-expanded', 'false');
    btn.textContent = word;
    this.replaceChildren(btn);
    bindPopover(btn, (pop) => {
      const b = document.createElement('strong');
      b.textContent = word;
      const p = document.createElement('span');
      p.textContent = ` ${def}`;
      pop.append(b, p);
    });
  }
}
if (!customElements.get('cs-term')) customElements.define('cs-term', CsTerm);
