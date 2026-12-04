# Skeptical judge review: slice 4, night mode, languages, AI suggestions, offline

*The skeptical-judge agent (its role: .kiro/agents/skeptical-judge.md) reviewed the built slice read-only, using the spec (.kiro/specs/4-night-language-ai-offline/), src/night/, src/predict/, src/api/, src/copy/, api/suggest.ts, the service worker, e2e/offline.spec.ts, e2e/slice4.spec.ts, docs/evidence/ and the README. Saved verbatim. The scores are one model's opinion of the repo, not evidence; the findings and risks are what matter. Notes on what was done follow the review.*

---

**Stage One: PASS.** The Costume Contest theme fits: a candlelit talking board with a night mode and a plain Ward skin. Kiro use is visible in the repo: `.kiro/specs/4-night-language-ai-offline/` with an `icu-nurse` agent review whose 15 findings are applied in `requirements.md`, plus `KIRO-USAGE.md`. I read the repo and did not run the tests, the build or the app. I could not open the hook files (`.kiro/hooks/task-gate.json` and `task-gate.kiro.hook` don't exist), so the hook claims in `KIRO-USAGE.md` are unverified.

| criterion | score | evidence | holding it back |
|---|---|---|---|
| Potential Impact | 6 | `reviews/icu-nurse.md` names real 3 AM failures, and the built code answers them. Camera loss during sleep wakes the board (`main.ts` `frame()`). `WAKE` sits at `{56,9,48,19}`. The wake lands on an orientation card with `CALL` chargeable (`e2e/slice4.spec.ts` test 1). The strip shows bilingual text, as in `spec4-french-bilingual.jpg` ("J'ai la bouche sèche. / My mouth is dry."). Local completion has a one-`DELETE` undo (`predict.ts`, `slice4.spec.ts` test 3). An offline reload and a language switch are tested. | The French and Spanish tables are unreviewed, which `README.md` admits. `safety.md` LNG-1 requires a human-reviewed table. The shortened French pain label `MAL` is ambiguous. The AI part shown is a 5-branch regex lookup (`localAskFallbackChoices`). No key is shown configured, and the e2e only exercises the local path. No volunteer measurement exists. |
| Technological Implementation | 7 | `night-language-ai-offline` spec has 15 nurse findings applied and 9 ticked tasks. `night.ts` is pure and has a property test (`night.test.ts`, 200 runs). `strip-names.ts` and `src/api/suggest.test.ts` have tests. `nev-6.network-scan.test.ts` was tightened to one allowed `fetch` file. `gen-sw-assets.mjs` injects the built chunks into `dist/sw.js`. Four slice-4 rows were added to `docs/evidence/counterexamples.md`. | Every slice-4 counterexample came from an e2e run or a screenshot, none from fast-check. The 60-minute sleep test is weak (see Weakest). `api/suggest.ts` has 4 tests, and none covers the upstream-key path or `translate`. No `skeptical-judge`, `a11y-auditor` or `verifier` result is recorded for slice 4. Structure-rule breaks: `src/api/suggest.ts` uses `fetch`, `setTimeout` and `AbortController` but isn't `*.dom.ts`; `"Translation: "` is user text outside `src/copy/` (`design.md` states this on purpose); `main.ts` holds logic and calls `Date.now()` and `document`. |
| Design | 6 | `spec4-french-bilingual.jpg` is coherent: Candlelight geometry unchanged in French, the family hint translated, and `REPOS`. `spec4-night-mode.jpg` is a calm amber-on-black screen with one `WAKE` target clear of `REST`. | In the night screenshot, `REST`, the clock and the "Demo, not the patient." line look well under the 7:1 board-label floor and the 4.5:1 floor for other text in `accessibility.md`. I found no night-palette contrast test or report, and `candlelight-contrast.md` covers Candlelight only. The swollen strip covers about five Level 2 tiles in the French screenshot. French labels were shortened to fit boxes (`MAL`, `ASPIRER`). I opened 2 of the slice-4 screenshots. |
| Innovation / Idea | 5 | The distinctive parts are the `WAKE` placement with a two-second steady hold, a bilingual line for the English-speaking nurse at the glass, the rule that a late AI reply never changes tiles on screen, and one-`DELETE` undo of a completion. | The rest is standard: a PWA service worker, fixed i18n tables, dictionary autocomplete, an LLM proxy. The AI path is a thin OpenAI call (`api/suggest.ts`, `gpt-4o-mini`). It was never shown returning `source: 'ai'` anywhere but a mocked unit test. |
| Presentation | 5 | The `README.md` slice-4 bullets are accurate in outline. The Nurse link is labelled planned in `README.md` ("What doesn't work yet"), `KIRO-USAGE.md` and `requirements.md`. | The bullets are dense and use internal vocabulary ("Blocker", "nurse item"). The setup line still says "no network use after the page loads", which slice 4 makes false. I found no slice-4 walkthrough, GIF or demo script. Night mode, French and offline are shown only as two stills and prose. The video isn't in the repo, so I couldn't credit it. |

**Weakest: Presentation (5), tied with Innovation (5). Presentation is the weakest because its fixes are cheap.**

Changes that would raise it:
1. **Slice-4 demo path (+1 to +2).**
   - Write it in `README.md` as three moments, each of which the repo already proves in `e2e/slice4.spec.ts`: a night wake with `CALL` ready, a French selection with the English line for staff, and an offline reload.
   - Drop the internal review vocabulary from the `README.md` slice-4 bullets.
2. **Make the AI claims match what runs (+1).**
   - The "no network after load" line in `README.md` Setup contradicts the optional `/api/suggest` calls.
   - State that the deployed demo uses the local fallback unless a key is set.
   - Name OpenAI and say that nurse-typed question text and spelled text are sent there with names stripped.
   - Third-party use has to be disclosed to judges.
3. **Fix the one broken-as-shown risk below (+1 to +2 on Tech and Presentation together).** The translate flow is a headline LNG-2 feature with no end-to-end proof.

Smaller gaps that cost points in Technological Implementation:
- **Sleep test:** the 60-minute sleep test in `night.test.ts` is not adversarial. Its 2.5° "upward pillow tilt" is commented as staying "inside REST / below WAKE", so it can't fail for the scenario nurse item 9 named. It also doesn't run the ghost profiles (tremor, slow-drift, small-range, fatigue) that `tech.md` requires for selection-safety properties. No test shows a small-range or fatigued patient can reach `WAKE`, which sits above `REST`. A patient who can't tilt up could be locked out of `CALL` at night with the nurse as the only exit.
- **Night check:** the night pre-flight check in `main.ts` only checks that poses keep arriving for 2 s with the screen dimmed. It doesn't measure brightness or compare against the calibrated range (nurse item 11's fix), and no fake-camera e2e covers `checking`, `asleep` or `check-failed`. `README.md` says "camera brightness check", which overstates it.

