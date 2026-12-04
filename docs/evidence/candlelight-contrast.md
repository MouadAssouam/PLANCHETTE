# Candlelight on the painted pixels: contrast and motion (first slice 14.1a)

> The Ward-era screenshots this document cites were removed with the one-skin decision
> (spec 6, task 12), so the evidence set carries only the shipped look — the 28 stills of
> `docs/evidence/screenshots/candlelight-costume-*-1366x768.jpg`. The findings below stand as written.

The token test (`src/skins/tokens.test.ts`) compares each colour token with the skin's flat board colour and passes. That test is necessary and no longer sufficient: since the re-dress, the Candlelight board is painted. Its walnut grain, the candle's pool, the mist and the moonlight change the luminance behind the words from pixel to pixel, and the lightest grain next to a plaque reaches a relative luminance of about 0.13 where the flat token is 0.013. This file records what a measurement of the rendered page says, so the floors of accessibility.md are checked against what the patient sees.

## Method

`node scripts/skin-contrast.mjs` (after `npm run build`) drives the production build in headless Chromium at 1366×768 and, for each state below, takes the page as rendered (A), the same frame with the measured ink made transparent (B), and the same frame with the ink, the Charge_Ring, the pointer and the caret hidden (D). For every measured thing:

- **ink** is the brightest pixel of the ink in A, over a box that holds only that ink (the middle 80% of a Target, the words of a line, the 2 or 3 px of a border);
- **background** is the 95th percentile of B over the same box: the lightest background the ink could sit on. A border is read against both of its sides and takes the weaker.

Both choices err against the skin: the true contrast of each is a little higher than the number here. A pass below is therefore a pass.

The states: each Level with the pointer parked in a corner (every label uncovered), each Level with a Target held at about a third of the dwell (the arc, the ember, the plaque warmed from within), the confirm cue, the strip with a sentence, paused for care, Candlelight chosen the real way with the camera on, and the Nurse_Drawer scrolled through. The Candlelight_Offer is shown in Ward (16.8) and was measured there in passing.

## Results: 200 measurements, none below its floor, none within 15% of one

| what | floor | measurements | lowest | highest |
|---|---|---|---|---|
| Target labels, at rest and with the camera on | 7:1 | 55 | 12.27 | 14.07 |
| Target labels on their plaque while it charges (the warmed plaque) | 7:1 | 3 | 13.04 | 13.93 |
| Plaque borders, against the wood outside and the plaque inside | 3:1 | 56 | 4.58 | 12.65 |
| The word REST on the wood | 4.5:1 | 7 | 5.63 | 6.78 |
| The Clock_Line | 4.5:1 | 7 | 7.24 | 14.17 |
| The Visitor_Hint | 4.5:1 | 6 | 5.86 | 14.17 |
| The Demo_Banner | 4.5:1 | 7 | 5.81 | 14.17 |
| The Spelling_Line's text | 4.5:1 | 1 | 6.26 | 6.26 |
| Nurse menu, Care, Plain look | 7:1 | 20 | 13.07 | 19.22 |
| The Message_Strip | 7:1 | 2 | 13.59 | 14.70 |
| The pause reason | 7:1 | 1 | 13.59 | 13.59 |
| The camera sign | 7:1 | 1 | 14.09 | 14.09 |
| The Unconfirmed_Notices | 4.5:1 | 2 | 9.03 | 9.42 |
| The Nurse_Drawer: every line and enabled button | 7:1 buttons, 4.5:1 lines | 23 | 10.83 | 14.32 |
| The Charge_Ring arc against the plaque it runs on | 3:1 | 3 | 9.57 | 11.22 |
| The pointer's ember against what is under the glass | 3:1 | 3 | 11.32 | 11.83 |
| The selected cue's outline against the wood around it | 3:1 | 1 | 9.86 | 9.86 |
| The Candlelight_Offer (in Ward) | 7:1 | 1 | 16.49 | 16.49 |

(The Visitor_Hint, the Demo_Banner and the small drawer lines read low relative to the others only because their ink is 16 to 17 px tall, so the brightest pixel of a thin glyph is already an anti-aliased one.)

