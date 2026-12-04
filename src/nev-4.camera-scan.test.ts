// Property 8: NEV-4 — frames never leave the device (task 15; Requirements 10.1, 10.2, 10.3).
//
// Not a fast-check property (design, "Where PBT is not the right tool"): it is the absence of behaviour. A source
// scan reads every non-test .ts file under src/ as text and asserts none uses toDataURL, toBlob, getImageData or
// MediaRecorder — the calls that turn a camera frame into a file, a pixel buffer or a recording. The offline and
// network halves of the same guarantee live in e2e/offline.spec.ts and nev-6.network-scan.test.ts; this test
// imports no src/ module and holds no frame data itself.
//
// The scan reads files with Vite's ?raw imports (structure.md: src/ has no Node types in tests). New files are
// picked up automatically by import.meta.glob's eager record. With `import: 'default'` the record's value IS the
// raw text; both shapes are accepted here, and the non-vacuity check below asserts real content flows, so a
// shape change fails this test instead of passing it silently. (nev-6's first-slice scan read no content at all
// for exactly this reason; see docs/evidence/counterexamples.md.)

import { describe, expect, it } from 'vitest';

const modules = import.meta.glob<unknown>('./**/*.ts', { query: '?raw', import: 'default', eager: true });

/** The raw text of a glob entry, whatever shape this vite version hands over. */
function rawTextOf(module: unknown): string {
  if (typeof module === 'string') return module;
  const withDefault = module as { default?: unknown };
  return typeof withDefault.default === 'string' ? withDefault.default : '';
}

function isScanFile(path: string): boolean {
  return path.includes('.test.ts');
}

// The calls that would move a frame out of the video element and the GPU (10.1, 10.2).
const FORBIDDEN_CALLS: readonly { readonly name: string; readonly pattern: RegExp }[] = [
  { name: 'toDataURL', pattern: /\btoDataURL\s*\(/ },
  { name: 'toBlob', pattern: /\btoBlob\s*\(/ },
  { name: 'getImageData', pattern: /\bgetImageData\s*\(/ },
  { name: 'MediaRecorder', pattern: /\bMediaRecorder\b/ },
];

describe('NEV-4: frames never leave the device', () => {
  it('NEV-4: no non-test .ts file under src/ calls toDataURL, toBlob, getImageData or MediaRecorder', () => {
    const offenders: string[] = [];
    for (const [path, module] of Object.entries(modules)) {
      if (isScanFile(path)) continue;
      const text = rawTextOf(module);
      for (const { name, pattern } of FORBIDDEN_CALLS) {
        if (pattern.test(text)) offenders.push(`${path}: ${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('NEV-4: the scan is not vacuous — it reads the app files\' content, not just their names', () => {
    // The scan must cover the modules that hold the camera code for the check above to mean anything.
    for (const expected of ['./main.ts', './tracking/landmarker.dom.ts', './tracking/camera.dom.ts', './board/model.ts']) {
      expect(Object.keys(modules), expected).toContain(expected);
    }
    // And it must read CONTENT: main.ts builds the screen; if this line holds, the raw text really flowed.
    expect(rawTextOf(modules['./main.ts'])).toContain('buildScreen(');
    expect(rawTextOf(modules['./tracking/landmarker.dom.ts'])).toContain('detectForVideo');
  });

  it('NEV-4: the tracker logs no pose, landmark or frame value — the log kinds stay device-side (10.2, 10.4)', () => {
    // The Session_Log's kinds are the only thing the board ever records (15.5). A camera entry names the state,
    // never a frame: this pins the wording of the camera log call in main.ts.
    const main = rawTextOf(modules['./main.ts']);
    expect(main).toContain("kind: 'camera'");
    expect(main).not.toMatch(/about:\s*(pose|frame|landmark)/);
  });
});
