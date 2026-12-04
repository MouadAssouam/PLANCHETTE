// The address switches (task 13.2; Requirements 2.5, 5.6 to 5.9, 25.1 to 25.4).
//
// fast-check runs over arbitrary query strings: nothing throws; unknown switches change nothing; `?skin=` changes
// nothing either (the window is the one skin); `?mouse=1` wins over `?ghost=` (SAF-10); an unknown profile
// name gives no input and the notice. Scripted tests cover each rule once with a fixed address, so a failure names the rule.
//
// The profile names are passed in, as src/main.ts passes them, so this test reads no Vite-only loader except in the one
// test that checks the real profile files. Pure: no DOM, no clock. Imports sim/ and board/ only.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { GHOST_PROFILE_NAMES } from '../sim/profiles.ts';
import { parseSwitches, type StartConfig } from './switches.ts';

const NAMES: readonly string[] = ['dozing-roll', 'face-leaves-frame', 'fatigue', 'slow-drift', 'small-range', 'tremor'];
const NUM_RUNS = 200;

const EMPTY: Readonly<StartConfig> = {
  level: 1,
  pointerSource: null,
  trialSeed: null,
  ghostName: null,
  demoSession: false,
  nightMode: false,
  notices: [],
  ignored: [],
};

// Addresses are built from fragments, so every case is a readable query and the generator reaches every switch.
const FRAGMENTS: readonly string[] = [
  'level=1', 'level=2', 'level=3', 'level=4', 'level=', 'level',
  'skin=ward', 'skin=candlelight', 'skin=gold', 'skin=',
  'mouse=1', 'mouse=0', 'mouse=true', 'mouse',
  'ghost=small-range', 'ghost=trems', 'ghost=', 'ghost',
  'night=1', 'night=0', 'debug=1', 'skin', '',
];
// Printable ASCII without the three characters that split an address, so one fragment stays one switch.
const JUNK_CHARS: readonly string[] = [...' !"#$%\'()*+,-./:;<>@[\\]^_`{|}~0123456789abcdefghijklmnopqrstuvwxyz'];
const junkArb: fc.Arbitrary<string> = fc.array(fc.constantFrom(...JUNK_CHARS), { minLength: 1, maxLength: 8 }).map((chars) => chars.join(''));
const fragmentArb: fc.Arbitrary<string> = fc.oneof(fc.constantFrom(...FRAGMENTS), junkArb);
const queryArb: fc.Arbitrary<string> = fc.array(fragmentArb, { maxLength: 7 }).map((parts) => `?${parts.join('&')}`);

/** The config without the list of ignored switches, which is allowed to differ. */
function withoutIgnored(config: StartConfig): Omit<StartConfig, 'ignored'> {
  const { ignored, ...rest } = config;
  void ignored;
  return rest;
}

