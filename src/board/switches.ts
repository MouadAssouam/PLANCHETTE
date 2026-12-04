// The address switches (task 13.1; Requirements 2.5, 5.6 to 5.9, 25.1 to 25.4). Pure: no DOM, no clock.
//
// It turns a query string and the Ghost_Profile names into the start config: the Level, the pointer source, the notices
// the Nurse_Drawer starts with, and the switches that were ignored. src/main.ts reads window.location.search and hands it
// in; nothing here touches the browser.
//
// Rules (Requirement 25):
// - `?level=1|2|3`, else Level 1 (2.5). An unknown value is ignored.
// - `?skin=ward|candlelight` is accepted, and changes nothing: the Board is always shown in the Breathing Window (the
//   owner's amendment to 25.2 and SKN-2). It stays a known switch so earlier links keep working and are
//   not reported as ignored; an unknown value still is.
// - `?mouse=1` turns Mouse_Mode on and wins over `?ghost=<name>` (5.6, 5.8).
// - `?ghost=<name>` with a known profile turns the Demo pointer on (5.7). With an unknown name the Board starts with no
//   input and the Nurse_Drawer shows the notice (5.9).
// - Unknown switches and unknown values, and `?night=1`, are ignored (25.1, 25.4). When a switch appears more than
//   once, its first valid value wins; every value that is not valid is ignored.
//
// The config has no field that could skip a Confirm_Offer, start an Alert or hide the Demo_Banner (25.3): it names a
// Level, a pointer source and notices, and nothing else. The Demo_Banner follows the session, not the address.

import type { NoticeId } from '../copy/index.ts';
import type { PointerSource } from '../pointer/sample.ts';
import type { Level } from '../selection/types.ts';

/** What the address says at the start of the session. Nothing in it can act on a Confirm_Offer or an Alert (25.3). */
export type StartConfig = {
  /** The Level to show: 1 unless the address names 1, 2 or 3 (Requirements 2.5, 25.1). */
  readonly level: Level;
  /** The pointer source at the start: Mouse_Mode, the Demo pointer, or null for no input (5.6 to 5.9). */
  readonly pointerSource: PointerSource | null;
  /** The simulated patient of `?trial=<seed>`, or null. The replay loads only on this link (spec ghost-trial, GT-2, GT-18). */
  readonly trialSeed: number | null;
  /** The Ghost_Profile the Demo pointer uses, or null when it is off. */
  readonly ghostName: string | null;
  /** True while Mouse_Mode or the Demo_Pointer is on: a Demo_Session, so the Demo_Banner shows (SAF-10, 25.3). */
  readonly demoSession: boolean;
  /** True when Night_Mode starts asleep from `?night=1` in a Demo_Session (Spec 4 Req 2.4, nurse item 14). */
  readonly nightMode: boolean;
  /** The notices the Nurse_Drawer and the Nurse_Handle start with (5.9). */
  readonly notices: readonly NoticeId[];
  /** Every switch the address gave that was ignored, as `name=value` in address order (25.1, 25.4). */
  readonly ignored: readonly string[];
};

/** One switch of the query string: its name, its value ("" when there is no "="), or null when the pair is empty. */
type Pair = { name: string; value: string } | null;

// Decodes percent-encoding. A malformed escape is kept as written, so no address can make the parse throw.
function decode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

/** The switches of a query string, with or without its "?", in address order. Empty pairs are skipped. */
function parseQuery(query: string): Pair[] {
  const text = query.startsWith('?') ? query.slice(1) : query;
  if (text.length === 0) return [];
  return text.split('&').map((part): Pair => {
    if (part.length === 0) return null;
    const eq = part.indexOf('=');
    if (eq < 0) return { name: decode(part), value: '' };
    return { name: decode(part.slice(0, eq)), value: decode(part.slice(eq + 1)) };
  });
}

/** The first value of a switch that `valid` accepts, or undefined when the address gives none. */
function firstValid(pairs: readonly Pair[], name: string, valid: (value: string) => boolean): string | undefined {
  for (const pair of pairs) {
    if (pair !== null && pair.name === name && valid(pair.value)) return pair.value;
  }
  return undefined;
}

