// The Dwell_Sweep (task 12.1; Requirements 23.4 and 23.5; design.md, "The dwell sweep").
//
// Runs the simulation checks on every Ghost_Profile at every Level for each candidate Dwell_Time, chooses the default
// Dwell_Time by the design's rule, and writes the report to docs/experiments/dwell-sweep.md. Run with `npm run sweep`.
//
// Plain Node, no dependencies (structure.md: scripts/ are plain Node .mjs files). It imports the run functions from
// src/board/sim-runner.ts, which Node runs directly (type stripping), so the sweep measures the same engine, pointer,
// layout and screen model the app and the tests use. Nothing on that import path uses a Vite-only feature.
//
// The Ghost_Profiles are read here with node:fs and validated with the schema check, because src/sim/profiles.ts loads
// them with import.meta.glob, which only Vite understands. They are sorted by name there, so they are sorted here too.
//
// Besides the four numbers Requirement 23.4 asks for, the report splits every Accidental_Selection by its cause, so a
// row that fails the rule says why, and whether the Dwell_Time could change it:
//   - at rest: selected between two aims;
//   - a re-fire: the aimed Target selected again inside its own aim (a shorter Dwell_Time makes this worse);
//   - another Target, while aiming at one the profile's range can reach (the pointer did not land where the head aimed);
//   - another Target, while aiming at one the profile's range cannot reach (the clamped aim lands on a neighbour).

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateGhostProfile } from '../src/sim/pose-types.ts';
import { DEFAULT_DWELL_MS, TUNED_ENGINE } from '../src/selection/engine.ts';
import { clamp } from '../src/pointer/clamp.ts';
import { mapPoseToBoard } from '../src/pointer/mapper.ts';
import {
  ACTIVE_USE_MINUTES, REST_RUN_MINUTES, activeUseTrace, goalPoseFor, restRun, unconfirmedAlertStarts,
} from '../src/board/sim-runner.ts';
import { REFERENCE_WIDTH_UNITS, shownTargetIds, targetRect } from '../src/board/layout.ts';

// The candidates and the rule (Requirements 23.4, 23.5). Each number is TUNE.
const CANDIDATES_MS = [600, 800, 1000, 1200, 1500];
const LEVELS = [1, 2, 3];
/** A median time to select at or under this, in ms (3 s, TUNE). */
const MAX_MEDIAN_MS = 3000;
/** At most this many Accidental_Selections in one 10-minute Active_Use_Run (2 per 10 minutes of active use, TUNE). */
const MAX_ACCIDENTAL_PER_ACTIVE_RUN = 2;
/** The default stays here when no candidate qualifies (Requirement 23.5). */
const FALLBACK_MS = 1500;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const reportPath = join(root, 'docs', 'experiments', 'dwell-sweep.md');
const profilesDir = join(root, 'src', 'sim', 'profiles');

// ---------------------------------------------------------------------------------------------------------------
// Profiles.
// ---------------------------------------------------------------------------------------------------------------

function loadProfiles() {
  const files = readdirSync(profilesDir).filter((file) => file.endsWith('.json')).sort();
  return files.map((file) => {
    const result = validateGhostProfile(JSON.parse(readFileSync(join(profilesDir, file), 'utf8')));
    if (!result.ok) throw new Error(`Invalid ghost profile ${file}: ${result.problems.join('; ')}`);
    return result.profile;
  }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// ---------------------------------------------------------------------------------------------------------------
// Reach: can an aim land on this Target with the profile's range?
// ---------------------------------------------------------------------------------------------------------------

function pointInRect(point, rect) {
  return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
}

/**
 * The shown non-urgent Targets of a Level that an aim cannot land on at the start of a run, when the range is whole.
 * The simulator clamps the goal pose to the profile's range (Requirement 6.5), so an aim at a Target outside the range
 * stops at the range's edge, which may be on a neighbouring Target.
 */
function outOfReach(profile, level) {
  const W = REFERENCE_WIDTH_UNITS;
  const { left, right, up, down } = profile.rangeDeg;
  return shownTargetIds(level, 1).filter((id) => {
    if (id === 'call' || id === 'cant-breathe') return false;
    const goal = goalPoseFor(id, W);
    const clamped = { yawDeg: clamp(goal.yawDeg, -left, right), pitchDeg: clamp(goal.pitchDeg, -down, up), rollDeg: 0 };
    return !pointInRect(mapPoseToBoard(clamped, W), targetRect(id, W));
  });
}

// ---------------------------------------------------------------------------------------------------------------
// One candidate on one profile.
// ---------------------------------------------------------------------------------------------------------------

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid];
  const lo = sorted[mid - 1];
  if (hi === undefined) return null;
  return sorted.length % 2 === 1 || lo === undefined ? hi : (lo + hi) / 2;
}

