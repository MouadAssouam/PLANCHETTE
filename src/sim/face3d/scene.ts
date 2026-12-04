// From a patient and a drawn pose to the shader's numbers (spec ghost-trial, task 1; GT-1). Pure.
//
// The light and camera tables below are assumptions (TUNE). A webcam adjusts its exposure and gain to the room, so a dim
// room is brightened and noisier, and a bright one is held down. Each light has an exposure and a noise gain for that.

import type { HeadPose } from '../../tracking/pose.ts';
import { HAIR_COLOURS, skinAlbedo } from './patient.ts';
import type { LightKind, Patient } from './patient.ts';
import { rotation3ForPose } from './rotation.ts';

export const FRAME_WIDTH = 640;
export const FRAME_HEIGHT = 480;
/** Horizontal field of view of the simulated webcam, in degrees (TUNE: a typical laptop webcam). */
export const FOV_DEG = 62;

type LightTable = { dir: (side: number) => [number, number, number]; colour: [number, number, number]; ambient: [number, number, number]; exposure: number; noiseGain: number };

const LIGHTS: Record<LightKind, LightTable> = {
  daylight: { dir: (s) => [0.45 * s, 0.55, 0.75], colour: [1.35, 1.3, 1.22], ambient: [0.26, 0.28, 0.31], exposure: 1.0, noiseGain: 1 },
  'night-light': { dir: (s) => [0.7 * s, -0.15, 0.65], colour: [0.16, 0.115, 0.066], ambient: [0.012, 0.011, 0.01], exposure: 4.6, noiseGain: 2.6 },
  lamp: { dir: (s) => [2.4 * s, 0.35, 0.35], colour: [1.7, 1.35, 0.95], ambient: [0.07, 0.06, 0.05], exposure: 1.15, noiseGain: 1.3 },
  overhead: { dir: () => [0.04, 1.0, 0.4], colour: [1.9, 1.9, 1.85], ambient: [0.3, 0.3, 0.32], exposure: 0.9, noiseGain: 1 },
};

export type SceneUniforms = {
  focal: number;
  center: [number, number, number];
  rotation: number[];
  f0: [number, number, number, number];
  f1: [number, number, number, number];
  f2: [number, number, number, number];
  skin: [number, number, number];
  hair: [number, number, number];
  lightDir: [number, number, number];
  lightColour: [number, number, number];
  ambient: [number, number, number];
  exposure: number;
  /** The demo window's signs of the patient's condition: pallor, droop, collar, bandage (all 0 in the trial). */
  look: [number, number, number, number];
  /** Post pass. */
  blurPx: number;
  noise: number;
};

const ITEM_CODE = { none: 0, cannula: 1, 'breathing-tube': 2, 'feeding-tube': 3 } as const;
const HAIR_CODE = { none: 0, short: 1, long: 2 } as const;

export function focalPx(): number {
  return (FRAME_WIDTH / 2) / Math.tan((FOV_DEG / 2) * (Math.PI / 180));
}

/** Where the head centre sits in camera space, in units of 10 cm. The face (nose tip) is distanceCm from the camera. */
export function headCentre(patient: Patient): [number, number, number] {
  const depth = patient.camera.distanceCm / 10 + 0.9;
  const halfWidth = depth * Math.tan((FOV_DEG / 2) * (Math.PI / 180));
  return [patient.camera.frameX * 2 * halfWidth, patient.camera.frameY * 2 * halfWidth * 0.75 - 0.2, -depth];
}

export function sceneUniforms(patient: Patient, seenPose: HeadPose | null): SceneUniforms {
  const f = patient.face;
  const light = LIGHTS[patient.light.kind];
  const dir = light.dir(patient.light.side);
  const grey = Math.min(1, Math.max(0, (f.age - 0.35) / 0.6));
  const base = HAIR_COLOURS[f.hairColour] ?? HAIR_COLOURS[0]!;
  const hair: [number, number, number] = [
    base[0] + (0.42 - base[0]) * grey,
    base[1] + (0.42 - base[1]) * grey,
    base[2] + (0.42 - base[2]) * grey,
  ];
  const s = patient.light.strength;
  return {
    focal: focalPx(),
    // A head out of view is moved far to the side of the frame; the bed stays where it is.
    center: seenPose === null ? ((c) => [c[0] + 60, c[1], c[2]] as [number, number, number])(headCentre(patient)) : headCentre(patient),
    rotation: rotation3ForPose(seenPose ?? { yawDeg: 0, pitchDeg: 0, rollDeg: 0 }),
    f0: [f.headWidth, f.jaw, f.noseLength, f.noseWidth],
    f1: [f.browHeight, f.eyeSpacing, f.age, HAIR_CODE[f.hair]],
    f2: [f.glasses ? 1 : 0, ITEM_CODE[f.item], f.texture, (f.texture * 7.3) % 0.6],
    skin: skinAlbedo(f.skinTone),
    hair,
    lightDir: dir,
    lightColour: [light.colour[0] * s, light.colour[1] * s, light.colour[2] * s],
    ambient: light.ambient,
    exposure: light.exposure,
    look: patient.look === undefined ? [0, 0, 0, 0] : [patient.look.pallor, patient.look.droop, patient.look.collar, patient.look.bandage],
    blurPx: patient.camera.blurPx,
    noise: patient.camera.noise * light.noiseGain,
  };
}
