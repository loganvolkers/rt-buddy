---
title: Privacy
description: What leaves your device, what never does, and how proofs work without a cloud account.
order: 2
---

## Short version

There are **no accounts**, **no analytics**, and **no RT Buddy servers** holding your evidence. Almost everything stays on your phone or computer.

## What leaves your device

| Data | Leaves your device? |
| --- | --- |
| Evidence files, notes, descriptions | **No**, unless you export a package or backup and send it somewhere yourself. |
| RTB file number | Only inside an evidence package you export. Stored encrypted on the phone. |
| Dispute access code | **Never.** Stored encrypted; never exported in a package. |
| Signing key | **Never**, except inside a backup you create, sealed with your backup passphrase. |
| SHA-256 fingerprints | **Yes, when you stamp.** They go to public OpenTimestamps calendar servers. A random value is mixed in first, so the calendar does not see the file's own fingerprint. A fingerprint reveals nothing about a file's contents. |

That is the complete list of network calls today. There is no telemetry, crash reporting, or update check.

## On the phone

Case files are encrypted at rest with XChaCha20-Poly1305 / AES-GCM using a key held in the Android Keystore. RTB details and the signing key are sealed with your passphrase.

## What the proofs do not show

Fingerprints, signatures, and timestamps show a file is unchanged since it was signed and stamped. They do **not** prove who took a photo or that the device clock was correct. Each exported package includes a verification appendix that says this plainly.
