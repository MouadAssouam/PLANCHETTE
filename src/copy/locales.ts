// Static, compile-time multi-language tables for PLANCHETTE (Spec 4, Requirement 4; LNG-1, SKN-3).
// Zero network access, zero runtime lookup APIs, zero external dependencies.
//
// PROTOTYPE NOTICE: the French ('fr') and Spanish ('es') tables below are static prototype copy authored during
// development and MUST be reviewed by native ICU nurses before any clinical bedside use.
// English ('en') delegates straight to src/copy/index.ts so every English string has one single source of truth.

import {
  ARRIVAL_HOLD_HINT,
  RE_ARM_CARD_HINT,
  RE_ARM_HINT,
  ASK_PRESETS,
  ASK_STANDARD_LABELS,
  ASK_STANDARD_SENTENCES,
  DEMO_ENTRY_NURSE_LABEL,
  DEMO_ENTRY_VISITOR_LABEL,
  LABELS,
  MONTH_NAMES,
  NIGHT_WAKE_LABEL,
  ORIENTATION_ACTION_HINT,
  ORIENTATION_OK_LABEL,
  ORIENTATION_PLACES,
  ORIENTATION_TRIGGER_LABELS,
  ORIENTATION_TRIGGER_SENTENCES,
  ORIENTATION_TUBE_LINE,
  PAIN_ACTION_LABELS,
  PAIN_CHANGE_NUMBER_LINES,
  PAIN_KIND_LABELS,
  PAIN_KIND_SENTENCES,
  PAIN_PROMPTS,
  PAIN_REGION_LABELS,
  REST_WORD,
  SENTENCES,
  TARGET_LABEL_LINES,
  VISITOR_HINT,
  WEEKDAY_NAMES,
  labelLines,
  painSentence,
  type AskPresetId,
  type BodyRegionId,
  type LanguageCode,
  type OrientationPlaceId,
  type PainKindId,
  type SpokenTargetId,
  type TargetId,
} from './index.ts';

export type LocalePack = {
  readonly code: LanguageCode;
  readonly speechLang: string;
  readonly labels: Readonly<Record<TargetId, string>>;
  readonly labelBreaks: Readonly<Partial<Record<TargetId, readonly string[]>>>;
  readonly sentences: Readonly<Record<SpokenTargetId, string>>;
  readonly wakeLabel: string;
  readonly okLabel: string;
  readonly restWord: string;
  readonly visitorHint: string;
  readonly orientationPlaces: Readonly<Record<OrientationPlaceId, string>>;
  readonly orientationTubeLine: string;
  readonly orientationActionHint: string;
  /** The board's line while a Target waits under the resting pointer (7.13; finding 5). */
  readonly arrivalHoldHint: string;
  /** The line under REST while Re_Arm holds and the pointer is away (9.6), and the card's hint then. */
  readonly reArmHint: string;
  readonly reArmCardHint: string;
  /** The plain labels over the wake-up card's click-only way in (finding 4, CND-50). */
  readonly demoEntryNurseLabel: string;
  readonly demoEntryVisitorLabel: string;
  readonly orientationTriggerLabels: { readonly whereAmI: readonly string[]; readonly whatDay: readonly string[] };
  readonly orientationTriggerSentences: { readonly whereAmI: string; readonly whatDay: string };
  readonly weekdays: readonly string[];
  readonly months: readonly string[];
  readonly painPrompts: {
    readonly amountPatient: string;
    readonly amountRecheck: string;
    readonly location: string;
    readonly kind: string;
  };
  readonly painRegions: Readonly<Record<BodyRegionId, string>>;
  readonly painKinds: Readonly<Record<PainKindId, string>>;
  readonly painKindSentences: Readonly<Record<PainKindId, string>>;
  readonly painActions: {
    readonly notSure: readonly string[];
    readonly notNow: readonly string[];
    readonly skip: string;
    readonly changeNumber: readonly string[];
    readonly done: string;
  };
  readonly painSentence: (amount: number | null, location: BodyRegionId | null) => string;
  readonly askStandardLabels: {
    readonly yes: string;
    readonly no: string;
    readonly notSure: string;
    readonly somethingElse: string;
    readonly notNow: string;
  };
  readonly askStandardSentences: {
    readonly yes: string;
    readonly no: string;
    readonly notSure: string;
    readonly somethingElse: string;
    readonly notNow: string;
  };
  readonly askPresetQuestions: Readonly<Record<AskPresetId, string>>;
};

