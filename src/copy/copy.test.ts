// Tone and starting-wording tests for the Copy_Module (task 4.2). Requirements 3.8, 7.11, 8.6, 10.3, 13.5, 13.12,
// 16.8, 16.11, 16.13, 17.12, 18.1 and 20.2.
//
// SKN-3: board labels are upper case, no string has an exclamation mark, no system message uses "I" as a word (the
// patient's labels and sentences may), and each string below equals its starting wording. SKN-2: text that people see
// calls Ward "the plain look" and never uses the word "Ward".
//
// The expected wording is written as literal strings copied from requirements.md, never read back from the module, so
// a change to the wording fails here until the requirement changes too. The scans read copyCatalogue(), whose
// completeness index.test.ts checks. They run over fixed tables, so they are scripted checks, not fast-check
// properties (design, "Where PBT is not the right tool"). Imports only copy/.

import { describe, expect, it } from 'vitest';
import {
  DEMO_SPOKEN_WORD,
  DRAWER_CONTROLS,
  PAUSE_MESSAGES,
  REST_WORD,
  SPOKEN_TARGET_IDS,
  TARGET_IDS,
  copyCatalogue,
  CAMERA_CONTROLS,
  CAMERA_EXPLANATION,
  CAMERA_MESSAGES,
  cameraRefusedNotice,
  DRAWER_NOTICES,
  HANDLE_NOTICES,
  isCameraRefusedNotice,
  CAMERA_SIGN,
  CAMERA_VIEW_CHANGED_REASON,
  CANNOT_CALL_LINE,
  MORE_IN_NURSE_MENU,
  PREVIEW_REASON,
  TRACKING_WEAK_LINE,
  CALIBRATION_BUDGET_LINE,
  CALIBRATION_CONTINUE,
  CALIBRATION_ENDED_LINE,
  CALIBRATION_FLOOR_LINE,
  CALIBRATION_PROMPTS,
  CALIBRATION_SKIP_ANYTIME,
  CALIBRATION_SKIP_LINE,
  CALIBRATION_THANKS,
  CALIBRATION_TOO_SMALL,
  cameraMessageFor,
  label,
  pausedForCareMessage,
  sentence,
  unconfirmedDrawerLine,
  type CameraState,
  type PauseMessage,
  type SpokenTargetId,
} from './index.ts';

// The sample clock time for the strings that carry one, as in 8.6 and 18.1.
const SAMPLE_TIME = '03:22';
const { patientVoice, system } = copyCatalogue(SAMPLE_TIME);
const everyString = [...patientVoice, ...system];

/** "I" as a word, alone or in a contraction such as "I'm". "If" and "It" do not count. */
const I_AS_A_WORD = /\bI\b/;
/** The word "Ward" in any case. "toward" and "forward" do not count. */
const WARD_AS_A_WORD = /\bward\b/i;

// 3.8 and 8.6: each pause message is a reason line, then "Selection is off." and, where one exists, the fix or the
// resume time. The care message carries the requirement's sample resume time, 03:22 (18.7).
const PAUSE_WORDING: ReadonlyArray<{
  rule: string;
  name: string;
  message: PauseMessage;
  reason: string;
  detail: string;
  text: string;
}> = [
  {
    rule: '3.8',
    name: 'screen too narrow',
    message: PAUSE_MESSAGES['screen-too-narrow'],
    reason: 'Screen too narrow.',
    detail: 'Selection is off. Turn the screen sideways or use a wider screen.',
    text: 'Screen too narrow. Selection is off. Turn the screen sideways or use a wider screen.',
  },
  {
    rule: '8.6',
    name: 'paused for care',
    message: pausedForCareMessage('03:22'),
    reason: 'Paused for care.',
    detail: 'Selection is off. Resumes by itself at 03:22.',
    text: 'Paused for care. Selection is off. Resumes by itself at 03:22.',
  },
  {
    rule: '8.6',
    name: 'no input',
    message: PAUSE_MESSAGES['no-input'],
    reason: 'No pointer is on.',
    detail: 'Selection is off. Open the nurse menu and choose Mouse mode or Demo pointer.',
    text: 'No pointer is on. Selection is off. Open the nurse menu and choose Mouse mode or Demo pointer.',
  },
  {
    rule: '8.6',
    name: 'face out of view',
    message: PAUSE_MESSAGES['face-out-of-view'],
    reason: 'Face out of view.',
    detail: 'Selection is off.',
    text: 'Face out of view. Selection is off.',
  },
  {
    rule: '8.6',
    name: 'head below range',
    message: PAUSE_MESSAGES['head-below-range'],
    reason: 'Head below range.',
    detail: 'Selection is off.',
    text: 'Head below range. Selection is off.',
  },
  {
    rule: '8.6',
    name: 'head held rolled',
    message: PAUSE_MESSAGES['head-held-rolled'],
    reason: 'Head tilted to one side.',
    detail: 'Selection is off.',
    text: 'Head tilted to one side. Selection is off.',
  },
];

