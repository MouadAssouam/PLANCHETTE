// The rotation a simulated head is drawn with (spec ghost-trial, task 1; GT-1, GT-3).
//
// Pure. The drawn yaw, pitch and roll are the ground truth of the trial, so the matrix built here is the exact
// inverse of poseFromMatrix (src/tracking/landmarker.dom.ts), which reads a column-major OpenGL camera-space matrix:
//   yaw   = -asin(fx / |f|)        f = column 2, the face's forward axis, out of the nose
//   pitch =  asin(fy / |f|)
//   roll  =  atan2(-ux, uy)        u = column 1, the head's up axis
// So the forward axis is f = (-sin yaw, sin pitch, sqrt(1 - sin²yaw - sin²pitch)), and the up axis is the one in the
// plane of f and the camera's y axis, turned about f until its roll is exact. The right axis is u × f.
// Camera space: x right in the image, y up, z toward the viewer. At rest the matrix is the identity.
//
// Beyond about 60° of yaw and pitch together the forward axis has no real z component; the angles are then scaled
// down to keep it a unit vector. The trial's poses stay far inside that.

import type { HeadPose } from '../../tracking/pose.ts';

export type Vec3 = readonly [number, number, number];

const DEG = Math.PI / 180;

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(v: Vec3): Vec3 {
  const n = Math.hypot(v[0], v[1], v[2]);
  return n === 0 ? [0, 1, 0] : [v[0] / n, v[1] / n, v[2] / n];
}

/** The head's three axes in camera space for a drawn pose: right, up, forward. */
export function axesForPose(pose: HeadPose): { right: Vec3; up: Vec3; forward: Vec3 } {
  let sy = Math.sin(pose.yawDeg * DEG);
  let sp = Math.sin(pose.pitchDeg * DEG);
  const limit = sy * sy + sp * sp;
  if (limit > 0.999) {
    const k = Math.sqrt(0.999 / limit);
    sy *= k;
    sp *= k;
  }
  const forward: Vec3 = [-sy, sp, Math.sqrt(Math.max(0, 1 - sy * sy - sp * sp))];
  // The up axis nearest the camera's y axis, perpendicular to f, then turned about f until the roll is exact.
  const fy = forward[1];
  const u0 = normalize([-fy * forward[0], 1 - fy * forward[1], -fy * forward[2]]);
  const w = cross(forward, u0);
  const r = pose.rollDeg * DEG;
  const A = u0[0] * Math.cos(r) + u0[1] * Math.sin(r);
  const B = w[0] * Math.cos(r) + w[1] * Math.sin(r);
  let theta = Math.atan2(-A, B);
  const uyAt = (t: number): number => u0[1] * Math.cos(t) + w[1] * Math.sin(t);
  if (uyAt(theta) < 0) theta += Math.PI;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const up: Vec3 = [u0[0] * c + w[0] * s, u0[1] * c + w[1] * s, u0[2] * c + w[2] * s];
  const right = cross(up, forward);
  return { right, up, forward };
}

/** The 4×4 column-major matrix MediaPipe would report for a head drawn at this pose, with no translation. */
export function matrixForPose(pose: HeadPose): number[] {
  const { right, up, forward } = axesForPose(pose);
  return [
    right[0], right[1], right[2], 0,
    up[0], up[1], up[2], 0,
    forward[0], forward[1], forward[2], 0,
    0, 0, 0, 1,
  ];
}

/** The 3×3 column-major rotation (head axes in camera space), for the shader's mat3. */
export function rotation3ForPose(pose: HeadPose): number[] {
  const { right, up, forward } = axesForPose(pose);
  return [...right, ...up, ...forward];
}

/** The sum of two poses' angles: how the trial puts a resting pose and a camera angle on top of a ghost's pose. */
export function addPoses(a: HeadPose, b: HeadPose): HeadPose {
  return { yawDeg: a.yawDeg + b.yawDeg, pitchDeg: a.pitchDeg + b.pitchDeg, rollDeg: a.rollDeg + b.rollDeg };
}
