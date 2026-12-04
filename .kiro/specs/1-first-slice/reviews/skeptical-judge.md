# Skeptical judge review: the first slice

*The skeptical-judge agent (its role: .kiro/agents/skeptical-judge.md) reviewed the built slice read-only — the evidence it was given: README.md, the spec (.kiro/specs/1-first-slice/), reviews/a11y.md, docs/evidence/screenshots/, docs/experiments/dwell-sweep.md, docs/evidence/counterexamples.md and the end-to-end run log — plus the repo itself. Saved verbatim. The orchestrator's notes on what was done about the risks follow the review.*

---

Stage One: PASS — a Victorian talking board rebuilt as an ICU speech aid is a costume that serves the function, and the repo shows real Kiro work (8 steering files, 6 hooks, 5 custom agents, a 25-requirement spec with 32 properties), but the slice on show has no camera and the Kiro write-up is stale.

| criterion | score /10 | evidence | holding it back |
|---|---|---|---|
| Potential Impact | 7 | `.kiro/steering/product.md` (Happ et al. 2011, thirst), `.kiro/specs/1-first-slice/reviews/icu-nurse.md` applied as blockers, REAL requirements (10.11–10.13 unconfirmed notices, 9.6 re-arm, 3.8 narrow screen), `docs/experiments/dwell-sweep.md` | The slice cannot be used by the patient it targets: mouse or simulator only; the sweep admits slow-drift (87/10 min) and small-range (21/10 min) break its own acceptance rule at every dwell time, tremor selects 0 of 160 Level 3 aims. "Useful and accessible" is proven for judges, not for patients. |
| Technological Implementation | 8 | `.kiro/specs/1-first-slice/{requirements,design,tasks}.md` (1104-line design, 32 properties), `.kiro/hooks/` (task-gate, safety-tests, copy-review, turn-log), `.kiro/agents/` (5 agents), 66 `*.test.ts`, `docs/evidence/counterexamples.md` incl. test-side fixes, a11y audit with measured tables | `docs/kiro-usage.md` still says "there are no app features, no specs yet" and "Specs: None yet"; README never mentions Kiro; hooks' slice-1 firing is not recorded. The required Kiro write-up does not exist as a submission artifact. |
| Design | 6 | `docs/evidence/screenshots/*.png` (both skins, L1–L3, greyscale, 900x1200), `reviews/a11y.md` (2% gaps, 19.2:1 contrast, 4vmin clock, focus fixed), `src/skins/*.css` | Candlelight is a brown recolor: no wood, the "planchette" is a 40%/45% border-radius dot (`candlelight.css:43-46`). L2 screenshot is sparse and lopsided with tiny MORE/BACK; nurse handle text is clipped at 10px ("Speech not available / Screen may turn off"). Polished in the a11y sense, not "haunting and unforgettable". |
| Innovation / Idea | 7 | product.md prior-art section (Camera Mouse, Project Gameface); ICU-specific layer: dwell-only, roll gate at 3°, Re_Arm, unconfirmed-notice, REST word, two skins | What is demonstrated is a dwell mouse board; the novel input (head tracking) is slice 2 and therefore absent from the evidence. The delta from prior art is rules, not mechanism. |
| Presentation | 5 | `README.md` (honest works / doesn't-work lists), `.scratch/e2e-4.log` (4/4 pass), screenshots | No demo video anywhere in the repo, no live URL in README or docs, no deploy config, README has no pitch (problem/for whom/why it matters) and no screenshots. A judge reading GitHub sees setup instructions. |

Weakest: Presentation (5).
- Record the under-3-minute video: open on the ICU problem, then the mouse judge path (YES, CALL → confirm → alert → Acknowledge), a ghost profile, Candlelight offer/choice, Level 3 spell, pause for care, and the 900x1200 message. +2 (5→7).
- Put a five-line pitch and the six deep links (`?mouse=1`, `?ghost=slow-drift&skin=candlelight`, `?level=3`, …) at the top of README, with one screenshot inline. +1 (→8).
- Deploy `dist/` to a static host and put the URL in README and Devpost. +1 (→9); also clears the largest submission risk.

Risks:
- **No app URL.** judge-criteria.md:28 requires one; nothing in README, docs or repo config provides it, and no hosting config exists.
- **Default branch is `master`.** It holds 50 files and no spec, no screenshots, no source past `main.ts`; the slice's work is on `testing`. judge-criteria.md:47 asks that the `.kiro` branch be GitHub's default.
- **Evidence was not saved.** The working tree held `board.css`, `board.dom.ts`, `candlelight.css` and `tasks.md` changed; `reviews/a11y.md` and all 11 screenshots were new. The saved build was the pre-fix one that failed 27 a11y checks.
- **Kiro write-up contradicts the repo.** `docs/kiro-usage.md` says there are no specs; the mandated write-up does not cover the slice.
- **Trademark:** clean — `git grep` finds the name only as descriptive prose in `.kiro`; `src/copy/copy.nev-7.test.ts` builds it from parts. Check video, thumbnail and Devpost text by hand.
- **Offline:** the app is offline after load (e2e proves it), but judges must `npm install` + `npm run dev`; with no deployment, "free and testable until judging ends" is unmet.
- **Honesty mismatch to watch:** the app's own sweep says two of six simulated patients fail its acceptance rule; keep the description consistent with that (README currently is).
- Small: clipped handle notice text is the one thing in the screenshots that reads as broken; fix or crop before the video.

---

## What the orchestrator did with the review (same day)

Within this slice's scope, fixed at once:
- **Unsaved evidence** — now saved: the audit fixes, `reviews/a11y.md`, the 11 screenshots, and the tasks.md updates.
- **The stale Kiro write-up** — `docs/kiro-usage.md`'s status, Specs and property-testing sections now describe the built slice.
- **The clipped handle text** — the notice text now renders as a small panel opening to the right of the handle, where there is room to read it (17.9, 17.11).

Left for the user's decision or later slices, as the review's own framing anticipates (they are slice 2+ and submission-stage work, not first-slice tasks):
- the demo video, the README pitch and the deployed URL (Presentation's three changes);
- merging `testing` into `master` — structure.md reserves that for when the user asks;
- Candlelight's deeper decoration beyond the token recolour (the scope's skin work is colour tokens and CSS only);
- the sweep's open questions on slow-drift, small-range and tremor (requirements.md, "Dwell_Sweep result") — they are spec-owner decisions, recorded.