// 13.5: the label and the sentence of every Target that has a sentence, row by row as in the requirement's table.
const SENTENCE_WORDING: ReadonlyArray<{ id: SpokenTargetId; label: string; sentence: string }> = [
  { id: 'yes', label: 'YES', sentence: 'Yes.' },
  { id: 'no', label: 'NO', sentence: 'No.' },
  { id: 'call', label: 'CALL', sentence: 'I need the nurse. Please come.' },
  { id: 'cant-breathe', label: "CAN'T BREATHE", sentence: "I can't breathe. Please come now." },
  { id: 'mouth-dry', label: 'MOUTH DRY', sentence: 'My mouth is dry.' },
  { id: 'pain', label: 'PAIN', sentence: "I'm in pain." },
  { id: 'suction', label: 'SUCTION', sentence: 'I need suction.' },
  { id: 'move-me', label: 'MOVE ME', sentence: 'Please move me.' },
  { id: 'too-hot', label: 'TOO HOT', sentence: "I'm too hot." },
  { id: 'too-cold', label: 'TOO COLD', sentence: "I'm too cold." },
  { id: 'toilet', label: 'TOILET', sentence: 'I need the toilet.' },
  { id: 'lights', label: 'LIGHTS', sentence: 'Please change the lights.' },
  { id: 'noise', label: 'NOISE', sentence: 'The noise is bothering me.' },
  { id: 'glasses', label: 'GLASSES', sentence: 'I need my glasses.' },
  { id: 'hearing-aid', label: 'HEARING AID', sentence: 'I need my hearing aid.' },
  { id: 'the-tube', label: 'THE TUBE', sentence: "It's about my breathing tube." },
];

// 18.1: the care message with the resume time in place of 03:22.
const CARE_WORDING: ReadonlyArray<{ time: string; text: string }> = [
  { time: '03:22', text: 'Paused for care. Selection is off. Resumes by itself at 03:22.' },
  { time: '14:05', text: 'Paused for care. Selection is off. Resumes by itself at 14:05.' },
];

describe('SKN-3 tone (Requirement 20.2, tone.md)', () => {
  it('SKN-3 every board label is upper case', () => {
    const notUpperCase = TARGET_IDS.filter((id) => label(id) !== label(id).toUpperCase() || !/[A-Z]/.test(label(id)))
      .map((id) => `${id}: ${label(id)}`);
    expect(notUpperCase).toEqual([]);
  });

  it('SKN-3 no string has an exclamation mark', () => {
    expect(everyString.filter((text) => text.includes('!'))).toEqual([]);
  });

  it('SKN-3 no system message uses "I" as a word; the patient\'s labels and sentences may', () => {
    // The check finds "I" alone and in a contraction, and not at the start of a longer word.
    expect(I_AS_A_WORD.test('I need suction.') && I_AS_A_WORD.test("I'm in pain.")).toBe(true);
    expect(I_AS_A_WORD.test('If you did not hear a chime, turn the volume up.') || I_AS_A_WORD.test('It is a prototype.'))
      .toBe(false);
    expect(patientVoice.some((text) => I_AS_A_WORD.test(text))).toBe(true);
    expect(system.filter((text) => I_AS_A_WORD.test(text))).toEqual([]);
  });
});

