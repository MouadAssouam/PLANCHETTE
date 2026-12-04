// Tests for the fixed demo script (task 11.3, Requirement 6.6). Names carry SAF-2 because the script must never
// aim the Demo_Pointer at an Urgent_Target or a Confirm_Target, which would send an alert in a demo.

import { describe, expect, it } from 'vitest';
import { DEMO_WORDS, type TargetId } from '../copy/index.ts';
import { layoutEntry, shownTargetIds } from './layout.ts';
import {
  DEMO_SCRIPT_WORD, DEMO_SCRIPTS, demoScript, letterTargetId, spellingIds,
} from './demo-script.ts';

const URGENT_AND_CONFIRM: readonly TargetId[] = ['call', 'cant-breathe', 'confirm-call', 'confirm-cant-breathe'];

describe('demo script (Requirement 6.6)', () => {
  it('SAF-2 no level script aims at an Urgent_Target or a Confirm_Target', () => {
    for (const level of [1, 2, 3] as const) {
      for (const id of demoScript(level)) {
        expect(URGENT_AND_CONFIRM, `level ${level} aims at ${id}`).not.toContain(id);
      }
    }
  });

  it('SAF-2 every scripted id is a real Target that its Level shows', () => {
    for (const level of [1, 2, 3] as const) {
      const shown = shownTargetIds(level, 1);
      for (const id of demoScript(level)) {
        expect(layoutEntry(id), `no layout entry for ${id}`).toBeDefined();
        expect(shown, `level ${level} does not show ${id}`).toContain(id);
      }
    }
  });

  it('SAF-2 every level script is non-empty', () => {
    for (const level of [1, 2, 3] as const) {
      expect(demoScript(level).length).toBeGreaterThan(0);
    }
  });

  it('SAF-2 the Level 3 script spells the demo word letter by letter, then selects SPEAK', () => {
    const script = DEMO_SCRIPTS[3];
    expect(DEMO_WORDS).toContain(DEMO_SCRIPT_WORD);
    expect(script.slice(0, -1)).toEqual(spellingIds(DEMO_SCRIPT_WORD));
    expect(script[script.length - 1]).toBe('speak');
    const spelled = script.slice(0, -1).map((id) => id.replace('letter-', '').toUpperCase()).join('');
    expect(spelled).toBe(DEMO_SCRIPT_WORD);
  });

  it('SAF-2 every reviewed demo word spells to itself through letter Targets', () => {
    for (const word of DEMO_WORDS) {
      const ids = spellingIds(word);
      expect(ids.map((id) => id.replace('letter-', '').toUpperCase()).join('')).toBe(word);
      for (const id of ids) expect(shownTargetIds(3)).toContain(id);
    }
  });

  it('letterTargetId maps a letter to its Target and rejects anything else', () => {
    expect(letterTargetId('H')).toBe('letter-h');
    expect(() => letterTargetId('1')).toThrow();
    expect(() => letterTargetId('ab')).toThrow();
  });
});
