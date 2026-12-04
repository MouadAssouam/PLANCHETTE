# Design: candlelight-costume (spec 6)

## Why the two arcs failed, and what ships instead

The brief asked for A to M and N to Z in two arcs over the Rest_Zone, in reading order, with every layout rule still green. A solver was written against the real fixed rectangles (`.scratch/cc/`), and the answer is that the literal arcs cannot exist under LAY-3a:

- **The 28.5 circle.** YES and NO sit 28.5 units from the board's centre (80, 50). LAY-3a says no tier-2 Target (every letter) may sit nearer than that. So the whole disc of radius 28.5 around the Rest_Zone is closed to letters. The top of that disc is y = 21.5; an arc that hugs the Rest_Zone puts its letters at y 28 to 34 directly above it, which is inside the disc. A search over every circle centred on the board's axis, radius 50 to 120, centre 50 to 150 units down, found no placement of 13 tiles that clears the disc and the fixed boxes.
- **The top band holds six tiles, not thirteen.** Between CALL (ends x 46) and CAN'T BREATHE (starts x 114) the band is 64 units wide. At a 9-unit tile and a 2-unit gap that is six tiles. Thirteen cannot sit over the Rest_Zone in one row.
- **The free space is an arch.** Once YES, NO, the Rest_Zone, the Spelling_Line and the strip are kept, the room left for 29 keys is two legs (x 0 to 37 and x 123 to 160, y 36 to 100) and the top band. Each leg holds three columns by five rows: 15 slots. The legs are 30 slots for 26 letters.

So the letters follow the shape the room actually has: **one arch in reading order.** A to O climb the left leg, bottom to top, the column nearest the Rest_Zone first and then out to the board's edge. P to T run down the right leg's outer column, U to Y down the middle column, and Z ends high on the inner column beside the top band. SPACE, DELETE and SPEAK stay in the top band where they already were (SAF-7 keeps SPEAK above the Rest_Zone). This is the brief's fallback, "the grid but in reading order", drawn as the two arcs of an arch: the left leg rises, the right leg falls.

The search, the arithmetic and the final table are in `.scratch/cc/lock.mjs`. The final table passes: minimum tile side 9.00, minimum gap 2.00, nearest letter centre 54.16 against the 28.50 floor, SPEAK's bottom edge at 20.20 above the Rest_Zone's top at 37.

## Level 2: even sizes, tidy rows

Every Level 2 need is one tile, 31 by 16.25, on both pages. The top band between CALL and CAN'T BREATHE holds two (MOUTH DRY, PAIN), and each side column beside the Rest_Zone holds a column of three rows. The rows line up across the board: y 36, 54.25 and 72.5. The four most-used needs take the four nearest slots (the band pair and the first side row) and the four rarest the next two rows, so LAY-3a holds per page. The four labels too long for one line break on two lines, as CAN'T BREATHE already does: MOUTH DRY, TOO COLD, HEARING AID and THE TUBE. At 16.25 tall a two-line label reaches 4.0vmin; the tightest one-line label, MOVE ME, reaches 4.15vmin. MORE and BACK, navigation with no tier, take the two bottom corners at the 9-unit switch floor. Page 2 puts its four needs in the band and the first side row, and the two orientation triggers (WHERE AM I, WHAT DAY IS IT) in the second side row.

Why not one line for every need: the widest one-line label, MOUTH DRY, needs 42.36 units, and the side columns are 37 wide. An exact per-band count shows seven equal one-line tiles is the most that fits; eight needs need eight. Two-line labels for the long four let every tile be the same.

**One word suggestion on Level 3, not two.** The letters in reading order leave exactly one legal wide space, the right half of the top band's second row (x 77 to 112). It holds any one-word completion of the vocabulary at 4.4vmin or more. A second slot would have to sit where the swollen Message_Strip covers it for the eight seconds after every selection, which is exactly when a suggestion appears. Level 3 therefore shows the best match alone. The first match is still suggest-0, so the flow and its end-to-end test are unchanged.

## The board

One walnut board fills the viewport inside a bevelled edge. The grain is two fractal noises stretched along the board (feTurbulence in an inline SVG filter), computed once and never animated. A brass inlay line runs round the edge. The sun and the moon are engraved large at the top, the sun at the top right and the moon at the top left, flanking the clock. The table is near-black walnut, darker than the board, with a soft shadow under the board. A candle stands on each side: a brass holder, a candle, and a flame whose glow is the pool.

## The letters

