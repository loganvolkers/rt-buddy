// Bundle the CLI (and @rt-buddy/core, which ships as TypeScript source) into one file.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: 'dist/rtb.cjs',
  banner: { js: '#!/usr/bin/env node' },
  sourcemap: 'linked',
  legalComments: 'none',
  logLevel: 'warning',
});