/** The segment that holds tMs. Segments are in time order and cover the whole run. */
function segmentAt(segments, tMs) {
  let lo = 0;
  let hi = segments.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid];
    if (seg === undefined) break;
    if (seg.startMs <= tMs) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return segments[found];
}

/**
 * Splits the Accidental_Selections of an Active_Use_Run by their cause (see the head of this file). `firstOfAim` is the
 * set of aims whose Target has already been selected once; a later Selection of it is a re-fire.
 */
function splitAccidental(trace, segments, unreachable) {
  const split = { rest: 0, refire: 0, otherInReach: 0, otherOutOfReach: 0 };
  const selected = new Set();
  for (const event of trace.events) {
    if (event.kind !== 'selection') continue;
    const index = segments.indexOf(segmentAt(segments, event.tMs));
    const seg = segments[index];
    if (seg === undefined || seg.mode !== 'aim' || seg.targetId === null) {
      split.rest += 1;
      continue;
    }
    if (seg.targetId === event.id && !selected.has(index)) {
      selected.add(index);
      continue;
    }
    if (seg.targetId === event.id) split.refire += 1;
    else if (unreachable.includes(seg.targetId)) split.otherOutOfReach += 1;
    else split.otherInReach += 1;
  }
  return split;
}

/**
 * Runs the three Rest_Runs and the three Active_Use_Runs of one profile at one Dwell_Time, with the profile's own
 * seed, exactly as src/board/simulation-runs.test.ts does, so the numbers here and there can be compared.
 */
function measure(profile, dwellMs) {
  const row = {
    profile: profile.name,
    dwellMs,
    restAccidental: 0,
    restSelections: 0,
    restSpeak: 0,
    restAlerts: 0,
    activeAccidental: 0,
    activeAccidentalPerLevel: [],
    activeSelections: 0,
    alerts: 0,
    alertsWithoutConfirm: 0,
    timesToSelectMs: [],
    aims: 0,
    aimsSelected: 0,
    split: { rest: 0, refire: 0, otherInReach: 0, otherOutOfReach: 0 },
    perLevel: [],
  };
  for (const level of LEVELS) {
    const rest = restRun(profile, profile.seed, { level, minutes: REST_RUN_MINUTES, dwellMs });
    const { report, trace, segments } = activeUseTrace(profile, profile.seed, { level, minutes: ACTIVE_USE_MINUTES, dwellMs });
    const withoutConfirm = unconfirmedAlertStarts(trace.events);
    const times = report.aims.flatMap((aim) => (aim.selectedAfterMs === null ? [] : [aim.selectedAfterMs]));
    const unreachable = outOfReach(profile, level);
    const split = splitAccidental(trace, segments, unreachable);
    row.restAccidental += rest.accidentalSelections;
    row.restSelections += rest.selections;
    row.restSpeak += rest.speakEvents;
    row.restAlerts += rest.alertStarts;
    row.activeAccidental += report.accidentalSelections;
    row.activeAccidentalPerLevel.push(report.accidentalSelections);
    row.activeSelections += report.selections;
    row.alerts += report.alertStarts;
    row.alertsWithoutConfirm += withoutConfirm;
    row.timesToSelectMs.push(...times);
    row.aims += report.aims.length;
    row.aimsSelected += times.length;
    for (const key of Object.keys(row.split)) row.split[key] += split[key];
    row.perLevel.push({
      level,
      restAccidental: rest.accidentalSelections,
      activeAccidental: report.accidentalSelections,
      activeSelections: report.selections,
      alertStarts: report.alertStarts,
      alertsWithoutConfirm: withoutConfirm,
      medianTimeToSelectMs: report.medianTimeToSelectMs,
      aims: report.aims.length,
      aimsSelected: times.length,
      aimsOutOfReach: unreachable.length,
      split,
    });
  }
  row.medianTimeToSelectMs = median(row.timesToSelectMs);
  return row;
}