The first measurement of the re-dress found two floors held by a thread, and both were changed before this table was taken: the plaque borders, an ivory of their own at the time, measured 3.2:1 against the lightest grain (and 2.9:1 on one Level 3 tile) against a floor of 3:1, although the token table called them 10.5:1; and REST measured 4.9:1 against 4.5:1. The border token is now the labels' ivory and REST is one step lighter (`src/skins/tokens.ts`), and both are measured above. Both are recorded in `counterexamples.md`.

## Motion

The whole stylesheet set holds three animations, all of opacity alone, none of anything else:

| what breathes | from | to | period |
|---|---|---|---|
| the candle's pool (`.planchette-candle-pool`) | opacity 1 | 0.9 | 6 s |
| the mist (`.planchette-candle-mist`) | opacity 1 | 0.9 | 11 s |
| the planchette's glow (`.planchette-planchette-shape`) | opacity 1 | 0.92 | 7 s |

A change of a tenth of a layer's opacity changes a pixel by at most a tenth of what that layer adds to it, which is at most a tenth of its luminance (16.6); every period is twice the 3 s floor. Nothing moves: the stars, the dust, the emblems, the beams and the grain are still, and under `prefers-reduced-motion: reduce` all three animations compute to `none` (checked in the same browser with the preference emulated). The one thing that changes shape is the flame in the planchette's glass, which scales with the charge of the Target being held, as the Charge_Ring does: it is the dwell cue echoed where the patient is already looking, not a decoration.

## What is not shown, on purpose

No face, figure or hand; no symbol of death; no lettering that is not a Target (a patient must never see a letter they cannot select); no cobweb, which says "abandoned" at a bedside; no red; no font other than Ward's heavy sans-serif for any word. The moon and the sun have no faces. The board is old and quiet, which is as far as clinical-context.md lets a look go next to a person who cannot speak.

## The frames

`docs/evidence/screenshots/candlelight-costume-*.jpg`: Level 1 charging NO, at rest, with a sentence, in greyscale, Level 2, Level 3, the confirm cue, 1280×800, 1920×1080, the planchette close up, the camera on, paused for care, the Nurse_Drawer, the calibration preview; and `ward-topbar-1366x768.jpg` for the top-bar fix in Ward.