const LETTERS_EN: Readonly<Record<string, string>> = Object.fromEntries(
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((ch) => [`letter-${ch.toLowerCase()}`, ch]),
);

const EN_PACK: LocalePack = {
  code: 'en',
  speechLang: 'en-US',
  labels: LABELS,
  labelBreaks: TARGET_LABEL_LINES,
  sentences: SENTENCES,
  wakeLabel: NIGHT_WAKE_LABEL,
  okLabel: ORIENTATION_OK_LABEL,
  restWord: REST_WORD,
  visitorHint: VISITOR_HINT,
  orientationPlaces: ORIENTATION_PLACES,
  orientationTubeLine: ORIENTATION_TUBE_LINE,
  orientationActionHint: ORIENTATION_ACTION_HINT,
  arrivalHoldHint: ARRIVAL_HOLD_HINT,
  reArmHint: RE_ARM_HINT,
  reArmCardHint: RE_ARM_CARD_HINT,
  demoEntryNurseLabel: DEMO_ENTRY_NURSE_LABEL,
  demoEntryVisitorLabel: DEMO_ENTRY_VISITOR_LABEL,
  orientationTriggerLabels: { whereAmI: ['WHERE', 'AM I'], whatDay: ['WHAT DAY', 'IS IT'] },
  orientationTriggerSentences: ORIENTATION_TRIGGER_SENTENCES,
  weekdays: WEEKDAY_NAMES,
  months: MONTH_NAMES,
  painPrompts: PAIN_PROMPTS,
  painRegions: PAIN_REGION_LABELS,
  painKinds: PAIN_KIND_LABELS,
  painKindSentences: PAIN_KIND_SENTENCES,
  painActions: {
    notSure: ['NOT', 'SURE'],
    notNow: ['NOT', 'NOW'],
    skip: PAIN_ACTION_LABELS.skip,
    changeNumber: PAIN_CHANGE_NUMBER_LINES,
    done: PAIN_ACTION_LABELS.done,
  },
  painSentence,
  askStandardLabels: ASK_STANDARD_LABELS,
  askStandardSentences: ASK_STANDARD_SENTENCES,
  askPresetQuestions: {
    comfortable: ASK_PRESETS.comfortable.question,
    'call-family': ASK_PRESETS['call-family'].question,
    'mouth-care': ASK_PRESETS['mouth-care'].question,
    'sit-up': ASK_PRESETS['sit-up'].question,
    understood: ASK_PRESETS.understood.question,
    bothering: ASK_PRESETS.bothering.question,
  },
};

const FR_REGION_IN: Readonly<Record<BodyRegionId, string>> = {
  head: 'la tête',
  throat: 'la gorge',
  chest: 'la poitrine',
  stomach: 'le ventre',
  back: 'le dos',
  arms: 'les bras',
  legs: 'les jambes',
  everywhere: 'partout',
  other: 'un autre endroit',
};