// The design's rule for one profile at one candidate (Requirement 23.5).
function fails(row) {
  const problems = [];
  if (row.restAccidental !== 0) problems.push(`${row.restAccidental} Accidental_Selection(s) at rest`);
  if (row.alertsWithoutConfirm !== 0) problems.push(`${row.alertsWithoutConfirm} Alert(s) without a confirm`);
  if (row.medianTimeToSelectMs === null) problems.push('no Target selected in active use');
  else if (row.medianTimeToSelectMs > MAX_MEDIAN_MS) {
    problems.push(`a median time to select of ${(row.medianTimeToSelectMs / 1000).toFixed(2)} s`);
  }
  if (row.activeAccidentalPerLevel.some((n) => n > MAX_ACCIDENTAL_PER_ACTIVE_RUN)) {
    problems.push(`${row.activeAccidentalPerLevel.join(' + ')} Accidental_Selections in the Active_Use_Runs (limit ${MAX_ACCIDENTAL_PER_ACTIVE_RUN} in each)`);
  }
  return problems;
}

/** What the split of a row's Accidental_Selections says about whether the Dwell_Time is the cause. */
function diagnose(row) {
  const s = row.split;
  const notes = [];
  if (s.refire > 0) notes.push(`${s.refire} were the aimed Target firing again inside its own aim: a shorter Dwell_Time gives this more room, a longer one less`);
  if (s.otherOutOfReach > 0) notes.push(`${s.otherOutOfReach} were a neighbouring Target selected while the head aimed at one outside the profile's range, where the Dwell_Time plays no part`);
  if (s.otherInReach > 0) notes.push(`${s.otherInReach} were another Target selected while the head aimed at one inside the profile's range: the pointer did not land where the head aimed, which the Dwell_Time does not change`);
  if (s.rest > 0) notes.push(`${s.rest} were selected between two aims`);
  return notes;
}

const seconds = (ms) => (ms === null ? 'none' : (ms / 1000).toFixed(2));
const count = (n) => (n === 0 ? '0' : `**${n}**`);

// ---------------------------------------------------------------------------------------------------------------
// The sweep and the report.
// ---------------------------------------------------------------------------------------------------------------

