---
title: Case format
description: The open folder layout for cases and exported packages.
order: 5
---

A case is a plain folder. You can copy it, back it up, or inspect it without RT Buddy.

## Case folder (simplified)

```text
case.json
evidence/
attestations/
secrets/          # sealed; not exported in packages
```

Evidence files keep their original bytes. Beside them, RT Buddy stores signed records (`.eas.json`) and OpenTimestamps proofs (`.eas.json.ots`).

## Exported package

The export is what you put on a USB stick or upload through the Dispute Access Site:

- Numbered, descriptive file names (for example `01-Living-room-carpet-stain-2023-02-02.jpg`)
- A Digital Evidence Details summary in the layout of Form RTB-43 (PDF and HTML)
- A verification appendix and machine-checkable proofs
- No dispute access code

Size limits follow the RTB rules shipped in the app (currently 10 MB per file and 200 MB per video, checked before export).

For the full field-level specification, see [`docs/case-folder-format.md`](https://github.com/loganvolkers/rt-buddy/blob/main/docs/case-folder-format.md) in the repository.
