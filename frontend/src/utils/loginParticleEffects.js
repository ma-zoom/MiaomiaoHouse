export const LOGIN_EXIT_DURATION_MS = 520;
export const LOGIN_ERROR_DURATION_MS = 1800;
export const LOGIN_PENDING_DELAY_MS = 150;
export const LOGIN_TRAIL_SLOTS = 16;
export const LOGIN_TRAIL_LIFETIME_MS = 600;
const TRAIL_SAMPLE_INTERVAL_MS = 32;

function smoothProgress(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

// Absolute scale keeps request feedback from multiplying the existing hover enlargement.
export function createLoginParticleFeedback() {
  let pendingStartedAt = null;
  let errorStartedAt = null;
  let pendingScale = 1.45;
  const state = { pending: 0, error: 0, scale: 1 };

  function update({ now, dt, submitting = false, failed = false, succeeded = false, hoverScale = 1, reduceMotion = false }) {
    const waiting = submitting && !failed && !succeeded;
    const error = failed && !succeeded;
    if (!waiting) pendingStartedAt = null;
    else if (pendingStartedAt === null) pendingStartedAt = now;
    if (!error) errorStartedAt = null;
    else if (errorStartedAt === null) errorStartedAt = now;

    const pendingElapsed = pendingStartedAt === null ? 0 : Math.max(0, now - pendingStartedAt - LOGIN_PENDING_DELAY_MS);
    const targetPending = waiting && pendingElapsed > 0 ? 1 : 0;
    state.pending += (targetPending - state.pending) * (1 - Math.exp(-Math.max(0, dt) / 0.18));
    if (Math.abs(targetPending - state.pending) < 0.001) state.pending = targetPending;

    const errorElapsed = errorStartedAt === null ? 0 : Math.max(0, now - errorStartedAt);
    state.error = !error ? 0 : errorElapsed < 250
      ? smoothProgress(errorElapsed / 250)
      : 1 - smoothProgress((errorElapsed - 900) / (LOGIN_ERROR_DURATION_MS - 900));

    // Preserve the last breath size while its color/size layer fades out.
    if (waiting) pendingScale = 1.525 - 0.075 * Math.cos(pendingElapsed * Math.PI * 2 / 2400);
    const waitingScale = hoverScale + (pendingScale - hoverScale) * state.pending;
    state.scale = reduceMotion ? hoverScale : waitingScale + (2 - waitingScale) * state.error;
    return state;
  }

  return { update };
}

// Reuse fixed buffers: pointer events never grow the trail or allocate GPU data.
export function createLoginPointerTrail() {
  const segments = new Float32Array(LOGIN_TRAIL_SLOTS * 4);
  const strengths = new Float32Array(LOGIN_TRAIL_SLOTS);
  const createdAt = new Float64Array(LOGIN_TRAIL_SLOTS).fill(-Infinity);
  let nextSlot = 0;
  let anchor = null;

  function record(x, y, now) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(now)) return;
    if (!anchor) {
      anchor = { x, y, time: now };
      return;
    }
    if (now - anchor.time < TRAIL_SAMPLE_INTERVAL_MS || Math.hypot(x - anchor.x, y - anchor.y) < 0.0008) return;
    const offset = nextSlot * 4;
    segments[offset] = anchor.x;
    segments[offset + 1] = anchor.y;
    segments[offset + 2] = x;
    segments[offset + 3] = y;
    createdAt[nextSlot] = now;
    nextSlot = (nextSlot + 1) % LOGIN_TRAIL_SLOTS;
    anchor.x = x;
    anchor.y = y;
    anchor.time = now;
  }

  function update(now) {
    for (let i = 0; i < LOGIN_TRAIL_SLOTS; i++) {
      const remaining = Math.max(0, 1 - Math.max(0, now - createdAt[i]) / LOGIN_TRAIL_LIFETIME_MS);
      strengths[i] = remaining * remaining;
    }
  }

  function resetAnchor() {
    anchor = null;
  }

  function clear() {
    resetAnchor();
    createdAt.fill(-Infinity);
    strengths.fill(0);
    nextSlot = 0;
  }

  return { segments, strengths, record, update, resetAnchor, clear };
}
