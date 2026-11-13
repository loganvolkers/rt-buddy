---
title: Verifying proofs
description: Check an exported package without installing RT Buddy.
order: 3
---

Every exported package includes a `verification/` folder and a `Verification-Appendix.pdf`. You can check the proofs with ordinary tools.

## 1. File unchanged

In the package folder:

```bash
sha256sum -c SHA256SUMS
```

On macOS: `shasum -a 256 <file>`. On Windows PowerShell: `Get-FileHash <file> -Algorithm SHA256`.

## 2. Signed record

In `verification/`:

```bash
npm install @ethereum-attestation-service/eas-sdk@2.10.0 ethers@6.17.0
node verify-eas.mjs
```

That checks every signature and compares the signed fingerprint with the file.

## 3. Timestamp

Install the official OpenTimestamps client (`pip install opentimestamps-client`), then:

```bash
ots verify <file>.eas.json.ots
```

Or use the web verifier at [opentimestamps.org](https://opentimestamps.org).

## Why this matters

Anyone — the other party, an advocate, or the RTB — can check the package without trusting RT Buddy. The formats are standard: SHA-256 checksums, Ethereum Attestation Service offchain JSON, and OpenTimestamps proofs.
