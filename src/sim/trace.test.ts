// GT-7, GT-19: the pose-trace format. Angles and tracker flags only; the reader checks it.
import { describe, expect, it } from 'vitest';
import { flagsOf, rowFor, rowIndexAt, rowPose, trackerTimeline, TRACE_FORMAT, TRACE_VERSION, validateTrace } from './trace.ts';
import type { PoseTrace } from './trace.ts';

const good = (): PoseTrace => ({
  format: TRACE_FORMAT, version: TRACE_VERSION, source: 'recorder',
  rows: [rowFor(0, { yawDeg: 1, pitchDeg: 2, rollDeg: 3 }, 0, 0.5), rowFor(33, null, 0, -1), rowFor(66, { yawDeg: 1.5, pitchDeg: 2, rollDeg: 3 }, 0, 0.51)],
});

describe('GT-19 pose trace format', () => {
  it('GT-19: a well-formed trace validates', () => {
    expect(validateTrace(good()).ok).toBe(true);
  });

  it('GT-19: a trace has no room for an image or a landmark', () => {
    const t = { ...good(), frames: 'data:image/png;base64,AAAA' } as unknown;
    const r = validateTrace(t);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toContain('frames: unknown field');
  });

  it('GT-19: bad rows are named', () => {
    const t = good();
    t.rows.push([10, 1, null, 3, 0, 0.5] as never);   // goes back in time and mixes null with numbers
    const r = validateTrace(t);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.length).toBeGreaterThanOrEqual(2);
  });

  it('GT-7: rows round trip through rowPose and rowIndexAt', () => {
    const t = good();
    expect(rowPose(t.rows[0] as never)).toEqual({ yawDeg: 1, pitchDeg: 2, rollDeg: 3 });
    expect(rowPose(t.rows[1] as never)).toBeNull();
    expect(rowIndexAt(t.rows, 40)).toBe(1);
    expect(rowIndexAt(t.rows, -1)).toBe(-1);
    expect(rowIndexAt(t.rows, 1000)).toBe(2);
  });

  it('GT-7: the tracker reducer run over the rows gives the flags that were saved', () => {
    const rows = [
      rowFor(0, { yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, 0, 0.5),
      rowFor(33, { yawDeg: 40, pitchDeg: 0, rollDeg: 0 }, 1, 0.5),   // a yaw jump of 40 degrees between two frames
      rowFor(66, { yawDeg: 40, pitchDeg: 0, rollDeg: 0 }, 0, 0.5),
    ];
    const timeline = trackerTimeline(rows);
    expect(flagsOf(timeline[1] as never) & 1).toBe(1);
    expect(flagsOf(timeline[2] as never) & 1).toBe(0);
  });
});
