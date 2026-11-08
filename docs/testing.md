# Testing

RT Buddy is tested in layers, from fast checks on every push to real phones. Everything except the emulator and real-device runs works on any Linux or macOS machine without the Android SDK.

| Layer | Tool | Where | What it catches |
|---|---|---|---|
| Core unit tests | Vitest | `packages/core/test` | Format, crypto, case logic. OTS proofs checked against the reference library; EAS signatures checked with the official SDK. |
| Core self-test | `runSelfTest()` | Node (Vitest) and on the phone (Diagnostics screen) | Engine gaps (Hermes vs Node), vault and hashing speed, a full case round trip. |
| CLI end-to-end | Vitest | `apps/cli/test` | The built binary on real photos and video, with a local fake calendar. |
| CLI black box | bats | `apps/cli/test/bats` | The packed, installed CLI: exit codes, messages, files; no network for offline commands; packages checked with `sha256sum`, `pdftotext`, `qpdf`, axe, `ots`, and `verify-eas.mjs` after a fresh `npm install`. |
| Screens | Jest + Testing Library | `apps/mobile/test` | Whole-app flows on an encrypted in-memory vault with fake calendars; accessible names; nothing readable on disk. |
| APK checks | `aapt2`, `dexdump`, Exodus signatures | Android workflow | Unexpected permissions; tracker SDKs. |
| Emulator | Maestro | `apps/mobile/.maestro` | Real Android build: camera, audio, share sheet, restoring a CLI backup, on-device self-test, live timestamp. |
| Real phones | Firebase Test Lab | `apps/mobile/e2e/firebase` | Self-test and crash exploration on physical arm64 devices. |

## Running locally

```bash
pnpm -r test
```

```bash
cd apps/cli && ../../node_modules/.bin/bats test/bats
```

The bats suite skips checks whose tools are missing (`qpdf`, `ots`). Set `RTB_SLOW_TESTS=1` to include the fresh `npm install` of the EAS SDK. Offline checks need unprivileged network namespaces (`unshare --map-root-user --net`); on Ubuntu 24.04 run `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` first.

With a device or emulator connected and the app installed:

```bash
bash apps/mobile/e2e/run.sh path/to/app.apk e2e-out
```

The local fake OpenTimestamps calendar is handy for manual testing too:

```bash
node apps/cli/dist/fake-calendar.cjs --port 7777
```

Then use `RTB_CALENDARS=http://127.0.0.1:7777/a,http://127.0.0.1:7777/b`, and `curl -X POST http://127.0.0.1:7777/__mine` to "mine" a block.

## Play-testing the UI

The fastest way to see and tweak a screen is the web Storybook. Every screen story runs the real app on an in-memory, encrypted vault seeded with a realistic case, so there is no phone, emulator or camera needed.

```bash
cd apps/mobile && pnpm storybook
```

Open <http://localhost:6006>, pick a screen, and edit the code: the page reloads as you save. Use the toolbar to switch light and dark mode. Stories named *Item Saved* and *Note With Prompts* have play functions that tap and type, so you can watch an interaction (open the *Interactions* panel to step through it).

To look at many screens at once, take phone-sized screenshots of every story in light and dark mode:

```bash
cd apps/mobile && pnpm snap
```

That builds Storybook and writes `apps/mobile/storybook-snaps/index.html`, a contact sheet with light and dark side by side. With `pnpm storybook` already running, `pnpm snap --dev` skips the build. Add words to pick stories (`pnpm snap case export`), `--light` or `--dark` for one scheme, and `--width 360` for a smaller phone.

`pnpm test:stories` is the strict version: it fails on render errors and axe accessibility violations (including colour contrast) and compares screenshots with baselines.

When adding a screen or a new state, add a story for it in `src/screens/screens.stories.tsx`. Seeds live in `src/testing/memory-vault.ts`. The demo photos (real JPEGs with the small EXIF preview a phone camera embeds) are made by `python3 apps/mobile/src/testing/fixtures/make-photos.py`.

## Screenshot baselines

The Storybook check compares every story, in light and dark mode, with images in `apps/mobile/storybook-tests/__screenshots__`. After an intended UI change, refresh them in one of two ways:

- **In CI (no Docker needed):** add the label `update-screenshots` to the pull request. A workflow regenerates the images in the Playwright container, commits them to the branch and re-runs CI. Review the changed images in the PR diff.
- **Locally with Docker:** `bash apps/mobile/storybook-tests/update-baselines.sh` (after `pnpm --filter @rt-buddy/mobile storybook:build`).

Never regenerate them outside the container: fonts render slightly differently and the check would fail in CI.

## CI workflows

- **CI** (every push and PR): typecheck, all unit and end-to-end tests, the Android JS bundle, and the bats suite with all outside verifiers.
- **Android** (changes to the app, core or CLI; nightly): release APK, permission and tracker checks, then Maestro on a KVM-accelerated emulator. On failure the log shows the screen's elements; results, logcat and screenshots are uploaded as artifacts.
- **Storybook** (part of CI): every story renders without errors, passes axe in light and dark mode, and matches its screenshot.
- **Update screenshots** (label `update-screenshots` or manual): regenerates the baselines.
- **Firebase Test Lab** (after each successful Android run on `main`): the same APK on real phones. Skipped until set up.

## Setting up Firebase Test Lab

1. Create a Firebase project (or use a Google Cloud project) and enable the **Cloud Testing API** and **Cloud Tool Results API**.
2. Create a Cloud Storage bucket for results, e.g. `rt-buddy-test-lab`.
3. Create a service account with the roles **Firebase Test Lab Admin** (`roles/cloudtestservice.testAdmin`), **Cloud Tool Results editor** (`roles/toolresults.editor`) and **Storage Object Admin** on the bucket. Create a JSON key for it.
4. In the GitHub repository settings:
   - secret `FIREBASE_TEST_LAB_SA_KEY`: the JSON key;
   - variable `FIREBASE_PROJECT_ID`: the project id;
   - variable `FIREBASE_RESULTS_BUCKET`: the bucket name;
   - optional variable `FTL_DEVICES`: space-separated device specs such as `model=oriole,version=33 model=a10,version=29`. The job log lists the available physical devices.

Test Lab bills physical-device time per minute beyond the free daily quota. With two devices and an 8-minute limit per run, a run costs well under a dollar.

## Building on Expo (EAS)

The app is linked to the Expo project `29808f3a-229f-4614-99ba-9d48964a883e` (`extra.eas.projectId` in `apps/mobile/app.json`), with build profiles in `apps/mobile/eas.json`:

- `preview`: an installable APK for your own phone;
- `development`: a dev-client APK for working with Metro;
- `production`: a signed app bundle for Google Play (later).

To build from GitHub, create an access token at expo.dev (Account settings → Access tokens), add it as the repository secret `EXPO_TOKEN`, then run the **EAS build** workflow from the Actions tab. Locally: `cd apps/mobile && npx eas-cli build --platform android --profile preview`.

Releases for F-Droid are built from source by F-Droid itself, so EAS is a convenience, not a dependency.
