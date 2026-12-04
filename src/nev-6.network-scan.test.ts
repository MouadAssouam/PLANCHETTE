// Property 30: NEV-6a — the board makes no network call after load (task 16.1; Requirements 24.2, 24.3;
// camera-calibration 10.3 extends it to the tracking module).
//
// Not a fast-check property (design, "Where PBT is not the right tool"): it is the absence of behaviour. A source scan
// reads every non-test .ts file under src/ as text and asserts none uses fetch, XMLHttpRequest, WebSocket, EventSource
// or a dynamic import(). The offline browser run lives in e2e/offline.spec.ts; this test imports no src/ module.
//
// The scan reads files with Vite's ?raw imports (structure.md: src/ has no Node types in tests). New files are picked
// up automatically by import.meta.glob's eager record. With `import: 'default'` the record's value IS the raw text;
// both shapes are accepted below, and the non-vacuity check asserts real content flows, so a shape change fails this
// test instead of passing it silently. (The first-slice scan read `module.default`, which is always undefined — it
// scanned nothing. Found by task 15's camera scan; see docs/evidence/counterexamples.md.)
//
// The one allowed dynamic import is `@mediapipe/tasks-vision`: a bundled, self-hosted chunk (vite splits it out of
// the main bundle), not a network call — the WASM and the model it fetches come from public/models/ (1.2, 10.3).

import { describe, expect, it } from 'vitest';

const modules = import.meta.glob<unknown>('./**/*.ts', { query: '?raw', import: 'default', eager: true });

/** The raw text of a glob entry, whatever shape this vite version hands over. */
function rawTextOf(module: unknown): string {
  if (typeof module === 'string') return module;
  const withDefault = module as { default?: unknown };
  return typeof withDefault.default === 'string' ? withDefault.default : '';
}

// The network primitives the board may never use, with one compiled pattern each.
const PATTERNS: readonly { readonly name: string; readonly pattern: RegExp }[] = [
  { name: 'fetch', pattern: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', pattern: /\bXMLHttpRequest\b/ },
  { name: 'WebSocket', pattern: /\bWebSocket\b/ },
  { name: 'EventSource', pattern: /\bEventSource\b/ },
];

/** Every dynamic import's specifier in a source text. */
function dynamicImports(text: string): readonly string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g)) {
    if (match[1] !== undefined) found.push(match[1]);
  }
  return found;
}

/** The dynamic import targets that are bundled, self-hosted files, not network calls (camera-calibration 1.2). */
const ALLOWED_DYNAMIC_IMPORTS: readonly string[] = ['@mediapipe/tasks-vision'];

/**
 * Dynamic imports of the app's own lazy chunks, allowed in one named file each. main.ts loads two, both on demo links only: the
 * replay of a simulated patient on the ?trial=<seed> link (spec ghost-trial, GT-2, GT-18), and the demo mirror on any demo link
 * (spec candlelight-costume, CND-20). Each is a self-hosted chunk of this build, like the vision bundle, and not a network call of
 * the core board; the chunks themselves may not use fetch, which the next test of this scan and GT-2's scan enforce.
 */
const ALLOWED_DYNAMIC_IMPORTS_BY_FILE: Readonly<Record<string, readonly string[]>> = {
  './main.ts': ['./trial/replay.dom.ts', './trial/mirror.dom.ts'],
};

/** The one optional AI client allowed to call same-origin fetch('/api/suggest') (Spec 4, Req 6.5; AI-1, NEV-5, NEV-6). */
const ALLOWED_FETCH_FILES: readonly string[] = ['./api/suggest.ts'];

// Files that may name the words without calling anything: this scan itself, and type-level mentions.
function isScanFile(path: string): boolean {
  return path.includes('.test.ts');
}

describe('NEV-6a: the core board makes no network call after load, and only src/api/suggest.ts may reach /api/suggest', () => {
  it('NEV-6a: no non-test .ts file under src/ uses XMLHttpRequest, WebSocket, EventSource, external URLs, or fetch outside src/api/suggest.ts', () => {
    const offenders: string[] = [];
    for (const [path, module] of Object.entries(modules)) {
      if (isScanFile(path)) continue;
      const text = rawTextOf(module);
      for (const { name, pattern } of PATTERNS) {
        if (name === 'fetch' && ALLOWED_FETCH_FILES.includes(path)) continue;
        if (pattern.test(text)) offenders.push(`${path}: ${name}`);
      }
      if (ALLOWED_FETCH_FILES.includes(path)) {
        // src/api/suggest.ts may call ONLY same-origin /api/suggest and must never import tracking/ or log/ (NEV-4, NEV-5).
        expect(text).toContain("'/api/suggest'");
        expect(/https?:\/\//i.test(text), `${path} must not contain external URLs`).toBe(false);
        expect(/from\s+['"][^'"]*(?:tracking|log)\//.test(text), `${path} must not import tracking/ or log/`).toBe(false);
      }
      for (const specifier of dynamicImports(text)) {
        const allowedHere = ALLOWED_DYNAMIC_IMPORTS.includes(specifier) || (ALLOWED_DYNAMIC_IMPORTS_BY_FILE[path] ?? []).includes(specifier);
        if (!allowedHere) offenders.push(`${path}: dynamic import() of ${specifier}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('NEV-6a: the scan is not vacuous — it reads the app files\' content, not just their names', () => {
    const paths = Object.keys(modules).filter((p) => !isScanFile(p));
    // The app's real modules must be in the scan for the check above to mean anything.
    for (const expected of ['./main.ts', './board/model.ts', './selection/engine.ts', './speech/speech.ts', './tracking/landmarker.dom.ts']) {
      expect(paths, expected).toContain(expected);
    }
    expect(paths.length).toBeGreaterThan(20);
    // And it must read CONTENT: if these hold, the raw text really flowed into the patterns.
    expect(rawTextOf(modules['./main.ts'])).toContain('buildScreen(');
    expect(rawTextOf(modules['./selection/engine.ts'])).toContain('DEFAULT_DWELL_MS');
  });
});
