// Feature: camera-calibration, Property C1: CAM-2a — the camera state machine never surprises
//
// Requirements 3 and 15 (CAM-1 to CAM-3), as the ICU nurse's review amended them. Over sequences of camera inputs
// (start, grant, each failure, stop, start again, care on and off, ticks at random times), replayed through
// camera-states.ts: the state matches an independent oracle; a retry is scheduled only for no-camera, busy and lost,
// never for denied, off or during care; the backoff walks 5 s, 15 s, 60 s and then stops; Stop camera clears every
// schedule and ends the track; and the nurse's own request is the only other thing that asks for the camera.
//
// The oracle tracks the same rules in their simplest form, without reading the machine's fields for its answers.
// fast-check runs 200 times and prints the seed on failure. Counterexamples become named regressions and a row in
// docs/evidence/counterexamples.md. Pure: no DOM, no clock. Imports only copy/ and this folder.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CAMERA_RETRY_STATES, initialCameraMachine, RETRY_BACKOFF_MS, stepCamera } from './camera-states.ts';
import type { CameraInput, CameraMachine } from './camera-states.ts';
import type { CameraState } from '../copy/index.ts';

const T0 = 1_000_000;   // an arbitrary "now"; the machine only reads differences

/** A scripted run: feeds the inputs in order and returns the machine after the last one. */
function final(inputs: readonly CameraInput[]): CameraMachine {
  const states = run(inputs);
  const last = states[states.length - 1];
  if (last === undefined) throw new Error('no inputs');
  return last;
}

/** A scripted run, step by step: the machine after each input. */
function run(inputs: readonly CameraInput[], start: CameraMachine = initialCameraMachine()): CameraMachine[] {
  const out: CameraMachine[] = [];
  let machine = start;
  for (const input of inputs) {
    machine = stepCamera(machine, input).state;
    out.push(machine);
  }
  return out;
}

