/**
 * stepper.js — plays a trace (an array of immutable snapshots) frame by frame.
 * DOM-free: timers are injectable so tests can drive it deterministically.
 *
 *   const s = new Stepper({ onFrame(frame, info) { ... }, onState(state) { ... } });
 *   s.load(trace, { autoplay: true });
 *   s.play(); s.pause(); s.toggle(); s.next(); s.prev(); s.first(); s.last(); s.goTo(i);
 *   s.setDelay(ms);
 *
 * onFrame(frame, { index, length, direction })  direction: +1 forward step, -1 back step, 0 jump/load
 * onState({ index, length, playing, atStart, atEnd })
 */
export class Stepper {
  constructor({ onFrame = () => {}, onState = () => {}, delay = 900, timer } = {}) {
    this.onFrame = onFrame;
    this.onState = onState;
    this.delay = delay;
    this.timer = timer || { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) };
    this.trace = [];
    this.index = -1;
    this.playing = false;
    this.handle = null;
  }

  get length() { return this.trace.length; }
  get frame() { return this.trace[this.index] ?? null; }
  get atStart() { return this.index <= 0; }
  get atEnd() { return this.index >= this.trace.length - 1; }

  state() {
    return { index: this.index, length: this.length, playing: this.playing, atStart: this.atStart, atEnd: this.atEnd };
  }

  load(trace, { autoplay = false, start = 0 } = {}) {
    this.stopTimer();
    this.playing = false;
    this.trace = Array.isArray(trace) ? trace : [];
    if (!this.trace.length) { this.index = -1; this.onState(this.state()); return; }
    this.show(Math.max(0, Math.min(start, this.trace.length - 1)), 0);
    if (autoplay && !this.atEnd) this.play();
  }

  show(i, direction) {
    this.index = i;
    this.onFrame(this.trace[i], { index: i, length: this.trace.length, direction });
    this.onState(this.state());
  }

  goTo(i) {
    if (!this.length) return;
    const j = Math.max(0, Math.min(i, this.length - 1));
    this.pause();
    if (j !== this.index) this.show(j, j === this.index + 1 ? 1 : j === this.index - 1 ? -1 : 0);
  }

  next() { if (!this.atEnd) this.goTo(this.index + 1); else this.pause(); }
  prev() { if (!this.atStart) this.goTo(this.index - 1); else this.pause(); }
  first() { this.goTo(0); }
  last() { this.goTo(this.length - 1); }

  play() {
    if (!this.length || this.playing) return;
    if (this.atEnd) this.show(0, 0); // replay from the start
    this.playing = true;
    this.onState(this.state());
    this.schedule();
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.stopTimer();
    this.onState(this.state());
  }

  toggle() { if (this.playing) this.pause(); else this.play(); }

  setDelay(ms) {
    this.delay = Math.max(16, Number(ms) || 0);
    if (this.playing) { this.stopTimer(); this.schedule(); }
  }

  schedule() {
    this.handle = this.timer.set(() => {
      this.handle = null;
      if (!this.playing) return;
      this.show(this.index + 1, 1);
      if (this.atEnd) { this.playing = false; this.onState(this.state()); } else this.schedule();
    }, this.delay);
  }

  stopTimer() { if (this.handle !== null) { this.timer.clear(this.handle); this.handle = null; } }

  destroy() { this.stopTimer(); this.trace = []; this.index = -1; this.playing = false; }
}
