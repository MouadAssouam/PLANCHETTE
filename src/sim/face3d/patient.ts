// The simulated patient (spec ghost-trial, task 3; GT-5).
//
// Pure. patientFor(n) draws everything from seed n, so any patient can be replayed: the face, the skin tone, the
// hair, the glasses, the ICU item, the light, the camera and the Ghost_Profile. Every range below is an assumption
// (TUNE). No source is cited for any of them: none was found. The real mix of patients is unknown, which is why the
// trial reports maps against each factor and not one average.

import type { HeadPose } from '../../tracking/pose.ts';
import type { GhostProfile } from '../pose-types.ts';

/** The assumed ranges, in one place so the report can print them (TUNE). */
export const PATIENT_RANGES = {
  rangeYawDeg: [3, 30],
  rangePitchDeg: [2, 15],
  tremorAmplitudeDeg: [0, 3],
  tremorHz: [3, 8],
  driftDegPerMin: [0, 3],
  fatiguePctPerMin: [0, 2],
  dozeEveryMin: [2, 20],
  dozeDurationS: [6, 30],
  faceOutEveryMin: [1, 10],
  faceOutDurationS: [1, 10],
  cameraDistanceCm: [40, 120],
  cameraAngleDeg: [0, 25],
  fps: [15, 30],
  sensorNoise: [0, 0.03],
  blurPx: [0, 1.0],
} as const;

export type Hair = 'none' | 'short' | 'long';
export type IcuItem = 'none' | 'cannula' | 'breathing-tube' | 'feeding-tube';
export type LightKind = 'daylight' | 'night-light' | 'lamp' | 'overhead';

export type FaceSpec = {
  /** 0.92 to 1.1, the head's width. */
  headWidth: number;
  /** 0.85 to 1.15, the jaw's width. */
  jaw: number;
  noseLength: number;
  noseWidth: number;
  /** Brow ridge height, in units of 10 cm, 0 is average. */
  browHeight: number;
  /** 0.9 to 1.1, the distance between the eyes. */
  eyeSpacing: number;
  /** 0 smooth skin, brown hair; 1 lined skin, grey hair. */
  age: number;
  /** 0 to 9, even steps in lightness from very light to very dark. */
  skinTone: number;
  hair: Hair;
  /** Index into the hair colour list (before grey is blended in). */
  hairColour: number;
  glasses: boolean;
  item: IcuItem;
  /** A per-patient value for skin texture. */
  texture: number;
};

export type LightSpec = {
  kind: LightKind;
  /** -1 or 1: which side the bedside lamp is on (+1 is image right). */
  side: 1 | -1;
  /** A multiplier near 1 on the light's strength. */
  strength: number;
};

export type CameraSpec = {
  distanceCm: number;
  /** How far the camera sits off the patient's line of sight, in degrees. */
  angleDeg: number;
  /** The head's yaw as the camera sees it when the patient looks straight ahead. */
  yawOffsetDeg: number;
  /** The same for pitch. A camera above the patient sees the face tipped down, so this is zero or negative. */
  pitchOffsetDeg: number;
  fps: number;
  /** Sensor noise as a fraction of full scale, before the light's gain. */
  noise: number;
  blurPx: number;
  /** Where the face sits in the frame, as a fraction of the frame, from the middle. */
  frameX: number;
  frameY: number;
};

/**
 * What the demo window shows of a patient's condition, each 0 to 1 (the owner: "their head you need to show
 * the illness for them"). Drawn only where it is given: the ghost trial's camera pass never sets it, so its frames — and
 * what the tracker measured on them — are the ones they always were.
 */
export type BedsideLook = {
  /** A grey, drawn skin and shadows under the eyes. */
  pallor: number;
  /** Upper lids that hang low: a tired or drowsy patient. */
  droop: number;
  /** A neck brace: the head that turns only a little. */
  collar: number;
  /** A gauze band round the head: the head that drifts. */
  bandage: number;
};

