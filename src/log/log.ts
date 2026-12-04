// The in-memory Session_Log (task 9.1; Requirements 15.1 to 15.5). Pure: no DOM, no storage, no network, and no clock.
// Every function takes `tMs` as an input and returns a new log, so the caller keeps the history it was given.
// Imports stay inside the one-way chain: the log sits after selection/, and reads only selection/types and copy/.

import { isTargetId } from '../copy/index.ts';
import type { EngineEvent, UrgentId } from '../selection/types.ts';

export type InputSource = 'mouse' | 'demo';

export type LogKind =
  | 'selection' | 'urgent' | 'not-confirmed' | 'alert-start' | 'alert-repeat' | 'alert-ack'
  | 'pause-start' | 'pause-end' | 'care-on' | 'care-off' | 'level' | 'skin'
  | 'input-source' | 'test-sound' | 'wake-lock-refused' | 'notice-cleared' | 'spelled'
  // The camera's state changes (spec camera-calibration, Requirements 3 and 15): `about` is the Tracking_State.
  | 'camera'
  // Spec 3 (pain-ask-orientation-log, Requirement 5): pain self-reports, Ask Q&A, and orientation checks.
  | 'pain' | 'pain-kind' | 'pain-recheck' | 'ask-question' | 'ask-answer' | 'orientation';

/** Entries older than 24 hours are purged on load and every hour (clinical-context.md section 6, tech.md). */
export const MAX_LOG_AGE_MS = 24 * 60 * 60 * 1000;

const VALID_LOG_KINDS: ReadonlySet<string> = new Set<LogKind>([
  'selection', 'urgent', 'not-confirmed', 'alert-start', 'alert-repeat', 'alert-ack',
  'pause-start', 'pause-end', 'care-on', 'care-off', 'level', 'skin',
  'input-source', 'test-sound', 'wake-lock-refused', 'notice-cleared', 'spelled',
  'camera', 'pain', 'pain-kind', 'pain-recheck', 'ask-question', 'ask-answer', 'orientation',
]);

// The only fields a stored entry has (design, "Data Models"; Requirement 15.5).
export type LogEntry = {
  tMs: number;
  kind: LogKind;
  about: string;   // a Target id, a Pause_Reason, 'call' or 'cant-breathe', or spelled text
  demo: boolean;   // true while a Demo_Session is on (Requirement 15.4)
};

// What a caller passes in. Extra fields on the object are ignored, because `record` builds each entry from these three.
export type LogInput = { tMs: number; kind: LogKind; about: string };

export type SessionLog = {
  readonly entries: readonly LogEntry[];
  readonly source: InputSource | null;   // Mouse_Mode or the Demo_Pointer; null means no input (Demo_Session when set)
};

export function emptyLog(): SessionLog {
  return { entries: [], source: null };
}

/** Appends one entry, marked Demo while an input source is on. Returns a new log. */
export function record(log: SessionLog, input: LogInput): SessionLog {
  const entry: LogEntry = {
    tMs: input.tMs,
    kind: input.kind,
    about: input.about,
    demo: log.source !== null,
  };
  return { entries: [...log.entries, entry], source: log.source };
}

/**
 * Turns the input source on, off or switches it. Turning a source off is logged while the Demo mark is still on,
 * and turning one on is logged with the mark on. Setting the source it already has changes nothing.
 */
export function setInputSource(log: SessionLog, source: InputSource | null, tMs: number): SessionLog {
  if (log.source === source) return log;
  let next = log;
  if (log.source !== null) {
    next = record(next, { tMs, kind: 'input-source', about: `${log.source}-off` });
  }
  next = { entries: next.entries, source };
  if (source !== null) {
    next = record(next, { tMs, kind: 'input-source', about: `${source}-on` });
  }
  return next;
}

