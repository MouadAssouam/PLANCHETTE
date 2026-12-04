// GT-19: the dev-only pose recorder saves head angles and tracker flags, never a picture, and is not in the production build.
// Files are read with Vite's ?raw imports (structure.md: src/ has no Node types in tests).
import { describe, expect, it } from 'vitest';
import { rowFor, TRACE_FORMAT, TRACE_VERSION, validateTrace } from '../sim/trace.ts';

const recorder = import.meta.glob<string>('../../trial/record.dom.ts', { query: '?raw', import: 'default', eager: true });
const recorderPage = import.meta.glob<string>('../../trial/record.html', { query: '?raw', import: 'default', eager: true });
const config = import.meta.glob<string>('../../vite.config.ts', { query: '?raw', import: 'default', eager: true });
const first = (record: Record<string, string>): string => Object.values(record)[0] ?? '';

describe('GT-19 the pose recorder', () => {
  it('GT-19: the scan reads real content', () => {
    expect(first(recorder)).toContain('createFaceTracker');
    expect(first(recorderPage)).toContain('Pose recorder');
    expect(first(config)).toContain('defineConfig');
  });

  it('GT-19: the recorder page never reads, draws or keeps a picture', () => {
    const code = first(recorder).replace(/\/\/.*$/gm, '');
    for (const banned of ['getImageData', 'toDataURL', 'toBlob', 'MediaRecorder', 'drawImage', 'readPixels', 'captureStream', 'ImageCapture', 'createImageBitmap']) {
      expect(code, banned).not.toContain(banned);
    }
  });

  it('GT-19: the recorder is not an input of the production build, and the page says it saves angles only', () => {
    expect(first(config)).not.toMatch(/rollupOptions|input\s*:/);
    expect(first(config)).not.toContain('record.html');
    expect(first(recorderPage)).toContain('no video and no image');
  });

  it('GT-19: a recorder trace is a valid pose trace with no drawn pose and no marks', () => {
    const trace = { format: TRACE_FORMAT, version: TRACE_VERSION, source: 'recorder', seed: 900001, rows: [rowFor(0, { yawDeg: 1, pitchDeg: 2, rollDeg: 0 }, 0, 0.5)] };
    expect(validateTrace(trace).ok).toBe(true);
  });
});