export type Patient = {
  seed: number;
  face: FaceSpec;
  light: LightSpec;
  camera: CameraSpec;
  profile: GhostProfile;
  /** The head's resting pose in the patient's own frame, before the camera angle. */
  rest: HeadPose;
  /** The demo window's signs of the patient's condition; absent everywhere else. */
  look?: BedsideLook;
};

// ---------------------------------------------------------------------------------------------------------------------
// Seeded randomness.
// ---------------------------------------------------------------------------------------------------------------------

/** A 32-bit mix of a seed and a salt. */
export function mix(seed: number, salt: number): number {
  let h = (Math.trunc(seed) ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** mulberry32. */
export function makeRng(seed: number, salt = 0): () => number {
  let a = mix(seed, salt) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (rng: () => number, lo: number, hi: number): number => lo + (hi - lo) * rng();
const round = (x: number, digits = 2): number => Math.round(x * 10 ** digits) / 10 ** digits;

// ---------------------------------------------------------------------------------------------------------------------
// Skin and hair.
// ---------------------------------------------------------------------------------------------------------------------

/** L* of the lightest and darkest skin tones. Ten tones in even steps of L*. (TUNE: our own ramp, not a named scale.) */
export const SKIN_L_LIGHTEST = 86;
export const SKIN_L_DARKEST = 24;
export const SKIN_TONES = 10;

/** The L* of a skin tone, 0 (very light) to 9 (very dark). */
export function skinLightness(tone: number): number {
  return SKIN_L_LIGHTEST - ((SKIN_L_LIGHTEST - SKIN_L_DARKEST) * tone) / (SKIN_TONES - 1);
}

/** The linear-light albedo of a skin tone: the L* luminance with a warm, fixed hue. */
export function skinAlbedo(tone: number): [number, number, number] {
  const L = skinLightness(tone);
  const Y = L > 8 ? ((L + 16) / 116) ** 3 : L / 903.3;
  const raw: [number, number, number] = [1, 0.74, 0.58 - 0.03 * (tone / 9)];
  const lum = 0.2126 * raw[0] + 0.7152 * raw[1] + 0.0722 * raw[2];
  return [raw[0] * Y / lum, raw[1] * Y / lum, raw[2] * Y / lum];
}

/** An sRGB hex colour for a skin tone, for tables and the contact sheet. */
export function skinHex(tone: number): string {
  const a = skinAlbedo(tone);
  const enc = (v: number) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055));
  return '#' + a.map((v) => Math.min(255, Math.max(0, enc(v))).toString(16).padStart(2, '0')).join('');
}

/** Hair colours in linear light: black, dark brown, brown, blond, red. Age blends them toward grey. */
export const HAIR_COLOURS: readonly [number, number, number][] = [
  [0.008, 0.007, 0.007],
  [0.03, 0.017, 0.01],
  [0.09, 0.045, 0.02],
  [0.45, 0.30, 0.12],
  [0.30, 0.07, 0.03],
];

// ---------------------------------------------------------------------------------------------------------------------
// The patient.
// ---------------------------------------------------------------------------------------------------------------------

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))] as T;
}

export function faceFor(seed: number): FaceSpec {
  const r = makeRng(seed, 1);
  return {
    headWidth: round(between(r, 0.92, 1.1)),
    jaw: round(between(r, 0.85, 1.15)),
    noseLength: round(between(r, 0.85, 1.2)),
    noseWidth: round(between(r, 0.85, 1.2)),
    browHeight: round(between(r, -0.05, 0.07), 3),
    eyeSpacing: round(between(r, 0.9, 1.1)),
    age: round(r()),
    skinTone: Math.floor(r() * SKIN_TONES),
    hair: pick<Hair>(r, ['none', 'short', 'short', 'short', 'long', 'long', 'long']),
    hairColour: Math.floor(r() * HAIR_COLOURS.length),
    glasses: r() < 0.25,
    item: pick<IcuItem>(r, ['none', 'cannula', 'breathing-tube', 'feeding-tube']),
    texture: round(r(), 3),
  };
}