const FR_PACK: LocalePack = {
  code: 'fr',
  speechLang: 'fr-FR',
  labels: {
    ...(LETTERS_EN as Record<TargetId, string>),
    yes: 'OUI',
    no: 'NON',
    call: 'APPEL',
    'cant-breathe': "MANQUE D'AIR",
    'confirm-call': 'OUI, APPEL',
    'confirm-cant-breathe': "OUI, MANQUE D'AIR",
    'mouth-dry': 'BOUCHE SÈCHE',
    pain: 'MAL',
    suction: 'ASPIRER',
    'move-me': 'BOUGER',
    'too-hot': 'CHAUD',
    'too-cold': 'FROID',
    toilet: 'TOILETTE',
    lights: 'LUMIÈRE',
    noise: 'BRUIT',
    glasses: 'LUNETTES',
    'hearing-aid': 'APPAREIL',
    'the-tube': 'LE TUBE',
    space: 'ESPACE',
    delete: 'EFFACER',
    speak: 'PARLER',
    more: 'PLUS',
    back: 'RETOUR',
  },
  labelBreaks: {
    'cant-breathe': ['MANQUE', "D'AIR"],
    'confirm-call': ['OUI, APPEL'],
    'confirm-cant-breathe': ['OUI, MANQUE', "D'AIR"],
    'mouth-dry': ['BOUCHE', 'SÈCHE'],
  },
  sentences: {
    yes: 'Oui.',
    no: 'Non.',
    call: "J'ai besoin de l'infirmière. Venez s'il vous plaît.",
    'cant-breathe': 'Je ne peux pas respirer. Venez maintenant.',
    'mouth-dry': "J'ai la bouche sèche.",
    pain: "J'ai mal.",
    suction: "J'ai besoin d'une aspiration.",
    'move-me': "Bougez-moi s'il vous plaît.",
    'too-hot': "J'ai trop chaud.",
    'too-cold': "J'ai trop froid.",
    toilet: "J'ai besoin des toilettes.",
    lights: "Changez la lumière s'il vous plaît.",
    noise: 'Le bruit me dérange.',
    glasses: "J'ai besoin de mes lunettes.",
    'hearing-aid': "J'ai besoin de mon appareil auditif.",
    'the-tube': "C'est à propos de mon tube respiratoire.",
  },
  wakeLabel: 'RÉVEIL',
  okLabel: 'OK',
  restWord: 'REPOS',
  visitorHint: 'Posez une question oui ou non. Regardez le tableau.',
  orientationPlaces: {
    hospital: "Vous êtes à l'hôpital.",
    icu: 'Vous êtes aux soins intensifs.',
  },
  orientationTubeLine: 'Vous avez un tube pour respirer. Pour cela vous ne pouvez pas parler.',
  orientationActionHint: 'Bougez la tête vers OK pour commencer.',
  arrivalHoldHint: 'Bougez vers REPOS, puis revenez.',
  reArmHint: "Venez ici d'abord.",
  reArmCardHint: "Venez à REPOS d'abord, puis OK.",
  demoEntryNurseLabel: 'Réglages infirmière (clic) :',
  demoEntryVisitorLabel: 'Commandes visiteurs (clic) :',
  orientationTriggerLabels: { whereAmI: ['OÙ SUIS', 'JE'], whatDay: ['QUEL', 'JOUR'] },
  orientationTriggerSentences: { whereAmI: 'Où suis-je?', whatDay: 'Quel jour sommes-nous?' },
  weekdays: ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'],
  months: ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'],
  painPrompts: {
    amountPatient: 'Quelle est votre douleur de 0 à 10?',
    amountRecheck: 'Comment est votre douleur maintenant?',
    location: 'Où est la douleur?',
    kind: 'Comment est cette douleur?',
  },
  painRegions: {
    head: 'TÊTE',
    throat: 'GORGE',
    chest: 'POITRINE',
    stomach: 'VENTRE',
    back: 'DOS',
    arms: 'BRAS',
    legs: 'JAMBES',
    everywhere: 'PARTOUT',
    other: 'AUTRE LIEU',
  },
  painKinds: {
    sharp: 'VIVE',
    burning: 'BRÛLURE',
    aching: 'SOURDE',
    pressure: 'PRESSION',
  },
  painKindSentences: {
    sharp: 'La douleur est vive.',
    burning: 'Cela brûle.',
    aching: 'La douleur est sourde.',
    pressure: 'Cela serre.',
  },
  painActions: {
    notSure: ['PAS', 'SÛR'],
    notNow: ['PLUS', 'TARD'],
    skip: 'PASSER',
    changeNumber: ['AUTRE', 'CHIFFRE'],
    done: 'FINI',
  },
  painSentence: (amount, location) => {
    if (amount !== null && location !== null) {
      return `Ma douleur est à ${amount} sur 10. Dans ${FR_REGION_IN[location]}.`;
    }
    if (amount !== null) return `Ma douleur est à ${amount} sur 10.`;
    if (location !== null) return `J'ai mal dans ${FR_REGION_IN[location]}.`;
    return "J'ai mal.";
  },
  askStandardLabels: {
    yes: 'OUI',
    no: 'NON',
    notSure: 'PAS SÛR',
    somethingElse: 'AUTRE CHOSE',
    notNow: 'PLUS TARD',
  },
  askStandardSentences: {
    yes: 'Oui.',
    no: 'Non.',
    notSure: 'Je ne suis pas sûr.',
    somethingElse: 'Autre chose.',
    notNow: 'Plus tard.',
  },
  askPresetQuestions: {
    comfortable: 'Êtes-vous bien installé?',
    'call-family': 'Voulez-vous appeler votre famille?',
    'mouth-care': 'Voulez-vous un soin de bouche?',
    'sit-up': 'Êtes-vous prêt à vous asseoir?',
    understood: 'Comprenez-vous le médecin?',
    bothering: 'Quelque chose vous gêne?',
  },
};

