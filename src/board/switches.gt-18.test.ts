// GT-18: ?trial=<seed> is a demo input that replays a simulated patient. It never starts a patient session.
import { describe, expect, it } from 'vitest';
import { parseSwitches } from './switches.ts';

const NAMES = ['tremor', 'small-range'];

describe('GT-18 the ?trial=<seed> switch', () => {
  it('GT-18: a positive whole number starts a Demo_Session with that seed', () => {
    const c = parseSwitches('?trial=17', NAMES);
    expect(c.trialSeed).toBe(17);
    expect(c.pointerSource).toBe('demo');
    expect(c.demoSession).toBe(true);
    expect(c.ghostName).toBeNull();
    expect(c.ignored).toEqual([]);
  });

  it('GT-18: anything else is ignored and starts no input', () => {
    for (const bad of ['trial=0', 'trial=-3', 'trial=1.5', 'trial=abc', 'trial=', 'trial', 'trial=1234567890', 'trial=007']) {
      const c = parseSwitches(`?${bad}`, NAMES);
      expect(c.trialSeed, bad).toBeNull();
      expect(c.pointerSource, bad).toBeNull();
      expect(c.demoSession, bad).toBe(false);
      expect(c.ignored.length, bad).toBe(1);
    }
  });

  it('GT-18: a valid seed wins over mouse mode and the demo pointer, which are then reported as ignored', () => {
    const c = parseSwitches('?mouse=1&ghost=tremor&trial=5', NAMES);
    expect(c.trialSeed).toBe(5);
    expect(c.pointerSource).toBe('demo');
    expect(c.ghostName).toBeNull();
    expect(c.ignored).toEqual(['ghost=tremor', 'mouse=1']);
  });

  it('GT-18: the first valid value wins, and a replay starts in Ward', () => {
    const c = parseSwitches('?trial=x&trial=9&trial=10&skin=candlelight', NAMES);
    expect(c.trialSeed).toBe(9);
    expect(c.nightMode).toBe(false);
  });

  it('GT-18: ?trial= cannot skip a confirm step or hide the demo banner: the config has no such field', () => {
    const c = parseSwitches('?trial=3', NAMES);
    expect(Object.keys(c).sort()).toEqual(['demoSession', 'ghostName', 'ignored', 'level', 'nightMode', 'notices', 'pointerSource', 'trialSeed']);
  });
});
