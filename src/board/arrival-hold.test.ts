// Spec 3, Orientation_Card amendment: when the card closes, the Target under the pointer waits until the
// pointer has left it.
//
// The card's OK sits where NO is on the Board (layout.ts). Every pointer that dismissed the card by holding OK is still
// resting on that spot when the Board appears, so NO charged at once and was selected one dwell later: an answer the
// patient never gave. It was measured on the candlelight-costume demo link: a pointer that lingers 2.5 s on OK's spot
// after the card closes makes the slip say "No."; 0.7 s does not.
//
// Proven here over the real buildScreen() and the real engine, with the control the finding was measured against: the
// same pointer resting on NO with no hold selects it.

import { describe, expect, it } from 'vitest';
import { DEFAULT_DWELL_MS, initialEngineState, step as engineStep, TUNED_ENGINE } from '../selection/engine.ts';
import { pointInRect } from '../selection/geometry.ts';
import type { ActiveTarget, EngineEnv, EngineState } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import {
  arrivedHold, buildScreen, EMPTY_STRIP, nextArrivalHold, NO_PAUSE_MESSAGE, type ArrivalHold,
} from './model.ts';
import { startPain, stepPainSelection, type PainState } from '../pain/pain.ts';
import { orientationCardLayout, REFERENCE_WIDTH_UNITS, restZone, targetRect } from './layout.ts';

const W = REFERENCE_WIDTH_UNITS;
const ENV: EngineEnv = { tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true };
const CONFIG = { dwellMs: DEFAULT_DWELL_MS, restZone: restZone(W), ...TUNED_ENGINE };
const centre = (r: { x: number; y: number; w: number; h: number }): ArrivalHold => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
type Screen = ReturnType<typeof buildScreen>;

/** The card's OK, and where the pointer that held it is resting when the Board appears. */
const OK = orientationCardLayout(W).okTarget;
const okSpot = centre(OK.rect);
const noSpot = centre(targetRect('no', W));
const restSpot = centre(restZone(W));

const board = (engine: EngineState, arrivalHold?: ArrivalHold | null): Screen => buildScreen({
  engine,
  env: ENV,
  level: 1,
  page: 1,
  widthUnits: W,
  skin: startSkins({ demoSession: true, addressCandlelight: true }),
  tMs: 0,
  utcOffsetMin: 0,
  speechAvailable: true,
  strip: EMPTY_STRIP,
  pauseMessage: NO_PAUSE_MESSAGE,
  selectionCue: null,
  ...(arrivalHold === undefined ? {} : { arrivalHold }),
});

/**
 * The frames after the card closes, the way main.ts runs them: the hold is set on the frame the card leaves the screen,
 * nextArrivalHold() carries it from frame to frame, and the screen it was built with feeds the next step.
 */
function closeTheCard(hold: boolean, plan: readonly (readonly [untilMs: number, spot: ArrivalHold | null])[]): string[] {
  let engine = initialEngineState();
  let arrival: ArrivalHold | null = hold ? okSpot : null;
  let active: readonly ActiveTarget[] = [{ id: OK.id, rect: OK.rect, chargeable: true }];
  const selected: string[] = [];
  for (let tMs = 16; tMs <= plan[plan.length - 1]![0] + 1000; tMs += 16) {
    const spot = plan.find(([untilMs]) => tMs < untilMs)?.[1] ?? null;
    arrival = nextArrivalHold(arrival, spot, active);
    const screen = board(engine, arrival);
    const result = engineStep(engine, { tMs, position: spot, pose: null, source: 'mouse' }, screen.activeTargets, CONFIG, ENV);
    engine = result.state;
    active = screen.activeTargets;
    for (const event of result.events) if (event.kind === 'selection') selected.push(`${event.id} at ${event.tMs} ms`);
  }
  return selected;
}

