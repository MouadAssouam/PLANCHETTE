// GT-5: patient n is seed n, and every patient is different and inside the assumed ranges.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { validateGhostProfile } from '../pose-types.ts';
import { GHOST_PROFILES } from '../profiles.ts';
import { BEDSIDE_DISTANCE_CM, bedsideLookFor, bedsidePatientFor, PATIENT_RANGES, patientFor, skinAlbedo, skinLightness, SKIN_TONES } from './patient.ts';
import { sceneUniforms } from './scene.ts';

describe('GT-5 simulated patients', () => {
  it('GT-5: the same seed gives the same patient', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 100000 }), (seed) => {
      expect(patientFor(seed)).toEqual(patientFor(seed));
    }), { numRuns: 100 });
  });

  it('GT-5: every Ghost_Profile passes the profile schema and stays inside the assumed ranges', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 100000 }), (seed) => {
      const p = patientFor(seed);
      expect(validateGhostProfile(p.profile).ok).toBe(true);
      const r = p.profile.rangeDeg;
      for (const yaw of [r.left, r.right]) { expect(yaw).toBeGreaterThanOrEqual(PATIENT_RANGES.rangeYawDeg[0]); expect(yaw).toBeLessThanOrEqual(PATIENT_RANGES.rangeYawDeg[1]); }
      for (const pitch of [r.up, r.down]) { expect(pitch).toBeGreaterThanOrEqual(PATIENT_RANGES.rangePitchDeg[0]); expect(pitch).toBeLessThanOrEqual(PATIENT_RANGES.rangePitchDeg[1]); }
      expect(p.profile.tremor.amplitudeDeg).toBeLessThanOrEqual(3);
      expect(p.profile.driftDegPerMin).toBeLessThanOrEqual(3);
      expect(p.profile.fatigue.rangeLossPctPerMin).toBeLessThanOrEqual(2);
      expect(p.camera.distanceCm).toBeGreaterThanOrEqual(40);
      expect(p.camera.distanceCm).toBeLessThanOrEqual(120);
      expect(p.camera.angleDeg).toBeLessThanOrEqual(25);
      expect(p.camera.fps).toBeGreaterThanOrEqual(15);
      expect(p.camera.fps).toBeLessThanOrEqual(30);
      expect(p.camera.pitchOffsetDeg).toBeLessThanOrEqual(0);   // a camera never looks up at the patient from below the chin
    }), { numRuns: 300 });
  });

  it('GT-5: skin tones go from very light to very dark in even steps of lightness, and are all used', () => {
    const steps = Array.from({ length: SKIN_TONES - 1 }, (_, i) => skinLightness(i) - skinLightness(i + 1));
    for (const s of steps) expect(s).toBeCloseTo(steps[0] as number, 9);
    expect(skinLightness(0)).toBeGreaterThan(80);
    expect(skinLightness(SKIN_TONES - 1)).toBeLessThan(30);
    const lum = (t: number) => { const a = skinAlbedo(t); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
    for (let t = 0; t < SKIN_TONES - 1; t++) expect(lum(t)).toBeGreaterThan(lum(t + 1));
    const seen = new Set<number>();
    for (let seed = 1; seed <= 300; seed++) seen.add(patientFor(seed).face.skinTone);
    expect(seen.size).toBe(SKIN_TONES);
  });

  it('GT-5: the patients differ from one another', () => {
    const faces = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) faces.add(JSON.stringify(patientFor(seed).face));
    expect(faces.size).toBe(200);
  });

  it('GT-5: the mix covers every light, every ICU item and glasses', () => {
    const lights = new Set<string>(); const items = new Set<string>(); const glasses = new Set<boolean>(); const dozes = new Set<string>();
    for (let seed = 1; seed <= 300; seed++) {
      const p = patientFor(seed);
      lights.add(p.light.kind); items.add(p.face.item); glasses.add(p.face.glasses);
      dozes.add(p.profile.dozing === null ? 'none' : p.profile.dozing.direction);
    }
    expect([...lights].sort()).toEqual(['daylight', 'lamp', 'night-light', 'overhead']);
    expect([...items].sort()).toEqual(['breathing-tube', 'cannula', 'feeding-tube', 'none']);
    expect(glasses.size).toBe(2);
    expect(dozes.size).toBe(4);   // none, down, left, right
  });
});

describe("the demo window's patient", () => {
  const named = (name: string) => {
    const profile = GHOST_PROFILES.find((p) => p.name === name);
    if (profile === undefined) throw new Error(name);
    return profile;
  };

  it('every simulated patient is framed the same — one distance, in front, the face in the middle — so none is a small face in a corner', () => {
    // Before: the trial's camera, drawn from the seed: slow-drift at 112 cm and off to the side, small-range at 80 cm.
    for (const profile of GHOST_PROFILES) {
      const camera = bedsidePatientFor(profile.seed, profile).camera;
      expect(camera.distanceCm, profile.name).toBe(BEDSIDE_DISTANCE_CM);
      expect([camera.frameX, camera.frameY, camera.yawOffsetDeg, camera.pitchOffsetDeg], profile.name).toEqual([0, 0, 0, 0]);
    }
  });

  it('every one has the breathing tube the wake-up card speaks of, and keeps the face its seed gives', () => {
    for (const profile of GHOST_PROFILES) {
      const bedside = bedsidePatientFor(profile.seed, profile);
      const trial = patientFor(profile.seed);
      expect(bedside.face.item).toBe('breathing-tube');
      expect({ ...bedside.face, item: trial.face.item }).toEqual(trial.face);
      expect(bedside.light.kind).not.toBe('night-light');
    }
  });

  it('the face shows the condition: heavy lids for the tired and the dozing, a neck brace for the small reach, a bandage for the drift', () => {
    expect(bedsideLookFor(named('fatigue')).droop).toBeGreaterThan(0.4);
    expect(bedsideLookFor(named('dozing-roll')).droop).toBeGreaterThan(0.4);
    expect(bedsideLookFor(named('small-range')).collar).toBe(1);
    expect(bedsideLookFor(named('slow-drift')).bandage).toBe(1);
    for (const name of ['tremor', 'face-leaves-frame']) {
      const look = bedsideLookFor(named(name));
      expect([look.droop, look.collar, look.bandage], name).toEqual([0, 0, 0]);
    }
  });

  it("the trial's patients carry no signs: their frames, and what the tracker measured on them, are as they were", () => {
    for (let seed = 1; seed <= 50; seed++) expect(patientFor(seed).look).toBeUndefined();
    expect(sceneUniforms(patientFor(7), null).look).toEqual([0, 0, 0, 0]);
  });
});
