/**
 * <cs-callout type="note|warning|mistake|tip" heading="Optional heading">…</cs-callout>
 * Decorates a box with an icon and an accessible label. Content stays as authored,
 * so it reads fine without JS (CSS styles the bare element too).
 */
const KINDS = {
  note: { icon: '✎', label: 'Note' },
  tip: { icon: '★', label: 'Tip' },
  warning: { icon: '!', label: 'Warning' },
  mistake: { icon: '✗', label: 'Common mistake' },
};

class CsCallout extends HTMLElement {
  connectedCallback() {
    if (this.dataset.ready) return;
    this.dataset.ready = '1';
    const kind = KINDS[this.getAttribute('type')] ? this.getAttribute('type') : 'note';
    const { icon, label } = KINDS[kind];
    this.setAttribute('type', kind);
    this.setAttribute('role', 'note');
    const head = document.createElement('p');
    head.className = 'callout__head';
    const i = document.createElement('span');
    i.className = 'callout__icon';
    i.setAttribute('aria-hidden', 'true');
    i.textContent = icon;
    const t = document.createElement('span');
    t.textContent = this.getAttribute('heading') || label;
    head.append(i, t);
    this.setAttribute('aria-label', this.getAttribute('heading') ? `${label}: ${this.getAttribute('heading')}` : label);
    this.prepend(head);
  }
}
if (!customElements.get('cs-callout')) customElements.define('cs-callout', CsCallout);