describe('The Orientation_Card closes onto a pointer that is resting on OK, where NO is', () => {
  it('the amendment: a pointer that stays on the spot selects nothing; the same pointer with no hold selects NO', () => {
    const lingers = [[3500, okSpot]] as const;
    expect(closeTheCard(true, lingers)).toEqual([]);
    expect(closeTheCard(false, lingers)).toEqual([expect.stringMatching(/^no at \d+ ms$/)]);
  });

  it('the amendment: once the pointer has left NO and comes back, NO charges and selects as always', () => {
    // Rests 2.5 s on the spot (the case that said "No."), visits REST, then really chooses NO.
    expect(closeTheCard(true, [[2500, okSpot], [3200, restSpot], [9000, noSpot]]))
      .toEqual([expect.stringMatching(/^no at \d+ ms$/)]);
  });

  it('the amendment: only the Target under the spot waits; every other Target is exactly as it is without the hold', () => {
    const plain = board(initialEngineState());
    const held = board(initialEngineState(), okSpot);
    expect(held.activeTargets.find((t) => t.id === 'no')?.chargeable).toBe(false);
    expect(held.targets.find((t) => t.id === 'no')?.chargeable).toBe(false);
    expect(held.activeTargets.filter((t) => t.id !== 'no')).toEqual(plain.activeTargets.filter((t) => t.id !== 'no'));
    expect(held.targets.filter((t) => t.id !== 'no')).toEqual(plain.targets.filter((t) => t.id !== 'no'));
    // Omitted and null mean the same thing: no hold.
    expect(board(initialEngineState(), null)).toEqual(plain);
  });

  it('the amendment: the hold is kept while the pointer stays, through the card\'s own last frame, and ends when it leaves', () => {
    const screen = board(initialEngineState());
    const cardFrame: readonly ActiveTarget[] = [{ id: OK.id, rect: OK.rect, chargeable: true }];
    expect(nextArrivalHold(null, okSpot, screen.activeTargets)).toBeNull();
    // The frame the card closes: the previous Targets are still the card's, and the pointer has not moved.
    expect(nextArrivalHold(okSpot, okSpot, cardFrame)).toEqual(okSpot);
    expect(nextArrivalHold(okSpot, okSpot, screen.activeTargets)).toEqual(okSpot);
    // A lost pointer changes nothing: the spot is still under it.
    expect(nextArrivalHold(okSpot, null, screen.activeTargets)).toEqual(okSpot);
    // The pointer left NO.
    expect(nextArrivalHold(okSpot, restSpot, screen.activeTargets)).toBeNull();
  });

  it('the amendment: a spot on no Target (the nurse closed the card with the pointer parked elsewhere) holds nothing', () => {
    const screen = board(initialEngineState());
    expect(pointInRect(restSpot.x, restSpot.y, targetRect('no', W))).toBe(false);
    expect(nextArrivalHold(restSpot, restSpot, screen.activeTargets)).toBeNull();
    expect(board(initialEngineState(), restSpot)).toEqual(screen);
  });
});

// ---- Requirement 7.13 (amended): a Target that is new under the pointer waits for the pointer to leave it ----
//
// Found by the end-to-end suite on a loaded machine (e2e/clinical-flows.spec.ts): the mouse rested on "7" while the
// location grid appeared under it. BACK charged by itself, then "aching" on the kind grid under the same spot, and the
// board said "My pain is 7 out of 10. It's in my back. It feels aching." with no movement at all; resting on CHANGE
// NUMBER, it shut the flow on NOT NOW, in silence. The Orientation_Card was only the first case of a general rule: every
// screen change puts new Targets where the pointer already is.

const LOCATION: PainState = { step: 'location', source: 'patient', amount: 7, location: null, baseSentence: null };

const painBoard = (engine: EngineState, pain: PainState | null, arrivalHold: ArrivalHold | null): Screen => buildScreen({
  engine,
  env: ENV,
  level: 2,
  page: 1,
  widthUnits: W,
  skin: startSkins({ demoSession: true, addressCandlelight: true }),
  tMs: 0,
  utcOffsetMin: 0,
  speechAvailable: true,
  strip: EMPTY_STRIP,
  pauseMessage: NO_PAUSE_MESSAGE,
  selectionCue: null,
  nurse: { drawerOpen: false, notices: [], pointerSource: 'mouse', profiles: [], devices: [] },
  clinical: {
    pain, ask: null, orientationOpen: false, orientationPlace: 'hospital', drawerTab: 'board', clearLogArmed: false, logEntries: [],
  },
  arrivalHold,
});

function target(screen: Screen, id: string): Screen['targets'][number] {
  const found = screen.targets.find((t) => t.id === id);
  if (found === undefined) throw new Error(`no ${id} on this screen`);
  return found;
}

type Plan = readonly (readonly [untilMs: number, spot: ArrivalHold | null])[];

/**
 * The pain flow over the real buildScreen() and the real engine, the way main.ts runs it: the pointer follows the plan
 * (one spot until the next time), the flow starts where `start` has it, and with the hold, arrivedHold() is judged every
 * frame as main.ts judges it. Returns every Selection and where the flow ended.
 */
