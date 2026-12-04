// Post-build script: injects the exact built Vite chunk paths (dist/assets/*) into dist/sw.js so offline reload
// pre-caches every entry and lazy chunk on Service Worker install (Spec 4, Requirement 7.2, nurse item 13).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const distDir = path.join(root, 'dist');
const assetsDir = path.join(distDir, 'assets');
const swPath = path.join(distDir, 'sw.js');

if (!fs.existsSync(swPath) || !fs.existsSync(assetsDir)) {
  console.log('[gen-sw-assets] skipped (dist/sw.js or dist/assets missing)');
  process.exit(0);
}

const files = fs.readdirSync(assetsDir)
  .filter((name) => /\.(?:js|css|wasm|json|svg|png|jpg|webp|webmanifest)$/i.test(name))
  .sort()
  .map((name) => `/assets/${name}`);

const original = fs.readFileSync(swPath, 'utf8');
const marker = '/* __PRECACHE_ASSETS__ */ []';
if (!original.includes(marker)) {
  console.error('[gen-sw-assets] marker missing in dist/sw.js');
  process.exit(1);
}
const updated = original.replace(marker, JSON.stringify(files));
fs.writeFileSync(swPath, updated);
console.log(`[gen-sw-assets] injected ${files.length} built assets into dist/sw.js`);