/** Maps one engine event to the log entry the Requirements call for, or null when the event is not logged. */
export function inputForEngineEvent(event: EngineEvent): LogInput | null {
  switch (event.kind) {
    case 'selection':
      return isUrgent(event.id)
        ? { tMs: event.tMs, kind: 'urgent', about: event.id }
        : { tMs: event.tMs, kind: 'selection', about: event.id };
    case 'confirm-close':
      // A confirmed close is recorded by the alert-start that follows it. Only a close without confirm is logged here.
      return event.confirmed ? null : { tMs: event.tMs, kind: 'not-confirmed', about: event.urgent };
    case 'notice-cleared':
      return { tMs: event.tMs, kind: 'notice-cleared', about: event.urgent };
    case 'alert-start':
      return { tMs: event.tMs, kind: 'alert-start', about: event.urgent };
    case 'alert-repeat':
      return { tMs: event.tMs, kind: 'alert-repeat', about: event.urgent };
    case 'alert-ack':
      return { tMs: event.tMs, kind: 'alert-ack', about: event.urgent };
    case 'pause-start':
      return { tMs: event.tMs, kind: 'pause-start', about: event.reason };
    case 'pause-end':
      return { tMs: event.tMs, kind: 'pause-end', about: event.reason };
    case 'speak':
      // SPEAK with spelled text is logged with the text exactly as spelled (Requirement 14.4, NEV-2a). A speak for a
      // selected sentence (a Target id or CALL / CAN'T BREATHE) is already logged by its selection or alert event.
      if (event.textKey.length === 0 || isTargetId(event.textKey)) return null;
      return { tMs: event.tMs, kind: 'spelled', about: event.textKey };
    case 'confirm-open':
    case 'unconfirmed':
    case 'spelling':
      return null;
  }
}

/** Records an engine event if it is logged. Returns the log unchanged otherwise. */
export function recordEngineEvent(log: SessionLog, event: EngineEvent): SessionLog {
  const input = inputForEngineEvent(event);
  return input === null ? log : record(log, input);
}

/** The entries of one kind, in the order they were recorded. */
export function entriesOfKind(log: SessionLog, kind: LogKind): LogEntry[] {
  return log.entries.filter((entry) => entry.kind === kind);
}

/** Drops every entry older than `maxAgeMs` (default 24 hours; clinical-context.md section 6). */
export function pruneExpired(log: SessionLog, nowMs: number, maxAgeMs: number = MAX_LOG_AGE_MS): SessionLog {
  const kept = log.entries.filter((entry) => nowMs - entry.tMs <= maxAgeMs);
  return kept.length === log.entries.length ? log : { entries: kept, source: log.source };
}

/** Non-demo entries only, for the printed shift handover (SAF-10, Requirement 5.1). */
export function handoverEntries(log: SessionLog): LogEntry[] {
  return log.entries.filter((entry) => !entry.demo);
}