## Every measurement
| state | what | floor | measured | ink L | background L |
|---|---|---|---|---|---|
| level 1, at rest | label call | 7:1 | 13.804:1 | 0.771 | 0.009 |
| level 1, at rest | border call | 3:1 | 4.694:1 | 0.771 | 0.125 |
| level 1, at rest | label cant-breathe | 7:1 | 13.804:1 | 0.771 | 0.009 |
| level 1, at rest | border cant-breathe | 3:1 | 4.685:1 | 0.771 | 0.125 |
| level 1, at rest | label yes | 7:1 | 13.668:1 | 0.771 | 0.010 |
| level 1, at rest | border yes | 3:1 | 4.580:1 | 0.771 | 0.129 |
| level 1, at rest | label no | 7:1 | 13.668:1 | 0.771 | 0.010 |
| level 1, at rest | border no | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 1, at rest | rest | 4.5:1 | 5.633:1 | 0.437 | 0.036 |
| level 1, at rest | clock | 4.5:1 | 7.242:1 | 0.535 | 0.031 |
| level 1, at rest | visitor-hint | 4.5:1 | 5.858:1 | 0.416 | 0.029 |
| level 1, at rest | demo-banner | 4.5:1 | 5.806:1 | 0.411 | 0.029 |
| level 1, at rest | nurse-handle | 7:1 | 13.437:1 | 0.771 | 0.011 |
| level 1, at rest | care-control | 7:1 | 13.177:1 | 0.771 | 0.012 |
| level 1, at rest | plain-look | 7:1 | 13.072:1 | 0.771 | 0.013 |
| level 1, charging NO | Charge_Ring arc vs the plaque it runs on | 3:1 | 11.042:1 | 0.691 | 0.017 (4548 amber pixels) |
| level 1, charging NO | label no on its plaque while the plaque charges | 7:1 | 13.668:1 | 0.771 | 0.010 (warmed background) |
| level 1, charging NO | pointer ember vs what is under the glass | 3:1 | 11.427:1 | 0.622 | 0.009 |
| level 2, at rest | label call | 7:1 | 13.804:1 | 0.771 | 0.009 |
| level 2, at rest | border call | 3:1 | 4.694:1 | 0.771 | 0.125 |
| level 2, at rest | label cant-breathe | 7:1 | 13.804:1 | 0.771 | 0.009 |
| level 2, at rest | border cant-breathe | 3:1 | 4.685:1 | 0.771 | 0.125 |
| level 2, at rest | label yes | 7:1 | 13.668:1 | 0.771 | 0.010 |
| level 2, at rest | border yes | 3:1 | 4.580:1 | 0.771 | 0.129 |
| level 2, at rest | label no | 7:1 | 13.668:1 | 0.771 | 0.010 |
| level 2, at rest | border no | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 2, at rest | label more | 7:1 | 13.843:1 | 0.771 | 0.009 |
| level 2, at rest | border more | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 2, at rest | label back | 7:1 | 12.272:1 | 0.669 | 0.009 |
| level 2, at rest | border back | 3:1 | 5.057:1 | 0.748 | 0.108 |
| level 2, at rest | label mouth-dry | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 2, at rest | border mouth-dry | 3:1 | 5.278:1 | 0.771 | 0.106 |
| level 2, at rest | label pain | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 2, at rest | border pain | 3:1 | 4.666:1 | 0.771 | 0.126 |
| level 2, at rest | label suction | 7:1 | 13.804:1 | 0.771 | 0.009 |
| level 2, at rest | border suction | 3:1 | 12.014:1 | 0.771 | 0.018 |
| level 2, at rest | label move-me | 7:1 | 13.804:1 | 0.771 | 0.009 |
| level 2, at rest | border move-me | 3:1 | 12.647:1 | 0.771 | 0.015 |
| level 2, at rest | label too-hot | 7:1 | 13.804:1 | 0.771 | 0.009 |
| level 2, at rest | border too-hot | 3:1 | 4.580:1 | 0.771 | 0.129 |
| level 2, at rest | label too-cold | 7:1 | 13.804:1 | 0.771 | 0.009 |
| level 2, at rest | border too-cold | 3:1 | 5.046:1 | 0.771 | 0.113 |
| level 2, at rest | label toilet | 7:1 | 13.804:1 | 0.771 | 0.009 |
| level 2, at rest | border toilet | 3:1 | 5.382:1 | 0.771 | 0.103 |
| level 2, at rest | label lights | 7:1 | 13.804:1 | 0.771 | 0.009 |
| level 2, at rest | border lights | 3:1 | 4.618:1 | 0.771 | 0.128 |
| level 2, at rest | rest | 4.5:1 | 5.633:1 | 0.437 | 0.036 |
| level 2, at rest | clock | 4.5:1 | 7.242:1 | 0.535 | 0.031 |
| level 2, at rest | visitor-hint | 4.5:1 | 5.858:1 | 0.416 | 0.029 |
| level 2, at rest | demo-banner | 4.5:1 | 5.806:1 | 0.411 | 0.029 |
| level 2, at rest | nurse-handle | 7:1 | 13.437:1 | 0.771 | 0.011 |
| level 2, at rest | care-control | 7:1 | 13.177:1 | 0.771 | 0.012 |
| level 2, at rest | plain-look | 7:1 | 13.072:1 | 0.771 | 0.013 |
| level 2, charging MOUTH-DRY | Charge_Ring arc vs the plaque it runs on | 3:1 | 11.215:1 | 0.691 | 0.016 (4873 amber pixels) |
| level 2, charging MOUTH-DRY | label mouth-dry on its plaque while the plaque charges | 7:1 | 13.931:1 | 0.771 | 0.009 (warmed background) |
| level 2, charging MOUTH-DRY | pointer ember vs what is under the glass | 3:1 | 11.321:1 | 0.615 | 0.009 |
| level 3, at rest | label call | 7:1 | 13.804:1 | 0.771 | 0.009 |
| level 3, at rest | border call | 3:1 | 4.694:1 | 0.771 | 0.125 |
| level 3, at rest | label cant-breathe | 7:1 | 13.804:1 | 0.771 | 0.009 |
| level 3, at rest | border cant-breathe | 3:1 | 4.685:1 | 0.771 | 0.125 |
| level 3, at rest | label yes | 7:1 | 13.668:1 | 0.771 | 0.010 |
| level 3, at rest | border yes | 3:1 | 4.580:1 | 0.771 | 0.129 |
| level 3, at rest | label no | 7:1 | 13.668:1 | 0.771 | 0.010 |
| level 3, at rest | border no | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 3, at rest | label speak | 7:1 | 14.069:1 | 0.771 | 0.008 |
| level 3, at rest | border speak | 3:1 | 5.278:1 | 0.771 | 0.106 |
| level 3, at rest | label letter-a | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-a | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-b | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-b | 3:1 | 4.580:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-c | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-c | 3:1 | 4.580:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-d | 7:1 | 13.932:1 | 0.763 | 0.008 |
| level 3, at rest | border letter-d | 3:1 | 4.973:1 | 0.771 | 0.115 |
| level 3, at rest | label letter-e | 7:1 | 13.931:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-e | 3:1 | 4.580:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-f | 7:1 | 13.931:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-f | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-g | 7:1 | 13.808:1 | 0.756 | 0.008 |
| level 3, at rest | border letter-g | 3:1 | 4.973:1 | 0.771 | 0.115 |
| level 3, at rest | label letter-h | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-h | 3:1 | 4.580:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-i | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-i | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-j | 7:1 | 13.679:1 | 0.748 | 0.008 |
| level 3, at rest | border letter-j | 3:1 | 4.973:1 | 0.771 | 0.115 |
| level 3, at rest | label letter-k | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-k | 3:1 | 4.580:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-l | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-l | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-m | 7:1 | 13.931:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-m | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-n | 7:1 | 13.931:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-n | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-o | 7:1 | 13.931:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-o | 3:1 | 4.649:1 | 0.771 | 0.127 |
| level 3, at rest | label letter-p | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-p | 3:1 | 4.580:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-q | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-q | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-r | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-r | 3:1 | 4.649:1 | 0.771 | 0.127 |
| level 3, at rest | label letter-s | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-s | 3:1 | 4.580:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-t | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-t | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-u | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border letter-u | 3:1 | 4.649:1 | 0.771 | 0.127 |
| level 3, at rest | label letter-v | 7:1 | 13.808:1 | 0.756 | 0.008 |
| level 3, at rest | border letter-v | 3:1 | 5.049:1 | 0.771 | 0.113 |
| level 3, at rest | label letter-w | 7:1 | 13.884:1 | 0.763 | 0.009 |
| level 3, at rest | border letter-w | 3:1 | 5.356:1 | 0.771 | 0.103 |
| level 3, at rest | label letter-x | 7:1 | 13.932:1 | 0.763 | 0.008 |
| level 3, at rest | border letter-x | 3:1 | 4.600:1 | 0.771 | 0.129 |
| level 3, at rest | label letter-y | 7:1 | 13.808:1 | 0.756 | 0.008 |
| level 3, at rest | border letter-y | 3:1 | 4.759:1 | 0.771 | 0.123 |
| level 3, at rest | label letter-z | 7:1 | 13.808:1 | 0.756 | 0.008 |
| level 3, at rest | border letter-z | 3:1 | 4.739:1 | 0.771 | 0.123 |
| level 3, at rest | label space | 7:1 | 13.938:1 | 0.771 | 0.009 |
| level 3, at rest | border space | 3:1 | 5.382:1 | 0.771 | 0.103 |
| level 3, at rest | label delete | 7:1 | 14.069:1 | 0.771 | 0.008 |
| level 3, at rest | border delete | 3:1 | 4.788:1 | 0.771 | 0.122 |
| level 3, at rest | rest | 4.5:1 | 5.710:1 | 0.437 | 0.035 |
| level 3, at rest | clock | 4.5:1 | 7.242:1 | 0.535 | 0.031 |
| level 3, at rest | visitor-hint | 4.5:1 | 5.858:1 | 0.416 | 0.029 |
| level 3, at rest | demo-banner | 4.5:1 | 5.806:1 | 0.411 | 0.029 |
| level 3, at rest | spelling-text | 4.5:1 | 6.257:1 | 0.570 | 0.049 |
| level 3, at rest | nurse-handle | 7:1 | 13.437:1 | 0.771 | 0.011 |
| level 3, at rest | care-control | 7:1 | 13.177:1 | 0.771 | 0.012 |
| level 3, at rest | plain-look | 7:1 | 13.072:1 | 0.771 | 0.013 |
| level 3, charging LETTER-I | Charge_Ring arc vs the plaque it runs on | 3:1 | 9.568:1 | 0.645 | 0.023 (945 amber pixels) |
| level 3, charging LETTER-I | label letter-i on its plaque while the plaque charges | 7:1 | 13.043:1 | 0.771 | 0.013 (warmed background) |
| level 3, charging LETTER-I | pointer ember vs what is under the glass | 3:1 | 11.825:1 | 0.645 | 0.009 |
| confirm cue | selected-cue outline vs the wood around it | 3:1 | 9.863:1 | 0.032 | 0.763 |
| confirm cue | label confirm-call | 7:1 | 13.804:1 | 0.771 | 0.009 |
| confirm cue | border confirm-call vs the plaque inside it | 3:1 | 4.618:1 | 0.771 | 0.128 (its outside is the selected outline, the same ivory) |
| strip | rest | 4.5:1 | 5.729:1 | 0.437 | 0.035 |
| strip | clock | 4.5:1 | 7.242:1 | 0.535 | 0.031 |
| strip | visitor-hint | 4.5:1 | 5.858:1 | 0.416 | 0.029 |
| strip | demo-banner | 4.5:1 | 5.806:1 | 0.411 | 0.029 |
| strip | strip | 7:1 | 13.585:1 | 0.827 | 0.015 |
| strip | nurse-handle | 7:1 | 13.437:1 | 0.771 | 0.011 |
| strip | care-control | 7:1 | 13.177:1 | 0.771 | 0.012 |
| strip | plain-look | 7:1 | 13.072:1 | 0.771 | 0.013 |
| strip | notices | 4.5:1 | 9.416:1 | 0.771 | 0.037 |
| paused for care | rest | 4.5:1 | 5.687:1 | 0.437 | 0.036 |
| paused for care | clock | 4.5:1 | 7.242:1 | 0.535 | 0.031 |
| paused for care | demo-banner | 4.5:1 | 5.806:1 | 0.411 | 0.029 |
| paused for care | strip | 7:1 | 14.703:1 | 0.827 | 0.010 |
| paused for care | pause | 7:1 | 13.585:1 | 0.827 | 0.015 |
| paused for care | nurse-handle | 7:1 | 13.437:1 | 0.771 | 0.011 |
| paused for care | care-control | 7:1 | 13.177:1 | 0.771 | 0.012 |
| paused for care | plain-look | 7:1 | 13.072:1 | 0.771 | 0.013 |
| paused for care | notices | 4.5:1 | 9.026:1 | 0.570 | 0.019 |
| Candlelight_Offer (shown in Ward, 16.8) | rest | 4.5:1 | 6.776:1 | 0.320 | 0.005 |
| Candlelight_Offer (shown in Ward, 16.8) | clock | 4.5:1 | 14.168:1 | 0.724 | 0.005 |
| Candlelight_Offer (shown in Ward, 16.8) | visitor-hint | 4.5:1 | 14.168:1 | 0.724 | 0.005 |
| Candlelight_Offer (shown in Ward, 16.8) | demo-banner | 4.5:1 | 14.168:1 | 0.724 | 0.005 |
| Candlelight_Offer (shown in Ward, 16.8) | nurse-handle | 7:1 | 19.219:1 | 1.000 | 0.005 |
| Candlelight_Offer (shown in Ward, 16.8) | care-control | 7:1 | 19.219:1 | 1.000 | 0.005 |
| Candlelight_Offer (shown in Ward, 16.8) | candlelight-offer | 7:1 | 16.492:1 | 1.000 | 0.014 |
| camera on | rest | 4.5:1 | 5.633:1 | 0.437 | 0.036 |
| camera on | clock | 4.5:1 | 7.242:1 | 0.535 | 0.031 |
| camera on | visitor-hint | 4.5:1 | 5.858:1 | 0.416 | 0.029 |
| camera on | demo-banner | 4.5:1 | 5.806:1 | 0.411 | 0.029 |
| camera on | camera-sign | 7:1 | 14.095:1 | 0.827 | 0.012 |
| camera on | nurse-handle | 7:1 | 13.437:1 | 0.771 | 0.011 |
| camera on | care-control | 7:1 | 13.177:1 | 0.771 | 0.012 |
| camera on | plain-look | 7:1 | 13.072:1 | 0.771 | 0.013 |
| camera on | label call | 7:1 | 13.804:1 | 0.771 | 0.009 |
| camera on | border call | 3:1 | 4.694:1 | 0.771 | 0.125 |
| camera on | label cant-breathe | 7:1 | 13.804:1 | 0.771 | 0.009 |
| camera on | border cant-breathe | 3:1 | 4.685:1 | 0.771 | 0.125 |
| camera on | label yes | 7:1 | 13.668:1 | 0.771 | 0.010 |
| camera on | border yes | 3:1 | 4.580:1 | 0.771 | 0.129 |
| camera on | label no | 7:1 | 13.668:1 | 0.771 | 0.010 |
| camera on | border no | 3:1 | 4.600:1 | 0.771 | 0.129 |
| nurse drawer | button "Level 1" | 7:1 | 13.813:1 | 0.771 | 0.009 |
| nurse drawer | button "Level 2" | 7:1 | 13.813:1 | 0.771 | 0.009 |
| nurse drawer | button "Level 3" | 7:1 | 13.813:1 | 0.771 | 0.009 |
| nurse drawer | button "Offer Candlelight" | 7:1 | 13.813:1 | 0.771 | 0.009 |
| nurse drawer | button "Plain look" | 7:1 | 13.813:1 | 0.771 | 0.009 |
| nurse drawer | button "Mouse mode" | 7:1 | 13.813:1 | 0.771 | 0.009 |
| nurse drawer | button "Demo pointer" | 7:1 | 13.813:1 | 0.771 | 0.009 |
| nurse drawer | button "Pause for care" | 7:1 | 13.813:1 | 0.771 | 0.009 |
| nurse drawer | button "Test sound" | 7:1 | 14.073:1 | 0.771 | 0.008 |
| nurse drawer | button "Stop camera" | 7:1 | 14.073:1 | 0.771 | 0.008 |
| nurse drawer | button "Choose camera" | 7:1 | 14.073:1 | 0.771 | 0.008 |
| nurse drawer | button "Adjust camera" | 7:1 | 14.073:1 | 0.771 | 0.008 |
| nurse drawer | button "Calibrate" | 7:1 | 14.073:1 | 0.771 | 0.008 |
| nurse drawer | button "Skip calibration" | 7:1 | 14.073:1 | 0.771 | 0.008 |
| nurse drawer | button "Recalibrate" | 7:1 | 14.073:1 | 0.771 | 0.008 |
| nurse drawer | button "dozing-roll" | 7:1 | 14.315:1 | 0.771 | 0.007 |
| nurse drawer | button "face-leaves-frame" | 7:1 | 14.322:1 | 0.771 | 0.007 |
| nurse drawer | button "slow-drift" | 7:1 | 13.904:1 | 0.771 | 0.009 |
| nurse drawer | button "small-range" | 7:1 | 14.195:1 | 0.771 | 0.008 |
| nurse drawer | button "tremor" | 7:1 | 14.229:1 | 0.771 | 0.008 |
| nurse drawer | line "Speech is not available on this device. Sent" | 4.5:1 | 10.831:1 | 0.570 | 0.007 |
| nurse drawer | line "This screen may turn off by itself. Change t" | 4.5:1 | 10.919:1 | 0.570 | 0.007 |
| nurse drawer | line "You can skip this at any time." | 4.5:1 | 10.925:1 | 0.570 | 0.007 |