describe('SKN-3 starting wording for the camera (tone.md; spec camera-calibration)', () => {
  // tone.md's sentences, copied as literals so a wording change fails here until tone.md changes too.
  const CAMERA_WORDING: readonly [CameraState, string][] = [
    // Amended (icu-nurse review of the one-skin board, finding 4): each says "Selection is off." before its fix,
    // as every pause message does (8.6).
    ['not-asked', 'The camera is off. Selection is off. Press Start camera when the patient is ready.'],
    ['denied', 'Camera access is blocked. Selection is off. Click the camera icon in the address bar, choose Allow, then press Start camera.'],
    ['no-camera', 'No camera found. Selection is off. Plug one in, or use mouse mode.'],
    ['busy', 'Another app is using the camera. Selection is off. Close it, then press Start camera.'],
    ['lost', 'The camera stopped. Selection is off. Check the cable, then press Start camera.'],
  ];

  for (const [state, text] of CAMERA_WORDING) {
    it(`SKN-3 tone.md: the ${state} camera message is "${text}"`, () => {
      expect(CAMERA_MESSAGES[state].text).toBe(text);
      expect(cameraMessageFor(state, false).text).toBe(text);
    });
  }

  it('SKN-3 tone.md: tracking is weak, with its fix', () => {
    expect(TRACKING_WEAK_LINE).toBe('Tracking is weak. Press Adjust camera.');
  });

  it('SKN-3 6.3: the preview says why it is showing', () => {
    expect(PREVIEW_REASON).toBe('Showing the camera so it can be adjusted. It will hide again.');
  });

  it("SKN-3 CAM-1: the camera explanation is tone.md's sentence", () => {
    expect(CAMERA_EXPLANATION).toBe('The camera only follows head movement. Nothing is recorded or sent anywhere.');
  });

  it('SKN-3 CAM-5: the camera sign is "Camera on"', () => {
    expect(CAMERA_SIGN).toBe('Camera on');
  });

  it("SKN-3 3.5: the cannot-call line, and the no-camera message of a patient's session offers no mouse mode", () => {
    expect(CANNOT_CALL_LINE).toBe('The board cannot call. Use the call button.');
    const patient = cameraMessageFor('no-camera', true);
    expect(patient.text).toBe('No camera found. Selection is off. Plug one in.');
    expect(patient.text.toLowerCase()).not.toContain('mouse');
  });

  it('SKN-3 16.2: the camera-view-changed pause message names the view, not the patient', () => {
    const message = PAUSE_MESSAGES[CAMERA_VIEW_CHANGED_REASON];
    expect(message.reason).toBe('Camera view changed.');
    expect(message.text).toBe('Camera view changed. Selection is off.');
  });

  it('8.6 as amended: every camera message that is not on says "Selection is off." before its fix', () => {
    for (const state of ['not-asked', 'denied', 'no-camera', 'busy', 'lost', 'off'] as const) {
      expect(CAMERA_MESSAGES[state].detail.startsWith('Selection is off. ')).toBe(true);
      expect(CAMERA_MESSAGES[state].text).toBe(`${CAMERA_MESSAGES[state].reason} ${CAMERA_MESSAGES[state].detail}`);
    }
    expect(CAMERA_MESSAGES.on.detail).toBe('');
  });

  it('CND-41, nurse review finding 7: the refused-camera notice is the state\'s own fix, never a word about a simulated patient', () => {
    // The state lives in the notice's own id: by the time anyone reads it, the camera is off again.
    for (const state of ['denied', 'no-camera', 'busy', 'lost'] as const) {
      const id = cameraRefusedNotice(state);
      expect(DRAWER_NOTICES[id].endsWith('press Start camera again.'), state).toBe(true);
      expect(DRAWER_NOTICES[id].toLowerCase(), state).not.toContain('simulated');
      expect(HANDLE_NOTICES[id].length, state).toBeLessThanOrEqual(23);
      expect(isCameraRefusedNotice(id), state).toBe(true);
    }
    expect(isCameraRefusedNotice('sound-blocked')).toBe(false);
    expect(() => cameraRefusedNotice('on')).toThrow();
  });

  it('17.9: what the handle writes when more notices wait is short enough for one row of its panel', () => {
    expect(MORE_IN_NURSE_MENU).toBe('More in Nurse menu.');
    expect(MORE_IN_NURSE_MENU.length).toBeLessThanOrEqual(23);
  });

  it('the camera messages name the nurse controls by their exact labels', () => {
    expect(CAMERA_MESSAGES['not-asked'].text).toContain(CAMERA_CONTROLS.startCamera);
    expect(CAMERA_MESSAGES.denied.text).toContain(CAMERA_CONTROLS.startCamera);
    expect(CAMERA_MESSAGES.busy.text).toContain(CAMERA_CONTROLS.startCamera);
    expect(CAMERA_MESSAGES.lost.text).toContain(CAMERA_CONTROLS.startCamera);
    expect(TRACKING_WEAK_LINE).toContain(CAMERA_CONTROLS.adjustCamera);
  });

  // The calibration lines (7.1, 7.3, 7.4, 7.6, 7.9, 7.10), as literals.
  it('SKN-3 7.3: a step ends by itself with a thank-you, and the session holds at one question', () => {
    expect(CALIBRATION_THANKS).toBe('Thank you. Let your head rest.');
    expect(CALIBRATION_CONTINUE).toBe('Continue calibration?');
  });

  it('SKN-3 7.4: a small movement is said plainly, and the floor gets its one plain line', () => {
    expect(CALIBRATION_TOO_SMALL).toBe('This movement is small.');
    expect(CALIBRATION_FLOOR_LINE).toBe('The board is set to the range the patient has. Only the middle targets will be precise.');
  });

  it('SKN-3 7.6, 7.10: skipping and a self-ended session each state the consequence once', () => {
    expect(CALIBRATION_SKIP_LINE).toBe('The board is set for a wide range of head movement. The patient may reach only the middle targets.');
    expect(CALIBRATION_ENDED_LINE).toContain('no movement for a minute');
    expect(CALIBRATION_ENDED_LINE.endsWith(CALIBRATION_SKIP_LINE)).toBe(true);
  });

  it('SKN-3 7.1: the budget is stated, skipping is legitimate, and every step names the patient\'s own side', () => {
    expect(CALIBRATION_BUDGET_LINE).toBe('This takes about 20 seconds.');
    expect(CALIBRATION_SKIP_ANYTIME).toBe('You can skip this at any time.');
    for (const [step, prompt] of Object.entries(CALIBRATION_PROMPTS)) {
      expect(prompt.word, step).toBe(prompt.word.toUpperCase());
      expect(prompt.nurse, step).toContain('Ask the patient');
      if (step !== 'neutral') expect(prompt.patient, step).toMatch(/your (right|left|head)/);
    }
  });
});

