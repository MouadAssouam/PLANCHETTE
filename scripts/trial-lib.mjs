// Shared helpers for the ghost trial's scripts (spec ghost-trial). Plain Node, no dependencies beyond the repo's own.
import { chromium } from '@playwright/test';

/** Starts a Vite dev server on a free port for the dev pages under trial/, and returns its URL. */
export async function startServer(port = 0) {
  const { createServer } = await import('vite');
  const server = await createServer({ server: { port, strictPort: false, hmr: false }, logLevel: 'error' });
  await server.listen();
  const address = server.httpServer?.address();
  const actual = typeof address === 'object' && address !== null ? address.port : port;
  return { url: `http://localhost:${actual}`, close: () => server.close() };
}

/**
 * Launches headed Chromium so the landmarker's GPU delegate can run. --use-angle=d3d11 and the blocklist override make the
 * GPU path available on this laptop; the delegate that really ran is read back from the page and reported.
 */
export async function launchHeaded(extraArgs = []) {
  return chromium.launch({
    headless: false,
    args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--force_high_performance_gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', ...extraArgs],
  });
}

/** Opens the camera-pass page and waits for it to be ready. */
export async function openPassPage(browser, baseUrl) {
  const page = await browser.newPage({ viewport: { width: 700, height: 520 } });
  page.on('pageerror', (e) => console.error('pageerror:', String(e).slice(0, 600)));
  await page.goto(`${baseUrl}/trial/index.html`);
  await page.waitForFunction(() => window.__trial !== undefined, null, { timeout: 120000 });
  return page;
}