Each letter is aged ivory set in a shallow recess in the wood: a dark inset the same hue as the board, 1 unit of shadow at its top edge, and no border, no bracket, no corner. In Ward the letters keep Ward's tiles.

## What moves, and why

| Element | Motion | Job |
|---|---|---|
| Planchette | follows the pointer; its lens magnifies the board under it by 1.6 | shows exactly what is aimed at |
| Flame at the tip | grows with the Charge_Ring | shows how long until it chooses |
| Pool of light | follows the planchette, eased | draws the eye to the aim |
| Ivory slip | each chosen letter inked, fading in over 300 ms | shows the letter landed |
| Candle flames | lean toward the slip while speech plays | shows speech is playing |
| Moon and candles | the moon brightens and the candles burn low at rest or dozing | shows the board is paused |
| Mist | draws back from the edges as the head reaches each way during recalibration | shows the measured range |
| Costume to Ward | fades out over 300 ms on an alert | safety is never dressed up |

Every decorative motion stops under `prefers-reduced-motion`. The pool's opacity drifts between 1 and 0.9 over 6 s (at most a tenth of what the layer adds, so under 10% luminance); the flames lean over 4 s; the slip fades over 300 ms.

## The mirror (demo only)

An oval mirror above the board on demo links (`?ghost=`, `?mouse=1`, `?trial=`), holding a canvas the simulated patient's face is drawn to, mirrored. When the face leaves the frame the mirror clouds over and reads "Face out of view." It is labelled "Simulated patient. No camera." It is never shown while the camera is on, never on the orientation card, never on an alert, and its code is a lazy chunk reached only through a dynamic import.

## Polish

The nurse controls (Nurse menu, Care, Plain look) become one slim brass rail at the top with 16 px text. "Demo, not the patient." becomes a brass plaque fixed at the top right, always visible. Brass lines are one weight (1.5 px) throughout. Plates carry a soft shadow.

## Weight

Textures are code. The patient bundle stays under 150 KB gzipped; the mirror is a lazy chunk and is not counted in it.

## What the painted checks found (task 5)

The painted measurements (scripts/skin-contrast.mjs, scripts/costume-motion.mjs) found real defects the token test could not see, each fixed:

- **A charging Target lightened its own label.** The candle-coloured wash painted behind a label while it charged dropped it to 2.1-4.0:1. Charging now gathers the light OUTSIDE the tile as a halo (masked from the inside), and the tile under the letter only darkens.
- **The planchette hid the letter it aimed at.** Its body crossed the letters of a 9-unit tile, and the lens scaled the letter under the lobes. The glass is now clear, the body thinner, and the aimed letter draws above the planchette with a halo instead of moving.
- **The pool of light tinted a plate it rested on** (CALL under the pool read 4.5-5.0:1 in earlier runs). The pool and the mist now paint under the Targets: they light the wood between the plates, and a plate keeps its own face. Final: CALL with pool and mist on, 12.6:1.
- **The pointer dot's glow sat in the measured background.** Frame D of the contrast script now hides the pointer, its dot and the costume's light with their transitions off; the earlier numbers were partly the glow, not the plate.
- **The sun's rays crossed SPACE's brass line** (2.3:1). The small plates cast an opaque margin of their own dark face outside the line, and the brass lightened a touch: the line clears 3:1 with the sun where it is.
- **The candle glow's swing was too large** (a worst pixel of 10.04% within 3 s on Level 3). The glow now breathes between full and 94% over 6 s: worst measured pixel 4.6-6.2%, limit 10%.
- **The letters' recess initially painted OVER the ink** (a flex container's pseudo-element stacks above its text): caught as the ink luminance falling from 0.44 to 0.17. The recess now paints behind the letter.

Final painted numbers on the shipped build: 189 measurements, 0 below floor; the 7:1 floor's minimum is 12.12:1 over 114 measurements, the 4.5:1 floor's minimum 6.12:1 over 37, and the 3:1 floor's minimum 3.03:1 over 38. The 3:1 margin is thin (3.03) and worth re-checking after any repaint.

The Ask property also found, on the way, a real pre-existing bug: a choice label capped before it was uppercased could come back over its cap. Its fix and a named regression for the seed are recorded in task 3.

## The Breathing Window (the chosen repaint)