/** Formats epoch ms as "HH:MM" at the given local UTC offset in minutes. */
export function formatLogTime(tMs: number, utcOffsetMin: number): string {
  const shifted = new Date(tMs + utcOffsetMin * 60_000);
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** Plain one-line human description of one log entry for the drawer viewer and handover printout. */
export function describeLogEntry(entry: LogEntry): string {
  switch (entry.kind) {
    case 'selection': return `Selected: ${entry.about}`;
    case 'spelled': return `Spelled: "${entry.about}"`;
    case 'urgent': return `Urgent selected: ${entry.about}`;
    case 'not-confirmed': return `Urgent not confirmed: ${entry.about}`;
    case 'alert-start': return `ALERT started: ${entry.about}`;
    case 'alert-repeat': return `Alert chime repeated: ${entry.about}`;
    case 'alert-ack': return `Alert acknowledged: ${entry.about}`;
    case 'pain': return `Pain report: ${entry.about}`;
    case 'pain-recheck': return `Pain re-check: ${entry.about}`;
    case 'pain-kind': return `Pain quality: ${entry.about}`;
    case 'ask-question': return `Nurse asked: "${entry.about}"`;
    case 'ask-answer': return `Patient answered: "${entry.about}"`;
    case 'orientation': return `Orientation card: ${entry.about}`;
    case 'care-on': return 'Paused for care';
    case 'care-off': return `Care ended (${entry.about})`;
    case 'pause-start': return `Paused: ${entry.about}`;
    case 'pause-end': return `Resumed: ${entry.about}`;
    case 'level': return `Level: ${entry.about}`;
    case 'skin': return `Look: ${entry.about}`;
    case 'input-source': return `Input: ${entry.about}`;
    case 'camera': return `Camera: ${entry.about}`;
    case 'test-sound': return 'Test sound';
    case 'wake-lock-refused': return 'Wake lock unavailable';
    case 'notice-cleared': return `Notice cleared: ${entry.about}`;
  }
}

export type HandoverLine = {
  readonly time: string;
  readonly text: string;
  readonly kind: LogKind;
};

export type HandoverReport = {
  /** Key patient communications, pain reports, Ask Q&A, and Alert start/ack entries (SAF-10, nurse item 16). */
  readonly lines: readonly HandoverLine[];
  /** Count of collapsed routine pause-start / alert-repeat events so handover stays 1-2 pages. */
  readonly briefPauseCount: number;
};

const HANDOVER_PRIMARY_KINDS: ReadonlySet<LogKind> = new Set<LogKind>([
  'selection', 'spelled', 'pain', 'pain-recheck', 'pain-kind',
  'ask-question', 'ask-answer', 'orientation',
  'alert-start', 'alert-ack', 'not-confirmed', 'care-on', 'care-off',
]);

/**
 * Builds the scannable shift-handover report from a SessionLog (SAF-10, nurse item 16).
 * Strictly excludes every `demo: true` entry and collapses routine pause/repeat chatter into a summary count.
 */
export function formatHandover(log: SessionLog, utcOffsetMin: number): HandoverReport {
  const real = handoverEntries(log);
  const lines: HandoverLine[] = [];
  let briefPauseCount = 0;
  for (const entry of real) {
    if (HANDOVER_PRIMARY_KINDS.has(entry.kind)) {
      lines.push({
        time: formatLogTime(entry.tMs, utcOffsetMin),
        text: describeLogEntry(entry),
        kind: entry.kind,
      });
    } else if (entry.kind === 'pause-start') {
      briefPauseCount += 1;
    }
  }
  return { lines, briefPauseCount };
}

/** Serialises entries to JSON for device-local storage, storing only the four allowed fields (NEV-4, PAIN-1). */
export function serializeLog(log: SessionLog): string {
  const clean = log.entries.map((e) => ({
    tMs: e.tMs,
    kind: e.kind,
    about: e.about,
    demo: Boolean(e.demo),
  }));
  return JSON.stringify(clean);
}

/**
 * Deserialises stored JSON safely: drops malformed items, strips unknown fields, and purges entries older than
 * `maxAgeMs` (default 24 hours; Requirement 5.1). Never throws.
 */
export function deserializeLog(raw: string | null, nowMs: number, maxAgeMs: number = MAX_LOG_AGE_MS): LogEntry[] {
  if (raw === null || raw.length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const entries: LogEntry[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.tMs === 'number' &&
      Number.isFinite(obj.tMs) &&
      typeof obj.kind === 'string' &&
      VALID_LOG_KINDS.has(obj.kind) &&
      typeof obj.about === 'string' &&
      typeof obj.demo === 'boolean' &&
      nowMs - obj.tMs <= maxAgeMs
    ) {
      entries.push({ tMs: obj.tMs, kind: obj.kind as LogKind, about: obj.about, demo: obj.demo });
    }
  }
  return entries;
}

function isUrgent(id: string): id is UrgentId {
  return id === 'call' || id === 'cant-breathe';
}