const ES_REGION_IN: Readonly<Record<BodyRegionId, string>> = {
  head: 'mi cabeza',
  throat: 'mi garganta',
  chest: 'mi pecho',
  stomach: 'mi abdomen',
  back: 'mi espalda',
  arms: 'mis brazos',
  legs: 'mis piernas',
  everywhere: 'todo el cuerpo',
  other: 'otro lugar',
};

const ES_PACK: LocalePack = {
  code: 'es',
  speechLang: 'es-ES',
  labels: {
    ...(LETTERS_EN as Record<TargetId, string>),
    yes: 'SÍ',
    no: 'NO',
    call: 'LLAMAR',
    'cant-breathe': 'NO RESPIRO',
    'confirm-call': 'SÍ, LLAMAR',
    'confirm-cant-breathe': 'SÍ, NO RESPIRO',
    'mouth-dry': 'BOCA SECA',
    pain: 'DOLOR',
    suction: 'ASPIRAR',
    'move-me': 'MOVERME',
    'too-hot': 'CALOR',
    'too-cold': 'FRÍO',
    toilet: 'BAÑO',
    lights: 'LUZ',
    noise: 'RUIDO',
    glasses: 'GAFAS',
    'hearing-aid': 'AUDÍFONO',
    'the-tube': 'EL TUBO',
    space: 'ESPACIO',
    delete: 'BORRAR',
    speak: 'HABLAR',
    more: 'MÁS',
    back: 'ATRÁS',
  },
  labelBreaks: {
    'cant-breathe': ['NO', 'RESPIRO'],
    'confirm-call': ['SÍ, LLAMAR'],
    'confirm-cant-breathe': ['SÍ, NO', 'RESPIRO'],
  },
  sentences: {
    yes: 'Sí.',
    no: 'No.',
    call: 'Necesito a la enfermera. Venga por favor.',
    'cant-breathe': 'No puedo respirar. Venga ahora.',
    'mouth-dry': 'Tengo la boca seca.',
    pain: 'Tengo dolor.',
    suction: 'Necesito aspiración.',
    'move-me': 'Por favor muévame.',
    'too-hot': 'Tengo mucho calor.',
    'too-cold': 'Tengo mucho frío.',
    toilet: 'Necesito el baño.',
    lights: 'Por favor cambie la luz.',
    noise: 'El ruido me molesta.',
    glasses: 'Necesito mis gafas.',
    'hearing-aid': 'Necesito mi audífono.',
    'the-tube': 'Es sobre mi tubo respiratorio.',
  },
  wakeLabel: 'DESPERTAR',
  okLabel: 'OK',
  restWord: 'DESCANSO',
  visitorHint: 'Haga una pregunta de sí o no. Mire el tablero.',
  orientationPlaces: {
    hospital: 'Está en el hospital.',
    icu: 'Está en cuidados intensivos.',
  },
  orientationTubeLine: 'Tiene un tubo para respirar. Por eso no puede hablar.',
  orientationActionHint: 'Mueva la cabeza a OK para iniciar.',
  arrivalHoldHint: 'Muévete a DESCANSO y vuelve.',
  reArmHint: 'Venga aquí primero.',
  reArmCardHint: 'Venga a DESCANSO primero, luego OK.',
  demoEntryNurseLabel: 'Ajustes de enfermería (clic):',
  demoEntryVisitorLabel: 'Controles de visitantes (clic):',
  orientationTriggerLabels: { whereAmI: ['DÓNDE', 'ESTOY'], whatDay: ['QUÉ', 'DÍA ES'] },
  orientationTriggerSentences: { whereAmI: '¿Dónde estoy?', whatDay: '¿Qué día es hoy?' },
  weekdays: ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'],
  months: ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'],
  painPrompts: {
    amountPatient: '¿Cuánto dolor tiene de 0 a 10?',
    amountRecheck: '¿Cómo está su dolor ahora?',
    location: '¿Dónde le duele?',
    kind: '¿Cómo se siente el dolor?',
  },
  painRegions: {
    head: 'CABEZA',
    throat: 'GARGANTA',
    chest: 'PECHO',
    stomach: 'ABDOMEN',
    back: 'ESPALDA',
    arms: 'BRAZOS',
    legs: 'PIERNAS',
    everywhere: 'TODO',
    other: 'OTRO LUGAR',
  },
  painKinds: {
    sharp: 'AGUDO',
    burning: 'ARDOR',
    aching: 'SORDO',
    pressure: 'PRESIÓN',
  },
  painKindSentences: {
    sharp: 'Se siente agudo.',
    burning: 'Se siente ardor.',
    aching: 'Se siente sordo.',
    pressure: 'Se siente presión.',
  },
  painActions: {
    notSure: ['NO', 'SÉ'],
    notNow: ['AHORA', 'NO'],
    skip: 'SALTAR',
    changeNumber: ['CAMBIAR', 'NÚMERO'],
    done: 'LISTO',
  },
  painSentence: (amount, location) => {
    if (amount !== null && location !== null) {
      return `Mi dolor es ${amount} de 10. En ${ES_REGION_IN[location]}.`;
    }
    if (amount !== null) return `Mi dolor es ${amount} de 10.`;
    if (location !== null) return `Tengo dolor en ${ES_REGION_IN[location]}.`;
    return 'Tengo dolor.';
  },
  askStandardLabels: {
    yes: 'SÍ',
    no: 'NO',
    notSure: 'NO SÉ',
    somethingElse: 'OTRA COSA',
    notNow: 'AHORA NO',
  },
  askStandardSentences: {
    yes: 'Sí.',
    no: 'No.',
    notSure: 'No estoy seguro.',
    somethingElse: 'Otra cosa.',
    notNow: 'Ahora no.',
  },
  askPresetQuestions: {
    comfortable: '¿Está cómodo?',
    'call-family': '¿Quiere llamar a su familia?',
    'mouth-care': '¿Quiere cuidado de boca?',
    'sit-up': '¿Quiere sentarse ahora?',
    understood: '¿Entendió al médico?',
    bothering: '¿Algo le molesta?',
  },
};

