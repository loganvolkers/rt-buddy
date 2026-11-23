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
| Emulator | Speedrun (Maestro YAML) | `apps/mobile/.maestro` | Real Android build: camera, audio, share sheet, restoring a CLI backup, on-device self-test, live timestamp. |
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

Add a flow name to run just that one: `bash apps/mobile/e2e/run.sh path/to/app.apk e2e-out capture-and-export`.

Flow tip: do not put `hideKeyboard` immediately before a tap on Android. It sends the Back key, and if the soft keyboard is already down that leaves the current screen. Prefer `subflows/blur-fields.yaml` (tap help text to dismiss the keyboard) and sticky footer actions. Sticky footers also lift above the keyboard via `keyboardDidShow` padding because edge-to-edge Android ignores `adjustResize`. Every `Button` closes the keyboard when pressed, so after a Save one `back` leaves the screen. Flows stay in Maestro YAML; CI runs them with [Speedrun](https://github.com/hubastard/speedrun).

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
- **Android** (changes to the app, core or CLI; nightly): release APK, permission and tracker checks, then Speedrun with one KVM-accelerated emulator per flow, in parallel. A failed flow writes a report to the job summary: the failing step, the steps before it, the elements on screen, JavaScript errors, and how to re-run only that flow. Results, logcat and screenshots are uploaded as `e2e-results-<flow>` artifacts. Changes to stories, screen tests, core tests and docs don't trigger it.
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

## Local quality gate

Before trusting a change, or before installing a build on your phone:

```bash
pnpm check
```

That runs typecheck, lint, and every package's unit / screen / CLI end-to-end tests. Add the bats black-box suite when you have changed the CLI packaging or outside verifiers:

```bash
cd apps/cli && ../../node_modules/.bin/bats test/bats
```

A green `pnpm check` plus a green **Android** workflow (Speedrun on the emulator) is the bar for "ready for manual device testing." Firebase Test Lab is optional until its secrets are configured.

Pull-request Android runs skip the `slow`-tagged on-device self-test (scrypt). That flow still runs on `main`, schedule, and manual workflow_dispatch. To run one flow locally while iterating: `speedrun test apps/mobile/.maestro/capture-and-export.yaml`.

## Iterating on emulator flows

An Android run used to cost about 35 minutes per push (20 to build the APK, 15 for the flows in a row), and cloud agent sessions have no emulator, so fixing a flow by trial and error could take a day. Now:

- **Before you push**, `pnpm check` (and CI) runs `pnpm check:flows`. It checks in about a second that every text and test id the flows look for still exists in the app. If you rename a button or change a heading, update the flow in the same commit. Lines about other apps' screens are marked `# selector-check: ignore (<why>)`.
- **The APK comes from the fastest safe source** (`.github/actions/build-apk`; the job summary says which one was used and how long it took):
  1. *Reused:* nothing that goes into the APK changed (only flows, e2e scripts, stories, tests or docs), so the last APK is used as is.
  2. *Repacked (about a minute):* only JS changed. The native part is identified by its native fingerprint (`node apps/mobile/e2e/native-fingerprint.mjs`; add `--sources` to see what goes into it). A cached APK with the same fingerprint gets a freshly built JS bundle swapped in and is signed again (`apps/mobile/e2e/repack-apk.sh`). If the bundle's images changed, it falls back to 3.
  3. *Built:* a native change (a native dependency, `app.json`, a config plugin) needs Gradle. Gradle's build cache and ccache (for the C++) reuse what they can from earlier runs; the full build without them takes about 18 minutes.
- **Pull requests build a "fast" APK:** x86_64 only, no R8, no lint check, no dev client (`APK_MODE=fast` in `apps/mobile/e2e/build-apk.sh`). `main` and the nightly run build it the way the shipped app is built (R8 on), plus a separate arm64 APK for real phones, and the nightly run always does a full build. So if a flow passes on the PR and fails on `main`, suspect R8 (a missing keep rule).
- **Build the APK yourself** (needs the Android SDK): `APK_MODE=fast bash apps/mobile/e2e/build-apk.sh out` (or `APK_MODE=release ABIS=arm64-v8a` for your phone).
- **Two optional speed-ups** for repository owners. Add a `GRADLE_ENCRYPTION_KEY` secret (`openssl rand -base64 16`) to keep Gradle's configuration cache between runs (saves about 40 s per full build). Set the `ANDROID_BUILD_RUNNER` variable to a bigger runner label: this private repository's `ubuntu-latest` has 2 CPUs, and the C++ and R8 parts of a full build scale with CPUs.
- **Flows run in parallel**, one emulator each, and all of them report. Fix every failing flow in one push.
- **Read the job summary first.** It shows the failing step and the steps before it, not just the final screen.
- **Re-run one flow without a build:** Actions → Android → Run workflow, pick your branch, set `flows` (e.g. `capture-and-export`) and `apk-run-id` (the id in the URL of a run that built the APK you want). The run takes a few minutes. With `gh`: `gh workflow run android.yml --ref <branch> -f flows=capture-and-export -f apk-run-id=<id>`. Use it only for flow-only changes; an app change needs a new APK, so leave `apk-run-id` empty.

## Manual testing on your Android phone

1. **Confirm local + CI quality first.** Run `pnpm check`. On GitHub, the latest **CI** and **Android** runs for the branch should be green (APK permissions/trackers + Speedrun).
2. **Get an installable APK** (pick one):
   - **EAS preview (easiest):** from `apps/mobile`, `npx eas-cli build --platform android --profile preview` (or run the **EAS build** workflow with profile `preview`). Install from the Expo link or QR code.
   - **GitHub artifact:** download the `apk-arm64-v8a` artifact from a successful Android workflow run on `main` (the `apk` artifact is x86_64, for the emulator) and `adb install -r rt-buddy.apk`, or open the file on the phone.
   - **USB / local SDK:** `cd apps/mobile && npx expo run:android` with the phone in developer mode.
3. **Smoke the critical path on device:**
   - Diagnostics → Run self-test (must pass).
   - Create a case → write a note → take a photo → import a gallery item or PDF.
   - Timestamp now → later, Check for Bitcoin confirmations.
   - Check and export evidence package (share sheet opens; package has no dispute access code).
   - Back up with a passphrase; restore that backup (or a CLI-made one).
4. **Optional local calendars** while iterating: `node apps/cli/dist/fake-calendar.cjs --port 7777`, then set `RTB_CALENDARS` as in the section above. Live OpenTimestamps is fine for a real phone smoke test (only fingerprints leave the device).

## Building on Expo (EAS)

The app is linked to the Expo project `29808f3a-229f-4614-99ba-9d48964a883e` (`extra.eas.projectId` in `apps/mobile/app.json`), with build profiles in `apps/mobile/eas.json`:

- `preview`: an installable APK for your own phone;
- `development`: a dev-client APK for working with Metro;
- `production`: a signed Android App Bundle (AAB) for Google Play.

To build from GitHub, create an access token at expo.dev (Account settings → Access tokens), add it as the repository secret `EXPO_TOKEN`, then run the **EAS build** workflow from the Actions tab. Locally: `cd apps/mobile && npx eas-cli build --platform android --profile preview`.

Releases for F-Droid are built from source by F-Droid itself, so EAS is a convenience, not a dependency.

## First Google Play release (Expo / EAS)

Do this only after a green Android Speedrun run and a successful manual smoke test on your phone. Architecture still prefers GitHub Releases and F-Droid first; Play is the next distribution channel.

1. **Play Console app.** Create the app (or open the existing one) with package name `ca.rtbuddy` (already set in `apps/mobile/app.json`). Complete the dashboard declarations: app access, ads (none), content rating, target audience, News app (no), Data safety (see below), and a privacy policy URL.
2. **Privacy / Data safety.** RT Buddy stores evidence on-device, uses the camera and microphone only for capture you start, and on "Timestamp now" / confirmation checks sends SHA-256 fingerprints to public OpenTimestamps calendars over the network. There is no account, analytics, or crash reporting. Publish a short privacy policy that says that, then fill Data safety to match.
3. **Store listing assets.** Add an adaptive icon and splash under `apps/mobile` (referenced from `app.json`), Play feature graphic, screenshots, short/full description, and contact email. Until icons exist, use a simple placeholder for internal testing only.
4. **Credentials.** From `apps/mobile`, `npx eas-cli credentials -p android` and let EAS manage the upload key, or supply a Play App Signing key. Keep the keystore backup somewhere safe.
5. **Build the AAB.** `cd apps/mobile && npx eas-cli build --platform android --profile production` (or the **EAS build** workflow with profile `production`). `autoIncrement` bumps the native version code from EAS.
6. **Submit to the internal test track.** `npx eas-cli submit --platform android --profile production` uploads a draft/internal release (`eas.json` → `submit.production`). In Play Console, add yourself as an internal tester, install from the testing link, and re-run the smoke path above on a store-signed build.
7. **Promote when ready.** Move the release to closed testing, then production, only after internal testers are happy. Before any public release, set `reviewedAt` in `packages/core/rules/` after checking every RTB limit and link against the official pages.

Pre-release checklist: green `pnpm check`, green Android CI, on-device self-test pass, Data safety + privacy policy published, icon/screenshots present, production AAB installed from the internal track.
