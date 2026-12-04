// Feature: first-slice, Property 11: SAF-9a — the wake lock is requested, re-requested and its refusal surfaced
//
// SAF-9 (safety.md) and Requirements 19.1 to 19.5: the keeper requests the lock on start (19.1) and on every return
// to visible (19.2), re-requests it when the browser releases it while the tab is visible (19.4), and on a refusal or
// a missing API shows the warning, marks the handle and logs the refusal (19.3); a later success removes the warning
// (19.5). Scripted, as the design asks for Property 11: the behaviour is a device-event sequence, so there is no
// meaningful input space to generate over.
//
// The test reads only wake-lock.ts's state and outputs, never src/log/, so it stays in src/board/ (task 14.7).

import { describe, expect, it } from 'vitest';
import {
  initialWakeLockState,
  stepWakeLock,
  type WakeLockInput,
  type WakeLockOutput,
  type WakeLockState,
} from './wake-lock.ts';

type Recorded = { input: WakeLockInput['kind']; state: WakeLockState; outputs: WakeLockOutput };

// Plays a scripted sequence through the machine and records every step.
function play(script: readonly WakeLockInput['kind'][], from: WakeLockState = initialWakeLockState()): Recorded[] {
  const recorded: Recorded[] = [];
  let state = from;
  for (const kind of script) {
    const step = stepWakeLock(state, { kind } as WakeLockInput);
    state = step.state;
    recorded.push({ input: kind, state: step.state, outputs: step.outputs });
  }
  return recorded;
}

// The steps whose output asks for a request, as indices into the script.
function requestSteps(recorded: readonly Recorded[]): number[] {
  return recorded.flatMap((step, index) => (step.outputs.request ? [index] : []));
}

// The steps whose output asks for a log entry, as indices into the script.
function logSteps(recorded: readonly Recorded[]): number[] {
  return recorded.flatMap((step, index) => (step.outputs.logRefusal ? [index] : []));
}

