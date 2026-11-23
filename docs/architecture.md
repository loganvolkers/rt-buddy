# Architecture

## Principles

- **Local-first.** No backend, no accounts, no analytics. The only network calls are (1) SHA-256 digests to OpenTimestamps calendars and (2) optional, user-started model downloads (later). Evidence leaves the device only in an export or backup the user sends somewhere.
- **Open formats.** A case is a plain folder (`docs/case-folder-format.md`), proofs are standard `.ots` and EAS offchain JSON, and a package can be checked with `sha256sum`, `ots` and the EAS SDK.
- **Procedure, not advice.** Copy points to official RTB and TRAC guidance. RTB rules live in versioned JSON under `packages/core/rules/`, not in code.
- **Core first.** All logic is in `packages/core`, which has no React Native or Node imports and talks to storage and the network through two small ports: `FileSystemPort` and `HttpFetch`.

```
apps/mobile  ── ExpoFileSystem ─┐
                                ├─ FileSystemPort ── packages/core ── HttpFetch ── OpenTimestamps calendars
apps/cli     ── NodeFileSystem ─┘        (case, hash, eas, ots, checks, package, backup, vault)
```

## Capture pipeline

`addEvidence` streams the source once: bytes flow through a hashing tee into `writeStream` (through the vault cipher on the phone). Then it signs an EAS offchain attestation over `{fileHash, capturedAt, caseId, description}` and writes the `.eas.json` once. Stamping is a separate step (`stampCase`) so capture works offline: unstamped records are retried, pending proofs are upgraded later (`upgradeCase`). The OTS proof covers the exact bytes of the `.eas.json`, so `ots verify x.eas.json.ots` works with the standard client, and the signed `fileHash` ties the proof to the evidence.

Editing a description never touches the original or its record. The UI shows that the record is "stale" and offers to sign a new one that references the old UID (`refUID`).

Upload-sized copies (compressed photos, split recordings) are **derived files**. Each gets its own hash and a signed record that references the original's record. The package uses the derived files and includes the original's record, so the chain back to the original stays checkable while the original stays untouched.

## Library spikes (Milestone 1)

### OpenTimestamps: our own small TypeScript implementation

`javascript-opentimestamps` (0.4.9, last released 2022) works in Node but depends on `bitcore-lib`, the deprecated `request`, `moment-timezone` and Node's `fs`, which makes it a poor fit for React Native. The OTS format and calendar protocol are small, so `packages/core/src/ots` implements them in about 700 lines on `@noble/hashes` and `fetch`.

- Tests check byte-for-byte agreement with the reference library in both directions, and the official Python client (`ots info`) reads our proofs.
- Stamping adds a 16-byte random nonce before submission (as `ots stamp` does), requires 2 of the configured calendars by default, and keeps failures as "unstamped" for retry.
- Upgrading only contacts calendars on an allow-list, so a crafted `.ots` file cannot make the app call arbitrary servers.
- Offline verification checks the proof structure and reports which Bitcoin block and merkle root it claims. Checking that the block really has that merkle root needs a block header source. `verifyBitcoinClaims` accepts one, but **no source is wired in**, because a block explorer would be a third kind of network call. The verification appendix sends people to `ots verify` (Bitcoin node) or the opentimestamps.org web verifier instead. **Decision needed:** allow an opt-in, user-started block-header lookup (only a block height is sent)?

### EAS offchain attestations: `@ethereum-attestation-service/eas-sdk` 2.10.0

Works fully offline: `Offchain` needs no provider to sign or verify. Notes:

- Its ESM build fails under plain Node ESM (a named import from CommonJS `lodash`). Bundlers handle it: the CLI is bundled with esbuild, Vitest inlines it, Metro bundles it. The `verify-eas.mjs` shipped in packages loads the CommonJS build with `createRequire`.
- It brings `ethers` and `viem`. The CLI bundle is 4.3 MB and the Android Hermes bundle 5.8 MB. Acceptable for now. If size matters later, the same EIP-712 signing is ~150 lines on `@noble/curves`, and our tests would catch any incompatibility.
- `verifyOffchainAttestationSignature` compares the EIP-712 domain with lodash `isEqual`, so verifiers must reconstruct it from the file (`verify-eas.mjs` does).

### Fireproof: not adopted yet

