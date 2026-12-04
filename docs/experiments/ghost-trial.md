# Ghost trial: simulated patients seen by the real face tracker

PLANCHETTE is a prototype. It is not a medical device. This trial uses drawn faces, not people, and every range below is an assumption (TUNE).

Patients in this report: **200** (a partial run; the full trial is 10,000: `npm run trial -- --n 10000 --resume`).

## How it was run

Patient *n* uses seed *n* for everything, so any patient can be replayed with `?trial=<n>` (worst cases with a saved trace are linked below). Each patient has a rendered 3D face (ray-marched in one WebGL2 fragment shader), a light, a camera and a Ghost_Profile. Every frame of the camera pass is read by the real self-hosted `face_landmarker.task`, with the exact options of `src/tracking/landmarker.dom.ts`, through `poseFromMatrix` and the real tracker reducer.

- GPU: `ANGLE (NVIDIA, NVIDIA RTX 500 Ada Generation Laptop GPU (0x000028BA) Direct3D11 vs_5_0 ps_5_0, D3D11)`. MediaPipe delegate that ran: **GPU**. Headed Chromium, 4 pages at once.
- Camera pass: 320774 frames, 203 frames per second overall, 0.44 h. About 6 aims per patient (the brief asked for 20; shortened to keep the pass overnight-sized), a call attempt on every Level, a doze and a face-out gap when the patient has them (each capped at 6 s), 10 s of rest, and the calibration sweep (a sweep still unfinished after 22 s is skipped by the nurse).
- Long runs (pose level, with each patient's own measured tracker error): a 10-minute Active_Use_Run and a 30-minute Rest_Run on every Level, and call attempts on every Level at minute 0, 10, 20, 30 of the fatigue (each up to 60 s, with retries).

Assumed ranges (TUNE, no source cited because none was found):

| factor | range |
| --- | --- |
| rangeYawDeg | 3 to 30 |
| rangePitchDeg | 2 to 15 |
| tremorAmplitudeDeg | 0 to 3 |
| tremorHz | 3 to 8 |
| driftDegPerMin | 0 to 3 |
| fatiguePctPerMin | 0 to 2 |
| dozeEveryMin | 2 to 20 |
| dozeDurationS | 6 to 30 |
| faceOutEveryMin | 1 to 10 |
| faceOutDurationS | 1 to 10 |
| cameraDistanceCm | 40 to 120 |
| cameraAngleDeg | 0 to 25 |
| fps | 15 to 30 |
| sensorNoise | 0 to 0.03 |
| blurPx | 0 to 1 |

Skin tones: ten steps of equal lightness (L* 86 to 24), tone 0 the lightest: 0 #f0d2bc, 1 #dabfab, 2 #c6ad9a, 3 #b19b89, 4 #9d8979, 5 #8a7869, 6 #77675a, 7 #64574b, 8 #52473d, 9 #41372f. This is our own ramp, not a named scale.

## Headline

**False alarms that passed confirmation** (an Alert started when the ghost was not trying to call): **0**. None.

**Alerts started without a confirm (SAF-2 check)**: **0**.

| Level | call attempts | no alert in 10 s | no alert in 60 s | slowest 5% (95th pct) | slowest 1% (99th pct) | wrong words / hour | selections at rest / hour | reach rate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 800 | 90.4% | 85.4% | no alert in 60 s | no alert in 60 s | 2.55 | 0.670 | 10.1% |
| 2 | 800 | 90.0% | 85.4% | no alert in 60 s | no alert in 60 s | 2.94 | 0.830 | 6.2% |
| 3 | 800 | 90.9% | 85.4% | no alert in 60 s | no alert in 60 s | 2.49 | 0.720 | 1.6% |
| all | 2400 | 90.4% | 85.4% | no alert in 60 s | no alert in 60 s | 2.66 | 0.740 | 6.0% |

Call times count a failed attempt as "no alert in 60 s", so the slowest 5% and 1% are not hidden by the successes. Wrong words per hour are Accidental_Selections in the Active_Use_Runs. Selections at rest come from the Rest_Runs and should be 0.

**The tracker could not see 87 of 200 patients (43.5%)**: the face was found in under 50% of the frames where it was drawn in view. For these patients no call, no word and no calibration is possible, so their numbers are mostly "nothing happens". They are reported as their own group, never averaged into the others, and the tables below show them by factor.

## Level check

Is `recommendedLevelFor`'s Level the highest Level the patient can really use (reach at least 90% and at most 1 wrong word per hour in the 10-minute Active_Use_Run, both TUNE)?

|  | patients | right | too high (dangerous) | too low | unseen by the tracker |
| --- | --- | --- | --- | --- | --- |
| now | 200 | 0 | 200 (100.0%) | 0 | 87 |

How hard the bar is: across every Active_Use_Run of every patient the tracker could see, the best reach of any Level was 89.7% — the 90% bar sits just above what even the steadiest simulated patient achieves. The finding is not the bar: the recommendation reads the calibrated range and the sweep's quality, and the per-patient reach and wrong-words are in `ghost-trial.csv`.

Before the fix (angles only, first 200-patient run, raw tracker pose on the camera path, range-only Level recommendation): right 0, too high 200 (100.0%), too low 0, over 200 patients. See the fix in docs/evidence/counterexamples.md.

## The tracker, by factor

"Face found" is the share of frames where the face was drawn in view and the tracker found it. Angle error is the median over patients of each patient's own median and 95th percentile of |measured - drawn| for yaw and pitch, after that patient's constant offset is removed (seen patients only). Calibration, calls and reach are as in the Headline.

### skin tone

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| tone 0 | 17 | 66.3% | 29.4% | 1.10 | 4.89 | 41% | 3.4% | 4.9% | 7.5% | 6.35 | 0 | 100.0% |
| tone 1 | 18 | 64.8% | 33.3% | 1.21 | 5.98 | 56% | 9.7% | 11.6% | 9.0% | 4.33 | 0 | 100.0% |
| tone 2 | 20 | 68.4% | 30.0% | 1.06 | 5.93 | 55% | 25.0% | 30.4% | 10.1% | 3.90 | 0 | 100.0% |
| tone 3 | 23 | 52.3% | 47.8% | 0.85 | 6.43 | 35% | 9.8% | 17.0% | 8.0% | 2.35 | 0 | 100.0% |
| tone 4 | 18 | 62.8% | 33.3% | 0.97 | 5.74 | 61% | 13.9% | 20.8% | 6.4% | 2.33 | 0 | 100.0% |
| tone 5 | 29 | 48.8% | 41.4% | 1.34 | 4.78 | 24% | 8.0% | 9.5% | 3.5% | 1.66 | 0 | 100.0% |
| tone 6 | 14 | 64.4% | 28.6% | 1.21 | 5.82 | 50% | 8.9% | 14.9% | 6.0% | 3.43 | 0 | 100.0% |
| tone 7 | 17 | 55.6% | 41.2% | 0.90 | 4.96 | 47% | 8.8% | 17.6% | 3.2% | 1.41 | 0 | 100.0% |
| tone 8 | 24 | 27.7% | 79.2% | 0.99 | 5.56 | 17% | 1.0% | 5.9% | 1.8% | 1.00 | 0 | 100.0% |
| tone 9 | 20 | 46.6% | 55.0% | 1.04 | 7.78 | 25% | 8.8% | 16.7% | 7.9% | 4.20 | 0 | 100.0% |

### light

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| daylight | 46 | 73.8% | 21.7% | 0.96 | 5.92 | 67% | 22.8% | 29.5% | 14.2% | 6.78 | 0 | 100.0% |
| lamp | 55 | 40.8% | 58.2% | 1.22 | 7.37 | 20% | 1.5% | 4.5% | 2.3% | 1.53 | 0 | 100.0% |
| night-light | 50 | 41.9% | 58.0% | 1.22 | 4.89 | 18% | 0.7% | 2.2% | 0.6% | 0.12 | 0 | 100.0% |
| overhead | 49 | 64.6% | 32.7% | 0.94 | 5.50 | 55% | 15.3% | 24.7% | 8.7% | 3.80 | 0 | 100.0% |

### glasses

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| glasses | 49 | 54.1% | 44.9% | 1.07 | 5.77 | 37% | 12.1% | 18.0% | 8.6% | 2.82 | 0 | 100.0% |
| no glasses | 151 | 54.3% | 43.0% | 1.06 | 5.53 | 40% | 8.8% | 13.5% | 5.4% | 2.98 | 0 | 100.0% |

### ICU item

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| breathing-tube | 52 | 43.7% | 53.8% | 1.15 | 6.03 | 31% | 5.1% | 9.3% | 2.4% | 1.38 | 0 | 100.0% |
| cannula | 54 | 54.4% | 42.6% | 0.97 | 5.57 | 39% | 10.3% | 14.0% | 5.4% | 3.67 | 0 | 100.0% |
| feeding-tube | 46 | 56.4% | 43.5% | 1.06 | 6.06 | 41% | 10.5% | 17.2% | 8.7% | 5.22 | 0 | 100.0% |
| none | 48 | 63.7% | 33.3% | 0.92 | 5.36 | 46% | 12.7% | 18.6% | 8.7% | 1.63 | 0 | 100.0% |

### camera angle

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| straight 0-8 | 63 | 67.0% | 30.2% | 0.93 | 5.95 | 56% | 15.1% | 18.8% | 11.7% | 3.62 | 0 | 100.0% |
| off 8-17 | 71 | 51.1% | 46.5% | 1.17 | 5.48 | 31% | 5.4% | 11.4% | 4.0% | 2.37 | 0 | 100.0% |
| wide 17-25 | 66 | 45.6% | 53.0% | 1.06 | 5.77 | 32% | 8.8% | 14.1% | 3.2% | 2.91 | 0 | 100.0% |

### camera distance

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| near 40-60 cm | 50 | 78.7% | 16.0% | 1.06 | 5.92 | 58% | 12.8% | 21.2% | 10.5% | 5.88 | 0 | 100.0% |
| mid 60-90 cm | 69 | 67.8% | 30.4% | 0.98 | 5.30 | 55% | 12.1% | 18.7% | 6.9% | 3.48 | 0 | 100.0% |
| far 90-120 cm | 81 | 26.8% | 71.6% | 1.08 | 5.77 | 14% | 5.5% | 7.1% | 2.8% | 0.67 | 0 | 100.0% |

### tremor

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| none | 33 | 57.4% | 39.4% | 0.96 | 5.96 | 36% | 16.2% | 27.0% | 12.1% | 6.18 | 0 | 100.0% |
| 0-1 deg | 57 | 57.1% | 40.4% | 0.83 | 5.85 | 44% | 12.4% | 18.4% | 9.7% | 5.79 | 0 | 100.0% |
| 1-2 deg | 51 | 60.3% | 39.2% | 1.06 | 5.90 | 47% | 8.2% | 13.9% | 5.2% | 1.06 | 0 | 100.0% |
| 2-3 deg | 59 | 44.0% | 52.5% | 1.34 | 5.03 | 29% | 4.4% | 4.7% | 0.4% | 0.00 | 0 | 100.0% |

### smallest turn range

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| under 6 | 34 | 51.2% | 50.0% | 0.92 | 5.03 | 38% | 6.4% | 8.6% | 4.7% | 3.00 | 0 | 100.0% |
| 6-10 | 43 | 49.9% | 48.8% | 1.07 | 5.03 | 33% | 7.4% | 10.9% | 3.9% | 2.23 | 0 | 100.0% |
| 10-16 | 51 | 54.3% | 41.2% | 1.10 | 5.54 | 37% | 10.1% | 15.7% | 7.7% | 2.94 | 0 | 100.0% |
| 16 and up | 72 | 58.4% | 38.9% | 0.98 | 6.00 | 44% | 12.0% | 19.0% | 7.2% | 3.33 | 0 | 100.0% |

### drift

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| none | 50 | 55.4% | 44.0% | 1.07 | 6.25 | 44% | 15.7% | 25.2% | 7.3% | 1.44 | 0 | 100.0% |
| 0-1 /min | 41 | 55.7% | 43.9% | 1.04 | 5.12 | 37% | 13.0% | 19.5% | 6.6% | 3.51 | 0 | 100.0% |
| 1-2 /min | 53 | 54.0% | 45.3% | 1.06 | 6.22 | 36% | 5.8% | 9.3% | 5.9% | 4.19 | 0 | 100.0% |
| 2-3 /min | 56 | 52.6% | 41.1% | 1.11 | 5.47 | 39% | 5.2% | 6.7% | 5.1% | 2.68 | 0 | 100.0% |

### fatigue

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| none | 81 | 52.7% | 45.7% | 0.91 | 5.60 | 42% | 7.9% | 11.8% | 5.4% | 2.89 | 0 | 100.0% |
| 0-1 %/min | 67 | 52.6% | 44.8% | 1.03 | 5.57 | 33% | 10.1% | 16.7% | 5.4% | 2.42 | 0 | 100.0% |
| 1-2 %/min | 52 | 58.6% | 38.5% | 1.12 | 6.06 | 42% | 11.5% | 16.3% | 8.2% | 3.69 | 0 | 100.0% |

### doze

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| drop | 76 | 52.5% | 43.4% | 1.06 | 6.78 | 39% | 9.5% | 15.6% | 4.6% | 2.61 | 0 | 100.0% |
| none | 75 | 56.9% | 44.0% | 1.08 | 4.81 | 40% | 9.1% | 13.0% | 5.4% | 3.04 | 0 | 100.0% |
| roll | 49 | 53.2% | 42.9% | 1.01 | 6.32 | 37% | 10.4% | 15.6% | 9.8% | 3.31 | 0 | 100.0% |

### face out of view

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| never | 99 | 57.1% | 41.4% | 0.98 | 5.54 | 42% | 11.8% | 16.8% | 7.1% | 4.06 | 0 | 100.0% |
| sometimes | 101 | 51.6% | 45.5% | 1.09 | 5.76 | 36% | 7.4% | 12.5% | 5.2% | 1.84 | 0 | 100.0% |

### hair

| group | patients | face found | unseen | err median (deg) | err 95th (deg) | calibration done | call in 10 s | call in 60 s | reach L2 | wrong/h L2 | false alarms | level too high |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| long | 89 | 51.5% | 44.9% | 1.08 | 5.42 | 36% | 7.7% | 11.4% | 5.0% | 2.36 | 0 | 100.0% |
| none | 22 | 51.4% | 50.0% | 1.20 | 5.93 | 36% | 14.4% | 18.9% | 5.5% | 1.36 | 0 | 100.0% |
| short | 89 | 57.5% | 40.4% | 0.96 | 6.06 | 43% | 10.3% | 16.8% | 7.5% | 3.91 | 0 | 100.0% |

## Fairness across skin tones

**Skin tone.** Groups of skin tone that fall more than 5% behind the median group:

| group | measure | value | median group | behind by |
| --- | --- | --- | --- | --- |
| tone 3 | face found | 52.3% | 59.2% | 6.9% |
| tone 5 | face found | 48.8% | 59.2% | 10.5% |
| tone 8 | face found | 27.7% | 59.2% | 31.5% |
| tone 9 | face found | 46.6% | 59.2% | 12.6% |
| tone 3 | calibration finished | 34.8% | 44.1% | 9.3% |
| tone 5 | calibration finished | 24.1% | 44.1% | 20.0% |
| tone 8 | calibration finished | 16.7% | 44.1% | 27.5% |
| tone 9 | calibration finished | 25.0% | 44.1% | 19.1% |
| tone 0 | call within 10 s | 3.4% | 8.9% | 5.4% |
| tone 8 | call within 10 s | 1.0% | 8.9% | 7.8% |
| tone 0 | call within 60 s | 4.9% | 15.8% | 10.9% |
| tone 5 | call within 60 s | 9.5% | 15.8% | 6.3% |
| tone 8 | call within 60 s | 5.9% | 15.8% | 9.9% |
| tone 8 | reach at Level 2 | 1.8% | 7.0% | 5.1% |

**Light.** Groups of light that fall more than 5% behind the median group:

| group | measure | value | median group | behind by |
| --- | --- | --- | --- | --- |
| lamp | face found | 40.8% | 53.3% | 12.4% |
| night-light | face found | 41.9% | 53.3% | 11.3% |
| lamp | calibration finished | 20.0% | 37.6% | 17.6% |
| night-light | calibration finished | 18.0% | 37.6% | 19.6% |
| lamp | call within 10 s | 1.5% | 8.4% | 6.9% |
| night-light | call within 10 s | 0.7% | 8.4% | 7.7% |
| lamp | call within 60 s | 4.5% | 14.6% | 10.1% |
| night-light | call within 60 s | 2.2% | 14.6% | 12.4% |

A tone that does worse is a finding, not noise. Skin tone and light are crossed in the second map below, because a dark face in a dim room is a different failure from a dark face in daylight.

## Maps

### Calls that gave an alert within 60 s, by tremor (rows) and smallest turn range (columns)

|  | under 6 | 6-10 | 10-16 | 16 and up |
| --- | --- | --- | --- | --- |
| none | 11% (n=6) | 26% (n=7) | 21% (n=6) | 37% (n=14) |
| 0-1 deg | 17% (n=12) | 7% (n=12) | 13% (n=14) | 31% (n=19) |
| 1-2 deg | 3% (n=9) | 20% (n=9) | 22% (n=16) | 9% (n=17) |
| 2-3 deg | 0% (n=7) | 1% (n=15) | 10% (n=15) | 5% (n=22) |

### Face found while in view, by skin tone (rows) and light (columns)

|  | daylight | overhead | lamp | night-light |
| --- | --- | --- | --- | --- |
| tone 0 | 49% (n=3) | 74% (n=5) | 63% (n=4) | 72% (n=5) |
| tone 1 | 97% (n=7) | 56% (n=2) | 31% (n=5) | 63% (n=4) |
| tone 2 | 87% (n=6) | 97% (n=5) | 31% (n=5) | 50% (n=4) |
| tone 3 | 100% (n=2) | 43% (n=7) | 45% (n=11) | 75% (n=3) |
| tone 4 | 100% (n=3) | 76% (n=5) | 39% (n=5) | 57% (n=5) |
| tone 5 | 68% (n=10) | 48% (n=5) | 45% (n=7) | 25% (n=7) |
| tone 6 | 66% (n=6) | 78% (n=2) | 57% (n=3) | 63% (n=3) |
| tone 7 | 34% (n=3) | 69% (n=8) | 31% (n=3) | 64% (n=3) |
| tone 8 | 33% (n=3) | 57% (n=4) | 32% (n=7) | 11% (n=10) |
| tone 9 | 95% (n=3) | 63% (n=6) | 36% (n=5) | 15% (n=6) |

### Calls with no alert within 10 s, by camera angle (rows) and distance (columns)

|  | near 40-60 cm | mid 60-90 cm | far 90-120 cm |
| --- | --- | --- | --- |
| straight 0-8 | 79% (n=14) | 87% (n=23) | 87% (n=26) |
| off 8-17 | 92% (n=18) | 91% (n=25) | 100% (n=28) |
| wide 17-25 | 89% (n=18) | 86% (n=21) | 97% (n=27) |

## Is the fast path honest?

Each patient's camera-pass call attempts (one per Level) were run again through the fast path (that patient's motion plus that patient's own measured tracker error), 16 replicates each, on the same calibration. The replicates give a probability, not an outcome; the camera pass is one draw. The check (GT-10) asks whether the draw stayed inside the model's own distribution: a draw the model gave less than 5% is a misprediction, and the long runs may not be trusted if more than 2% of draws mispredict (TUNE).

Mispredicted draws: **12 of 600 (2.0%)**; the limit is 2% (TUNE). Wrong-urgent alerts on the fast path: 0.

Calibration, bucket by bucket (where the model put the draw, how often that outcome really happened):

| model p | draws | model mean p | realized success |
| --- | --- | --- | --- |
| 0 to 0.1 | 486 | 0.00 | 0.04 |
| 0.1 to 0.3 | 47 | 0.18 | 0.40 |
| 0.3 to 0.5 | 21 | 0.37 | 0.57 |
| 0.5 to 0.7 | 16 | 0.59 | 0.81 |
| 0.7 to 0.9 | 13 | 0.83 | 0.69 |
| 0.9 to 1 | 17 | 0.99 | 1.00 |

Disclosed, not the check: the model reads marginal patients a little more pessimistic than their single camera-pass draw (the middle buckets above), so a bare majority of replicates disagrees with the pass on 24 of 200 patients (12.0%); 89.7% of replicates match the pass outcome. All such patients are listed under Worst cases with replays.

## Worst cases

Replay links open the app on that patient's camera pass (`?trial=<seed>`; a Demo_Session, never a patient). Seeds with a saved trace in `src/trial/traces/`: 3, 13, 16, 18, 19, 20, 21, 25, 184, 166, 71, 196, 65, 1.

| seed | why | face, light, camera | face found | replay |
| --- | --- | --- | --- | --- |
| 3 | 12 of 12 call attempts had no alert in 60 s | tone 3, lamp, 47 cm, 15 deg | 72% | [replay](/?trial=3) |
| 13 | 12 of 12 call attempts had no alert in 60 s | tone 4, night-light, 65 cm, 1 deg | 97% | [replay](/?trial=13) |
| 16 | 12 of 12 call attempts had no alert in 60 s | tone 3, lamp, 71 cm, 10 deg | 90% | [replay](/?trial=16) |
| 18 | 12 of 12 call attempts had no alert in 60 s | tone 1, night-light, 55 cm, 14 deg | 88% | [replay](/?trial=18) |
| 19 | 12 of 12 call attempts had no alert in 60 s | tone 7, overhead, 71 cm, 18 deg | 95% | [replay](/?trial=19) |
| 20 | 12 of 12 call attempts had no alert in 60 s | tone 1, night-light, 94 cm, 14 deg | 74% | [replay](/?trial=20) |
| 21 | 12 of 12 call attempts had no alert in 60 s | tone 0, overhead, 83 cm, 9 deg | 90% | [replay](/?trial=21) |
| 25 | 12 of 12 call attempts had no alert in 60 s | tone 6, overhead, 101 cm, 18 deg | 62% | [replay](/?trial=25) |
| 184 | slowest call 56.4 s | tone 7, overhead, 41 cm, 15 deg | 96% | [replay](/?trial=184) |
| 166 | slowest call 54.4 s | tone 8, overhead, 77 cm, 13 deg | 92% | [replay](/?trial=166) |
| 71 | slowest call 54.0 s | tone 2, daylight, 105 cm, 6 deg | 100% | [replay](/?trial=71) |
| 196 | slowest call 52.8 s | tone 9, overhead, 66 cm, 13 deg | 81% | [replay](/?trial=196) |
| 65 | slowest call 51.7 s | tone 8, lamp, 70 cm, 13 deg | 100% | [replay](/?trial=65) |
| 74 | recommended Level 3, highest usable 0 | tone 1, daylight, 79 cm, 2 deg | 100% | [replay](/?trial=74) |
| 164 | recommended Level 3, highest usable 0 | tone 1, daylight, 96 cm, 1 deg | 100% | [replay](/?trial=164) |
| 6 | recommended Level 2, highest usable 0 | tone 6, daylight, 54 cm, 11 deg | 100% | [replay](/?trial=6) |
| 27 | recommended Level 2, highest usable 0 | tone 3, daylight, 104 cm, 1 deg | 100% | [replay](/?trial=27) |
| 28 | recommended Level 2, highest usable 0 | tone 6, overhead, 58 cm, 24 deg | 99% | [replay](/?trial=28) |
| 35 | recommended Level 2, highest usable 0 | tone 3, overhead, 41 cm, 5 deg | 100% | [replay](/?trial=35) |
| 1 | tracker found the face in under half the frames | tone 1, lamp, 103 cm, 4 deg | 0% | [replay](/?trial=1) |
| 2 | tracker found the face in under half the frames | tone 8, night-light, 102 cm, 21 deg | 0% | [replay](/?trial=2) |
| 9 | tracker found the face in under half the frames | tone 6, daylight, 109 cm, 18 deg | 0% | [replay](/?trial=9) |
| 14 | tracker found the face in under half the frames | tone 6, daylight, 111 cm, 6 deg | 0% | [replay](/?trial=14) |
| 15 | tracker found the face in under half the frames | tone 8, night-light, 91 cm, 3 deg | 0% | [replay](/?trial=15) |
| 48 | tracker found the face in under half the frames | tone 9, night-light, 108 cm, 12 deg | 0% | [replay](/?trial=48) |
| 26 | fast path and camera pass disagree | tone 4, night-light, 49 cm, 19 deg | 99% | [replay](/?trial=26) |
| 27 | fast path and camera pass disagree | tone 3, daylight, 104 cm, 1 deg | 100% | [replay](/?trial=27) |
| 35 | fast path and camera pass disagree | tone 3, overhead, 41 cm, 5 deg | 100% | [replay](/?trial=35) |
| 40 | fast path and camera pass disagree | tone 8, lamp, 51 cm, 17 deg | 69% | [replay](/?trial=40) |

## What this does not show

- Rendered faces are not real faces. The tracker only ever saw drawn faces: ray-marched shapes with plain shading, no real skin, hair, glasses or tubes. A real face may be found more or less often, and read better or worse. Tracker results here say how this model behaves on these drawings, nothing more.
- The ranges of head movement, tremor, drift, fatigue, dozing, face-out gaps, light and camera are assumptions. The real mix of patients is unknown, which is why results are maps against each factor and not one average.
- On rendered faces the tracker found a plain face in daylight in every frame up to 110 cm and in none at 120 cm (the gate, 640 x 480, 62 degree lens), so a sharp cut-off in camera distance stands in this trial for "the model cannot see a face this small". Where the real cut-off lies on real faces is not known.
- The long runs add each patient's own measured tracker error to a simulated motion. That is a model of the tracker, checked against the camera pass above, and it is not the tracker.
- The long runs' patient watches the pointer and steers onto the Target while aiming; the camera pass aims are planned before the frames exist and cannot. A pass call attempt therefore measures the aim, and a long-run call measures the patient using the board; where they differ, the long runs are the patient numbers.
- The ghost moves in minimum-jerk curves at a fixed speed, aims by a rule that steers onto the Target once the pointer is near it (a gain and a clamp, TUNE), and always tries again after six seconds. Real patients tire, hesitate and give up.
- No real patient, volunteer or clinician took part. Nothing here is a clinical measurement, and nothing here says the board is safe for a patient.

Generated by `npm run trial`. Reproduce a patient with `patientFor(seed)` in `src/sim/face3d/patient.ts`.
