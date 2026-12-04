// Regression for the SAF-2 check in simulation-runs.test.ts (task 11.8).
//
// The slow-drift Active_Use_Run at Level 2 and Level 3 (default Dwell_Time, the profile's own seed) raised one
// CAN'T BREATHE alert each. The pointer selected CAN'T BREATHE (its Confirm_Offer opened), made no other selection,
// then selected confirm-cant-breathe. The engine follows SAF-2 for that chain, so the alert is allowed. The earlier
// assertion (no alert in an active run) was wrong, and the rule was restated there. These tests pin the traces.
//
// Updated for spec camera-calibration (Requirement 17, Head_Parked): an offer left for 8 s outside the Rest_Zone
// with no Selection closes as not confirmed. At Level 2 the drifting pointer reaches the confirm 3.7 s after selecting
// CAN'T BREATHE, so that alert still stands and is still a real confirm under SAF-2.
//
// Updated at spec ghost-trial (GT-7g): the head coming back to rest now closes an open offer. At Level 3 it does so at
// 158.9 s, 10.4 s before the park used to, so that run raises no alert at all.

import { describe, expect, it } from 'vitest';
import { GHOST_PROFILES } from '../sim/profiles.ts';
import type { EngineEvent } from '../selection/types.ts';
import { activeUseTrace, unconfirmedAlertStarts } from './sim-runner.ts';

function slowDrift() {
  const profile = GHOST_PROFILES.find((p) => p.name === 'slow-drift');
  if (profile === undefined) throw new Error('slow-drift profile is missing');
  return profile;
}

function indexOfAlert(events: readonly EngineEvent[]): number {
  return events.findIndex((e) => e.kind === 'alert-start');
}

describe('SAF-2 regression: slow-drift Active_Use_Run alerts follow their own confirm', () => {
  it('SAF-2 regression (slow-drift, Level 2, profile seed): CAN\'T BREATHE opens at 73.9 s and its confirm is selected at 77.5 s, which raises one alert', () => {
    const profile = slowDrift();
    const { trace } = activeUseTrace(profile, profile.seed, { level: 2, minutes: 10 });
    const at = indexOfAlert(trace.events);
    expect(at).toBeGreaterThan(2);
    expect(trace.events[at]).toEqual({ kind: 'alert-start', urgent: 'cant-breathe', tMs: 77500 });
    expect(trace.events[at - 2]).toEqual({ kind: 'selection', id: 'confirm-cant-breathe', tMs: 77500 });
    expect(trace.events[at - 1]).toEqual({ kind: 'confirm-close', urgent: 'cant-breathe', confirmed: true, tMs: 77500 });
    expect(trace.events).toContainEqual({ kind: 'confirm-open', urgent: 'cant-breathe', tMs: 73900 });
    expect(unconfirmedAlertStarts(trace.events)).toBe(0);
  });

  it("SAF-2 regression (slow-drift, Level 3, profile seed): CAN'T BREATHE opens at 257.5 s, the head's return to rest closes it as not confirmed at 265.5 s, and no alert follows", () => {
    const profile = slowDrift();
    const { trace } = activeUseTrace(profile, profile.seed, { level: 3, minutes: 10 });
    const opened = trace.events.findIndex((e) => e.kind === 'confirm-open');
    expect(opened).toBeGreaterThan(0);
    // The times follow the Candlelight layout: spec 6 moved the Level 2 and 3 targets, and the drifting ghost meets
    // CAN'T BREATHE where it now sits. The safety shape is what the test pins: open, then rest, then closed as not
    // confirmed by the offer's own rest-close (GT-7i, 150 ms) — no confirm selection, no alert, no speech.
    expect(trace.events[opened - 1]).toEqual({ kind: 'selection', id: 'cant-breathe', tMs: 257500 });
    expect(trace.events[opened]).toEqual({ kind: 'confirm-open', urgent: 'cant-breathe', tMs: 257500 });
    expect(trace.events).toContainEqual({ kind: 'confirm-close', urgent: 'cant-breathe', confirmed: false, tMs: 265500 });
    expect(trace.events).toContainEqual({ kind: 'unconfirmed', urgent: 'cant-breathe', selectedMs: 257500 });
    expect(trace.events.some((e) => e.kind === 'selection' && e.id === 'confirm-cant-breathe')).toBe(false);
    expect(trace.events.some((e) => e.kind === 'alert-start')).toBe(false);
    expect(trace.events.some((e) => e.kind === 'speak' && e.textKey === 'cant-breathe')).toBe(false);
    expect(unconfirmedAlertStarts(trace.events)).toBe(0);
  });

  it('SAF-2 regression control: the check flags an alert whose confirm-close is missing from the trace', () => {
    const profile = slowDrift();
    const { trace } = activeUseTrace(profile, profile.seed, { level: 2, minutes: 10 });
    const at = indexOfAlert(trace.events);
    const withoutClose = trace.events.filter((_, i) => i !== at - 1);
    expect(unconfirmedAlertStarts(withoutClose)).toBe(1);
  });
});

describe('SAF-2 regression: the check is not vacuous', () => {
  it('SAF-2 control: an alert-start with no selection before it is counted', () => {
    const events: EngineEvent[] = [{ kind: 'alert-start', urgent: 'call', tMs: 0 }];
    expect(unconfirmedAlertStarts(events)).toBe(1);
  });
});