describe('SAF-9a wake lock is requested, re-requested and its refusal surfaced', () => {
  it('SAF-9 the initial state is idle, visible, with no warning', () => {
    expect(initialWakeLockState()).toEqual({ status: 'idle', visible: true, warning: false });
  });

  it('SAF-9 start requests the lock once, and nothing is warned or logged (19.1)', () => {
    const [start] = play(['start']);
    expect(start?.outputs).toEqual({ request: true, showWarning: false, logRefusal: false });
    expect(start?.state.status).toBe('requesting');
  });

  it('SAF-9 hiding asks for no request and shows no warning; showing asks again (19.2)', () => {
    for (const script of [
      ['start', 'hidden', 'visible'],
      ['start', 'granted', 'hidden', 'visible'],
    ] as const) {
      const recorded = play(script);
      // Only the start and the last show request: the hide never does, and the state after it changes nothing.
      expect(requestSteps(recorded)).toEqual([0, script.length - 1]);
      expect(recorded[script.indexOf('hidden')]?.outputs).toEqual({ request: false, showWarning: false, logRefusal: false });
      expect(recorded.every((step) => !step.state.warning)).toBe(true);
      // No hidden step requests anything.
      expect(recorded.filter((step) => step.input === 'hidden').every((step) => !step.outputs.request)).toBe(true);
    }
  });

  it('SAF-9 a release while visible requests the lock again at once (19.4)', () => {
    const recorded = play(['start', 'granted', 'released']);
    expect(requestSteps(recorded)).toEqual([0, 2]);
    expect(recorded[2]?.state.status).toBe('requesting');
    expect(recorded[2]?.state.visible).toBe(true);
  });

  it('SAF-9 a release while hidden requests nothing, and the next show requests again', () => {
    const recorded = play(['start', 'granted', 'hidden', 'released', 'released']);
    expect(requestSteps(recorded)).toEqual([0]);
    expect(recorded[3]?.outputs.request).toBe(false);
    expect(recorded[4]?.outputs.request).toBe(false);
    expect(recorded[3]?.state.status).toBe('released');
    // Coming back is what asks for it, exactly once.
    const shown = play(['start', 'hidden', 'released', 'visible']);
    expect(requestSteps(shown)).toEqual([0, 3]);
  });

  it('SAF-9 no step requests the lock while the tab is hidden', () => {
    const recorded = play(['start', 'granted', 'hidden', 'released', 'refused', 'hidden', 'unsupported', 'hidden']);
    for (const step of recorded) {
      if (step.input === 'hidden' || !step.state.visible) {
        expect(step.outputs.request).toBe(false);
      }
    }
    // A board opened in a background tab asks for nothing on start; its first show does the asking.
    const background = play(['start', 'visible'], { status: 'idle', visible: false, warning: false });
    expect(requestSteps(background)).toEqual([1]);
    expect(background[0]?.outputs).toEqual({ request: false, showWarning: false, logRefusal: false });
  });

  it('SAF-9 a refusal logs once, shows the warning, and the warning stays on across later steps (19.3)', () => {
    const recorded = play(['start', 'refused', 'hidden', 'visible', 'granted', 'refused', 'refused']);
    // Logged on the refusal steps only: the first refusal and the pair at the end, never on hidden, visible or granted.
    expect(logSteps(recorded)).toEqual([1, 5, 6]);
    // The warning is on from the refusal on: it is still on across hidden and visible below.
    expect(recorded[1]?.outputs.showWarning).toBe(true);
    expect(recorded[2]?.outputs.showWarning).toBe(true);
    expect(recorded[3]?.outputs.showWarning).toBe(true);
    expect(recorded[1]?.state.status).toBe('refused');
  });

  it('SAF-9 an unsupported browser behaves like a refusal: warning on, logged once (19.3)', () => {
    const recorded = play(['start', 'unsupported', 'hidden', 'visible']);
    expect(logSteps(recorded)).toEqual([1]);
    expect(recorded.slice(1).every((step) => step.outputs.showWarning)).toBe(true);
    expect(recorded[1]?.state.status).toBe('unsupported');
  });

  it('SAF-9 a later grant clears the warning and does not log (19.5)', () => {
    const recorded = play(['start', 'refused', 'visible', 'granted', 'hidden']);
    expect(logSteps(recorded)).toEqual([1]);
    expect(recorded[2]?.outputs.showWarning).toBe(true);   // still showing while the new request is out
    expect(recorded[3]?.outputs).toEqual({ request: false, showWarning: false, logRefusal: false });
    expect(recorded[3]?.state.status).toBe('held');
    expect(recorded[4]?.outputs.showWarning).toBe(false);
  });

  it('SAF-9 the fake API hears exactly the outputs the machine asked for: start, show, release, two refusals', () => {
    // A fake navigator.wakeLock: counts calls, and answers with the scripted outcome for each request.
    const answers: readonly ('granted' | 'refused')[] = ['granted', 'refused', 'refused', 'granted'];
    const calls: number[] = [];
    let state = initialWakeLockState();
    const feed = (kind: WakeLockInput['kind']): WakeLockOutput => {
      const step = stepWakeLock(state, { kind } as WakeLockInput);
      state = step.state;
      if (step.outputs.request) {
        const answer = answers[calls.length];
        calls.push(calls.length);
        const answered = stepWakeLock(state, { kind: answer ?? 'refused' });
        state = answered.state;
      }
      return step.outputs;
    };
    // start, granted, hide, show -> refused, show -> refused, hide, show -> granted, release -> granted.
    expect(feed('start').request).toBe(true);
    expect(feed('granted').showWarning).toBe(false);
    expect(feed('hidden').request).toBe(false);
    expect(feed('visible').request).toBe(true);
    expect(feed('hidden').request).toBe(false);
    expect(feed('visible').request).toBe(true);
    expect(feed('hidden').request).toBe(false);
    expect(feed('visible').request).toBe(true);
    expect(state.warning).toBe(false);
    expect(calls).toHaveLength(4);
  });
});
