![PLANCHETTE: a hands-free talking board](docs/images/banner.png)

# PLANCHETTE

A hands-free **talking board** for awake ICU patients who cannot speak or use their hands, built with **head tracking**, **dwell selection** and **first-person speech**.

The patient turns their head, and the planchette — the board's pointer — follows it on the screen. Held on a word for the dwell time (1.5 s), the word selects itself. The board **answers yes or no**, **speaks for the patient in the first person** ("My mouth is dry."), **asks about pain place by place**, and at Level 3 **spells any word letter by letter** and says it exactly as it was spelled.

**No hands, no voice, no click.** The camera follows head movement only. No picture and no head data is recorded or sent anywhere, and the page runs offline.

**PLANCHETTE is a prototype. It is not a medical device and does not replace the hospital's call system.**

![A simulated patient on Level 2: the wake-up card, the head turning right, left, up and down for the calibration sweep, then MOUTH DRY held until its ring is full and "My mouth is dry." on the board](docs/images/demo.gif)

**See it work.** A simulated patient on Level 2, recorded from this build at its real pace. The wake-up card lifts by itself, the head turns right, left, up and down while the board measures its reach, and the patient then holds MOUTH DRY until the ring is full. The board writes and says "My mouth is dry."

---
## What is on the board

### 1. Level 1: two words that call for help ✅

<table>
<tr>
<td align="center">

<img src="docs/evidence/screenshots/candlelight-costume-L1-1366x768.jpg" height="210" style="margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-alert-1366x768.jpg" height="210" />

</td>
</tr>
<tr>
<td>

<strong>CALL and CAN'T BREATHE, each behind a confirm step.</strong> The first hold offers a confirm, "YES, CALL" or "YES, CAN'T BREATHE"; a second hold on the offer raises the alert, and an offer left alone leaves a notice at the nurse handle instead.<br><br>

The alert panel keeps the window on, a chime repeats gently, and the nurse acknowledges it from the nurse menu. A rolled or dropped head pauses selection, and the rest zone in the middle of the board charges nothing.

</td>
</tr>
</table>

---

### 2. Level 2: needs in the patient's own words 💬

<table>
<tr>
<td align="center" style="white-space:nowrap;">

<img src="docs/evidence/screenshots/candlelight-costume-L2-1366x768.jpg" height="160" style="display:inline-block;margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-sentence-1366x768.jpg" height="160" style="display:inline-block;margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-pain-step-1366x768.jpg" height="160" />

</td>
</tr>
<tr>
<td>

<strong>Twelve needs, YES and NO, and a pain flow that never guesses.</strong> MOUTH DRY, PAIN, SUCTION, MOVE ME, TOO HOT, TOO COLD, TOILET, LIGHTS, NOISE, GLASSES, HEARING AID and THE TUBE each speak a full first-person sentence.<br><br>

<ul>
<li><strong>PAIN</strong> → a number from 0 to 10 → one of nine places → an optional quality (SHARP, BURNING, ACHING, PRESSURE)</li>
<li><strong>"PAIN 7, CHEST"</strong> → "My pain is 7 out of 10. It's in my chest." in three selections</li>
<li><strong>WHERE AM I, WHAT DAY IS IT</strong> → the wake-up card again, with the day, the date and the time</li>
</ul>

Every step can be skipped, and no score is ever inferred.

</td>
</tr>
</table>

<img src="docs/images/pain-round.gif" alt="The round of pain: the scale from 0 to 10, the places, the kinds, and the sentence on the board" width="800" />

*The round of pain on this build: PAIN, then 7, then CHEST, then SHARP, one hold each. The sentence is said as it was chosen: "My pain is 7 out of 10. It's in my chest. It feels sharp."*

---

### 3. Level 3: spelling, letter by letter ⌨️

<table>
<tr>
<td align="center" style="white-space:nowrap;">

