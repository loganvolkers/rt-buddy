# Case folder and package formats

RT Buddy keeps every case in an open, documented folder format so any tool, script or AI agent can read it without RT Buddy. All JSON is UTF-8. Paths inside JSON are relative to the case folder and use `/`.

There are two formats:

- the **case folder** (`rt-buddy/case`, version 1): the working copy of a case, and the content of a backup zip;
- the **evidence package** (`rt-buddy/package`, version 1): what you hand to the RTB and the other party.

## Case folder (`rt-buddy/case` v1)

```
<case>/
  case.json                     manifest (no secrets)
  secrets.enc.json              sealed: RTB file number, access code, signing key
  originals/<item id>/<name>    evidence files exactly as captured; never modified
  derived/<item id>/<name>      upload-sized copies (compressed or split parts)
  attestations/<label>-<uid>.eas.json       signed records (never rewritten)
  attestations/<label>-<uid>.eas.json.ots   OpenTimestamps proof of the file next to it
  removed/<item id>.json        items taken out of the case (their files stay)
```

On the phone, each of these files is additionally encrypted (see *Vault encryption* below). A backup zip contains the plain folder with `secrets.enc.json` re-sealed under the backup passphrase, plus a `BACKUP-README.txt`.

### `case.json`

| Field | Meaning |
|---|---|
| `format`, `formatVersion` | `"rt-buddy/case"`, `1` |
| `id` | Random 32 bytes, `0x` hex. Used as `caseId` in signed records. Contains no personal data. |
| `title`, `createdAt`, `updatedAt` | ISO 8601 times. |
| `timeZone` | IANA zone used for dates in file names and summaries (default `America/Vancouver`). |
| `rules` | `{ id, version }` of the RTB rules file used. |
| `signer` | `{ type: "eas-offchain", address, schema, schemaUid, domain }`: the case's public signing address and EIP-712 domain. |
| `hasRtbDetails` | Whether `secrets.enc.json` holds an RTB file number or access code. |
| `issue` | Optional. The problem the case is about, when it was started from "Something's wrong": `{ type, detail?, startedAt, stage, stageHistory: [{ stage, at }], reminders: [{ id, due, label, done? }] }`. `type` is an `issueTypes` id from the letters file (`repair`, `emergency`, `services`, `pests`, `entry`, `quiet`, `deposit`, `other`). `stage` is one of `capture`, `reported`, `following-up`, `final-notice`, `applied`, `served`, `evidence`, `hearing`, `resolved`. Reminders are RT Buddy's suggested check-ins, not legal deadlines. |
| `hasTenancyDetails` | Optional. Whether `secrets.enc.json` holds tenancy details (names, addresses) used to fill in letters. |
| `items` | Evidence items, below. |

Each **item**:

| Field | Meaning |
|---|---|
| `id` | `ev-` + 10 random characters. Stable. |
| `seq` | RTB evidence number, 1…n with no gaps. |
| `kind` | `photo`, `video`, `audio`, `document`, `screenshot`, `note`, `link`, `message` (a message to or from the landlord, as a `.txt` file), `call` (a record of a phone call the tenant entered). |
| `title`, `description`, `significance` | What it is, what it shows, why it matters. |
| `capturedAt`, `addedAt` | ISO 8601. |
| `original` | `{ path, originalName, mediaType, size, sha256 }`. |
| `keyPoints` | `[{ at: "MM:SS" or "H:MM:SS", note }]`, time codes for audio and video. |
| `derived` | Upload-sized copies: file fields plus `reason` (`compressed` / `split` / `converted`), `fromSha256`, `tool`, `part`, `partCount`, `startSeconds`, `durationSeconds`, `attestations`. |
| `attestations` | Signed records, oldest first (below). |
| `correspondence` | Optional. Marks the item as correspondence with the landlord, for the correspondence log: `{ direction: "to-landlord" \| "from-landlord" \| "other", channel: "email" \| "text" \| "whatsapp" \| "call" \| "in-person" \| "letter" \| "portal" \| "other", counterpart, at, status: "draft-sent" \| "sent" \| "received" \| "call-answered" \| "call-unanswered", template?: { id, version }, serviceMethod?, deemedReceivedAt?, emergencyContact?, proofOf?, inReplyTo? }`. `at` is when it was sent or happened, as the tenant confirmed it. `draft-sent` means RT Buddy saved the text and handed it to the tenant's own app, but the tenant has not yet confirmed it went out. `serviceMethod` is a key of `service.methods` in the rules file. `proofOf` points at the message this item proves was sent (for example a screenshot of the sent email). |

These optional fields were added without changing `formatVersion`: older readers ignore them.

Each **attestation record**:

| Field | Meaning |
|---|---|
| `path` | The `.eas.json` file. |
| `uid` | EAS offchain UID. |
| `sha256` | SHA-256 of the `.eas.json` bytes. This is what OpenTimestamps stamps. |
| `fileSha256`, `description`, `signedAt` | What was signed. If the item's title or description changes later, a new record can be signed with `refUid` pointing at this one. |
| `ots` | `{ path?, status: "unstamped" \| "pending" \| "confirmed", calendars, bitcoin?: [{ height, merkleRoot }], lastAttemptAt?, lastError? }` |

### Signed records (`*.eas.json`)

A standard EAS offchain attestation package, plus the schema text:

```json
{
  "sig": { "version": 2, "uid": "0x…", "domain": { … }, "primaryType": "Attest", "types": { … },
           "message": { "schema": "0x…", "recipient": "0x000…", "time": "…", "data": "0x…", "salt": "0x…", … },
           "signature": { "v": 27, "r": "0x…", "s": "0x…" } },
  "signer": "0x…",
  "schema": "bytes32 fileHash,uint64 capturedAt,bytes32 caseId,string description",
  "format": "rt-buddy/eas-offchain"
}
```

- Schema: `bytes32 fileHash, uint64 capturedAt, bytes32 caseId, string description`, no resolver, not revocable. It is never registered on any chain; its UID only feeds the attestation UID.
- `description` is the item's `title — description` at the time of signing.
- Domain: `EAS Attestation`, version `0.26`, chain id 1, contract `0xA1207F3BBa224E2c9c3c6D5aF63D0eb1582Ce587` (Ethereum mainnet EAS), so standard EAS tools understand it. Nothing is ever sent onchain.
- The file is written once. Never re-serialise it: the `.ots` proof covers its exact bytes.

### Timestamp proofs (`*.eas.json.ots`)

Standard OpenTimestamps detached proofs for the `.eas.json` file beside them, readable with `ots info` / `ots verify`. RT Buddy submits to several public calendars, keeps "pending" proofs, and upgrades them once Bitcoin confirms. When upgrading, it only contacts calendars on its allow-list, whatever a proof file says.

### `secrets.enc.json`

```json
{ "format": "rt-buddy/sealed", "version": 1, "cipher": "xchacha20poly1305",
  "kdf": { "name": "scrypt", "salt": "…", "N": 131072, "r": 8, "p": 1 },
  "nonce": "…", "ciphertext": "…" }
```

`kdf` is `{ "name": "raw-key" }` on the phone, where the key comes from the Android Keystore. Plaintext: `{ rtbFileNumber?, disputeAccessCode?, tenancy?, signingKey }`, where `tenancy` is `{ tenantName?, tenantAddress?, tenantPhone?, landlordName?, landlordAddress?, landlordPhone?, landlordEmail?, landlordEmailForService?, emergencyContactName?, emergencyContactPhone? }`. Associated data: `rt-buddy/sealed/1`.

### Vault encryption (phone)

Every file is encrypted in chunks so large videos stream. Version 2 (written now):

- header: `"RTBV"`, version byte `2`, chunk size (u32 big-endian, default 1 MiB), 32-byte random salt;
- per-file key: HKDF-SHA256(vault key, salt, info `"rt-buddy vault v2 file key"`), 32 bytes;
- each chunk: AES-256-GCM under the file key, nonce = 4 zero bytes ‖ u64 big-endian chunk index, output ciphertext ‖ 16-byte tag.

Associated data is the header plus a byte that is `1` only for the last chunk, so truncating, reordering or extending a file makes it fail to decrypt. AES-GCM lets the phone use the platform's native implementation; the per-file key keeps counter nonces unique. Version 1 files (XChaCha20-Poly1305 under the vault key, 16-byte nonce prefix) are still readable.

## Evidence package (`rt-buddy/package` v1)

```
RTB-Evidence-<file number>-<date>/
  00-Digital-Evidence-Details-Summary.pdf|.html   RTB-43 style summary
  00-Correspondence-Log.pdf|.html                  messages, letters and calls with the landlord, oldest first (only when there are any)
  01-Living-room-carpet-stain-2023-02-02.jpg       evidence, numbered and named
  02-…
  03-Walkthrough-video-2023-02-01-part1of2.mp4     split parts when needed
  README.txt
  SHA256SUMS                                       for `sha256sum -c`
  verification/
    Verification-Appendix.pdf|.html
    manifest.json                                  machine-readable index
    verify-eas.mjs                                 standalone signature checker
    <evidence file name>.eas.json                  signed record for that file
    <evidence file name>.eas.json.ots              its timestamp proof
    <evidence file name>.original.eas.json(.ots)   for derived copies: the original's record
```

`verification/manifest.json` lists every file with its number, name, SHA-256, size, kind, title, description, significance, capture time, time codes, attestation file and UID, proof status and Bitcoin blocks, for derived copies the original's SHA-256 and how the copy was made, and for correspondence its `correspondence` block (direction, channel, date, status, service method, deemed receipt, template). It contains the RTB file number but never the dispute access code or the signing key.