/** True when the address gives this switch at all. */
function has(pairs: readonly Pair[], name: string): boolean {
  return pairs.some((pair) => pair !== null && pair.name === name);
}

function isLevelValue(value: string): boolean {
  return value === '1' || value === '2' || value === '3';
}

function isSeedValue(value: string): boolean {
  return /^[1-9][0-9]{0,8}$/.test(value);
}

function isSkinValue(value: string): boolean {
  return value === 'ward' || value === 'candlelight';
}

/**
 * The start config for a query string and the Ghost_Profile names (sorted or not; only membership matters).
 * Never throws: any string is a query string, and anything it does not understand is ignored.
 *
 * When a switch appears more than once, its first valid value wins. A value that is not valid is ignored, so
 * `?level=4&level=2` gives Level 2 and `?skin=gold&skin=candlelight` asks for Candlelight.
 */
export function parseSwitches(query: string, profileNames: readonly string[]): StartConfig {
  const pairs = parseQuery(query);
  const known = new Set<string>(['level', 'skin', 'mouse', 'ghost', 'night', 'trial']);
  const invalid = (name: string, valid: (value: string) => boolean): string[] => {
    const out: string[] = [];
    for (const pair of pairs) {
      if (pair !== null && pair.name === name && !valid(pair.value)) out.push(`${name}=${pair.value}`);
    }
    return out;
  };

  // The Level (2.5): 1 unless the address names 1, 2 or 3. Another value is ignored.
  const levelValue = firstValid(pairs, 'level', isLevelValue);
  const level = levelValue === undefined ? 1 : (Number(levelValue) as Level);

  // `?skin=` is accepted and ignored (the window is the one skin); an unknown value is still reported below.
  // Night mode (Spec 4 Req 2.4, nurse item 14): `?night=1` starts asleep only in a Demo_Session.
  const asksNight = firstValid(pairs, 'night', (value) => value === '1') !== undefined;

  // The pointer source (5.6 to 5.9). `?mouse=1` wins over `?ghost=<name>` (5.8).
  const mouse = firstValid(pairs, 'mouse', (value) => value === '1') !== undefined;
  const ghostValue = firstValid(pairs, 'ghost', (value) => profileNames.includes(value));
  const notices: NoticeId[] = [];
  let pointerSource: PointerSource | null = null;
  let ghostName: string | null = null;
  // `?trial=<seed>` (GT-18): a demo input, and it wins over `?mouse=1` and `?ghost=` when its value is a positive whole number.
  const trialValue = firstValid(pairs, 'trial', isSeedValue);
  const trialSeed = trialValue === undefined ? null : Number(trialValue);
  if (trialSeed !== null) {
    pointerSource = 'demo';
  } else if (mouse) {
    pointerSource = 'mouse';
  } else if (ghostValue !== undefined) {
    pointerSource = 'demo';
    ghostName = ghostValue;
  } else if (has(pairs, 'ghost')) {
    // An unknown name starts with no input, and the drawer says so (5.9).
    notices.push('unknown-demo-pointer');
  }

  const demoSession = pointerSource !== null;
  const nightMode = demoSession && asksNight;
  // What was ignored (25.1, 25.4): unknown/invalid switches, overridden `?ghost=`, and `?night=1` outside a Demo_Session.
  const ignored: string[] = [
    ...invalid('level', isLevelValue),
    ...invalid('skin', isSkinValue),
    ...invalid('mouse', (value) => value === '1'),
    ...invalid('night', (value) => value === '1'),
    ...invalid('trial', isSeedValue),
    ...(!demoSession && asksNight ? ['night=1'] : []),
    ...(mouse || trialSeed !== null ? pairs.flatMap((pair) => (pair !== null && pair.name === 'ghost' ? [`ghost=${pair.value}`] : [])) : invalid('ghost', (value) => profileNames.includes(value))),
    ...(trialSeed !== null && mouse ? ['mouse=1'] : []),
    ...pairs.flatMap((pair) => (pair !== null && !known.has(pair.name) ? [`${pair.name}=${pair.value}`] : [])),
  ];

  return {
    level,
    pointerSource,
    trialSeed,
    ghostName,
    demoSession,
    nightMode,
    notices,
    ignored,
  };
}