export function lightFor(seed: number): LightSpec {
  const r = makeRng(seed, 2);
  return {
    kind: pick<LightKind>(r, ['daylight', 'night-light', 'lamp', 'overhead']),
    side: r() < 0.5 ? -1 : 1,
    strength: round(between(r, 0.85, 1.15)),
  };
}

export function cameraFor(seed: number): CameraSpec {
  const r = makeRng(seed, 3);
  const distanceCm = Math.round(between(r, 40, 120));
  const angleDeg = round(between(r, 0, 25), 1);
  const direction = r() * Math.PI;   // 0 to 180°: to the side (either) and up to straight above, never below
  return {
    distanceCm,
    angleDeg,
    yawOffsetDeg: round(angleDeg * Math.cos(direction), 1),
    pitchOffsetDeg: round(-angleDeg * Math.sin(direction), 1),
    fps: Math.round(between(r, 15, 30)),
    noise: round(between(r, 0, 0.03), 4),
    blurPx: round(between(r, 0, 1.0), 2),
    frameX: round(between(r, -0.12, 0.12), 3),
    frameY: round(between(r, -0.08, 0.08), 3),
  };
}

/** The Ghost_Profile for seed n: wide ranges, all TUNE. */
export function profileFor(seed: number): GhostProfile {
  const r = makeRng(seed, 4);
  const yawLeft = round(between(r, 3, 30), 1);
  const yawRight = round(between(r, 3, 30), 1);
  const up = round(between(r, 2, 15), 1);
  const down = round(between(r, 2, 15), 1);
  const tremorOn = r() < 0.8;
  const amplitude = tremorOn ? round(between(r, 0.1, 3), 2) : 0;
  const frequency = tremorOn ? round(between(r, 3, 8), 1) : 0;
  const drift = r() < 0.8 ? round(between(r, 0.1, 3), 2) : 0;
  const fatigue = r() < 0.7 ? round(between(r, 0.1, 2), 2) : 0;
  const dozeKind = r();
  const dozeEvery = Math.round(between(r, 2, 20));
  const dozeDuration = Math.round(between(r, 6, 30));
  const dropDeg = round(between(r, 15, 35), 1);
  const rollDeg = round(between(r, 10, 25), 1);
  const rollRight = r() < 0.5;
  const dozing = dozeKind < 0.4
    ? null
    : dozeKind < 0.7
      ? { everyMin: dozeEvery, durationS: dozeDuration, dropDeg, direction: 'down' as const }
      : { everyMin: dozeEvery, durationS: dozeDuration, dropDeg: rollDeg, direction: rollRight ? 'right' as const : 'left' as const };
  const lostOn = r() >= 0.5;
  const lostEvery = Math.round(between(r, 1, 10));
  const lostDuration = Math.round(between(r, 1, 10));
  return {
    name: `patient-${seed}`,
    description: `Simulated patient ${seed}.`,
    notes: 'Drawn from the assumed ranges of the ghost trial (all TUNE).',
    seed,
    rangeDeg: { left: yawLeft, right: yawRight, up, down },
    tremor: { amplitudeDeg: amplitude, frequencyHz: frequency },
    driftDegPerMin: drift,
    fatigue: { rangeLossPctPerMin: fatigue },
    dozing,
    faceLost: lostOn ? { everyMin: lostEvery, durationS: lostDuration } : null,
  };
}

/** The head's resting pose, in the patient's own frame. */
export function restFor(seed: number): HeadPose {
  const r = makeRng(seed, 5);
  return { yawDeg: round(between(r, -5, 5), 1), pitchDeg: round(between(r, -10, 4), 1), rollDeg: round(between(r, -3, 3), 1) };
}

export function patientFor(seed: number): Patient {
  return { seed, face: faceFor(seed), light: lightFor(seed), camera: cameraFor(seed), profile: profileFor(seed), rest: restFor(seed) };
}

