# Level 3 fix for LAY-3a (task 5.5): working notes

Status: planning. No source file changed yet.

## Current defects (Level 3, layout.ts LEVEL3_TILES, centre distance from (80, 50))
- delete {48, 22.21, 30.83, 11.21}: 27.72 (needs >= 28.5, and too wide for row 2 left)
- letter-a {80.83, 22.21, 9, 11.21}: 22.83 (1.9 violation)
- letter-b {91.83, 22.21, 9, 11.21}: 27.56 (1.9 violation)
- letter-y {34.25, 80.58, 9, 11.21}: 0.58 below the Spelling_Line (y 63 to 80), needs 2
- letter-z {113.89, 80.58, 9, 11.21}: 0.58 below the Spelling_Line, needs 2
- Not in the user's list, but found while checking: y and z break the 2-unit Spelling_Line gap (3.4).

## Capacity reasoning (summary)
- Row 1 (y 9, x 48 to 112): holds DELETE + one wide key (SPEAK or SPACE), 60.14 units.
- Row 2 left (x 48 to 76.2, centre <= 62.1): one tile up to 28.2 wide.
- Row 2 right (x 83.8 to 112, centre >= 97.9): one tile up to 28.2 wide.
- Left and right columns: 13 narrow slots each (3 per row, rows at y 36, 49.21, 62.42, 75.63), plus one corner tile.
- DELETE cannot go in a column without losing a slot; capacity then fails by one. So DELETE must sit in row 1.

## Proposed placement (6 keys move, the minimum)
- SPEAK {48, 9, 27.31, 11.21}: unchanged
- DELETE {77.31, 9, 30.83, 11.21}: was {48, 22.21}
- SPACE {48, 22.21, 27.31, 11.21}: was {77.31, 9}; centre distance 28.79
- letter-c {102.83, 22.21, 9, 11.21}: unchanged (distance 35.2)
- letter-a {125, 75.63, 9, 11.21}: was {80.83, 22.21}
- letter-b {136, 75.63, 9, 11.21}: was {91.83, 22.21}
- letter-y {34.25, 82, 9, 11.21}: was y 80.58
- letter-z {114, 82, 9, 11.21}: was {113.89, 80.58}
- All other Level 3 keys unchanged.

## Next steps
1. Read layout.lay-1.test.ts and layout.saf-7.test.ts for any Level 3 position assertions.
2. Add the 1.9 check and the Spelling_Line gap check to docs/experiments/layout-candidates-check.mjs (Level 3 section).
3. Run the checker on the current grid (expect FAIL), then on the proposed grid (expect PASS).
4. Edit layout.ts LEVEL3_TILES and its comments.
5. Convert the it.fails block in layout.lay-3.test.ts to a passing regression test, keep the seed and counterexample text inline.
6. Update docs/evidence/counterexamples.md row to "fixed: ...".
7. Run npm run typecheck, then the lay-3, lay-1 and saf-7 tests.
