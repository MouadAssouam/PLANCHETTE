import { describe, expect, it } from 'vitest';
import {
  CANDLE_DRIFT,
  CANDLELIGHT,
  FADE_CSS_NAME,
  SKIN_FADE_MS,
  SKINS,
  WARD,
  contrastRatio,
  cssCustomProperties,
  tokenContrast,
  type SkinTokens,
  type TokenName,
} from './tokens';

// The floors come from accessibility.md, written here on purpose: the test does not read `minRatio` from tokens.ts, so
// lowering a floor in the token table cannot make this test pass.
const FLOORS: Record<TokenName, number> = {
  label: 7,
  messageText: 7,
  otherText: 4.5,
  rest: 4.5,
  pointer: 3,
  chargeRing: 3,
  targetBorder: 3,
  brass: 3,
  // Moonlight is a decorative tint: nothing is read from it, so there is no floor to hold (1:1 is always true).
  moonlight: 1,
};

const TOKEN_NAMES = Object.keys(FLOORS) as TokenName[];

describe('skin contrast (Requirements 7.11, 22.1; accessibility.md)', () => {
  for (const skin of Object.values(SKINS) as SkinTokens[]) {
    for (const name of TOKEN_NAMES) {
      it(`${skin.name} ${name} meets its WCAG floor of ${FLOORS[name]}:1`, () => {
        const ratio = tokenContrast(skin, name);
        expect(ratio, `${skin.name} ${name} is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(FLOORS[name]);
      });
    }

    it(`${skin.name} covers every token with a floor`, () => {
      expect(Object.keys(skin.tokens).sort()).toEqual([...TOKEN_NAMES].sort());
    });
  }

  it('measures the contrast with the WCAG formula (white on black is 21:1)', () => {
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
  });

  it('exposes every token as a custom property the stylesheets can read', () => {
    for (const skin of Object.values(SKINS) as SkinTokens[]) {
      const props = cssCustomProperties(skin);
      for (const name of TOKEN_NAMES) {
        expect(props[skin.tokens[name].cssName]).toBe(skin.tokens[name].hex);
      }
    }
  });
});

describe('skin motion limits (Requirements 16.6, 22.4; accessibility.md)', () => {
  it('ATT-2 the screen fade lasts at least 300 ms', () => {
    expect(SKIN_FADE_MS).toBeGreaterThanOrEqual(300);
    expect(cssCustomProperties(WARD)[FADE_CSS_NAME]).toBe(`${SKIN_FADE_MS}ms`);
  });

  it('ATT-2 the Candlelight light drift changes luminance by at most 10%', () => {
    expect(CANDLE_DRIFT.maxLuminanceChange).toBeLessThanOrEqual(0.1);
    expect(CANDLELIGHT.drift).not.toBeNull();
    expect(CANDLELIGHT.drift?.maxLuminanceChange).toBeLessThanOrEqual(0.1);
  });

  it('ATT-2 the Candlelight light drift has a period of at least 3 s', () => {
    expect(CANDLE_DRIFT.minPeriodMs).toBeGreaterThanOrEqual(3000);
    expect(CANDLELIGHT.drift?.minPeriodMs).toBeGreaterThanOrEqual(3000);
  });

  it('ATT-2 Ward has no decorative motion', () => {
    expect(WARD.drift).toBeNull();
  });
});