The brief chose [Fireproof](https://github.com/fireproof-storage/fireproof) for storage with export/import to Google Drive or iCloud. The spike (`@fireproof/core` 0.24.19) found:

- **Node:** works (put/get/query) when installed on its own.
- **React Native:** there is no React Native storage gateway. The published gateways are Node file, Deno file, IndexedDB, memory and Fireproof's cloud. Using it on Android means writing and maintaining a gateway on `expo-file-system`.
- **Encryption at rest:** by default the data key is stored as plain JSON in a `keybag` folder next to the encrypted data, so it adds no protection on a device unless the keybag is moved into the Keystore.
- **Dependencies:** it needs `multiformats` 13 while the EAS SDK pins `multiformats` 9.9.0. pnpm keeps them apart; a flat npm layout breaks Fireproof.
- **Sync:** its sync targets Fireproof's own cloud protocol. Syncing to a personal Google Drive or iCloud would still need custom work.

Milestone 1 therefore keeps storage behind `FileSystemPort`, with the open case folder as the source of truth, and covers "move data between devices or into Drive/iCloud" with **portable backups**: a streaming zip of the case folder, with secrets re-sealed under a backup passphrase (`writeCaseBackup` / `importCaseBackup`, `rtb case backup|import`, the app's Backup screen). **Decision needed:** whether a sync layer is still wanted. If so, a Fireproof `expo-file-system` gateway with a Keystore-backed keybag is the next spike; the case folder would remain the export format.

### Vault encryption: chunked AES-256-GCM (native on the phone) instead of SQLCipher

The case data is mostly files, not rows, so SQLCipher did not fit. `EncryptedFileSystem` wraps any `FileSystemPort` and encrypts every file in 64 KiB chunks with `@noble/ciphers`, keyed by 32 random bytes kept in the Android Keystore through `expo-secure-store`. It streams, so large videos never sit in memory, and case code is unchanged. The first emulator runs measured JavaScript crypto under Hermes at about 1.4 MB/s, too slow for 200 MB videos, so vault format v2 uses AES-256-GCM through expo-crypto's native implementation, and imports and exports hash files natively (expo-file-system `digest`). Core keeps pure-JS fallbacks for Node and tests, and the Diagnostics self-test checks the native code against them on every CI run.

## Known gaps in Milestone 1

- Emulator Speedrun coverage and screen tests exist in CI; a first personal-device smoke test and Play internal track still need a human (see `docs/testing.md`).
- Live OpenTimestamps calendars were unreachable from the original build environment, so most stamping was tested against a local fake that speaks the real protocol. The Speedrun `stamp-live` flow and a phone smoke test exercise the real calendars.
- RTB links and limits in `rules/bc-rtb.2026-1.json` were written from memory because gov.bc.ca was unreachable. `reviewedAt` is `null` until someone checks them. Version 2026.2 (now the default) adds `service` (methods of service, deemed receipt) and `contacts`. Those were checked against the RTA, the Regulation and gov.bc.ca on 2026-11-14; the older sections still need review.
- Letters to the landlord are data too (`packages/core/templates/bc-letters.*.json`): TRAC's template letters with attribution, plus RT Buddy letters for the steps TRAC has no template for. See `templates/NOTICE.md`.
- PDFs use the standard Helvetica font, which only covers Western European characters. Other scripts print as `?` in the PDF (the HTML copy is fine). Embed a Noto font later.
- Video compression on the phone is not built yet: oversized videos are flagged, and the CLI's `rtb fit` can split them.
- No app lock (biometric prompt) yet. The vault key is available whenever the phone is unlocked.

## Later milestones (designed for, not built)

### Local MCP server (`apps/cli`)

`rtb mcp --cases <folder>` runs a stdio MCP server over exported case folders. The five tools map directly onto core:

| Tool | Core function |
|---|---|
| `list_cases` | scan for `case.json`; `loadCase` |
| `add_note` | `addNote` (needs the case unlocked: passphrase from the environment, never from the model) |
| `describe_evidence` | `updateEvidence` (title, description, significance, time codes) |
| `check_package` | `checkPackage` |
| `export_package` | `exportPackage` |

The server never calls the network and never exposes secrets. Tool output is plain JSON from the case folder format.

### On-device AI (llama.rn)

A small GGUF model, downloaded only when the user asks (the second allowed kind of network call), drafts descriptions, significance and RTB-43 text from the item's metadata and the user's notes. Drafts are always shown as suggestions to edit, never saved automatically. The model reads only what the user selects.

### Android AppFunctions

A Kotlin Expo Module exposes the same five tools as AppFunctions. It calls into the same TypeScript core through the JS runtime, so behaviour matches the MCP server.

### C2PA Content Credentials

Optional, at capture time, with `c2pa-android`. GPS stays opt-in. The C2PA manifest would be embedded in a derived copy; the original stays byte-for-byte as captured so its hash and proofs are unaffected.

### iOS

`FileSystemPort` and the vault key (Keychain through `expo-secure-store`) already work on iOS. App Intents replace AppFunctions; Apple Foundation Models can replace llama.rn where available.

### Releases

GitHub Releases and F-Droid first (reproducible builds, no proprietary dependencies in the app), then Google Play.