describe('CAM-2: the camera state machine, rule by rule', () => {
  it('CAM-1: nothing asks for the camera before the nurse does', () => {
    const { state, outputs } = stepCamera(initialCameraMachine(), { kind: 'tick', nowMs: T0 });
    expect(state.state).toBe('not-asked');
    expect(outputs.request).toBe(false);
  });

  it("CAM-1, 3.1: the nurse's request asks for the camera once, and a grant turns it on", () => {
    const asked = stepCamera(initialCameraMachine(), { kind: 'request' });
    expect(asked.outputs.request).toBe(true);
    expect(asked.state.nurseStarted).toBe(true);
    const on = stepCamera(asked.state, { kind: 'granted' });
    expect(on.state.state).toBe('on');
    expect(on.outputs).toEqual({ request: false, retry: false, stopTrack: false });
  });

  it('CAM-3, 3.2: each failure maps to its own state', () => {
    expect(stepCamera(initialCameraMachine(), { kind: 'denied' }).state.state).toBe('denied');
    expect(stepCamera(initialCameraMachine(), { kind: 'no-camera', nowMs: T0 }).state.state).toBe('no-camera');
    expect(stepCamera(initialCameraMachine(), { kind: 'busy', nowMs: T0 }).state.state).toBe('busy');
    expect(stepCamera(initialCameraMachine(), { kind: 'lost', nowMs: T0 }).state.state).toBe('lost');
  });

  it('CAM-3, 3.8: denied never schedules a retry, however long the nurse waits', () => {
    const denied = stepCamera(initialCameraMachine(), { kind: 'denied' }).state;
    expect(denied.nextRetryAtMs).toBeNull();
    for (let t = 0; t <= 120_000; t += 5000) {
      expect(stepCamera(denied, { kind: 'tick', nowMs: T0 + t }).outputs.request).toBe(false);
    }
    expect(denied.state).toBe('denied');
  });

  it('CAM-3, 3.3: no camera retries at 5 s, 15 s and 60 s, then stops', () => {
    const failed = final([{ kind: 'request' }, { kind: 'no-camera', nowMs: T0 }]);
    expect(failed.nextRetryAtMs).toBe(T0 + (RETRY_BACKOFF_MS[0] ?? -1));

    // Each retry fails again; each failure moves to the next step of the backoff.
    const waits: number[] = [];
    let machine = failed;
    let now = T0;
    for (let i = 0; i < RETRY_BACKOFF_MS.length; i++) {
      const dueAt = machine.nextRetryAtMs;
      if (dueAt === null) throw new Error('a retry should be scheduled');
      waits.push(dueAt - now);
      expect(stepCamera(machine, { kind: 'tick', nowMs: dueAt - 1 }).outputs.retry).toBe(false);
      const fired = stepCamera(machine, { kind: 'tick', nowMs: dueAt });
      expect(fired.outputs).toEqual({ request: true, retry: true, stopTrack: false });
      now = dueAt;
      machine = stepCamera(fired.state, { kind: 'no-camera', nowMs: now }).state;
    }
    expect(waits).toEqual([...RETRY_BACKOFF_MS]);
    expect(machine.nextRetryAtMs).toBeNull();
    expect(stepCamera(machine, { kind: 'tick', nowMs: now + 3_600_000 }).outputs.request).toBe(false);
  });

  it('CAM-3, 3.3: a retry that succeeds turns the camera on and resets the backoff', () => {
    const failed = final([{ kind: 'request' }, { kind: 'busy', nowMs: T0 }]);
    const fired = stepCamera(failed, { kind: 'tick', nowMs: T0 + 5000 }).state;
    const on = stepCamera(fired, { kind: 'granted' }).state;
    expect(on.state).toBe('on');
    // The next failure starts again at the first step.
    expect(stepCamera(on, { kind: 'busy', nowMs: T0 + 9000 }).state.nextRetryAtMs).toBe(T0 + 9000 + 5000);
  });

  it('CAM-1, 15.2, 15.3: Stop camera ends the track, keeps the session, and clears every retry', () => {
    const on = final([{ kind: 'request' }, { kind: 'granted' }]);
    const stopped = stepCamera(on, { kind: 'stop' });
    expect(stopped.outputs.stopTrack).toBe(true);
    expect(stopped.state.state).toBe('off');
    expect(stopped.state.nurseStarted).toBe(true);
    expect(stepCamera(stopped.state, { kind: 'tick', nowMs: T0 + 3_600_000 }).outputs.request).toBe(false);

    // Stopping from a failed state ends no track (there is none) and still cancels the retry.
    const failed = final([{ kind: 'request' }, { kind: 'lost', nowMs: T0 }]);
    const stoppedFromFailure = stepCamera(failed, { kind: 'stop' });
    expect(stoppedFromFailure.outputs.stopTrack).toBe(false);
    expect(stoppedFromFailure.state.nextRetryAtMs).toBeNull();
  });

  it('CAM-3, 15.3: care holds a scheduled retry and lets it resume with the wait it had left', () => {
    const failed = final([{ kind: 'request' }, { kind: 'lost', nowMs: T0 }]);
    // 2 s into a 5 s wait, care starts: no retry fires while care holds, however long it lasts.
    const care = stepCamera(failed, { kind: 'care-on', nowMs: T0 + 2000 }).state;
    for (let t = 3000; t <= 600_000; t += 1000) {
      expect(stepCamera(care, { kind: 'tick', nowMs: T0 + t }).outputs.request).toBe(false);
    }
    // Care ends 10 minutes later: the retry is due 3 s after that, the wait it had left.
    const after = stepCamera(care, { kind: 'care-off', nowMs: T0 + 600_000 }).state;
    expect(after.nextRetryAtMs).toBe(T0 + 600_000 + 3000);
    expect(stepCamera(after, { kind: 'tick', nowMs: T0 + 600_000 + 2999 }).outputs.retry).toBe(false);
    expect(stepCamera(after, { kind: 'tick', nowMs: T0 + 600_000 + 3000 }).outputs.retry).toBe(true);
  });

  it("CAM-1, 3.3: the nurse's own request supersedes a scheduled retry", () => {
    const failed = final([{ kind: 'request' }, { kind: 'no-camera', nowMs: T0 }]);
    const asked = stepCamera(failed, { kind: 'request' });
    expect(asked.outputs.request).toBe(true);
    expect(asked.state.nextRetryAtMs).toBeNull();
  });

  it("CAM-2a regression (the property's rare seed, found again at task 10): a denial after two retries does not spend the third", () => {
    // Busy, two retries fired (5 s, then 15 s), then the permission is denied answering nothing that was asked: the
    // schedule clears. A failure after that still has one retry left, the 60 s one. The machine used to count the
    // third step as scheduled and call the backoff spent, so no retry ever came.
    const two = final([
      { kind: 'request' }, { kind: 'busy', nowMs: T0 },
      { kind: 'tick', nowMs: T0 + 5000 }, { kind: 'busy', nowMs: T0 + 5000 },
      { kind: 'tick', nowMs: T0 + 20_000 }, { kind: 'busy', nowMs: T0 + 20_000 },
    ]);
    expect(two.retryIndex).toBe(2);
    expect(two.nextRetryAtMs).toBe(T0 + 80_000);
    const denied = stepCamera(two, { kind: 'denied' }).state;
    expect(denied.nextRetryAtMs).toBeNull();
    expect(denied.retryIndex).toBe(2);
    const failed = stepCamera(denied, { kind: 'busy', nowMs: T0 + 21_000 }).state;
    expect(failed.nextRetryAtMs).toBe(T0 + 21_000 + 60_000);
    const third = stepCamera(failed, { kind: 'tick', nowMs: T0 + 81_000 }).state;
    expect(third.retryIndex).toBe(3);
    // Now the backoff is spent: the failure answering the third retry schedules nothing.
    expect(stepCamera(third, { kind: 'busy', nowMs: T0 + 81_000 }).state.nextRetryAtMs).toBeNull();
  });
});

