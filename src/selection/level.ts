// The Level control (Requirements 2.6, 2.7; task 7.11). Pure: no DOM, no clock.
// A Level change shows that Level at once and sets the Charge to zero. The engine's own reset is levelChanged()
// in engine.ts; this wrapper pairs it with the Level the board shows.
import { levelChanged } from './engine.ts';
import type { EngineState, Level } from './types.ts';

export type LevelState = { level: Level; engine: EngineState };

// One Level control press: the target Level is shown immediately, and the engine's Charge goes to zero (2.7).
export function changeLevel(prev: LevelState, target: Level): LevelState {
  return { level: target, engine: levelChanged(prev.engine) };
}
