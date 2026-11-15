// Bundle the CLI (and @rt-buddy/core, which ships as TypeScript source) into one file.
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

// `rtb --version` comes from package.json, which Changesets bumps on release.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: 'dist/rtb.cjs',
  define: { __RTB_VERSION__: JSON.stringify(version) },
  banner: { js: '#!/usr/bin/env node' },
  sourcemap: 'linked',
  legalComments: 'none',
  logLevel: 'warning',
});

// Test helper, not shipped as part of the CLI: a local fake OpenTimestamps calendar.
await build({
  entryPoints: ['test-support/fake-calendar-server.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: 'dist/fake-calendar.cjs',
  logLevel: 'warning',
});
