// Pure case-insensitive Name_Stripper across English, French, and Spanish (Spec 4, Req 6.4; AI-4, NEV-5, blocker 8).
// Removes explicitly known names and proper-name introduction / title patterns before any text reaches /api/suggest,
// without stripping bedside clinical roles like "CALL NURSE" or "CALL DOCTOR".

const PROTECTED_ROLE_WORDS = new Set([
  'NURSE', 'DOCTOR', 'DOC', 'STAFF', 'FAMILY', 'HELP', 'SOMEONE', 'PLEASE', 'NOW', 'ME', 'US',
  'INFIRMIERE', 'MEDECIN', 'FAMILLE', 'AIDE',
  'ENFERMERA', 'ENFERMERO', 'MEDICO', 'FAMILIA', 'AYUDA',
]);

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips person names and obvious name introductions from text before sending to /api/suggest (AI-4, NEV-5).
 * Works cleanly on Level 3 ALL-CAPS text (no periods, no title-case) as well as mixed-case nurse text (blocker 8).
 */
export function stripNames(text: string, knownNames: readonly string[] = []): string {
  let out = text;

  // 1. Strip explicitly provided patient / family names (case-insensitive whole-word).
  for (const raw of knownNames) {
    const clean = raw.trim();
    if (clean.length < 2) continue;
    out = out.replace(new RegExp(`\\b${escapeRegex(clean)}\\b`, 'gi'), '[name]');
  }

  // 2. Title + name across en/fr/es with optional period (DR PATEL, Dr. Smith, Mr. Jones, Mme Dupont, Sr. Garcia).
  out = out.replace(
    /\b(?:dr|mr|mrs|ms|miss|prof|mme|mlle|monsieur|madame|docteur|sr|sra|srta|senor|senora|se[nñ]or|se[nñ]ora)\.?\s+([a-z\u00C0-\u017F]{2,})\b/gi,
    (_m, first: string) => (PROTECTED_ROLE_WORDS.has(first.toUpperCase()) ? _m : '[name]'),
  );

  // 3. Self-introduction phrases across en/fr/es (MY NAME IS X, I AM CALLED X, JE M'APPELLE X, ME LLAMO X).
  out = out.replace(
    /\b(?:my name is|i am called|i'm called|je m[' ]?appelle|me llamo|mi nombre es)\s+([a-z\u00C0-\u017F]{2,})\b/gi,
    '[name]',
  );

  // 4. "CALL <name>" / "TELL <name>" / "ASK <name>" — preserves clinical role words ("CALL NURSE", "CALL DOCTOR").
  out = out.replace(
    /\b(call|tell|ask|text|phone)\s+([a-z\u00C0-\u017F]{2,})\b/gi,
    (full, verb: string, target: string) => {
      if (PROTECTED_ROLE_WORDS.has(target.toUpperCase())) return full;
      // Preserve common pronouns and bedside nouns ("call my family", "tell the nurse", "ask him/her/them").
      if (/^(?:MY|THE|A|AN|HIM|HER|THEM|IT|FOR|IN|ON|OUT|BACK|UP|DOWN|ABOUT)$/i.test(target)) return full;
      return `${verb} [name]`;
    },
  );

  return out.replace(/\s+/g, ' ').trim();
}
