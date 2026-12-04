// Local-first ICU word/sentence completion and Ask-mode fallback predictor (Spec 4, Requirement 6; AI-1, AI-3, NEV-6).
// Pure: zero network calls, zero DOM, deterministic. Works completely offline across 'en', 'fr', and 'es'.

import type { LanguageCode } from '../copy/index.ts';

const ICU_VOCABULARY: Readonly<Record<LanguageCode, readonly string[]>> = {
  en: [
    'WATER', 'MOUTH', 'PAIN', 'CHEST', 'BREATHE', 'NURSE', 'DOCTOR', 'FAMILY',
    'COLD', 'HOT', 'BLANKET', 'PILLOW', 'HEAD', 'THROAT', 'STOMACH', 'BACK',
    'TIRED', 'SCARED', 'HELP', 'PLEASE', 'THANK YOU', 'LOVE YOU', 'HOLD MY HAND',
    'GLASSES', 'LIGHT', 'NOISE', 'TUBE', 'SUCTION', 'MOVE', 'SIT UP', 'TURN',
    'SLEEP', 'HOME', 'KIDS', 'WIFE', 'HUSBAND', 'MOM', 'DAD', 'YES', 'NO',
    'MORNING', 'NIGHT', 'TIME', 'ICE', 'ITCHY', 'NAUSEA', 'DIZZY', 'OKAY',
  ],
  fr: [
    'EAU', 'BOUCHE', 'DOULEUR', 'POITRINE', 'RESPIRER', 'INFIRMIERE', 'MEDECIN', 'FAMILLE',
    'FROID', 'CHAUD', 'COUVERTURE', 'OREILLER', 'TETE', 'GORGE', 'VENTRE', 'DOS',
    'FATIGUE', 'PEUR', 'AIDE', 'MERCI', 'LUNETTES', 'LUMIERE', 'BRUIT', 'TUBE',
    'ASPIRATION', 'BOUGER', 'DORMIR', 'MAISON', 'OUI', 'NON', 'MATIN', 'NUIT',
  ],
  es: [
    'AGUA', 'BOCA', 'DOLOR', 'PECHO', 'RESPIRAR', 'ENFERMERA', 'MEDICO', 'FAMILIA',
    'FRIO', 'CALOR', 'MANTA', 'ALMOHADA', 'CABEZA', 'GARGANTA', 'ESPALDA',
    'CANSADO', 'MIEDO', 'AYUDA', 'GRACIAS', 'GAFAS', 'LUZ', 'RUIDO', 'TUBO',
    'ASPIRAR', 'MOVER', 'DORMIR', 'CASA', 'SI', 'NO', 'MANANA', 'NOCHE',
  ],
};

/**
 * Returns up to `maxCount` (default 2 for Level 3 slots) local ICU word completions matching the trailing partial
 * word of `spellingText`. Returns [] when `spellingText` is empty or ends with a space.
 */
export function predictCompletions(
  spellingText: string,
  lang: LanguageCode = 'en',
  maxCount = 2,
): readonly string[] {
  if (spellingText.length === 0 || spellingText.endsWith(' ')) return [];
  const lastSpace = spellingText.lastIndexOf(' ');
  const prefix = spellingText.slice(lastSpace + 1).trim().toUpperCase();
  if (prefix.length === 0) return [];
  const vocab = ICU_VOCABULARY[lang];
  const out: string[] = [];
  for (const word of vocab) {
    if (word.startsWith(prefix) && word !== prefix) {
      out.push(word);
      if (out.length >= maxCount) break;
    }
  }
  return out;
}

/**
 * Replaces the trailing partial word of `spellingText` with `completion` followed by one space,
 * never speaking automatically (SAF-6, AI-2).
 */
export function applyCompletion(spellingText: string, completion: string): string {
  const lastSpace = spellingText.lastIndexOf(' ');
  const head = lastSpace < 0 ? '' : spellingText.slice(0, lastSpace + 1);
  return `${head}${completion} `;
}

/**
 * Local fallback answer choices for a nurse's Ask-mode question (AI-3, ATT-3, NEV-6).
 * Always stays short (<= 18 chars) and lets `createAskSession()` append NOT SURE / NOT NOW.
 */
export function localAskFallbackChoices(question: string): readonly string[] {
  const q = question.toLowerCase();
  if (/\b(?:hot|cold|temperature|warm|blanket)\b/.test(q)) return ['TOO HOT', 'TOO COLD', 'OK'];
  if (/\b(?:pain|hurt|ache|sore)\b/.test(q)) return ['BETTER', 'SAME', 'WORSE'];
  if (/\b(?:pillow|position|turn|sit|move|bed)\b/.test(q)) return ['UP', 'DOWN', 'TURN ME'];
  if (/\b(?:light|bright|dark|tv|music|noise)\b/.test(q)) return ['ON', 'OFF', 'LOWER'];
  return ['YES', 'NO'];
}