function painFlow(hold: boolean, start: PainState, plan: Plan, untilMs: number): { selected: string[]; pain: PainState | null } {
  let engine = initialEngineState();
  let pain: PainState | null = start;
  let arrival: ArrivalHold | null = null;
  let active: readonly ActiveTarget[] = [];
  const selected: string[] = [];
  for (let tMs = 16; tMs <= untilMs + 1000; tMs += 16) {
    const position = plan.find(([until]) => tMs < until)?.[1] ?? null;
    arrival = nextArrivalHold(arrival, position, active);
    let screen = painBoard(engine, pain, arrival);
    const arrived = hold ? arrivedHold(position, active, screen.activeTargets) : null;
    if (arrived !== null) {
      arrival = arrived;
      screen = painBoard(engine, pain, arrival);
    }
    const result = engineStep(engine, { tMs, position, pose: null, source: 'mouse' }, screen.activeTargets, CONFIG, ENV);
    engine = result.state;
    active = screen.activeTargets;
    for (const event of result.events) {
      if (event.kind !== 'selection' || pain === null) continue;
      selected.push(event.id);
      pain = stepPainSelection(pain, event.id).state;
    }
  }
  return { selected, pain };
}

/** The centre of "7" on the amount step: where the pointer comes to rest, and where the location grid then puts BACK. */
const sevenSpot = (): ArrivalHold => centre(target(painBoard(initialEngineState(), startPain('patient'), null), 'pain-7').rect);
/** The centre of CHANGE NUMBER on the location step, where the amount step then puts NOT NOW. */
const changeSpot = (): ArrivalHold => centre(target(painBoard(initialEngineState(), LOCATION, null), 'pain-change-number').rect);

describe('Requirement 7.13: a Target that is new under the pointer since the previous frame', () => {
  it('the hazard is real at this layout: the pointer rests on "7", and the location grid puts BACK under it', () => {
    const spot = sevenSpot();
    const location = painBoard(initialEngineState(), LOCATION, null);
    const under = location.activeTargets.filter((t) => t.chargeable && pointInRect(spot.x, spot.y, t.rect)).map((t) => t.id);
    expect(under).toEqual(['pain-loc-back']);
    expect(arrivedHold(spot, painBoard(initialEngineState(), startPain('patient'), null).activeTargets, location.activeTargets)).toEqual(spot);
  });

  it('the amendment: the pointer still on "7" selects "7" and nothing else; without the hold it says "in my back" and "aching"', () => {
    const lingers: Plan = [[500, restSpot], [7000, sevenSpot()]];
    expect(painFlow(true, startPain('patient'), lingers, 7000).selected).toEqual(['pain-7']);
    expect(painFlow(false, startPain('patient'), lingers, 7000).selected).toEqual(['pain-7', 'pain-loc-back', 'pain-kind-aching']);
  });

  it('a Target is judged by its place, not only its id: NOT NOW keeps its id across the steps, and waits where CHANGE NUMBER was', () => {
    const location = painBoard(initialEngineState(), LOCATION, null);
    const amount = painBoard(initialEngineState(), startPain('patient'), null);
    const change = changeSpot();
    expect(pointInRect(change.x, change.y, target(location, 'pain-not-now').rect)).toBe(false);
    expect(pointInRect(change.x, change.y, target(amount, 'pain-not-now').rect)).toBe(true);
    expect(arrivedHold(change, location.activeTargets, amount.activeTargets)).toEqual(change);
    // With the hold, CHANGE NUMBER is selected and the flow stays on the amount; without it, NOT NOW closes it in silence.
    const still: Plan = [[500, restSpot], [5000, change]];
    expect(painFlow(true, LOCATION, still, 5000)).toEqual({ selected: ['pain-change-number'], pain: { ...startPain('patient') } });
    expect(painFlow(false, LOCATION, still, 5000).selected).toEqual(['pain-change-number', 'pain-not-now']);
  });

  it('no hold for a pointer that moves onto a Target that was already chargeable at that place, nor for a Target already held', () => {
    const location = painBoard(initialEngineState(), LOCATION, null);
    const chest = centre(target(location, 'pain-loc-chest').rect);
    expect(chest).not.toEqual(sevenSpot());
    // Moving onto CHEST: it was chargeable there on the previous frame, so it charges at once.
    expect(arrivedHold(chest, location.activeTargets, location.activeTargets)).toBeNull();
    // The spot is held: BACK is not chargeable in the held screen, so the hold is not made again.
    const spot = sevenSpot();
    const held = painBoard(initialEngineState(), LOCATION, spot);
    expect(held.activeTargets.find((t) => t.id === 'pain-loc-back')?.chargeable).toBe(false);
    expect(arrivedHold(spot, held.activeTargets, held.activeTargets)).toBeNull();
    // No pointer, no hold.
    expect(arrivedHold(null, [], location.activeTargets)).toBeNull();
  });

  it('the amendment: once the pointer has left BACK and comes back, BACK charges and selects as always', () => {
    // The pointer that was resting where BACK appears (held) visits REST, then really chooses BACK.
    const back: Plan = [[700, sevenSpot()], [1400, restSpot], [5000, sevenSpot()]];
    const again = painFlow(true, LOCATION, back, 5000);
    expect(again.selected).toEqual(['pain-loc-back']);
    expect(again.pain?.step).toBe('kind');
  });
});
