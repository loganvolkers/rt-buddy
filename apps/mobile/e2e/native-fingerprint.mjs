#!/usr/bin/env node
// Prints the Android "native fingerprint" of the app: a hash of everything that goes
// into the native part of the APK (native dependencies in node_modules, app.json and
// its config plugins, autolinking), and nothing that goes only into the JS bundle.
// Two APKs with the same fingerprint differ only in assets/index.android.bundle and
// the images it uses, so CI can swap a new bundle into a cached APK (repack-apk.sh)
// instead of rebuilding it.
//
// usage: node apps/mobile/e2e/native-fingerprint.mjs [--sources]
//   --sources  also print what went into the hash (to see why it changed)
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const mobile = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(mobile, 'package.json'));
// The version that matches the installed Expo SDK.
const { createFingerprintAsync } = require(
  require.resolve('@expo/fingerprint', { paths: [require.resolve('expo/package.json')] }),
);

const fingerprint = await createFingerprintAsync(mobile, { platforms: ['android'] });
if (process.argv.includes('--sources')) {
  for (const s of fingerprint.sources) {
    console.error(`${s.hash ?? '-'} ${s.type} ${s.filePath ?? s.id}`);
  }
}
console.log(fingerprint.hash);
