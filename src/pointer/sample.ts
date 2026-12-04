// Pointer types (design, "Data Models"): one Pointer_Sample per input reading, from Mouse_Mode, the Demo_Pointer or
// (spec camera-calibration) the camera.
import type { HeadPose } from '../tracking/pose.ts';

export type BoardPosition = { x: number; y: number };     // Board_Units; (0,0) top-left
/** Where a sample comes from. The camera is a real patient's input, so a camera session is never a Demo_Session. */
export type PointerSource = 'mouse' | 'demo' | 'camera';
export type PointerSample = {     // the glossary's Pointer_Sample; types are PascalCase (structure.md)
  tMs: number;                       // time is an input; pure code never reads the clock
  position: BoardPosition | null;    // null when the mouse is off the board, or the face is lost
  pose: HeadPose | null;             // null in Mouse_Mode
  source: PointerSource;
  // The three fields below come from the camera (spec camera-calibration, Requirements 16 and 18) and are absent
  // for the mouse and the demo pointer, whose samples are fresh by construction.
  /** How old the newest confident pose is at tMs. */
  poseAgeMs?: number | null;
  /** The measured interval between input frames, which caps the time one tick may count (18.1). */
  inputIntervalMs?: number | null;
  /** The tracker saw the face jump across the frame between two frames (16.1). */
  viewChanged?: boolean;
};