<img src="docs/evidence/screenshots/candlelight-costume-L3-charging-1366x768.jpg" height="160" style="display:inline-block;margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-L3-slip-1366x768.jpg" height="160" style="display:inline-block;margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-L3-1366x768.jpg" height="160" />

</td>
</tr>
<tr>
<td>

<strong>The whole alphabet, spoken exactly as it was spelled.</strong> A to O runs up the left of the board and P to Z down the right, with SPEAK, DELETE and SPACE within the same reach.<br><br>

Chosen letters are etched onto a leaded slip at the bottom of the glass. Completions for the word being spelled always come from the device itself, with no network, and one DELETE takes off the last letter.

</td>
</tr>
</table>

<img src="docs/images/spelling.gif" alt="Level 3: the letters H, E, L, L and O chosen one by one and etched on the slip, then SPEAK, and the word on the board" width="800" />

*Spelling on this build: five letters, one hold each, each etched on the slip as it is chosen, then SPEAK, and the word stands on the board.*

---

### 4. Ask mode, the nurse drawer and three languages 🗂️

<table>
<tr>
<td align="center" style="white-space:nowrap;">

<img src="docs/evidence/screenshots/candlelight-costume-drawer-ask-1366x768.jpg" height="160" style="display:inline-block;margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-ask-1366x768.jpg" height="160" style="display:inline-block;margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-french-1366x768.jpg" height="160" />

</td>
</tr>
<tr>
<td>

<strong>The nurse asks; the patient answers from the board.</strong> The drawer's Ask tab has six bedside questions one click away — "Are you comfortable?", "Do you want your family called?", "Would you like mouth care?" — or a question of the nurse's own. The patient sees one question with YES, NO, NOT SURE and NOT NOW.<br><br>

<ul>
<li><strong>Board tab</strong> → Levels 1 to 3, Mouse mode, Demo pointer, Pause for care, Acknowledge, Test sound, Start camera and Stop camera</li>
<li><strong>Log tab</strong> → the session log, kept on the device for 24 hours, with Clear log</li>
<li><strong>Print handover</strong> → a printed summary for the next shift; it says it is not a medical record</li>
<li><strong>English, Français, Español</strong> → fixed tables for every label, never machine-translated; the one exception is the English shown beside a spelled word when the nurse asks for it, which comes from a machine translation on the project's server when one is configured</li>
</ul>

</td>
</tr>
</table>

---

### 5. Made for the bedside 🛡️

<table>
<tr>
<td align="center" style="white-space:nowrap;">

<img src="docs/evidence/screenshots/candlelight-costume-confirm-L3-1366x768.jpg" height="160" style="display:inline-block;margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-care-pause-1366x768.jpg" height="160" style="display:inline-block;margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-camera-refused-1366x768.jpg" height="160" />

</td>
</tr>
<tr>
<td>

<strong>Every urgent word asks twice, and every pause says that selection is off.</strong> An alert never starts without a confirm. A camera that is blocked, missing, busy or lost gets its own calm message and its own fix. When a camera that was asked for never turns on, the pointer the patient used before comes back.<br><br>

<ul>
<li><strong>Pause for care</strong> → "Paused for care. Selection is off. Resumes by itself at 03:22." (the clock time, never a countdown)</li>
<li><strong>Before the camera starts</strong> → "The camera only follows head movement. Nothing is recorded or sent anywhere."</li>
<li><strong>Offline</strong> → the app shell, the code and the face model are cached; the board reloads with no network</li>
<li><strong>Proven in the source</strong> → scans of the code assert that no call which could record a picture or a screen exists anywhere, and that only one module can reach the network: the one that sends a nurse's text to the project's own server</li>
</ul>

</td>
</tr>
</table>

---

### 6. The look: the Breathing Window 🕯️

<table>
<tr>
<td align="center" style="white-space:nowrap;">

<img src="docs/evidence/screenshots/candlelight-costume-first-screen-1366x768.jpg" height="160" style="display:inline-block;margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-rest-1366x768.jpg" height="160" style="display:inline-block;margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-night-1366x768.jpg" height="160" />

