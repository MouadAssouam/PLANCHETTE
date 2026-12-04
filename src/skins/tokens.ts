// The skin tokens (task 9.7; Requirements 7.11, 16.6, 22.1, 22.4): each skin's colours as data, the background each
// foreground is shown on, the CSS custom-property names the stylesheets read, the fade duration and the Candlelight
// drift limits. The computed WCAG contrast ratios live here too, so the contrast test (9.8) checks the same numbers.
//
// Rules for this file:
// - Pure data and pure functions. No DOM, no clock, no imports. Plain Node can run it.
// - Skins change looks, never geometry. Nothing here holds a position or a size of a Target (LAY-1).
// - These are starting values from design.md ("Starting colour tokens and contrast"). A token edit is caught by the
//   contrast test.

export type SkinName = 'ward' | 'candlelight';

export const SKIN_NAMES: readonly SkinName[] = ['ward', 'candlelight'];

// Ward is the default skin (SKN-2, Requirement 16.1).
export const DEFAULT_SKIN: SkinName = 'ward';

// Every colour a stylesheet paints with. The word "REST" has its own token (7.11), quieter than the labels on purpose.
// "brass" is Candlelight's metal: the lines, rims and corner brackets, with the 3:1 of a border. "moonlight" is its cold
// light in the mist and the beams; nothing is ever read from it, so it has no floor.
export type TokenName =
  | 'label' | 'messageText' | 'otherText' | 'pointer' | 'chargeRing' | 'targetBorder' | 'rest' | 'brass' | 'moonlight';

// The background a token is shown on: the board itself, or the Message_Strip panel.
export type Backdrop = 'board' | 'messagePanel';

export interface TokenSpec {
  // The custom property the stylesheets read, for example `var(--skin-label)`.
  readonly cssName: string;
  readonly hex: string;
  readonly against: Backdrop;
  // The WCAG floor from accessibility.md: 7:1 for board labels and the Message_Strip, 4.5:1 for other text and REST,
  // 3:1 for the pointer, the Charge_Ring, focus outlines and Target borders.
  readonly minRatio: number;
}

// The Candlelight light drift (Requirement 16.6): at most 10% luminance change, with a period of at least 3 s.
export interface DriftLimits {
  readonly maxLuminanceChange: number;
  readonly minPeriodMs: number;
}

export interface SkinTokens {
  readonly name: SkinName;
  // Backdrops, as custom properties too.
  readonly boardCssName: string;
  readonly board: string;
  readonly messagePanelCssName: string;
  readonly messagePanel: string;
  // The table the board stands on (Candlelight only; Ward sets it to its board colour).
  readonly tableCssName: string;
  readonly table: string;
  readonly tokens: Record<TokenName, TokenSpec>;
  // Ward has no decorative motion (accessibility.md), so its drift is null.
  readonly drift: DriftLimits | null;
}

// Screen changes fade over at least 300 ms, so nothing appears suddenly (Requirement 22.4, accessibility.md).
export const SKIN_FADE_MS = 300;

export const CANDLE_DRIFT: DriftLimits = { maxLuminanceChange: 0.1, minPeriodMs: 3000 };

export const WARD: SkinTokens = {
  name: 'ward',
  boardCssName: '--skin-board',
  board: '#0B0F14',
  messagePanelCssName: '--skin-message-panel',
  messagePanel: '#15202B',
  tableCssName: '--skin-table',
  table: '#0B0F14',
  tokens: {
    label: { cssName: '--skin-label', hex: '#FFFFFF', against: 'board', minRatio: 7 },
    messageText: { cssName: '--skin-message-text', hex: '#FFFFFF', against: 'messagePanel', minRatio: 7 },
    otherText: { cssName: '--skin-text', hex: '#D7DEE6', against: 'board', minRatio: 4.5 },
    pointer: { cssName: '--skin-pointer', hex: '#49C2FF', against: 'board', minRatio: 3 },
    chargeRing: { cssName: '--skin-charge-ring', hex: '#8FE3A2', against: 'board', minRatio: 3 },
    targetBorder: { cssName: '--skin-target-border', hex: '#9FB2C4', against: 'board', minRatio: 3 },
    rest: { cssName: '--skin-rest', hex: '#8E9BA8', against: 'board', minRatio: 4.5 },
    // Ward paints nothing with these two; they are here so every skin carries every token.
    brass: { cssName: '--skin-brass', hex: '#9FB2C4', against: 'board', minRatio: 3 },
    moonlight: { cssName: '--skin-moonlight', hex: '#D7DEE6', against: 'board', minRatio: 1 },
  },
  drift: null,
};

