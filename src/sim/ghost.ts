// The Ghost simulator (task 11.1, Requirements 6.2 to 6.5, design.md "The ghost simulator and the one-way chain").
//
// Pure: a profile, a seed, a mode, a goal pose and a time give a head pose, or no pose during a face loss. Time is an
// input, so the same arguments always give the same pose. It never sees a target id and imports only tracking/pose.ts,
// pointer/clamp.ts and sim/pose-types.ts.
//
// Order of effects, as the design lists them:
//   1. base pose: neutral in rest; in aim, the goal clamped to the range left after fatigue loss;
//   2. slow drift, added to yaw and then kept inside that range (the head cannot turn past its range);
//   3. tremor, a sine on yaw and pitch at the profile's frequency, phase from the seed;
//   4. dozing: a head drop (pitch down) or a roll to one side, reaching full size within 500 ms and held until the
//      doze ends, with the roll coupled into yaw and pitch when the doze rolls the head;
//   5. face loss: null while the face is out of view.
// Head drops past the range are not clamped: a drop is meant to leave the range (the below-range pause, 5.12).
//
// Every number not given by the profile (the coupling factors, the 500 ms ramp) is TUNE.

import { clamp } from '../pointer/clamp.ts';
import type { HeadPose } from '../tracking/pose.ts';
import type { GhostProfile } from './pose-types.ts';

export type GhostMode = 'rest' | 'aim';

const MS_PER_MIN = 60_000;
const TWO_PI = 2 * Math.PI;

/** The head drop and roll reach full size within this time (the engine's 500 ms guard window, TUNE). */
export const DOZE_RAMP_MS = 500;
/** Yaw shift per degree of roll during a roll doze, in degrees (kYaw, TUNE). */
export const ROLL_TO_YAW = 0.6;
/** Pitch shift per degree of roll during a roll doze, in degrees (kPitch, TUNE). */
export const ROLL_TO_PITCH = 0.3;

/** A 32-bit integer hash of the seed, mapped to [0, 1). The salt picks an independent value for each use. */
function unitFromSeed(seed: number, salt: number): number {
  let h = ((Math.trunc(seed) ^ salt) >>> 0);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/**
 * The time into the current repeating window, or null when no window is open. Windows start at k × everyMin for
 * k = 1, 2, 3 and so on: the first one starts at the first interval, not at time 0. A window of length durationMs
 * repeats exactly every everyMin, with no jitter.
 */
function windowOffsetMs(tMs: number, everyMin: number, durationMs: number): number | null {
  if (!(everyMin > 0 && durationMs > 0) || tMs < 0) return null;
  const periodMs = everyMin * MS_PER_MIN;
  const k = Math.floor(tMs / periodMs);
  if (k < 1) return null;
  const offset = tMs - k * periodMs;
  return offset < durationMs ? offset : null;
}

/** The doze's strength from 0 (awake) to 1 (full size). It ramps in and out over DOZE_RAMP_MS. */
function dozeStrength(profile: GhostProfile, tMs: number): number {
  const doze = profile.dozing;
  if (doze === null) return 0;
  const durationMs = doze.durationS * 1000;
  const offset = windowOffsetMs(tMs, doze.everyMin, durationMs);
  if (offset === null) return 0;
  const rampIn = clamp(offset / DOZE_RAMP_MS, 0, 1);
  const rampOut = clamp((durationMs - offset) / DOZE_RAMP_MS, 0, 1);
  return Math.min(rampIn, rampOut);
}

/** The range that is left after fatigue loss: the range shrinks linearly by rangeLossPctPerMin each minute. */
function rangeFactor(profile: GhostProfile, tMs: number): number {
  const minutes = Math.max(0, tMs) / MS_PER_MIN;
  return Math.max(0, 1 - (profile.fatigue.rangeLossPctPerMin * minutes) / 100);
}

/**
 * The head pose at time `tMs`. In rest, the head stays neutral. In aim, the head moves to `goalPose` within the range
 * that is left at that time, so it can fall short of the goal. Returns null while the face is out of view.
 * Throws when `mode` is 'aim' and `goalPose` is null, because that call has no target to aim at.
 */
export function pose(
  profile: GhostProfile,
  seed: number,
  mode: GhostMode,
  goalPose: HeadPose | null,
  tMs: number,
): HeadPose | null {
  if (mode === 'aim' && goalPose === null) {
    throw new Error('ghost: aim mode needs a goal pose');
  }
  const minutes = Math.max(0, tMs) / MS_PER_MIN;
  const factor = rangeFactor(profile, tMs);
  const leftLimit = profile.rangeDeg.left * factor;
  const rightLimit = profile.rangeDeg.right * factor;
  const upLimit = profile.rangeDeg.up * factor;
  const downLimit = profile.rangeDeg.down * factor;

  // 1. Base pose.
  let yaw = mode === 'aim' && goalPose !== null ? clamp(goalPose.yawDeg, -leftLimit, rightLimit) : 0;
  let pitch = mode === 'aim' && goalPose !== null ? clamp(goalPose.pitchDeg, -downLimit, upLimit) : 0;

  // 2. Slow drift: the sign comes from the seed, and the result stays inside the range.
  const driftSign = unitFromSeed(seed, 0x2545f491) < 0.5 ? -1 : 1;
  yaw = clamp(yaw + driftSign * profile.driftDegPerMin * minutes, -leftLimit, rightLimit);

  // 3. Tremor: a circular wobble of the given amplitude, phase from the seed.
  const { amplitudeDeg, frequencyHz } = profile.tremor;
  const tremorPhase = TWO_PI * unitFromSeed(seed, 0x1f3d5b79);
  const cycles = (frequencyHz * tMs) / 1000;
  yaw += amplitudeDeg * Math.sin(TWO_PI * cycles + tremorPhase);
  pitch += amplitudeDeg * Math.sin(TWO_PI * cycles + tremorPhase + Math.PI / 2);

  // 4. Dozing. A drop lowers the pitch; a roll tips the head and drags yaw and pitch with it.
  let rollDeg = 0;
  const doze = profile.dozing;
  const strength = dozeStrength(profile, tMs);
  if (doze !== null && strength > 0) {
    const amount = doze.dropDeg * strength;
    if (doze.direction === 'down') {
      pitch -= amount;
    } else {
      rollDeg = doze.direction === 'right' ? amount : -amount;
      yaw += ROLL_TO_YAW * rollDeg;
      pitch += ROLL_TO_PITCH * rollDeg;
    }
  }

  // 5. Face loss: no pose at all for the length of the window.
  const faceLost = profile.faceLost;
  if (faceLost !== null && windowOffsetMs(tMs, faceLost.everyMin, faceLost.durationS * 1000) !== null) {
    return null;
  }

  return { yawDeg: yaw, pitchDeg: pitch, rollDeg };
}
