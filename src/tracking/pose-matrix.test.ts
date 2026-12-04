// Regression tests for poseFromMatrix() pinned to real matrices captured from the self-hosted MediaPipe
// face_landmarker.task using a 3D synthetic head rotated through 7 ground-truth poses (Requirement 1.4).
import { describe, expect, it } from 'vitest';
import { poseFromMatrix } from './landmarker.dom.ts';

// Measured column-major 4x4 matrices from real MediaPipe Face Landmarker output (camera space: +X right, +Y up, +Z out).
const NEUTRAL = [1, -0.007, -0.007, 0, 0.007, 0.994, 0.109, 0, 0.006, -0.109, 0.994, 0, 0, 0, -50, 1];
const PATIENT_RIGHT = [0.907, 0.014, 0.422, 0, -0.073, 0.99, 0.123, 0, -0.415, -0.143, 0.898, 0, 0, 0, -50, 1];
const PATIENT_LEFT = [0.904, -0.02, -0.426, 0, 0.093, 0.984, 0.153, 0, 0.416, -0.178, 0.892, 0, 0, 0, -50, 1];
const CHIN_UP = [1, -0.025, -0.019, 0, 0.024, 0.998, -0.061, 0, 0.02, 0.06, 0.998, 0, 0, 0, -50, 1];
const CHIN_DOWN = [1, 0.002, -0.008, 0, 0.001, 0.927, 0.376, 0, 0.008, -0.376, 0.927, 0, 0, 0, -50, 1];
const ROLL_RIGHT = [0.952, 0.306, -0.013, 0, -0.302, 0.947, 0.11, 0, 0.046, -0.101, 0.994, 0, 0, 0, -50, 1];
const ROLL_LEFT = [0.95, -0.311, -0.015, 0, 0.31, 0.943, 0.116, 0, -0.022, -0.115, 0.993, 0, 0, 0, -50, 1];

describe('poseFromMatrix (verified against real self-hosted MediaPipe Face Landmarker via 3D synthetic head)', () => {
  it('NEUTRAL reads near 0 deg yaw and near 0 deg roll (no +/-180 deg wraparound)', () => {
    const p = poseFromMatrix(NEUTRAL)!;
    expect(Math.abs(p.yawDeg)).toBeLessThan(2);
    expect(Math.abs(p.rollDeg)).toBeLessThan(2);
  });

  it('PATIENT_RIGHT -> positive yaw; PATIENT_LEFT -> negative yaw', () => {
    const right = poseFromMatrix(PATIENT_RIGHT)!;
    const left = poseFromMatrix(PATIENT_LEFT)!;
    expect(right.yawDeg).toBeGreaterThan(20);
    expect(left.yawDeg).toBeLessThan(-20);
  });

  it('CHIN_UP -> higher/positive pitch; CHIN_DOWN -> lower/negative pitch (dozing drops negative)', () => {
    const neutral = poseFromMatrix(NEUTRAL)!;
    const up = poseFromMatrix(CHIN_UP)!;
    const down = poseFromMatrix(CHIN_DOWN)!;
    expect(up.pitchDeg).toBeGreaterThan(neutral.pitchDeg + 5);
    expect(down.pitchDeg).toBeLessThan(neutral.pitchDeg - 10);
    expect(up.pitchDeg).toBeGreaterThan(0);
    expect(down.pitchDeg).toBeLessThan(-15);
  });

  it('ROLL_RIGHT -> positive roll; ROLL_LEFT -> negative roll', () => {
    const right = poseFromMatrix(ROLL_RIGHT)!;
    const left = poseFromMatrix(ROLL_LEFT)!;
    expect(right.rollDeg).toBeGreaterThan(15);
    expect(right.rollDeg).toBeLessThan(25);
    expect(left.rollDeg).toBeLessThan(-15);
    expect(left.rollDeg).toBeGreaterThan(-25);
  });
});