// The Breathing Window (the Costume Contest repaint, chosen over walnut-and-gold): the board is a windowpane at night,
// frosted at the edges and clear where the letters shine through from the warm room. The letters are etched ivory-blue,
// the rims and rail are pewter (frost steel) — there is no gold anywhere — and the warm tokens are only the planchette's
// thaw halo, the flame of the Charge_Ring and the two candles on the sill. The moon is the rest cue (CND-15), seen
// outside the pane. Night blue is darker than walnut, so every floor has more headroom than the flat table needs; the
// painted battery (docs/evidence/contrast) remains the authority for anything frost or glow actually adds.
export const CANDLELIGHT: SkinTokens = {
  name: 'candlelight',
  boardCssName: '--skin-board',
  board: '#0D1826',
  messagePanelCssName: '--skin-message-panel',
  messagePanel: '#13202F',
  // The table the board hangs over: deeper night than the pane, so the pane reads as glass (CND-6, CND-7).
  tableCssName: '--skin-table',
  table: '#080F18',
  tokens: {
    label: { cssName: '--skin-label', hex: '#EAF2FB', against: 'board', minRatio: 7 },
    messageText: { cssName: '--skin-message-text', hex: '#EAF2FB', against: 'messagePanel', minRatio: 7 },
    otherText: { cssName: '--skin-text', hex: '#C7D6E6', against: 'board', minRatio: 4.5 },
    pointer: { cssName: '--skin-pointer', hex: '#FFC46C', against: 'board', minRatio: 3 },
    chargeRing: { cssName: '--skin-charge-ring', hex: '#FFD08A', against: 'board', minRatio: 3 },
    targetBorder: { cssName: '--skin-target-border', hex: '#DCE9F5', against: 'board', minRatio: 3 },
    rest: { cssName: '--skin-rest', hex: '#AEBDD0', against: 'board', minRatio: 4.5 },
    brass: { cssName: '--skin-brass', hex: '#AEBDD0', against: 'board', minRatio: 3 },
    moonlight: { cssName: '--skin-moonlight', hex: '#BFD3E8', against: 'board', minRatio: 1 },
  },
  drift: CANDLE_DRIFT,
};

export const SKINS: Record<SkinName, SkinTokens> = { ward: WARD, candlelight: CANDLELIGHT };

// The custom property that carries the fade duration, read by the stylesheets.
export const FADE_CSS_NAME = '--skin-fade-ms';

const HEX_PATTERN = /^#([0-9A-Fa-f]{6})$/;

// WCAG relative luminance of a `#RRGGBB` colour, from 0 (black) to 1 (white).
export function relativeLuminance(hex: string): number {
  const match = HEX_PATTERN.exec(hex);
  if (match === null) throw new Error(`Not a #RRGGBB colour: ${hex}`);
  const hexDigits = match[1] ?? '';
  const channels = [0, 2, 4].map((offset) => parseInt(hexDigits.slice(offset, offset + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

// WCAG contrast ratio between two `#RRGGBB` colours, from 1 to 21, order does not matter.
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// The contrast of one token against the backdrop it is shown on, in the same skin.
export function tokenContrast(skin: SkinTokens, name: TokenName): number {
  const spec = skin.tokens[name];
  const backdrop = spec.against === 'board' ? skin.board : skin.messagePanel;
  return contrastRatio(spec.hex, backdrop);
}

// Every custom property a skin sets on the board root, as name → value. The renderer writes these, and the
// stylesheets read them. Only colours and the fade duration; no geometry.
export function cssCustomProperties(skin: SkinTokens): Record<string, string> {
  const props: Record<string, string> = {
    [skin.boardCssName]: skin.board,
    [skin.messagePanelCssName]: skin.messagePanel,
    [skin.tableCssName]: skin.table,
    [FADE_CSS_NAME]: `${SKIN_FADE_MS}ms`,
  };
  for (const name of Object.keys(skin.tokens) as TokenName[]) {
    const spec = skin.tokens[name];
    props[spec.cssName] = spec.hex;
  }
  return props;
}
