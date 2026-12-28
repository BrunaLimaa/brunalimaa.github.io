// About page interactions. Shared runtime lives in common.js.
import { initCommon, addXP, addCoins, awardOnce, burst, playSound, storage, toast } from './common.js';

initCommon({ page: 'about', world: 'HOME' });

/* --- avatar: press to jump ------------------------------------------- */
const avatar = document.getElementById('avatar');
avatar?.addEventListener('click', () => {
  avatar.classList.remove('is-jumping'); void avatar.offsetWidth; avatar.classList.add('is-jumping');
  playSound('jump');
  awardOnce('about.first-jump', { xp: 5, origin: avatar, title: 'NICE JUMP!', message: 'You found the jump button. +5 XP' });
});
avatar?.addEventListener('animationend', () => avatar.classList.remove('is-jumping'));

/* --- power-ups inventory --------------------------------------------- */
const inventory = document.getElementById('inventory');
const statusEl = document.getElementById('inventory-status');
const buttons = [...inventory.querySelectorAll('.powerup')];
let collected = new Set(storage.get('about.powerups', []));

function renderInventory() {
  buttons.forEach((b) => {
    const on = collected.has(b.dataset.skill);
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('is-collected', on);
  });
  statusEl.textContent = `${collected.size}/${buttons.length} POWER-UPS COLLECTED`;
  if (collected.size === buttons.length) unlockSecret();
}

function unlockSecret() {
  const secret = document.getElementById('secret-achievement');
  if (!secret || secret.classList.contains('is-unlocked')) return;
  secret.classList.add('is-unlocked');
  secret.querySelector('.achievement__title').textContent = 'COMPLETIONIST';
  secret.querySelector('p').textContent = 'Collected every single power-up. Thanks for exploring!';
}

buttons.forEach((b) => b.addEventListener('click', () => {
  const id = b.dataset.skill;
  b.classList.remove('is-equip'); void b.offsetWidth; b.classList.add('is-equip');
  if (collected.has(id)) { playSound('click'); return; }
  collected.add(id);
  storage.set('about.powerups', [...collected]);
  playSound('powerup');
  addXP(5, b);
  burst(b, { count: 10, spread: 70 });
  renderInventory();
  if (collected.size === buttons.length) {
    awardOnce('about.all-powerups', { xp: 25, coins: 10, origin: b, title: 'SECRET UNLOCKED!', message: 'Every power-up collected: +25 XP and 10 coins.' });
  }
}));
renderInventory();

/* --- level cards: first visit to each repo = +5 XP ------------------- */
document.querySelectorAll('[data-level]').forEach((a) => a.addEventListener('click', () => {
  playSound('jump');
  awardOnce(`about.level.${a.dataset.level}`, { xp: 5, origin: a });
}));

/* --- bonus stage: clearing every block in the bonus row --------------- */
const bonusRow = document.querySelector('.bonus__row');
bonusRow?.addEventListener('bl:bump', () => {
  const left = [...bonusRow.querySelectorAll('[data-bonus-block]')].some((b) => !b.classList.contains('is-empty'));
  if (!left) {
    awardOnce('about.bonus-clear', { xp: 15, origin: bonusRow, title: 'STAGE CLEAR!', message: 'Bonus stage cleared! +15 XP' }) ||
      toast('Stage clear! The blocks refill when you reload.', { title: 'STAGE CLEAR!', variant: 'coin', icon: 'coin' });
  }
});

// tiny easter egg: typing "love" anywhere gives a heart shower
let typed = '';
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select')) return;
  typed = (typed + e.key.toLowerCase()).slice(-4);
  if (typed === 'love') { burst(null, { count: 40, spread: 260, shapes: ['heart'] }); addCoins(3, null); typed = ''; }
});

// BUG HUNT — the playable platformer living below the hero rainbow
import('./game/engine.js').then(({ initGameStage }) => {
  initGameStage({ startAfter: document.querySelector('.hero__trail'), contentRoot: document.getElementById('main') });
}).catch((err) => console.error('Bug Hunt failed to load', err));