// ---- The property ------------------------------------------------------------------------------------------

const STEPS = RETRY_BACKOFF_MS.length;
const KINDS = ['request', 'granted', 'denied', 'no-camera', 'busy', 'lost', 'stop', 'tick', 'care-on', 'care-off'] as const;
type Kind = (typeof KINDS)[number];

/** One generated step: what happens, and how long after the step before it. Time never runs backwards. */
const stepArb: fc.Arbitrary<{ readonly kind: Kind; readonly dtMs: number }> = fc.record({
  kind: fc.constantFrom(...KINDS),
  dtMs: fc.nat({ max: 70_000 }),
});

function toInput(kind: Kind, nowMs: number): CameraInput {
  switch (kind) {
    case 'request': return { kind: 'request' };
    case 'granted': return { kind: 'granted' };
    case 'denied': return { kind: 'denied' };
    case 'no-camera': return { kind: 'no-camera', nowMs };
    case 'busy': return { kind: 'busy', nowMs };
    case 'lost': return { kind: 'lost', nowMs };
    case 'stop': return { kind: 'stop' };
    case 'tick': return { kind: 'tick', nowMs };
    case 'care-on': return { kind: 'care-on', nowMs };
    case 'care-off': return { kind: 'care-off', nowMs };
  }
}

/** The rules of Requirement 3 and 15, written as a plain model of the waits. */
type Oracle = {
  state: CameraState;
  nurseStarted: boolean;
  care: boolean;
  /** When the next retry is due; null when none is scheduled. */
  nextDueMs: number | null;
  /** The wait left on a scheduled retry while care holds it. */
  remainingMs: number;
  /** Retries that have not fired yet in the current backoff. */
  retriesLeft: number;
};

function oracleStep(o: Oracle, kind: Kind, nowMs: number): { oracle: Oracle; fired: boolean } {
  const next: Oracle = { ...o };
  let fired = false;
  switch (kind) {
    case 'request':
      next.nurseStarted = true;
      next.nextDueMs = null;
      next.remainingMs = 0;
      next.retriesLeft = STEPS;
      break;
    case 'granted':
      next.state = 'on';
      next.nurseStarted = true;
      next.nextDueMs = null;
      next.remainingMs = 0;
      next.retriesLeft = STEPS;
      break;
    case 'denied':
      next.state = 'denied';
      next.nextDueMs = null;
      next.remainingMs = 0;
      break;
    case 'no-camera':
    case 'busy':
    case 'lost': {
      next.state = kind;
      if (next.nextDueMs === null && next.retriesLeft > 0) {
        // A failure with nothing waiting schedules the backoff's next step that has not fired; the first failure's
        // is the first step. A denial in between clears the schedule but does not spend the retries left.
        const wait = RETRY_BACKOFF_MS[STEPS - next.retriesLeft] ?? 0;
        next.nextDueMs = nowMs + wait;
        if (next.care) next.remainingMs = wait;
      }
      break;
    }
    case 'tick':
      if (next.nextDueMs !== null && !next.care && nowMs >= next.nextDueMs) {
        fired = true;
        next.retriesLeft -= 1;
        const wait = RETRY_BACKOFF_MS[STEPS - next.retriesLeft];
        next.nextDueMs = next.retriesLeft > 0 && wait !== undefined ? nowMs + wait : null;
      }
      break;
    case 'stop':
      next.state = 'off';
      next.nextDueMs = null;
      next.remainingMs = 0;
      next.retriesLeft = STEPS;
      break;
    case 'care-on':
      next.care = true;
      next.remainingMs = next.nextDueMs === null ? 0 : Math.max(0, next.nextDueMs - nowMs);
      break;
    case 'care-off':
      next.care = false;
      if (next.nextDueMs !== null) next.nextDueMs = nowMs + next.remainingMs;
      next.remainingMs = 0;
      break;
  }
  return { oracle: next, fired };
}