describe('SKN-3 starting wording (requirements.md)', () => {
  for (const row of PAUSE_WORDING) {
    it(`SKN-3 ${row.rule}: the ${row.name} pause message is "${row.text}"`, () => {
      const { reason, detail, text } = row.message;
      expect({ reason, detail, text }).toEqual({ reason: row.reason, detail: row.detail, text: row.text });
    });
  }

  it('SKN-3 7.11: the word at the centre of the Rest_Zone is "REST"', () => {
    expect(REST_WORD).toBe('REST');
  });

  it('SKN-3 10.3: the Confirm_Targets are labelled "YES, CALL" and "YES, CAN\'T BREATHE"', () => {
    expect(label('confirm-call')).toBe('YES, CALL');
    expect(label('confirm-cant-breathe')).toBe("YES, CAN'T BREATHE");
  });

  for (const row of SENTENCE_WORDING) {
    it(`SKN-3 13.5: ${row.label} says "${row.sentence}"`, () => {
      expect({ label: label(row.id), sentence: sentence(row.id) }).toEqual({ label: row.label, sentence: row.sentence });
    });
  }

  it('SKN-3 13.5: the table covers every Target that has a sentence', () => {
    expect(SENTENCE_WORDING.map((row) => row.id).sort()).toEqual([...SPOKEN_TARGET_IDS].sort());
  });

  it('SKN-3 13.12: the word spoken before each demo sentence is "Demo."', () => {
    expect(DEMO_SPOKEN_WORD).toBe('Demo.');
  });

  it('SKN-3 17.12: each Unconfirmed_Notice line names its target and time, beside a "Clear" control', () => {
    expect(unconfirmedDrawerLine('cant-breathe', '03:14')).toBe("CAN'T BREATHE was selected at 03:14 and not confirmed.");
    expect(unconfirmedDrawerLine('call', '03:14')).toBe('CALL was selected at 03:14 and not confirmed.');
    expect(DRAWER_CONTROLS.clear).toBe('Clear');
  });

  for (const row of CARE_WORDING) {
    it(`SKN-3 18.1: the care message with the resume time ${row.time} is "${row.text}"`, () => {
      expect(pausedForCareMessage(row.time).text).toBe(row.text);
    });
  }
});

describe('SKN-2 the plain look (Requirements 16.8, 16.11, 16.13)', () => {
  it('SKN-2 16.13: no string contains the word "Ward"', () => {
    // The check finds the word in any case, as in the old button "Back to Ward", and not inside a longer word.
    expect(WARD_AS_A_WORD.test('Back to Ward') && WARD_AS_A_WORD.test('WARD')).toBe(true);
    expect(WARD_AS_A_WORD.test('Look toward the board.') || WARD_AS_A_WORD.test('Move forward.')).toBe(false);
    expect(everyString.filter((text) => WARD_AS_A_WORD.test(text))).toEqual([]);
  });
});