describe('the address switches: nothing throws and unknown switches change nothing', () => {
  it('for any string, the parse returns a config and throws nothing', () => {
    fc.assert(
      fc.property(fc.string(), (query) => {
        const config = parseSwitches(query, NAMES);
        expect(Object.keys(config).sort()).toEqual([
          // trialSeed (spec ghost-trial, GT-18) is a number that names a simulated patient to replay. It cannot act on a confirm or an alert.
          'demoSession', 'ghostName', 'ignored', 'level', 'nightMode', 'notices', 'pointerSource', 'trialSeed',
        ]);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('a query made only of ignored switches gives the empty config', () => {
    const IGNORED = ['night=0', 'debug=1', 'level=4', 'level=', 'level', 'skin=gold', 'skin=', 'skin', 'mouse=0', 'mouse=true', 'mouse', '', 'x=1'];
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...IGNORED), { maxLength: 8 }), (parts) => {
        const config = parseSwitches(`?${parts.join('&')}`, NAMES);
        expect(withoutIgnored(config)).toEqual(withoutIgnored(EMPTY));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('NGT-1: ?night=1 starts nightMode only inside a Demo_Session', () => {
    expect(parseSwitches('?night=1', NAMES)).toMatchObject({ nightMode: false });
    expect(parseSwitches('?night=1&mouse=1&skin=candlelight', NAMES)).toMatchObject({
      nightMode: true, demoSession: true,
    });
  });

  it('Requirement 25.3: the config has no field that could skip a Confirm_Offer, start an Alert or hide the Demo_Banner, for any address', () => {
    fc.assert(
      fc.property(queryArb, (query) => {
        const config = parseSwitches(query, NAMES);
        expect(Object.keys(config).sort()).toEqual(Object.keys(EMPTY).sort());
        // The Demo_Banner follows the session: it is on exactly while an input source is on.
        expect(config.demoSession).toBe(config.pointerSource !== null);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('The window is the one skin: the address chooses nothing (the amendment to 25.2 and SKN-2)', () => {
  it('over arbitrary addresses, adding or changing skin= changes nothing at all', () => {
    fc.assert(
      fc.property(fc.array(fragmentArb, { maxLength: 7 }), fc.constantFrom('skin=ward', 'skin=candlelight', 'skin=', 'skin=gold'), (before, skin) => {
        const rest = before.filter((f) => !f.startsWith('skin=') && f !== 'skin');
        const withSkin = parseSwitches(`?${[...rest, skin].join('&')}`, NAMES);
        const without = parseSwitches(`?${rest.join('&')}`, NAMES);
        if (skin === 'skin=gold' || skin === 'skin=') {
          expect(withSkin.ignored).toContain(skin);
          expect(withSkin.ignored.filter((x) => x !== skin)).toEqual(without.ignored);
          expect({ ...withSkin, ignored: [] }).toEqual({ ...without, ignored: [] });
        } else {
          expect(withSkin).toEqual(without);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('the pointer source', () => {
  it('SAF-10: mouse=1 wins over ghost=, whatever the ghost name, its order and the rest of the address', () => {
    fc.assert(
      fc.property(fc.array(fragmentArb, { maxLength: 5 }), fc.array(fragmentArb, { maxLength: 5 }), fc.string(), (before, after, ghost) => {
        const config = parseSwitches(`?${[...before, 'mouse=1', `ghost=${ghost}`, ...after].join('&')}`, NAMES);
        expect(config.pointerSource).toBe('mouse');
        expect(config.ghostName).toBeNull();
        expect(config.demoSession).toBe(true);
        expect(config.notices).not.toContain('unknown-demo-pointer');
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('an unknown profile name gives no input, a Ward start and the notice', () => {
    fc.assert(
      fc.property(fc.array(fragmentArb, { maxLength: 5 }), fc.string().filter((s) => !NAMES.includes(s)), (before, ghost) => {
        const config = parseSwitches(`?${[...before.filter((f) => f !== 'mouse=1' && f !== 'skin=candlelight' && f !== 'ghost=small-range'), `ghost=${ghost}`].join('&')}`, NAMES);
        expect(config.pointerSource).toBeNull();
        expect(config.demoSession).toBe(false);
        expect(config.notices).toEqual(['unknown-demo-pointer']);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('a known profile name turns the Demo pointer on, with that profile', () => {
    fc.assert(
      fc.property(fc.constantFrom(...NAMES), fc.array(fragmentArb, { maxLength: 5 }), (name, before) => {
        const config = parseSwitches(`?${[...before.filter((f) => f !== 'mouse=1' && !f.startsWith('ghost=')), `ghost=${name}`].join('&')}`, NAMES);
        expect(config.pointerSource).toBe('demo');
        expect(config.ghostName).toBe(name);
        expect(config.demoSession).toBe(true);
        expect(config.notices).toEqual([]);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('each rule once, with a fixed address', () => {
  it('Requirement 2.5: the Level is 1 unless the address names 1, 2 or 3', () => {
    expect(parseSwitches('', NAMES).level).toBe(1);
    expect(parseSwitches('?level=1', NAMES).level).toBe(1);
    expect(parseSwitches('?level=2', NAMES).level).toBe(2);
    expect(parseSwitches('?level=3', NAMES).level).toBe(3);
    expect(parseSwitches('?level=4', NAMES).level).toBe(1);
    expect(parseSwitches('?level=', NAMES).level).toBe(1);
    expect(parseSwitches('?level', NAMES).level).toBe(1);
    // The first valid value of a switch wins, and a value that is not valid is skipped.
    expect(parseSwitches('?level=2&level=3', NAMES).level).toBe(2);
    expect(parseSwitches('?level=4&level=3', NAMES).level).toBe(3);
    expect(parseSwitches('?skin=gold&skin=candlelight&mouse=1', NAMES).ignored).toEqual(['skin=gold']);
  });

  it('Requirement 25.2, amended: skin=ward|candlelight is accepted and changes nothing; an unknown value is still ignored', () => {
    expect(parseSwitches('?skin=candlelight', NAMES)).toEqual(EMPTY);
    expect(parseSwitches('?skin=candlelight&ghost=trems', NAMES)).toEqual(parseSwitches('?ghost=trems', NAMES));
    expect(parseSwitches('?skin=ward', NAMES)).toEqual(EMPTY);
    expect(parseSwitches('?skin=gold', NAMES).ignored).toEqual(['skin=gold']);
  });

  it('Requirement 25.4: night=1 is ignored, and the empty address starts at Level 1, with no input', () => {
    const night = parseSwitches('?night=1', NAMES);
    expect(withoutIgnored(night)).toEqual(withoutIgnored(EMPTY));
    expect(night.ignored).toEqual(['night=1']);
    expect(parseSwitches('', NAMES)).toEqual(EMPTY);
    expect(parseSwitches('?', NAMES)).toEqual(EMPTY);
  });

  it('Requirement 5.9: ?ghost= with an unknown name names the switch it ignored', () => {
    const config = parseSwitches('?ghost=trems', NAMES);
    expect(config.pointerSource).toBeNull();
    expect(config.notices).toEqual(['unknown-demo-pointer']);
    expect(config.ignored).toEqual(['ghost=trems']);
  });

  it('the six profile files by name, as the Demo pointer list shows them', () => {
    expect(GHOST_PROFILE_NAMES.length).toBe(6);
    for (const name of GHOST_PROFILE_NAMES) {
      expect(parseSwitches(`?ghost=${name}`, GHOST_PROFILE_NAMES)).toMatchObject({ pointerSource: 'demo', ghostName: name });
    }
  });

  it('percent-encoding and "+" are decoded, and a malformed escape is kept as written', () => {
    expect(parseSwitches('?ghost=small%2Drange', NAMES).ghostName).toBe('small-range');
    expect(parseSwitches('?level=%32', NAMES).level).toBe(2);
    expect(parseSwitches('?ghost=small+range', NAMES).pointerSource).toBeNull();
    expect(parseSwitches('?ghost=%E0%A4%A', NAMES).ignored).toEqual(['ghost=%E0%A4%A']);
  });

  it('a query without the leading "?" is read the same way', () => {
    expect(parseSwitches('mouse=1&level=3', NAMES)).toEqual(parseSwitches('?mouse=1&level=3', NAMES));
  });
});
