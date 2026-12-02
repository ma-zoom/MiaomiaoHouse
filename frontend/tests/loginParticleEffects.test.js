import test from "node:test";
import assert from "node:assert/strict";
import { createLoginParticleFeedback, createLoginPointerTrail, LOGIN_TRAIL_SLOTS, LOGIN_TRAIL_LIFETIME_MS } from "../src/utils/loginParticleEffects.js";

test("quick requests skip waiting feedback and later requests get their own delay", () => {
  const feedback = createLoginParticleFeedback();
  const step = (now, submitting) => feedback.update({ now, dt: 0.016, submitting });
  assert.equal(step(0, true).pending, 0);
  assert.equal(step(100, false).pending, 0);
  assert.equal(step(300, false).pending, 0);
  assert.equal(step(500, true).pending, 0);
  assert.equal(step(650, true).pending, 0);
  assert.ok(step(666, true).pending > 0);
});

test("waiting breathes within the specified absolute size and stops after the response", () => {
  const feedback = createLoginParticleFeedback();
  let smallest = Infinity, largest = 0;
  for (let now = 0; now <= 6000; now += 16) {
    const state = feedback.update({ now, dt: 0.016, submitting: true, hoverScale: 1.6 });
    assert.ok(state.scale >= 1.45 && state.scale <= 1.6);
    if (now > 2000) {
      smallest = Math.min(smallest, state.scale);
      largest = Math.max(largest, state.scale);
    }
  }
  assert.ok(smallest < 1.451 && largest > 1.599);
  let state;
  for (let now = 6000; now <= 8000; now += 16) state = feedback.update({ now, dt: 0.016 });
  assert.equal(state.pending, 0);
  assert.equal(state.scale, 1);
});

test("failure grows once to 2x, holds, and restores the current hover size and color", () => {
  const feedback = createLoginParticleFeedback();
  const step = (now, hoverScale = 1.6) => feedback.update({ now, dt: 0.016, failed: true, hoverScale });
  assert.equal(step(0).scale, 1.6);
  assert.ok(Math.abs(step(125).scale - 1.8) < 1e-10);
  assert.equal(step(250).scale, 2);
  assert.equal(step(900).scale, 2);
  assert.equal(step(900).error, 1);
  assert.equal(step(1350, 1).scale, 1.5);
  assert.equal(step(1800, 1).scale, 1);
  assert.equal(step(1800, 1).error, 0);
  assert.equal(step(5000, 1).scale, 1);
});

test("an API response does not reset the breath size before fading into failure", () => {
  const feedback = createLoginParticleFeedback();
  let before;
  for (let now = 0; now <= 1350; now += 10) {
    before = feedback.update({ now, dt: 0.01, submitting: true }).scale;
  }
  const after = feedback.update({ now: 1350, dt: 0, failed: true });
  assert.equal(after.scale, before);
  assert.equal(after.error, 0);
  assert.equal(feedback.update({ now: 1600, dt: 0.05, failed: true }).scale, 2);
});

test("failure overrides waiting, success clears failure, and retry can start a new failure", () => {
  const feedback = createLoginParticleFeedback();
  feedback.update({ now: 0, dt: 0.016, submitting: true });
  feedback.update({ now: 1000, dt: 0.05, submitting: true });
  feedback.update({ now: 1016, dt: 0.016, submitting: true, failed: true });
  assert.equal(feedback.update({ now: 1266, dt: 0.05, submitting: true, failed: true }).error, 1);
  assert.equal(feedback.update({ now: 1282, dt: 0.016, succeeded: true, failed: true }).error, 0);
  feedback.update({ now: 2000, dt: 0.05, submitting: true });
  feedback.update({ now: 2300, dt: 0.05, failed: true });
  assert.equal(feedback.update({ now: 2550, dt: 0.05, failed: true }).scale, 2);
});

test("reduced motion keeps request colors but disables new size effects", () => {
  const feedback = createLoginParticleFeedback();
  for (let now = 0; now <= 3000; now += 16) {
    const state = feedback.update({ now, dt: 0.016, submitting: true, reduceMotion: true, hoverScale: 1.6 });
    assert.equal(state.scale, 1.6);
    if (now > 1500) assert.equal(state.pending, 1);
  }
  feedback.update({ now: 3100, dt: 0.016, failed: true, reduceMotion: true });
  const state = feedback.update({ now: 3350, dt: 0.05, failed: true, reduceMotion: true });
  assert.equal(state.scale, 1);
  assert.equal(state.error, 1);
});

test("movement leaves a short trail that fades completely without further events", () => {
  const trail = createLoginPointerTrail();
  trail.record(0, 0, 0);
  trail.update(0);
  assert.ok(trail.strengths.every(value => value === 0));
  trail.record(0.1, 0.2, 40);
  trail.update(40);
  assert.equal(trail.strengths[0], 1);
  trail.update(40 + LOGIN_TRAIL_LIFETIME_MS / 2);
  assert.equal(trail.strengths[0], 0.25);
  trail.update(40 + LOGIN_TRAIL_LIFETIME_MS);
  assert.ok(trail.strengths.every(value => value === 0));
});

test("stationary pointer and high-frequency events cannot accumulate extra glow", () => {
  const trail = createLoginPointerTrail();
  trail.record(0, 0, 0);
  for (let time = 1; time < 32; time++) trail.record(0.1, 0, time);
  trail.update(31);
  assert.ok(trail.strengths.every(value => value === 0));
  trail.record(0.1, 0, 32);
  for (let time = 33; time < 1000; time++) trail.record(0.1, 0, time);
  trail.update(1000);
  assert.ok(trail.strengths.every(value => value === 0));
});

test("leaving resets the anchor without connecting the old and new pointer positions", () => {
  const trail = createLoginPointerTrail();
  trail.record(0, 0, 0);
  trail.record(0.1, 0, 40);
  trail.resetAnchor();
  trail.record(0.8, 0, 80);
  trail.record(0.9, 0, 120);
  assert.ok(Math.abs(trail.segments[4] - 0.8) < 1e-6);
  trail.clear();
  trail.update(121);
  assert.ok(trail.strengths.every(value => value === 0));
  trail.record(-0.8, 0, 160);
  trail.update(160);
  assert.ok(trail.strengths.every(value => value === 0));
});

test("long movement reuses bounded buffers and survives invalid samples", () => {
  const trail = createLoginPointerTrail();
  const segments = trail.segments;
  const strengths = trail.strengths;
  for (let i = 0; i < 500; i++) trail.record(i * 0.002, 0, i * 40);
  trail.record(NaN, Infinity, 20000);
  trail.update(20000);
  assert.equal(trail.segments, segments);
  assert.equal(trail.strengths, strengths);
  assert.equal(segments.length, LOGIN_TRAIL_SLOTS * 4);
  assert.ok(segments.every(Number.isFinite));
  assert.ok(strengths.every(value => value >= 0 && value <= 1));
  trail.update(20000 + LOGIN_TRAIL_LIFETIME_MS);
  assert.ok(strengths.every(value => value === 0));
});
