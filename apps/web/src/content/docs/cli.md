---
title: CLI
description: Build evidence packages from a folder with the rtb command.
order: 4
---

The CLI is the same core library as the Android app, wrapped for a computer.

## Install

```bash
pnpm install
pnpm --filter @rt-buddy/cli build
alias rtb="node $PWD/apps/cli/dist/rtb.cjs"
```

`ffmpeg` is optional; it is used by `rtb fit` to compress or split oversized files.

## Common commands

| Command | Purpose |
| --- | --- |
| `rtb case new` | Create a case folder |
| `rtb add` | Add files as evidence |
| `rtb note` | Add a written note |
| `rtb describe` | Title, description, significance, time codes |
| `rtb stamp` / `rtb upgrade` | Submit and confirm OpenTimestamps |
| `rtb check` | Run RTB package checks |
| `rtb export` | Write a folder or zip for USB / upload |
| `rtb verify` | Check proofs in a package |
| `rtb fit` | Compress or split oversized media |
| `rtb case backup` / `import` | Portable encrypted backups |

Run `rtb help <command>` for details. Set `RTB_PASSPHRASE` to avoid the passphrase prompt in scripts.

## Photos and capture dates

RT Buddy reads the EXIF date from JPEGs when present, and falls back to the file date.
