import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    // eas-sdk's ESM build uses a named import from CommonJS lodash, which
    // plain Node ESM rejects. Letting Vite transform it fixes the interop.
    server: { deps: { inline: [/@ethereum-attestation-service/] } },
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text-summary'],
      // A little below current coverage: CI fails if coverage drops, not on every refactor.
      thresholds: { statements: 88, branches: 75, functions: 90, lines: 93 },
    },
  },
});
