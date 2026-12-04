// SAF-2, ATT-2 and GT-7g (counterexamples.md): an accidental dwell on CAN'T BREATHE or CALL opened a Confirm_Offer that stayed open while the head went
// on to other Targets and came back to rest between them. The ghost trial's patient 32, aiming at PAIN on Level 2 at minute 8 of an Active_Use_Run,
// selected CAN'T BREATHE; eleven seconds later, aiming at MOUTH DRY, a dwell on the Confirm_Target (which covers the right end of that row) started an
// Alert the patient never meant. A head that comes back to rest now closes the offer as not confirmed and the nurse is told. There is still no time limit.
import { describe, expect, it } from 'vitest';
import { engineConfigFor } from '../board/sim-runner.ts';
import { REFERENCE_WIDTH_UNITS, shownTargetIds, targetRect } from '../board/layout.ts';
import { DEFAULT_DWELL_MS, initialEngineState, step } from './engine.ts';
import type { ActiveTarget, EngineEnv, EngineEvent, EngineState } from './types.ts';

const W = REFERENCE_WIDTH_UNITS;
const config = engineConfigFor(W, DEFAULT_DWELL_MS);
const env: EngineEnv = { tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true };

const active = (confirmShown: string | null): ActiveTarget[] => {
  // The open offer's Confirm_Target is listed first, as the screen model lists it: it is drawn over the Targets it covers.
  const ids = [...(confirmShown === null ? [] : [confirmShown]), ...shownTargetIds(2, 1)];
  return ids.flatMap((id) => {
    const rect = targetRect(id as never, W);
    return rect === undefined ? [] : [{ id, rect, chargeable: true } as ActiveTarget];
  });
};

const centre = (id: string): { x: number; y: number } => {
  const r = targetRect(id as never, W);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
};

function run(script: { id: string | 'rest'; ms: number }[]): { events: EngineEvent[]; state: EngineState } {
  let state = initialEngineState();
  const events: EngineEvent[] = [];
  let t = 0;
  for (const seg of script) {
    const until = t + seg.ms;
    for (; t < until; t += 33) {
      const pos = seg.id === 'rest' ? { x: W / 2, y: 50 } : centre(seg.id);
      const shown = state.confirm === null ? null : state.confirm.urgent === 'call' ? 'confirm-call' : 'confirm-cant-breathe';
      const result = step(state, { tMs: t, position: pos, pose: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, source: 'demo' }, active(shown), config, env);
      state = result.state;
      events.push(...result.events);
    }
  }
  return { events, state };
}

describe('SAF-2, GT-7g an open Confirm_Offer closes when the head comes back to rest', () => {
  it('GT-7g regression (seed 32, Level 2): CAN\'T BREATHE selected by accident, the head returns to rest, then a dwell on the covering Confirm_Target: no Alert', () => {
    const { events } = run([
      { id: 'rest', ms: 1000 },
      { id: 'cant-breathe', ms: 1800 },         // the accidental Selection: the offer opens
      { id: 'rest', ms: 1200 },                 // the head goes back to rest between aims
      { id: 'confirm-cant-breathe', ms: 2200 }, // a later dwell on the Confirm_Target, which covers other Targets
    ]);
    expect(events.some((e) => e.kind === 'confirm-open')).toBe(true);
    expect(events.filter((e) => e.kind === 'alert-start')).toEqual([]);
    expect(events.some((e) => e.kind === 'speak')).toBe(false);
    expect(events.some((e) => e.kind === 'confirm-close' && !e.confirmed)).toBe(true);
    expect(events.some((e) => e.kind === 'unconfirmed')).toBe(true);
  });

  it('SAF-2: a deliberate call still goes through: CALL, a move straight to the Confirm_Target, an Alert', () => {
    const { events } = run([
      { id: 'rest', ms: 1000 },
      { id: 'call', ms: 1800 },
      { id: 'confirm-call', ms: 2200 },
    ]);
    expect(events.some((e) => e.kind === 'confirm-open')).toBe(true);
    expect(events.some((e) => e.kind === 'alert-start' && e.urgent === 'call')).toBe(true);
  });

  it('ATT-2: there is no time limit: a head that hovers outside the Rest_Zone for 6 s before the confirm still confirms', () => {
    const { events } = run([
      { id: 'rest', ms: 1000 },
      { id: 'call', ms: 1800 },
      { id: 'yes', ms: 0 },
      { id: 'call', ms: 6000 },                 // pointing at CALL again, a patient taking their time (a re-hold of the same Target selects nothing)
      { id: 'confirm-call', ms: 2200 },
    ]);
    expect(events.some((e) => e.kind === 'alert-start' && e.urgent === 'call')).toBe(true);
  });

  it('GT-7g: once the offer has closed at rest, the Targets the Confirm_Target covered charge again', () => {
    const { events, state } = run([
      { id: 'rest', ms: 500 },
      { id: 'cant-breathe', ms: 1800 },
      { id: 'rest', ms: 1500 },
      { id: 'mouth-dry', ms: 2000 },
    ]);
    expect(state.confirm).toBeNull();
    expect(events.some((e) => e.kind === 'selection' && e.id === 'mouth-dry')).toBe(true);
    expect(events.filter((e) => e.kind === 'alert-start')).toEqual([]);
  });

  it('SAF-4: a brief pass through the Rest_Zone shorter than the offer rest-close does not close the offer', () => {
    const { events } = run([
      { id: 'rest', ms: 500 },
      { id: 'call', ms: 1800 },
      { id: 'rest', ms: 100 },
      { id: 'confirm-call', ms: 2200 },
    ]);
    expect(events.some((e) => e.kind === 'alert-start' && e.urgent === 'call')).toBe(true);
  });

  it('GT-7i: a rest longer than the offer rest-close closes it, even between an urgent and its confirm', () => {
    const { events, state } = run([
      { id: 'rest', ms: 500 },
      { id: 'call', ms: 1800 },
      { id: 'rest', ms: 300 },
      { id: 'confirm-call', ms: 2200 },
    ]);
    expect(state.confirm).toBeNull();
    expect(events.some((e) => e.kind === 'confirm-close' && e.urgent === 'call' && e.confirmed === false)).toBe(true);
    expect(events.some((e) => e.kind === 'alert-start')).toBe(false);
  });
});
