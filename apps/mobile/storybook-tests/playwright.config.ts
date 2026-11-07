import { defineConfig } from '@playwright/test';

// Screenshot baselines are made in the official Playwright container so they
// match CI exactly. Update them with:  bash storybook-tests/update-baselines.sh
export default defineConfig({
  testDir: '.',
  outputDir: '../test-results/storybook',
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  fullyParallel: true,
  reporter: [['list']],
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.002, animations: 'disabled' } },
  use: { baseURL: 'http://127.0.0.1:6007', viewport: { width: 390, height: 1400 }, deviceScaleFactor: 1 },
  projects: [
    { name: 'light', use: { colorScheme: 'light' } },
    { name: 'dark', use: { colorScheme: 'dark' } },
  ],
  webServer: {
    command: 'node storybook-tests/serve.mjs storybook-static 6007',
    cwd: '..',
    url: 'http://127.0.0.1:6007/index.json',
    reuseExistingServer: !process.env.CI,
  },
});
