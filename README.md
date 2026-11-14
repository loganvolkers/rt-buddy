# RT Buddy

RT Buddy helps tenants in British Columbia collect evidence, make it tamper-evident, and put together an evidence package for a [Residential Tenancy Branch](https://www2.gov.bc.ca/gov/content/housing-tenancy/residential-tenancies) (RTB) dispute.

It is free, open source (MIT), and **local-first**: no accounts, no servers, no analytics. Your evidence stays on your phone or computer.

> RT Buddy helps you follow the RTB's evidence procedure. It does not give legal advice. For help with your situation, contact the [Tenant Resource & Advisory Centre (TRAC)](https://tenants.bc.ca/) or a lawyer.

**Status:** Milestone 1. The core library and the `rtb` command-line tool are tested end to end. The Android app typechecks, bundles, and has automated emulator (Speedrun) and screen tests; install a preview APK to smoke-test on your own phone (see [docs/testing.md](docs/testing.md)).

## What it does

**Start at the first sign of trouble.** Tap *Something's wrong*, pick the kind of problem, and RT Buddy walks you through it:

- take photos and notes right away;
- tell your landlord in writing, using the [Tenant Resource & Advisory Centre (TRAC)](https://tenants.bc.ca/resources/template-letters/) template letters, filled in from your case. Send them from your own email or messaging app, or print them;
- log every reply, text, email and phone call. Share a message, screenshot or PDF straight to RT Buddy from Gmail, Messages or WhatsApp;
- follow up, give a final notice by a delivery method the Residential Tenancy Act allows, and only then, if it is still not fixed, apply to the RTB. Your correspondence log goes into the evidence package.

For each piece of evidence (photo, video, audio, screenshot, document or written note), RT Buddy:

1. **Copies the original** into the case and computes its **SHA-256 fingerprint**.
2. **Signs a record** of `{fingerprint, capture time, case id, description}` with a key made just for this case. The record is an [Ethereum Attestation Service](https://attest.org) *offchain attestation*: a standard signed format. It is never published and never sent to any blockchain.
3. **Timestamps the signed record** with [OpenTimestamps](https://opentimestamps.org), which anchors it in a Bitcoin block. That shows the record, and so the file, existed no later than that block.

When you are ready, it builds an **evidence package** that follows the RTB's rules:

- descriptive, numbered file names (`01-Living-room-carpet-stain-2023-02-02.jpg`)
- a description and significance for every item, and time codes for audio and video
- size checks against the upload limits (10 MB per file, 200 MB per video), with tools to compress or split
- no web links as evidence (capture the page as a PDF or screenshot instead)
- a **Digital Evidence Details summary** in the layout of Form RTB-43 (PDF and HTML)
- a **verification appendix** explaining how anyone can check the proofs without RT Buddy
- a folder or zip ready for a USB stick, so the other party gets an identical copy

RT Buddy never logs in to the RTB and never submits anything. You upload the files yourself through the [Dispute Access Site](https://dispute.rtb.gov.bc.ca/).

## Privacy model

| | Leaves your device? |
|---|---|
| Evidence files, notes, descriptions | **No.** Only if you export a package or a backup and choose where to send it (USB, Files, Google Drive, email…). |
| RTB file number | Only inside an evidence package you export (it is printed on the summary). Stored encrypted. |
| Dispute access code | **Never.** Stored encrypted; never exported in a package. |
| Signing key | **Never**, except inside a backup you create, sealed with your backup passphrase. |
| SHA-256 fingerprints | **Yes, when you tap "Timestamp now"** (or run `rtb stamp` / `rtb upgrade`). They go to public OpenTimestamps calendar servers. A random value is mixed in first, so the calendar does not even see the file's own fingerprint. A fingerprint reveals nothing about a file's contents. |
| Tenancy details (your name, your landlord's name and addresses) | Only inside a letter you choose to send. Stored encrypted. Never in an evidence package unless you wrote them in a message. |
| Messages to your landlord | Only through your own email, text or chat app, when you send them there. RT Buddy keeps a signed copy and never sends anything itself. |
| Things you share into RT Buddy | Android hands RT Buddy a temporary copy. RT Buddy moves it into the encrypted vault and deletes the copy straight away. |
| Reminders | Shown inside the app. No notifications service, no server. |
| AI models (later milestone) | Downloaded only if you ask. Never uploads anything. |

That is the complete list of network calls. There is no telemetry, crash reporting or update check.

**At rest.** On the phone, every case file (originals, descriptions, proofs) is encrypted with XChaCha20-Poly1305 using a random key held in the Android Keystore. On a computer, the CLI keeps cases as an ordinary folder in the open format below. The RTB details and signing key are sealed with your passphrase (scrypt); the rest relies on your disk encryption.

**What the proofs do not show.** They show a file is unchanged since it was signed and timestamped. They do not show who took a photo, or that the capture time on the device was right. See the verification appendix in each package.

## Quick start (command line)

Requires Node.js 22+ and pnpm 10. `ffmpeg` is optional (for `rtb fit`).

```bash
pnpm install
```

```bash
pnpm --filter @rt-buddy/cli build
```

```bash
alias rtb="node $PWD/apps/cli/dist/rtb.cjs"
```

Build a package from a folder of your own photos:

```bash
rtb case new "Heat not working" --dir ~/rtb/heat --file-number 910001234
```

```bash
rtb -C ~/rtb/heat add ~/Pictures/heater-photos
```

```bash
rtb -C ~/rtb/heat list
```

```bash
rtb -C ~/rtb/heat describe 1 --title "Thermostat reading 14 degrees" --description "Living room thermostat at 14 °C at 8 pm." --significance "Shows the unit was below a reasonable temperature."
```

```bash
rtb -C ~/rtb/heat stamp
```

A few hours later, once Bitcoin has confirmed the timestamps:

```bash
rtb -C ~/rtb/heat upgrade
```

```bash
rtb -C ~/rtb/heat check
```

```bash
rtb -C ~/rtb/heat export --zip
```

Other commands: `note`, `reattest`, `move`, `remove`, `verify`, `fit` (compress or split oversized files with ffmpeg), `case show`, `case rtb-details`, `case backup`, `case import`. Run `rtb help <command>` for details. Set `RTB_PASSPHRASE` to avoid the passphrase prompt in scripts.

Photos keep their capture date: RT Buddy reads the EXIF date from JPEGs, and falls back to the file date.

## Building the Android app

The app is an Expo (React Native) app that uses a [development build](https://docs.expo.dev/develop/development-builds/introduction/), not Expo Go. You need the Android SDK and a device or emulator.

```bash
pnpm install
```

```bash
cd apps/mobile && npx expo run:android
```

To check that the JavaScript bundle builds without a device:

```bash
cd apps/mobile && npx expo export --platform android --output-dir dist
```

## Checking proofs without RT Buddy

Every exported package has a `verification/` folder and a `Verification-Appendix.pdf`. In short:

1. **File unchanged:** in the package folder, `sha256sum -c SHA256SUMS` (macOS: `shasum -a 256 <file>`; Windows: `Get-FileHash <file> -Algorithm SHA256`).
2. **Signed record:** in `verification/`, run `npm install @ethereum-attestation-service/eas-sdk@2.10.0 ethers@6.17.0`, then `node verify-eas.mjs`. It checks every signature and compares the signed fingerprint with the file.
3. **Timestamp:** with the official client (`pip install opentimestamps-client`), run `ots verify <file>.eas.json.ots` in `verification/`, or use the web verifier at [opentimestamps.org](https://opentimestamps.org).

## Repository layout

| Path | What it is |
|---|---|
| `packages/core` | Platform-free TypeScript: case model, hashing, OpenTimestamps, EAS signing, encryption, RTB checks, package and backup export. Runs in Node and React Native. |
| `packages/core/rules/` | The RTB rules as versioned JSON (size limits, file naming, required details, official links). |
| `apps/cli` | The `rtb` command-line tool. Later it will also host a local MCP server. |
| `apps/mobile` | The Expo Android app. |
| `apps/web` | Public Astro site (docs and download links) for [rtbuddy.ca](https://rtbuddy.ca). |
| `docs/case-folder-format.md` | The open case folder and package formats. |
| `docs/architecture.md` | Design decisions, library spikes, and plans for later milestones. |
| `docs/hosting.md` | Where to host `apps/web` (Cloudflare Pages recommended). |
| `AGENTS.md`, `docs/agent-collaboration.md` | Instructions for coding agents, and the team board they use to share discoveries and claims. |

## Development

```bash
pnpm check
```

That runs typecheck, lint, all package tests, and a check that the emulator flows still match the app's text. See [docs/testing.md](docs/testing.md) for every test layer (unit, property-based, black-box CLI, screen tests, Storybook screenshots, Android emulator, Firebase Test Lab, nightly live checks), how to install a preview build on your phone, and the first Google Play / EAS release path.

The core tests check our OpenTimestamps proofs byte for byte against the reference JavaScript library, and that the official EAS SDK verifies our signatures. The CLI test runs the real `rtb` binary on photos and a video made with ffmpeg, against a local stand-in for the OpenTimestamps calendars, and then runs the package's own `verify-eas.mjs`.

**Before a release**, re-check every value and link in `packages/core/rules/` against the official RTB pages, and set `reviewedAt`.

## Licence

MIT. See [LICENSE](LICENSE).
