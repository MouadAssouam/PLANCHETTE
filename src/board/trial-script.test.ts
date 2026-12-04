// GT-5, GT-6: the camera-pass script of a patient is the patient's own motion.
import { describe, expect, it } from 'vitest';
import { frameTimes, patientFor } from '../sim/face3d/patient.ts';
import { buildPassScript, moveMs, PASS_CONFIG } from './trial-script.ts';

describe('GT-6 the camera-pass script', () => {
  it('GT-6: the script has a sweep, a call attempt on every Level, aims and rest, in order', () => {
    const s = buildPassScript(patientFor(7));
    expect(s.calls.map((c) => c.level)).toEqual([1, 2, 3]);
    const kinds = s.marks.map((m) => m.kind);
    expect(kinds[0]).toBe('calibration');
    expect(kinds.filter((k) => k === 'call')).toHaveLength(3);
    expect(kinds).toContain('aims');
    expect(kinds[kinds.length - 1]).toBe('rest');
    for (let i = 1; i < s.marks.length; i++) expect((s.marks[i] as { startMs: number }).startMs).toBeGreaterThanOrEqual((s.marks[i - 1] as { endMs: number }).endMs - 1);
    expect(s.rest.endMs - s.rest.startMs).toBeGreaterThanOrEqual(PASS_CONFIG.finalRestMs - 1e-6);
    expect(s.aims.segments.filter((x) => x.mode === 'aim')).toHaveLength(PASS_CONFIG.aims);
  });

  it('GT-6: a patient who dozes has a doze in the pass, and one who does not has none', () => {
    let dozers = 0; let others = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const p = patientFor(seed);
      const s = buildPassScript(p);
      if (p.profile.dozing === null) { expect(s.doze).toBeNull(); others++; } else { expect(s.doze).not.toBeNull(); dozers++; }
      if (p.profile.faceLost === null) expect(s.gap).toBeNull(); else expect(s.gap).not.toBeNull();
    }
    expect(dozers).toBeGreaterThan(5);
    expect(others).toBeGreaterThan(5);
  });

  it('GT-6: a head drop lowers the drawn pitch inside the doze and the face is out of view in the gap', () => {
    let checkedDoze = false; let checkedGap = false;
    for (let seed = 1; seed <= 200 && !(checkedDoze && checkedGap); seed++) {
      const p = patientFor(seed);
      const s = buildPassScript(p);
      if (!checkedDoze && s.doze !== null && p.profile.dozing?.direction === 'down' && p.profile.dozing.dropDeg > 20) {
        const before = s.drawnAt(s.doze.startMs + 200);
        const middle = s.drawnAt((s.doze.startMs + s.doze.endMs) / 2);
        expect(before).not.toBeNull();
        expect((middle?.pitchDeg ?? 0)).toBeLessThan((before?.pitchDeg ?? 0) - 10);
        checkedDoze = true;
      }
      if (!checkedGap && s.gap !== null) {
        expect(s.drawnAt((s.gap.startMs + s.gap.endMs) / 2)).toBeNull();
        expect(s.drawnAt(s.gap.startMs + 100)).not.toBeNull();
        checkedGap = true;
      }
    }
    expect(checkedDoze && checkedGap).toBe(true);
  });

  it('GT-6: the head moves smoothly: no frame-to-frame jump while the face is in view beyond what the speed allows', () => {
    for (const seed of [3, 11, 25]) {
      const p = patientFor(seed);
      const s = buildPassScript(p);
      const times = frameTimes(p, s.durationMs);
      let worst = 0;
      for (let i = 1; i < times.length; i++) {
        const a = s.drawnAt(times[i - 1] as number); const b = s.drawnAt(times[i] as number);
        if (a === null || b === null) continue;
        const inDoze = s.doze !== null && (times[i] as number) >= s.doze.startMs && (times[i] as number) < s.doze.endMs + 600;
        if (inDoze) continue;   // a doze ramps in 500 ms by the ghost's own rule
        worst = Math.max(worst, Math.abs(a.yawDeg - b.yawDeg), Math.abs(a.pitchDeg - b.pitchDeg));
      }
      // the head's own speed (40 deg/s, at most 2.7 deg a frame at 15 fps) plus a tremor's swing, which at 8 Hz can be 2 x amplitude a frame
      expect(worst).toBeLessThan(40 / p.camera.fps + 2 * p.profile.tremor.amplitudeDeg + 1.5);
    }
  });

  it('GT-5: the script is the same every time for a seed', () => {
    const a = buildPassScript(patientFor(9)); const b = buildPassScript(patientFor(9));
    expect(a.marks).toEqual(b.marks);
    for (const t of [0, 5000, 20000, 40000]) expect(a.drawnAt(t)).toEqual(b.drawnAt(t));
  });

  it('GT-6: a move of 30 degrees takes at least 750 ms and none takes under 500 ms', () => {
    expect(moveMs([0, 0], [30, 0])).toBe(750);
    expect(moveMs([0, 0], [1, 0])).toBe(500);
  });
});