/** The camera distance of the demo window, for every patient: the face fills the window the same way for all of them. */
export const BEDSIDE_DISTANCE_CM = 38;

/**
 * The signs a profile's behaviour shows on the face. A head that tires or dozes has heavy lids and a drawn skin; a head
 * whose reach is small wears a neck brace; a head that drifts wears a gauze band, as after an operation; every patient is
 * a little pale. A tremor and a face that leaves the frame show themselves, in the head's own movement.
 */
export function bedsideLookFor(profile: GhostProfile): BedsideLook {
  const tiring = Math.min(1, profile.fatigue.rangeLossPctPerMin / 1.5);
  const dozing = profile.dozing === null ? 0 : 1;
  const reach = Math.min(profile.rangeDeg.left, profile.rangeDeg.right);
  return {
    pallor: Math.min(1, 0.3 + 0.45 * Math.max(tiring, dozing)),
    droop: Math.min(0.75, 0.6 * tiring + 0.5 * dozing),
    collar: reach < 12 ? 1 : 0,
    bandage: profile.driftDegPerMin >= 1 ? 1 : 0,
  };
}

/**
 * The patient as the demo window shows them. The trial's patient draws its camera from the seed — 40 to 120
 * cm away, off to a side, the face off-centre, a night light in one room in four — because the trial measures the tracker
 * against all of that. The window is not a camera test: there the slow-drift patient, at 112 cm, was a small face in a
 * corner, and the small-range patient, at 80 cm, little better. So the window's camera is the same for every patient, in
 * front and close, with the face in the middle; a night light is a lamp; every patient has the breathing tube the wake-up
 * card speaks of; and the face shows the patient's condition (bedsideLookFor). Who the patient is — face, skin, hair,
 * glasses — is the seed's, as before.
 */
export function bedsidePatientFor(seed: number, profile: GhostProfile): Patient {
  const patient = patientFor(seed);
  return {
    ...patient,
    profile,
    face: { ...patient.face, item: 'breathing-tube' },
    light: patient.light.kind === 'night-light' ? { ...patient.light, kind: 'lamp' } : patient.light,
    camera: {
      ...patient.camera,
      distanceCm: BEDSIDE_DISTANCE_CM,
      angleDeg: 0,
      yawOffsetDeg: 0,
      pitchOffsetDeg: 0,
      frameX: 0,
      frameY: 0,
      noise: Math.min(patient.camera.noise, 0.008),
      blurPx: Math.min(patient.camera.blurPx, 0.4),
    },
    rest: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 },
    look: bedsideLookFor(profile),
  };
}

/** The pose the tracker sees when the head rests: the resting pose plus the camera's angle. */
export function restAsSeen(patient: Patient): HeadPose {
  return {
    yawDeg: patient.rest.yawDeg + patient.camera.yawOffsetDeg,
    pitchDeg: patient.rest.pitchDeg + patient.camera.pitchOffsetDeg,
    rollDeg: patient.rest.rollDeg,
  };
}

/** The camera-pass frame times of a patient, in ms, for a pass of durationMs. */
export function frameTimes(patient: Patient, durationMs: number): number[] {
  const step = 1000 / patient.camera.fps;
  const out: number[] = [];
  for (let k = 0; k * step < durationMs; k++) out.push(Math.round(k * step));
  return out;
}

/** The face's distance factor bands, for the maps: near (40–60), mid (60–90), far (90–120 cm). */
export function distanceBand(cm: number): 'near 40-60 cm' | 'mid 60-90 cm' | 'far 90-120 cm' {
  return cm < 60 ? 'near 40-60 cm' : cm < 90 ? 'mid 60-90 cm' : 'far 90-120 cm';
}

/** The camera angle bands, for the maps. */
export function angleBand(deg: number): 'straight 0-8' | 'off 8-17' | 'wide 17-25' {
  return deg < 8 ? 'straight 0-8' : deg < 17 ? 'off 8-17' : 'wide 17-25';
}
