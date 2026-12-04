// GT-2: the face renderer and the trial code stay out of the patient bundle. src/main.ts may reach them only through a
// dynamic import() on the ?trial= branch, and no other file of the board's chain imports them.
// Files are read with Vite's ?raw imports (structure.md: src/ has no Node types in tests).
import { describe, expect, it } from 'vitest';

const modules = import.meta.glob<string>('./**/*.ts', { query: '?raw', import: 'default', eager: true });

/** The files that are the trial's own, and so may import each other. */
const isTrialFile = (path: string): boolean =>
  /\.test\.ts$/.test(path) || path.startsWith('./sim/face3d/') || path.startsWith('./trial/')
  || /^\.\/board\/trial-/.test(path) || path === './sim/error-model.ts' || path === './sim/trace.ts';

/** What no patient-bundle file may import statically. */
const TRIAL_ONLY = [/face3d\//, /(?:^|\/)trial-(?:board|runs|script|measures)\.ts$/, /(?:^|\/)error-model\.ts$/, /(?:^|\/)sim\/trace\.ts$/, /(?:^|\/)trial\//];

describe('GT-2 trial code is not in the patient bundle', () => {
  it('GT-2: the scan reads real content', () => {
    expect(Object.keys(modules).length).toBeGreaterThan(40);
    expect(modules['./main.ts']).toContain('buildScreen(');
    expect(modules['./sim/face3d/renderer.dom.ts']).toContain('getContext');
  });

  it('GT-2: no file outside the trial code imports it statically', () => {
    const offenders: string[] = [];
    for (const [path, text] of Object.entries(modules)) {
      if (isTrialFile(path)) continue;
      for (const m of text.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]/gms)) {
        const spec = m[1] ?? '';
        if (TRIAL_ONLY.some((re) => re.test(spec))) offenders.push(`${path} imports ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('GT-2: main.ts loads the replay with a dynamic import only', () => {
    const main = modules['./main.ts'] ?? '';
    expect(main).not.toMatch(/^\s*import\s[^;]*['"]\.\/trial\//m);
    expect(main).toMatch(/import\(\s*['"]\.\/trial\/replay\.dom\.ts['"]\s*\)/);
  });

  it('CND-20 (spec candlelight-costume): the demo mirror is a lazy chunk too, and nothing but the trial code imports it', () => {
    const main = modules['./main.ts'] ?? '';
    // Never a static import of the mirror or of the face renderer it uses.
    expect(main).not.toMatch(/^\s*import\s[^;]*mirror/m);
    expect(main).toMatch(/import\(\s*['"]\.\/trial\/mirror\.dom\.ts['"]\s*\)/);
    // The mirror module itself is trial code: it may use the face renderer, and nothing outside src/trial/ may import it.
    expect(modules['./trial/mirror.dom.ts']).toContain('createFaceRenderer');
    const offenders: string[] = [];
    for (const [path, text] of Object.entries(modules)) {
      if (isTrialFile(path)) continue;
      for (const m of text.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]/gms)) {
        if (/mirror\.dom/.test(m[1] ?? '')) offenders.push(`${path} imports ${m[1]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('GT-2: the trial code does not use fetch or any network primitive', () => {
    const offenders: string[] = [];
    for (const [path, text] of Object.entries(modules)) {
      if (!isTrialFile(path) || /\.test\.ts$/.test(path)) continue;
      if (/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource/.test(text)) offenders.push(path);
    }
    expect(offenders).toEqual([]);
  });
});