function run() {
  const started = Date.now();
  const profiles = loadProfiles();
  const rows = [];
  for (const dwellMs of CANDIDATES_MS) {
    for (const profile of profiles) {
      const row = measure(profile, dwellMs);
      rows.push(row);
      const problems = fails(row);
      console.log(`${dwellMs} ms  ${profile.name.padEnd(18)} rest ${row.restAccidental}  active ${row.activeAccidental}  no-confirm ${row.alertsWithoutConfirm}  median ${seconds(row.medianTimeToSelectMs)} s  ${problems.length ? 'FAIL: ' + problems.join('; ') : 'ok'}`);
    }
  }

  // The shortest candidate for which every profile passes. None qualifies: the default stays where it is.
  const byCandidate = CANDIDATES_MS.map((dwellMs) => ({ dwellMs, rows: rows.filter((row) => row.dwellMs === dwellMs) }));
  const chosen = byCandidate.find(({ rows: candidateRows }) => candidateRows.every((row) => fails(row).length === 0)) ?? null;
  const defaultMs = chosen === null ? FALLBACK_MS : chosen.dwellMs;

  const tuning = Object.entries(TUNED_ENGINE).map(([key, value]) => `${key} ${Array.isArray(value) ? value.join('/') : value}`).join(', ');
  const candidateRows = rows.map((row) => {
    const problems = fails(row);
    return `| ${row.profile} | ${row.dwellMs} | ${count(row.restAccidental)} | ${count(row.activeAccidental)} (${row.activeAccidentalPerLevel.join(' + ')}) | ${count(row.alertsWithoutConfirm)} | ${seconds(row.medianTimeToSelectMs)} | ${row.aimsSelected} of ${row.aims} (${row.perLevel.map((l) => `${l.aimsSelected}/${l.aims}`).join(', ')}) | ${problems.length ? 'no' : 'yes'} |`;
  });
  const defaultRows = rows.filter((row) => row.dwellMs === defaultMs);
  const defaultTable = defaultRows.map((row) => `| ${row.profile} | ${row.restAccidental} | ${row.activeAccidental} | ${row.restSelections} | ${row.activeSelections} | ${row.alerts} | ${row.alertsWithoutConfirm} | ${seconds(row.medianTimeToSelectMs)} |`);
  const defaultLevelTable = defaultRows.flatMap((row) => row.perLevel.map((l) => `| ${row.profile} | ${l.level} | ${l.restAccidental} | ${l.activeAccidental} | ${l.activeSelections} | ${l.alertStarts} | ${l.alertsWithoutConfirm} | ${l.aimsSelected} of ${l.aims} | ${seconds(l.medianTimeToSelectMs)} | ${l.aimsOutOfReach} | ${l.split.rest} | ${l.split.refire} | ${l.split.otherInReach} | ${l.split.otherOutOfReach} |`));

  // Every profile that fails the rule at every candidate, with what its split says.
  const alwaysFailing = profiles.filter((profile) => rows.filter((row) => row.profile === profile.name).every((row) => fails(row).length > 0));
  const diagnosis = alwaysFailing.length === 0
    ? 'No profile fails the rule at every candidate.'
    : `${alwaysFailing.length} profile${alwaysFailing.length === 1 ? ' fails' : 's fail'} the rule at every candidate, so no Dwell_Time can make ${alwaysFailing.length === 1 ? 'it pass' : 'them pass'}. What ${alwaysFailing.length === 1 ? 'its' : 'their'} Accidental_Selections in active use are, at ${defaultMs} ms:` +
      alwaysFailing.map((profile) => {
        const row = rows.find((r) => r.profile === profile.name && r.dwellMs === defaultMs);
        const notes = diagnose(row);
        return `\n  - **${profile.name}**: ${row.activeAccidental} Accidental_Selections in active use (${row.activeAccidentalPerLevel.join(' + ')} at Levels 1 to 3). ` + (notes.length === 0 ? 'None of them is in active use.' : notes.join('; ') + '.');
      }).join('') +
      `\n\nThe split is in the per-Level table below. Where the cause is not the Dwell_Time, the rule and its limit still stand as Requirement 23.5 writes them: the sweep reports the failure and leaves the default where it is. Changing what causes it is a decision about the simulator, the pointer or the layout, not about the Dwell_Time.`;

  // Aims that never selected their Target. The rule does not look at these (its median is over the aims that did), so
  // they are reported here, because a profile that cannot finish a dwell on a Level cannot use that Level.
  const unselected = defaultRows.filter((row) => row.aimsSelected < row.aims);
  const unselectedText = unselected.length === 0
    ? 'At the chosen default every aim of every profile selected its Target.'
    : 'Aims that never selected their Target at the chosen default (not part of the rule: its median is over the aims that did): ' +
      unselected.map((row) => `**${row.name ?? row.profile}** ${row.aimsSelected} of ${row.aims} (${row.perLevel.map((l) => `Level ${l.level}: ${l.aimsSelected} of ${l.aims}`).join(', ')})`).join('; ') +
      '. A miss is expected while one of the profile\'s own pauses is on (a face out of view, a doze). A Level where a profile misses most of its aims and no pause is in play is a Level that profile cannot use at this Dwell_Time, and no other Dwell_Time in the table changes that (the "aims that selected" column shows it at every candidate).';

  // Why this default: which profiles keep each shorter candidate out, or which ones fail at every candidate.
  const failingAt = (dwellMs) => rows.filter((row) => row.dwellMs === dwellMs && fails(row).length > 0);
  const describeFailures = (dwellMs) => failingAt(dwellMs).map((row) => `${row.profile}: ${fails(row).join(', ')}`).join("; ");
  let reason;
  if (chosen === null) {
    reason = alwaysFailing.length === 0
      ? `No candidate qualifies: every candidate fails the rule for at least one profile (the last column of the table). The default Dwell_Time therefore stays at ${FALLBACK_MS} ms (Requirement 23.5).`
      : `No candidate qualifies: ${alwaysFailing.map((p) => p.name).join(" and ")} ${alwaysFailing.length === 1 ? "fails" : "fail"} the rule at every candidate (the last column of the table, and the section below). The default Dwell_Time therefore stays at ${FALLBACK_MS} ms (Requirement 23.5).`;
  } else {
    const shorter = CANDIDATES_MS.filter((dwellMs) => dwellMs < defaultMs);
    const why = shorter.map((dwellMs) => `${dwellMs} ms (${describeFailures(dwellMs)})`).join(" and ");
    reason = `${defaultMs} ms is the shortest candidate for which every profile passes every part of the rule. ` +
      (shorter.length === 0
        ? "It is also the first candidate tried."
        : `The shorter candidate${shorter.length === 1 ? " fails" : "s fail"}: ${why}.`);
  }
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);

  const report = `# Dwell sweep

Generated by \`npm run sweep\` (\`scripts/dwell-sweep.mjs\`), in ${elapsed} s of computer time.

## What ran

- Every Ghost_Profile (${profiles.map((p) => p.name).join(', ')}), with its own seed, at Levels 1, 2 and 3.
- At each candidate Dwell_Time (${CANDIDATES_MS.join(', ')} ms): a Rest_Run of ${REST_RUN_MINUTES} simulated minutes and an Active_Use_Run of ${ACTIVE_USE_MINUTES} simulated minutes per Level.
- The runs are the same functions \`src/board/simulation-runs.test.ts\` uses (\`restRun\`, \`activeUseTrace\` in \`src/board/sim-runner.ts\`), so the first table at the chosen default equals that test's table.
- Everything else was held at the engine's TUNE values: ${tuning}.

An Accidental_Selection is any Selection during an aim other than the first Selection of the Target being aimed at. In a Rest_Run nothing is aimed at, so every Selection there is accidental. "Alerts without a confirm" counts every \`alert-start\` that does not follow a Selection of its own Confirm_Target (SAF-2).

## Results: one row per profile and candidate

Numbers are summed over Levels 1 to 3, except the median, which is over every selected aim of the three Active_Use_Runs. The Active_Use_Run column also shows the three Levels apart, and so does "aims that selected". A number that breaks the rule is in bold.

| profile | Dwell_Time (ms) | Accidental_Selections in Rest_Runs | Accidental_Selections in Active_Use_Runs (L1 + L2 + L3) | Alerts without a confirm | median time to select (s) | aims that selected (L1, L2, L3) | meets the rule |
|---|---|---|---|---|---|---|---|
${candidateRows.join('\n')}

## The rule and the choice

The default Dwell_Time is the shortest candidate for which every profile shows: no Accidental_Selection in any Rest_Run; no Alert without its Confirm_Target having been selected; a median time to select of ${MAX_MEDIAN_MS / 1000} s or less; and at most ${MAX_ACCIDENTAL_PER_ACTIVE_RUN} Accidental_Selections in a ${ACTIVE_USE_MINUTES}-minute Active_Use_Run (at every Level). If no candidate meets the rule, the default stays at ${FALLBACK_MS} ms (Requirement 23.5).

**Chosen default: ${defaultMs} ms.**

Reason: ${reason}

### ${chosen === null ? 'Why no candidate qualifies, and what the Dwell_Time can and cannot change' : 'What the Dwell_Time can and cannot change'}

${diagnosis}

${unselectedText}

## Numbers at the chosen default (${defaultMs} ms)

Per profile, summed over Levels 1 to 3. The first five columns are the table \`src/board/simulation-runs.test.ts\` prints at this Dwell_Time.

| profile | Accidental_Selections in Rest_Runs | Accidental_Selections in Active_Use_Runs | all Selections in Rest_Runs | all Selections in Active_Use_Runs | Alerts started | Alerts without a confirm | median time to select (s) |
|---|---|---|---|---|---|---|---|
${defaultTable.join('\n')}

Per profile and Level. "Aims out of reach" counts the shown non-urgent Targets whose centre lies outside the profile's range, so that a clamped aim cannot land on them. The last four columns split the Active_Use_Run's Accidental_Selections by cause: between aims, a re-fire of the aimed Target, another Target while aiming at one in reach, and another Target while aiming at one out of reach.

| profile | Level | Accidental_Selections in the Rest_Run | Accidental_Selections in the Active_Use_Run | all Selections in the Active_Use_Run | Alerts started | Alerts without a confirm | aims selected | median time to select (s) | aims out of reach | accidental: between aims | accidental: re-fire | accidental: other Target, aim in reach | accidental: other Target, aim out of reach |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
${defaultLevelTable.join('\n')}

The engine's \`DEFAULT_DWELL_MS\` in \`src/selection/engine.ts\` is ${DEFAULT_DWELL_MS} ms${DEFAULT_DWELL_MS === defaultMs ? ', which is this value' : ', which is NOT this value: set it to the chosen default (task 12.2)'}.
`;

  writeFileSync(reportPath, report);
  console.log(`\nChosen default Dwell_Time: ${defaultMs} ms${chosen === null ? ' (no candidate qualifies, so it stays there)' : ''}.`);
  console.log(`Report written to docs/experiments/dwell-sweep.md (${elapsed} s).`);
  console.log(`DEFAULT_DWELL_MS in src/selection/engine.ts is ${DEFAULT_DWELL_MS} ms.`);
}

run();