describe('Property C1: CAM-2a — the camera state machine never surprises', () => {
  it('CAM-2a: over random input sequences at random times, the state, the retry schedule and every request match the rules', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 40 }), (steps) => {
        let machine = initialCameraMachine();
        let oracle: Oracle = {
          state: 'not-asked', nurseStarted: false, care: false, nextDueMs: null, remainingMs: 0, retriesLeft: STEPS,
        };
        let nowMs = T0;
        for (const { kind, dtMs } of steps) {
          nowMs += dtMs;
          const before = machine;
          const { state, outputs } = stepCamera(machine, toInput(kind, nowMs));
          const { oracle: nextOracle, fired } = oracleStep(oracle, kind, nowMs);
          oracle = nextOracle;
          machine = state;
          const where = `${kind} at +${nowMs - T0} ms`;

          expect(state.state, `state after ${where}`).toBe(oracle.state);
          expect(state.nurseStarted, `nurseStarted after ${where}`).toBe(oracle.nurseStarted);
          expect(state.care, `care after ${where}`).toBe(oracle.care);
          // A retry is due exactly when the rules say, at the time they say.
          expect(state.nextRetryAtMs, `next retry after ${where}`).toBe(oracle.nextDueMs);
          expect(state.retryIndex).toBeGreaterThanOrEqual(0);
          expect(state.retryIndex).toBeLessThanOrEqual(STEPS);
          // Only the nurse's request, or a retry that is due and not held by care, asks for the camera.
          if (kind === 'request') {
            expect(outputs.request, `request after ${where}`).toBe(true);
            expect(outputs.retry).toBe(false);
          } else if (kind === 'tick') {
            expect(outputs.retry, `retry after ${where}`).toBe(fired);
            expect(outputs.request, `request after ${where}`).toBe(fired);
          } else {
            expect(outputs.request, `request after ${where}`).toBe(false);
            expect(outputs.retry, `retry after ${where}`).toBe(false);
          }
          // A retry is scheduled only for the states that retry on their own, never for denied or off.
          if (state.nextRetryAtMs !== null) expect(CAMERA_RETRY_STATES, `retrying from ${where}`).toContain(state.state);
          // Stop camera ends a track only when one was on, and never asks for the camera.
          if (kind === 'stop') {
            expect(outputs.stopTrack, `stopTrack after ${where}`).toBe(before.state === 'on');
            expect(outputs.request).toBe(false);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it('CAM-2a regression (scripted, found by the rule tests at task 2): the last retry\'s failure does not restart the backoff', () => {
    // 5 s, 15 s and 60 s after a no-camera failure, each retry fails; the fourth request must never come.
    const inputs: CameraInput[] = [{ kind: 'request' }, { kind: 'no-camera', nowMs: T0 }];
    let machine = final(inputs);
    for (let i = 0; i < STEPS; i++) {
      const dueAt = machine.nextRetryAtMs;
      if (dueAt === null) throw new Error('a retry should be scheduled');
      const fired = stepCamera(machine, { kind: 'tick', nowMs: dueAt }).state;
      machine = stepCamera(fired, { kind: 'no-camera', nowMs: dueAt }).state;
    }
    expect(machine.nextRetryAtMs).toBeNull();
    expect(stepCamera(machine, { kind: 'tick', nowMs: T0 + 3_600_000 }).outputs.request).toBe(false);
    // Only the nurse restarts it.
    expect(stepCamera(machine, { kind: 'request' }).outputs.request).toBe(true);
  });
});
