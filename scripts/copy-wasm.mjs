// Copies the MediaPipe vision WASM runtime from node_modules into public/models/wasm, where the page loads it
// self-hosted (tech.md: nothing loads from a CDN; structure.md: public/models/ holds the model and the WASM files).
//
// npm runs it before `dev` and `build` (the predev and prebuild scripts), so the runtime in public/models/wasm always
// matches the version of @mediapipe/tasks-vision the bundle imports, and 29 MB of binary never enter the repository. The model
// file (public/models/face_landmarker.task) is not in any package, so that one ships with the project.
//
// Plain Node, no dependencies (structure.md: scripts/ are plain Node .mjs files). Idempotent: a file whose size
// already matches is left alone.

import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const target = join(root, 'public', 'models', 'wasm');

const FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
];

if (!existsSync(join(source, FILES[0]))) {
  // Not installed yet: say so and let npm install be the fix, rather than failing a build with a stack trace.
  console.log('[copy-wasm] @mediapipe/tasks-vision is not installed; run npm install.');
  process.exit(0);
}

mkdirSync(target, { recursive: true });
let copied = 0;
for (const file of FILES) {
  const from = join(source, file);
  const to = join(target, file);
  if (existsSync(to) && statSync(to).size === statSync(from).size) continue;
  copyFileSync(from, to);
  copied += 1;
}
console.log(`[copy-wasm] ${copied === 0 ? 'up to date' : `copied ${copied} file${copied === 1 ? '' : 's'}`} in public/models/wasm`);