export const LOCALE_PACKS: Readonly<Record<LanguageCode, LocalePack>> = {
  en: EN_PACK,
  fr: FR_PACK,
  es: ES_PACK,
};

export function localePack(lang: LanguageCode): LocalePack {
  return LOCALE_PACKS[lang];
}

export function labelFor(id: TargetId, lang: LanguageCode): string {
  return LOCALE_PACKS[lang].labels[id];
}

export function labelLinesFor(id: TargetId, lang: LanguageCode): readonly string[] {
  if (lang === 'en') return labelLines(id);
  const pack = LOCALE_PACKS[lang];
  return pack.labelBreaks[id] ?? [pack.labels[id]];
}

export function sentenceFor(id: SpokenTargetId, lang: LanguageCode): string {
  return LOCALE_PACKS[lang].sentences[id];
}

/**
 * Formats a patient-selected sentence for the Message_Strip so an English-speaking 3 AM nurse can always read
 * what a French- or Spanish-speaking patient requested (blocker 4, LNG-1).
 */
export function bilingualFixedSentence(patientSentence: string, englishSentence: string, lang: LanguageCode): string {
  if (lang === 'en' || patientSentence === englishSentence) return patientSentence;
  return `${patientSentence} / ${englishSentence}`;
}

/** Formats an Alert_Panel urgent name bilingually when the board is in French or Spanish (blocker 4, ALR-1). */
export function bilingualAlertName(urgent: 'call' | 'cant-breathe', lang: LanguageCode): string {
  const en = LABELS[urgent];
  if (lang === 'en') return en;
  const local = labelLinesFor(urgent, lang).join(' ');
  return `${local} / ${en}`;
}

/** Formats the Clock_Line in the active language using static weekday and month names (blocker 5, ATT-4). */
export function localizedClockText(tMs: number, utcOffsetMin: number, lang: LanguageCode): string {
  const pack = LOCALE_PACKS[lang];
  const local = new Date(tMs + utcOffsetMin * 60_000);
  const day = pack.weekdays[local.getUTCDay()] ?? '';
  const date = local.getUTCDate();
  const month = pack.months[local.getUTCMonth()] ?? '';
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');
  return `${day} ${date} ${month} ${hh}:${mm}`;
}

export { ORIENTATION_TRIGGER_LABELS };
