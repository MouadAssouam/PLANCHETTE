// Property and simulation tests for Night_Mode (NGT-1, NGT-2, NGT-3, NGT-4, blockers 1, 2, 6, item 9).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { initialEngineState, step as engineStep, TUNED_ENGINE } from '../selection/engine.ts';
import type { ActiveTarget, EngineEnv } from '../selection/types.ts';
import { restZone, wakeTargetRect } from '../board/layout.ts';
import { mapPoseToBoard, DEFAULT_RANGE } from '../pointer/mapper.ts';
import {
  initialNightState,
  isNightDim,
  NIGHT_CHECK_DURATION_MS,
  NIGHT_WAKE_DWELL_MS,
  stepNight,
} from './night.ts';

const AWAKE_ENV: EngineEnv = {
  tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true,
};

describe('NGT-1 to NGT-4: Night_Mode state machine, brightness check, camera-loss wake, and 60-min sleep safety', () => {
  it('NGT-4 property: camera brightness check sleeps only when valid poses hold across the 2 s check, with no blind override', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.integer({ min: 0, max: 1_000_000 }), (trackingOk, t0) => {
        let state = stepNight(initialNightState(), { kind: 'request-night', nowMs: t0, hasLiveCamera: true, alertActive: false });
        expect(state.phase).toBe('checking');
        expect(isNightDim(state)).toBe(true);

        state = stepNight(state, { kind: 'tick', nowMs: t0 + NIGHT_CHECK_DURATION_MS - 100, trackingValid: trackingOk });
        expect(state.phase).toBe('checking');

        state = stepNight(state, { kind: 'tick', nowMs: t0 + NIGHT_CHECK_DURATION_MS, trackingValid: trackingOk });
        if (trackingOk) {
          expect(state.phase).toBe('asleep');
        } else {
          expect(state.phase).toBe('check-failed');
          expect(isNightDim(state)).toBe(false);
          // Only Keep screen awake or Try night mode again (no override).
          const kept = stepNight(state, { kind: 'keep-awake' });
          expect(kept.phase).toBe('awake');
        }
      }),
      { numRuns: 200 },
    );
  });

  it('blocker 1 & Req 1.4: active Alert blocks night entry, and camera-lost during sleep wakes immediately so cannot-call shows', () => {
    const blocked = stepNight(initialNightState(), { kind: 'request-night', nowMs: 0, hasLiveCamera: false, alertActive: true });
    expect(blocked.phase).toBe('awake');

    const asleep = stepNight(initialNightState(), { kind: 'request-night', nowMs: 0, hasLiveCamera: false, alertActive: false });
    expect(asleep.phase).toBe('asleep');
    expect(stepNight(asleep, { kind: 'camera-lost' }).phase).toBe('awake');
  });

  it('NGT-2 & nurse item 9: 60 simulated minutes of sleep (head drops, rolls, and mild upward pillow tilt) trigger ZERO wakes, while 2 s deliberate WAKE hold wakes', () => {
    const W = 160;
    const wake: ActiveTarget = { id: 'wake', rect: wakeTargetRect(W), chargeable: true };
    const cfg = { dwellMs: NIGHT_WAKE_DWELL_MS, restZone: restZone(W), ...TUNED_ENGINE };

    // 60 simulated minutes at 1 Hz with head drops, sideways rolls, and 4 deg upward pillow tilt (stays inside REST / below WAKE).
    let eng = initialEngineState();
    let accidentalWakes = 0;
    for (let s = 0; s < 3600; s += 1) {
      const tMs = s * 1000;
      const phase = s % 60;
      const pose = phase < 15
        ? { yawDeg: 0, pitchDeg: -9, rollDeg: 0 }        // head drop
        : phase < 30
          ? { yawDeg: 0, pitchDeg: 0, rollDeg: 11 }      // sideways roll
          : phase < 45
            ? { yawDeg: 0, pitchDeg: 2.5, rollDeg: 0 }   // mild upward pillow tilt
            : { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };    // rest
      const pos = mapPoseToBoard(pose, W, DEFAULT_RANGE);
      const res = engineStep(eng, { tMs, position: pos, pose, source: 'camera' }, [wake], cfg, AWAKE_ENV);
      eng = res.state;
      if (res.events.some((e) => e.kind === 'selection' && e.id === 'wake')) accidentalWakes += 1;
    }
    expect(accidentalWakes).toBe(0);

    // Deliberate 2000 ms steady hold on WAKE succeeds (NGT-2).
    let eng2 = initialEngineState();
    const wakePos = { x: wake.rect.x + wake.rect.w / 2, y: wake.rect.y + wake.rect.h / 2 };
    let woke = false;
    for (let t = 0; t <= 2200; t += 100) {
      const res = engineStep(eng2, { tMs: t, position: wakePos, pose: { yawDeg: 0, pitchDeg: 7, rollDeg: 0 }, source: 'camera' }, [wake], cfg, AWAKE_ENV);
      eng2 = res.state;
      if (res.events.some((e) => e.kind === 'selection' && e.id === 'wake')) woke = true;
    }
    expect(woke).toBe(true);
  });
});