**Risks that could cost the entry**

1. **Translate success path (`translate-spelled`) likely breaks the frame loop.**
   - `formatBilingualFreeText` in `src/api/suggest.ts` joins original and translation with `"\n"`.
   - That text goes through `showSentence` into `stripView`, then `maxWrappedCapHeight` and `text-fit.ts` `advanceEm`. `balancedLines` splits only on spaces, and `\n` isn't in the measured table.
   - `advanceEm` throws on unmeasured characters. `counterexamples.md` records that this stops the `requestAnimationFrame` loop. AI output containing `!`, `;`, parentheses or accents has the same effect.
   - This is from reading the code, not running it. The only test (`formatBilingualFreeText`) checks the string and never renders it, and `slice4.spec.ts` has no translate test. If the video shows translation, it may freeze the board.
2. **Unreviewed French and Spanish urgent labels.** `CAN'T BREATHE`, `CALL` and `SUCTION` ship in `fr` and `es` without the human review that LNG-1 requires. `README.md` discloses it, but the video and Devpost text must not imply clinical readiness.
3. **Spec and docs drift.**
   - `requirements.md` names a nurse control "Translate spelled text". `tasks.md` and `README.md` say "Show English text". The copy scan bans "translat" in `src/copy/`, so the spec label probably isn't the built one. I didn't find the string in code.
   - `tasks.md` task 9 cites `docs/kiro-usage.md`, but the file is `KIRO-USAGE.md` at the root.
   - `requirements.md` 4.3 says `Session_Log` shows the local sentence beside the English one. I found only `recordEngineEvent(log, event)` in `handleEngineEvent` and didn't open `log.ts`.
4. **Deploy risks, none verified.**
   - `api/suggest.test.ts` sits in `api/`, so Vercel may treat it as a function that imports `vitest`.
   - `api/suggest.ts` imports `../src/...ts` with `.ts` extensions, and there is no `vercel.json`.
   - There is no evidence `/api/suggest` was ever deployed or called. If it 404s, the nurse drawer silently shows the local lookup.
5. **Offline claim is broader than the test.**
   - `README.md` says the MediaPipe model is cached.
   - `public/sw.js` swallows every failed `cache.add`, so a partial install looks successful, and it hardcodes four WASM filenames (no `nosimd` variant).
   - The offline e2e never starts the fake camera, though nurse item 13 asked for it.
6. **Requirements not traceable in the repo:** the 15/15 e2e count in `tasks.md` task 9 and the `check:task` result. I read the five tests in `slice4.spec.ts` and `offline.spec.ts` and ran nothing.
7. **Unchecked from the repo:** that master is GitHub's default branch, that the About section shows MIT (`LICENSE` is MIT, `package.json` agrees), and the video, thumbnail and Devpost text for the trademark and tone rules. `.gitignore` does not exclude `.kiro`, which is correct.

---

## What was done with the review

Nothing in the code was changed. These are the decisions waiting for the user:
- **Translate success path** (risk 1): the most serious item. It comes from reading the code and has not been reproduced. Reproduce it before changing anything.
- **Sleep test and WAKE reach** (smaller gaps): add the ghost profiles to the night property test.
- **README claims** (Presentation): the "no network after load" line and the AI disclosure.
- **Deploy risks** (risk 4): check `api/suggest.test.ts` placement and the `.ts` imports on a real deploy.
- **Hooks:** the reviewer guessed hook file names that don't exist. The real files are in `.kiro/hooks/` and are listed in `KIRO-USAGE.md`.
