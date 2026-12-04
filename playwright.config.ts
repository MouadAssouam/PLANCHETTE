import { defineConfig, devices } from '@playwright/test';

// End-to-end tests (e2e/*.spec.ts) run against the production build, served by `vite preview`.
// The `chromium` project carries first slice's specs (no camera). The `camera` project (spec 2, task 16) runs
// e2e/camera.spec.ts with Chromium's fake device and auto-granting fake UI (Requirement 13.1); its denied path
// re-launches without the fake-UI flag in its own test.use, where headless Chromium refuses the permission.
export default defineConfig({
  testDir: 'e2e',
  use: {
    baseURL: 'http://localhost:4173',
  },
  projects: [
    {
      name: 'chromium',
      // The viewport comes after the device preset, which would otherwise set 1280×720.
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } },
      testIgnore: /camera(-denied)?\.spec\.ts/,
    },
    {
      name: 'camera',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1366, height: 768 },
        launchOptions: {
          args: [
            '--use-fake-ui-for-media-stream',     // the permission is granted without a prompt (13.1)
            '--use-fake-device-for-media-stream', // the synthetic camera; clips come via --use-file-for-fake-video-capture
          ],
        },
      },
      testMatch: /camera(-denied)?\.spec\.ts/,
    },
  ],
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    // A preview already running on port 4173 is reused as it is, with no new build.
    reuseExistingServer: true,
    // Room for the type check and the build before the server starts (Playwright's default is 60 s).
    timeout: 180_000,
  },
});
