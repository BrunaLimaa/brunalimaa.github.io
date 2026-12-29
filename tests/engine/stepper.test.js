import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Stepper } from '../../cs/lib/engine/stepper.js';

function fakeTimer() {
  const q = new Map(); let id = 0;
  return { set: (fn) => { q.set(++id, fn); return id; }, clear: (i) => q.delete(i), flush() { const [[i, fn]] = q; q.delete(i); fn(); }, get size() { return q.size; } };
}
const trace = ['a', 'b', 'c', 'd'].map((m) => ({ message: m }));

test('load shows the first frame; stepping is clamped', () => {
  const seen = [];
  const s = new Stepper({ onFrame: (f, i) => seen.push([f.message, i.direction]), timer: fakeTimer() });
  s.load(trace);
  assert.deepEqual(seen, [['a', 0]]);
  s.prev(); assert.equal(s.index, 0);
  s.next(); s.next(); assert.equal(s.frame.message, 'c');
  s.last(); assert.ok(s.atEnd);
  s.next(); assert.equal(s.index, 3);
  s.first(); assert.equal(s.index, 0);
  s.goTo(99); assert.equal(s.index, 3);
  assert.deepEqual(seen.map((x) => x[1]), [0, 1, 1, 1, 0, 0]);
});

test('play runs to the end then stops; play at end replays', () => {
  const timer = fakeTimer();
  const states = [];
  const s = new Stepper({ timer, onState: (st) => states.push(st.playing) });
  s.load(trace, { autoplay: true });
  assert.equal(s.playing, true);
  timer.flush(); timer.flush(); timer.flush();
  assert.equal(s.index, 3);
  assert.equal(s.playing, false);
  assert.equal(timer.size, 0);
  s.play();
  assert.equal(s.index, 0, 'replays from the start');
  s.pause();
  assert.equal(timer.size, 0, 'pause clears the timer');
});

test('manual step pauses playback; empty trace is safe', () => {
  const timer = fakeTimer();
  const s = new Stepper({ timer });
  s.load(trace, { autoplay: true });
  s.next();
  assert.equal(s.playing, false);
  s.load([]);
  s.play(); s.next(); s.prev();
  assert.equal(s.index, -1);
  assert.equal(s.frame, null);
});