The board is a windowpane at night. The frost is a still lace of crystals that forms wherever the pane is cold and nothing warm shines from inside: it fills the gutters between the Targets, the margins and the frame edge, thinnest toward the middle of the pane and coldest at the rim, and stops where every letter and plate shines through — the renderer builds its mask from the screen it is drawing, so it can never sit over a choice. The letters are warm points behind the glass, crisp and bright on clear panes. The planchette is a warm amber-glass heart: the aimed letter shows through its clear glass, bigger and brighter (the frost already stops where a letter shines through, so the planchette thaws nothing; the thaw-light is its pool). The message is a leaded strip of etched panes at the bottom edge, one pane per chosen letter. The two candles stand on the sill inside. At rest the room goes quiet: the moon outside brightens and the candles burn low, and the frost holds still. During a recalibration the pane's fog draws back from the edges as the head reaches each way. The mirror keeps its job and its plain words.

Palette: night pane #0D1826, etched letters #EAF2FB (about 16:1 on the pane), frost crystals #D7E4F2 at a veil that never reaches a Target, thaw halo #FFC46C, pewter for the rims and rail (no gold), moon #BFD3E8. The warm counterweight to the cold night is the room lamp's glow in the glass, upper area, where the walnut board engraved a sun.

## What the frost looked like when it first rendered (task 11)

Until the one-skin repaint no frost had ever been drawn. The rebuild of the mask emptied it, base included, so it held nothing but black patches and hid the whole layer; every screenshot and every contrast measurement was taken without it, and the unit tests stayed green because they prove the patch rectangles, which are pure. Three more faults hid behind it, and showed the moment the base survived a rebuild:

- **Strength.** At full strength the two crystal scales read as grey mould over the window: the night, the streaks and the stars were buried. The layer now sits at a third, and a radial falloff thins it to about half again toward the middle of the pane, where the warm Targets are.
- **The patches did not follow the screen.** The mask was built once per Level and width, on the first frame — while the Orientation_Card was up, with no letter on screen. On Level 3 the frost lay over every letter, which CND-32 forbids. The patches now come from the screen as it is (`frostPatchesFor` in `src/board/costume.ts`: the letter tiles, the spelled line, the slip, the Rest_Zone, the notices) and the mask is rebuilt whenever they change.
- **Hard boxes.** A clear patch stopped at a rectangle: a black box round the moon. Each patch is now grown by 2.5 units and blurred by one, so the frost melts outward from it and is back to nothing well inside a tile's rim. The rim and corners, painted with a CSS `background` on an SVG shape (which SVG ignores), are SVG gradients now, and everything that spans the pane follows the Board's width instead of a hard-coded 160.

The backstop is pixels, not rectangles: `e2e/costume-frost.spec.ts` photographs the board with the frost shown and hidden and requires the open pane to differ, a ring round every letter to stay the same, and — as its control — nothing at all to differ once the mask's base is removed.

## The second pass (task 18)

The review's open findings and the owner's audit, after the first pass:

- **The first screen.** With the camera off and nothing steering, the wake-up card no longer gives its band to "No pointer is on." It keeps its words, shows Start camera and the three languages under them, the camera's sentence on that row, and the camera state's message in a 16 px line under it (`cardIdle` in `src/board/model.ts`). The pause panel, where it still shows for a camera state, carries a Start camera row with the same sentence.
- **The handle's notice.** The notice mark's text is written out beside Care, in the top bar's room before the clock's words. Two rows, no more: at three the panel came down to CALL's plate and the plate's line fell to 2.6:1, measured. A camera fault takes the Visitor_Hint's line on the board; every other notice keeps the mark and the hover there, and is written out on the other screens. Each refused state is its own notice (`camera-refused-denied` and its three siblings in `src/copy/index.ts`), because by the time the handle reads the state the board is back to "off".
- **The slip** is leaded panes: dark glass with a light along its top, dark pewter came between the panes, the slip's own caret. The Spelling_Line's text and caret are hidden while the slip shows (`:has()` from the board root; the old sibling rule had never matched).
- **The lamp** is a pendant: cord, cap and shade at a third brass mixed with black, a lit rim, the bulb where the walnut sun disc stood. The body is dark on purpose — a lighter shade hung into the MOUTH DRY gutter and cut that word's rim to 1.9:1.
- **The thaw.** One soft circle, 9 Board_Units, in the frost's mask under the pointer (`frostThawFor` in `src/board/costume.ts`), easing over 600 ms. The ferns never move (CND-33); only the mask's hole travels. The end-to-end test hides everything else that moves with the pointer and requires every changed pixel to lie within reach of one of the pointer's two positions.
- **The moon.** Inner circle (57, 57.6), outer (45, 52): the rim leaves the R of REST by about 8.5 px at 1366×768, and the crescent's outer edge moves one unit, not the two that reached into YES.