</td>
</tr>
<tr>
<td>

<strong>A windowpane at night, on every screen, in the board's own line.</strong> Frost grows as ferns of ice wherever nothing warm shines through, and thaws under the planchette as it passes. The planchette is a heart of amber glass on two casters: a pool of light follows it, and a flame at its tip grows with the charge. Two candles stand on the sill; a crescent moon cradles the rest zone; a pendant lamp hangs over the top. The rims are pewter.<br><br>

It is on the wake-up card, on an alert and in the night as on the board — there is no second skin to choose. Labels keep their contrast on the painted glass: the battery measures what the page really paints, glow and mist included.

</td>
</tr>
</table>

# Get Started with PLANCHETTE

## 1. Setup — Clone and Run

```bash
git clone https://github.com/MouadAssouam/PLANCHETTE.git
cd PLANCHETTE

npm install
npm run dev
```

Open [http://localhost:5173/](http://localhost:5173/) or the deployed app at [https://planchette-navy.vercel.app/](https://planchette-navy.vercel.app/). Node 22.12 or later (22 or 24 LTS).

No login and no account. After the page has loaded, nothing leaves the device on its own: the face model is self-hosted in `public/models/`, and no camera or head data ever leaves it. Two nurse actions can send text, and only text with names removed, to the project's own server: **Suggest options** for a question of the nurse's own, and the English of a spelled word. If the server is not there, **Suggest options** uses the board's own choices and the spelled word simply stays as spelled. The camera needs a secure page, and `localhost` and `https://` both count.

---
## 2. Try It Without a Camera

The first screen has two ways in, and each is one click: **Try it with your mouse** and **Watch a simulated patient**. Neither needs a camera.

<table>
<tr>
<td align="center" style="white-space:nowrap;">

<img src="docs/evidence/screenshots/candlelight-costume-demo-first-screen-1366x768.jpg" height="160" style="display:inline-block;margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-demo-sweep-1366x768.jpg" height="160" style="display:inline-block;margin-right:8px;" />
<img src="docs/evidence/screenshots/candlelight-costume-demo-locket-L2-1366x768.jpg" height="160" />

</td>
</tr>
<tr>
<td>

<strong>The first screen, the sweep, and the board answering.</strong> The simulated patient's face is on the wake-up card, then in the locket at the centre of the board, between YES and NO — through the calibration sweep, the board, a question and every step of a round of pain. It never covers a word. It steps away while a confirm offer, a pause, an alert or night mode is on the screen, and whenever a real camera is on.

</td>
</tr>
</table>

**A simulated patient moves the pointer the way a real head would**, with its face drawn in that locket so that the head can be seen turning while the board answers. Each one is a different patient:

| Link | Patient |
| --- | --- |
| [`/?ghost=fatigue`](http://localhost:5173/?ghost=fatigue) | Head movement starts out normal, and its range shrinks by 1.5% each minute as the patient tires |
| [`/?ghost=small-range`](http://localhost:5173/?ghost=small-range) | A small range of head movement: about 8° of turn to each side, 6° up and 5° down |
| [`/?ghost=slow-drift`](http://localhost:5173/?ghost=slow-drift) | A normal range with a slow drift of 2° per minute at rest |
| [`/?ghost=dozing-roll`](http://localhost:5173/?ghost=dozing-roll) | A normal range, and the head rolls 15° to the right during a 60-second doze every 8 minutes |
| [`/?ghost=face-leaves-frame`](http://localhost:5173/?ghost=face-leaves-frame) | A normal range, and the face leaves the camera's view for 10 seconds every 5 minutes |
| [`/?ghost=tremor`](http://localhost:5173/?ghost=tremor) | A normal range with a steady tremor of 2° at 6 Hz |

**Watch a simulated patient** starts the session of the patient `fatigue` on Level 1. Add `&level=1`, `2` or `3` to a link to choose the Level: [`/?ghost=fatigue&level=2`](http://localhost:5173/?ghost=fatigue&level=2).

The wake-up card lifts by itself, the board calibrates on the patient in a sweep of about sixteen seconds, and the patient then answers and speaks on the Level you chose: on Level 1 a nurse's questions and a check for pain, on Level 2 a need and a round of pain, on Level 3 a word spelled letter by letter and then SPEAK. On the first load the face takes a few seconds to compile; the card waits for it.

<img src="docs/images/nurse-questions.gif" alt="Level 1: a nurse's question on the board, the head turning to NO and then to YES, and each answer written under the question" width="800" />

*Level 1 with the patient `fatigue`: "Are you comfortable?" is answered with one hold on NO, and "Is something bothering you?" with one hold on YES.*

The pointer is smoothed against tremor before it is drawn, for a real patient as well, and the face is drawn from that same smoothed movement: the head and the planchette move together, and in the sweep the head turns to its whole reach while the planchette waits at the board's edge.

**Without a simulated patient**, steer with the mouse: press **Try it with your mouse** on the first screen, or open [`/?mouse=1`](http://localhost:5173/?mouse=1). A click selects nothing; hold the pointer on a word for one dwell. The first word to hold is OK.

---

## 3. Use Your Own Camera

1. Open **Nurse menu** and press **Start camera**. Allow the camera when the browser asks.
2. Press **Calibrate**. The patient rests, then turns right, left, up and down; each step ends by itself, and the board recommends a Level from what it measured.
3. Press **Adjust camera** to see the camera's view while you move it, and press it again to hide it. The preview never shows on a pain or ask screen.

**Stop camera** ends the camera in one click and keeps the calibration. Head tracking runs on the device with MediaPipe Face Landmarker, on the GPU with a CPU fallback.

---

## 4. Leverage Kiro's Superpowers

PLANCHETTE is built spec by spec with Kiro's spec-driven workflow: the requirements, the reviews, the designs and the task lists are all in the repository, together with the steering, the hooks, the agents and the MCP settings Kiro reads.

### **Hooks**
`.kiro/hooks/` holds five hook files in Kiro's format. Each one names a command or an agent prompt:

| Hook file | When it runs | What it does |
|-----------|--------------|--------------|
| `task-gates.json` | before and after every task of a spec | blocks a task that would start on a red build; ends every task with `npm run check:task` (typecheck and every unit test) |
| `safety-tests.json` | after a file is saved under `src/selection`, `src/board`, `src/pointer` or `src/sim` | `npm run test:safety` |
| `copy-review.json` | after a file is saved under `src/copy` | asks the agent to review the changed words against `tone.md` and the wording rules of `clinical-context.md` |
| `gitignore-guard.json` | after `.gitignore` is saved | asks the agent to check that `.kiro/` is still in the repo, and to undo the line if it is not |
| `pre-submit-audit.json` | when a prompt says "pre-submit audit" | `node scripts/audit.mjs` prints a PASS/FAIL checklist of the submission checks |

### **Steering Docs**
Eight documents in `.kiro/steering/`. Four are always in the agent's context: `clinical-context.md` (the ICU bedside), `product.md`, `safety.md` (the safety rules in EARS form) and `structure.md`. Three follow the files being edited: `accessibility.md` for the board, the ask flow, the skins and every stylesheet; `tech.md` for the TypeScript and the simulator; `tone.md` for the copy, the docs and this README. `judge-criteria.md` is loaded by hand.

### **Agents**
Five agents in `.kiro/agents/`, each with its own steering and its own permissions:

| Agent | What it does |
|-------|--------------|
| `icu-nurse` | A night-shift ICU nurse who reviews specs, screens and patient-facing words for bedside gaps. Read-only. |
| `a11y-auditor` | Opens the running app through Playwright and checks target size, contrast, text size, motion and non-colour cues. |
| `skeptical-judge` | Scores a spec, a demo plan or a README against the contest's criteria, then names the weakest criterion. |
| `verifier` | Checks a claim from the outside by running it, instead of trusting the code or anyone's summary. |
| `ghost-patient-designer` | Turns a plain description of a patient into a simulated-patient profile. It may write only `src/sim/profiles/`. |

### **MCP**
`.kiro/settings/mcp.json` names two servers: **Context7**, for up-to-date library reference, and **Playwright**, so an agent can open the running board and look at it.

### **Spec**
Six specs in `.kiro/specs/`, one per slice. Each has `requirements.md`, `design.md`, `tasks.md` and a `reviews/` folder. A change to a rule is written inside its requirement as an amendment that says what it was found on and why.

| Spec | Slice |
|------|-------|
| `1-first-slice` | The board, dwell selection, the confirm step, speech, the session log, mouse mode |
| `2-camera-calibration` | The camera and its five states, each with a fix; the calibration sweep and the Level it recommends |
| `3-pain-ask-orientation-log` | The pain flow, Ask mode, the wake-up card and the handover print |
| `4-night-language-ai-offline` | Night mode, three languages, on-device completions, the offline app |
| `5-ghost-trial` | The simulated-patient trial against the real face tracker |
| `6-candlelight-costume` | The Breathing Window: the board's look and its living pieces |

A rule is written so that it can be tested. This one, from `safety.md`, is behind every alert the board raises:

> SAF-2 WHEN CALL or CAN'T BREATHE is selected, the system SHALL show a confirm target beside it, never in the same spot, SHALL speak and alert nothing until the confirm is selected, and SHALL log an unconfirmed urgent selection as "not confirmed".

---

## 5. Testing — Run the Checks

```bash
npm test              # unit and property tests (Vitest + fast-check)
npm run test:safety   # the safety-relevant subset
npm run e2e           # Playwright, in a real browser: the judge path, the offline reload, the camera paths
npm run build         # typecheck, then the production bundle
npm run contrast      # after a build: the contrast of what the page really paints, label by label
npm run sweep         # the Dwell_Sweep: the simulated runs at each candidate dwell time, which chose the default
npm run trial         # the simulated-patient trial (headed Chromium, about half an hour for 200 patients)
```

The end-to-end suite needs no webcam: it drives the board in **mouse mode** and through a simulated patient, then through the camera paths with the browser's fake camera, which carries no face, so those cover the permission, the refusal and a calibration run up to its prompts.
| Check | On this build |
|-------|---------------|
| Unit and property tests | 122 files, 1,248 tests; 74 of the files carry fast-check properties. On a fresh clone 1,244 run; the other four, the costume's two motion rules, run when the dev server is up |
| End-to-end | 41 tests in 10 files |
| Painted contrast | 244 measurements, none below its floor |
| The tracker gate | one plain drawn face at 60 cm, lightest, middle and darkest tone: the face found in every frame at rest, the error at rest under 0.3° |
| The 200-patient trial | 14.6% of 2,400 calls for help raised an alert within 60 s; the Level the board recommended was too high for all 200 patients (see below) |

**Property-based testing.** The safety rules are checked over random inputs, not only examples: any run of frames with a clock that never goes back, any point and any rectangle for the planchette's light, any head rotation through the landmarker's matrix and back within 0.1°. fast-check prints its seed when a property fails, and that seed becomes a regression test.

**The simulated-patient trial.** `npm run trial` draws patients in 3D in the browser, each with its own face, skin tone, light, camera and head movement, and passes every frame through the real face tracker, with the same model and settings the board uses. The board then runs on what the tracker reported. The last run, 200 patients on this build (320,774 frames in about half an hour on a laptop GPU), is reported in full in [`docs/experiments/ghost-trial.md`](docs/experiments/ghost-trial.md).

<img src="docs/experiments/ghost-trial-faces.jpg" alt="Twenty-four of the 200 drawn patients, in a grid: ten skin tones, daylight, overhead light, a lamp or a night-light, some with glasses, a breathing tube, a cannula or a feeding tube" width="800" />

*Twenty-four of the 200 drawn patients: ten skin tones, four kinds of light, glasses, and a breathing tube, a cannula or a feeding tube.*

**What the trial shows first is the safety design working under stress:** across every run, including 2,400 simulated calls for help, the board raised **zero false alarms** and started **zero alerts without a confirm**, and in the 30-minute rest runs the pointer selected something at rest 0.74 times an hour, against a target of 0. Then it measured where a call is slow, found two causes, fixed both, and this rerun is the measurement:

| What was measured | Result |
|---|---|
| False alarms, across every run | **0** (the run before the fixes had 1, seed 74 — fixed and measured) |
| Alerts started without a confirm | **0** |
| Calls for help that raised an alert within 60 s | **14.6%** of 2,400 (12 per patient, 4 on each Level); **11.2%** on the run before the two fixes, whose report this rerun replaced |
| One patient the tracker saw in every frame (seed 6) | its first call at minute zero raised the alert in **3.7 s** on the first try, on each Level; its nine later calls took 5 or 6 tries and came in at 34 to 42 s. Before the fixes: 0 of 12 calls; now 12 of 12 |
| The Level the board recommended, against the highest Level the patient could really use | too high for 200 of 200 patients (the reach bar is 90%; the best any seen patient reached is 89.7%) |
| Patients the tracker could not see (face found in under half the frames) | 87 of 200 — their calls cannot complete, and they are part of the 14.6%; the report breaks them down by skin tone, light and distance |
| Face found, skin tone 8 (the second darkest) against the median tone | 27.7% against 59.2% |
| Face found under a lamp or a night-light, against daylight | 40.8% and 41.9%, against 73.8% |
| Face found with the camera 90 to 120 cm away, against 40 to 60 cm | 26.8% against 78.7% |

The calls are attempted in a long run on every Level, at minutes 0, 10, 20 and 30 as the patient tires, each try given up to 60 s. That run does not see the camera: it uses a faster model of the tracker, built from each patient's own measured error. Checked against the camera run, a majority of the model's replicates agreed with the camera's outcome on 176 of 200 patients, and it mispredicted 12 of 600 draws (2.0%), exactly at its own 2% limit. The 2,400 calls include those of the 87 patients the tracker could not see.
Why were calls slow before the fixes? Two causes, both found and fixed, and this rerun is the measurement. First, the tracker reads a turned face as slightly rolled: aiming CALL turns the head about 16 degrees, which dragged the reading roll past the 3-degree held-roll guard mid-call, and the board paused selection with the call half-made. The sweep now measures that cross-talk — degrees of roll per degree of yaw — and the pointer takes it off, the way the neutral takes the resting roll off. Second, the simulated patient aimed once and never corrected: the reading wanders a little over seconds, a frozen aim sat at the target's rim, and the patient's own tremor kept breaking the dwell there. The trial's patient now watches the pointer and steers onto the target, as a person at the board does. Seed 6 — the face the tracker found in every frame, in daylight at 54 cm — now raises the alert on all 12 calls, first try at minute zero.
One cause has been narrowed to the edge of what safety proves, and the rest is a recorded design decision: on the drawn faces the tracker's roll reading wanders by several degrees over seconds, and where it crosses the held-roll guard during a two-second hold, the board pauses with a call in progress and closes any open offer. The guard has already moved from 3 to 3.5 degrees — the highest value Property 32 proves safe (4.5 and 4 degrees both fail the property: the roll couples into the pointer's position, and a slow-enough ramp dwells on a target before a higher gate engages). Above that, the guard is load-bearing — a genuinely held roll is a care signal, and Property 32 rejected loosening it because a slow roll can walk the pointer onto a target — so the next step is a design decision with the nurse's review behind it, not a tuning change; the measured options are in [`docs/evidence/counterexamples.md`](docs/evidence/counterexamples.md).

What the trial does not show: the faces are drawn, not real; the ranges of head movement, light and camera are assumptions; the simulated patient steers by a fixed rule once the pointer is near the target and always tries again; and no real patient took part.

---
## 6. Build and Deploy

```bash
npm run build
```

`dist/` is a static site. Put it on any static host. A service worker caches the app shell, the code and the face model, so the board reloads and runs with no network.

`api/suggest.ts` is an optional Vercel serverless function. It answers the two text requests described under Setup: answer options for a question of the nurse's own, and the English of a spelled word. Its key comes from the server's environment only. With no key configured, or with no server at all, **Suggest options** falls back to the board's own choices and nothing else changes; the English beside a spelled word appears only when a key is configured.

---

### Address Switches

| Switch | What it does |
|--------|--------------|
| `?level=1` `2` `3` | The Level the board starts on (1 by default) |
| `?ghost=<name>` | A simulated patient steers; one of the six names above |
| `?mouse=1` | The mouse steers (it wins over `?ghost=`) |
| `?night=1` | A demo session starts in Night mode |
| `?trial=<seed>` | Replays one patient of the trial from its saved head movements, where they are saved; for another seed the board says there are none |
| `?skin=ward` `?skin=candlelight` | Accepted and ignored: the Breathing Window is the one skin |

---

## What Does Not Work Yet

- The Nurse link — its own spec, with no database, no accounts and no names — is planned, not built.
- The French and Spanish labels are prototype copy, waiting for a native ICU nurse's review.
- Setup time with volunteers has not been measured.
- A screen narrower than 16:10 gets the whole board between two bars, so on a phone held upright every tile is small: the board is made for a landscape screen at the bedside.
- A real patient's tremor has not been tried. The smoothing holds one simulated tremor (2° at 6 Hz) through a word on Level 3; a stronger or less regular one is unmeasured.
- In the 200-patient trial, 14.6% of calls for help raised an alert within 60 s, and the Level the board recommends was still too high for every patient. Two causes were found and fixed (the tracker's yaw-to-roll cross-talk tripping the held-roll guard mid-call; aims that never corrected). The third is narrowed and partly fixed: the held-roll guard moved from 3 to 3.5 degrees, the highest value Property 32 proves safe. What remains is a design conflict, measured: on the drawn faces the tracker's roll reading is a slow random walk (residual sd 2.1 degrees, lag-1 correlation 0.98 — a stationary spread of about ten degrees), and roll jumps up to 21 degrees measured on the same pass close any open offer. The guard is load-bearing (a genuinely held roll is a care signal, and Property 32 rejected loosening it because a slow roll can walk the pointer onto a target), while the raw roll channel is too noisy at that scale for any threshold — the held-roll pause needs a redesign decision (a long-horizon roll estimate, or a pointer-walk guard instead of a roll guard), and that is owed a nurse review.
- The tracker finds darker faces, faces in dim light and faces far from the camera less often in the trial (skin tone 8: 27.7% of frames, against 59.2% for the median tone).
- The trial's full pass of 10,000 patients has not run; the 200-patient run is the one reported.

## Project Layout

| Path | What it holds |
|------|---------------|
| `src/main.ts` | The wiring: pointer in, model, renderer out |
| `src/board/` | The board's model and renderer: layout, targets, the message strip, the simulated session |
| `src/selection/` | The selection engine: dwell, charge, confirm, guards |
| `src/pointer/`, `src/tracking/` | The mouse, the camera, the head pose, the pointer smoothing |
| `src/copy/` | Every word the board shows or says, in three languages |
| `src/pain/`, `src/ask/`, `src/log/`, `src/night/`, `src/alert/`, `src/predict/` | The flows |
| `src/skins/` | The Breathing Window: tokens, stylesheet and drawn pieces |
| `src/sim/` | The simulated patients and the WebGL2 renderer of their faces |
| `e2e/`, `scripts/` | The end-to-end suite and the tools: the sweep, the contrast battery, the trial, the audit |
| `.kiro/` | The specs, steering, hooks, agents and MCP settings |
| `docs/evidence/`, `docs/experiments/` | Screenshots, contrast reports, the trial's report and its counterexamples |

## License

MIT. See [LICENSE](LICENSE).
