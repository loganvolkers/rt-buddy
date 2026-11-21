---
title: Getting started
description: Install the Android preview or the command-line tool and create your first case.
order: 1
---

## What you need

- A phone or computer you control.
- For Android: a preview APK (EAS or CI artifact) while the Play listing is not live.
- For the CLI: [Node.js](https://nodejs.org/) 22 or newer and [pnpm](https://pnpm.io/) 10.

RT Buddy is **local-first**. Evidence stays on your device unless you export a package or backup and choose where to send it.

## Android preview

1. Build or download a preview APK (see [Download](https://rtbuddy.ca/download)).
2. Install it on your phone (you may need to allow installs from that source).
3. Open RT Buddy, create a case, and add photos or notes.
4. When you are ready, stamp timestamps and export a package for USB or the [Dispute Access Site](https://dispute.rtb.gov.bc.ca/).

The app package name is `ca.rtbuddy`.

## Command-line tool

From a clone of the repository:

```bash
pnpm install
pnpm --filter @rt-buddy/cli build
alias rtb="node $PWD/apps/cli/dist/rtb.cjs"
```

Create a case from a folder of files:

```bash
rtb case new "Heat not working" --dir ~/rtb/heat --file-number 910001234
rtb -C ~/rtb/heat add ~/Pictures/heater-photos
rtb -C ~/rtb/heat describe 1 --title "Thermostat at 14 °C" \
  --description "Living room thermostat at 14 °C at 8 pm." \
  --significance "Shows the unit was below a reasonable temperature."
rtb -C ~/rtb/heat stamp
```

After Bitcoin confirms the timestamps (often a few hours):

```bash
rtb -C ~/rtb/heat upgrade
rtb -C ~/rtb/heat check
rtb -C ~/rtb/heat export --zip
```

More detail: [CLI](https://rtbuddy.ca/docs/cli).

## Not legal advice

RT Buddy helps you follow the Residential Tenancy Branch evidence procedure. It does not give legal advice. For help with your situation, contact [TRAC](https://tenants.bc.ca/) or a lawyer.
