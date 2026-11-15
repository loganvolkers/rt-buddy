# @rt-buddy/cli

`rtb` is the command-line version of [RT Buddy](https://rtbuddy.ca). It helps tenants in British Columbia turn a folder of photos, videos, recordings and documents into an evidence package for a [Residential Tenancy Branch](https://www2.gov.bc.ca/gov/content/housing-tenancy/residential-tenancies) (RTB) dispute.

For each file it keeps the original and its SHA-256 fingerprint. It signs a record of the fingerprint, the capture time and your description, and timestamps that record with [OpenTimestamps](https://opentimestamps.org). The package it builds follows the RTB's evidence rules: numbered, descriptive file names, size checks, a summary in the layout of Form RTB-43, and an appendix explaining how anyone can check the proofs without RT Buddy.

> RT Buddy helps you follow the RTB's evidence procedure. It does not give legal advice. For help with your situation, contact the [Tenant Resource & Advisory Centre (TRAC)](https://tenants.bc.ca/) or a lawyer.

## Install

Requires Node.js 22 or newer. `ffmpeg` is optional (for `rtb fit`).

```bash
npm install --global @rt-buddy/cli
```

## Use

```bash
rtb case new "Heat not working" --dir ~/rtb/heat --file-number 910001234
rtb -C ~/rtb/heat add ~/Pictures/heater-photos
rtb -C ~/rtb/heat list
rtb -C ~/rtb/heat describe 1 --title "Thermostat reading 14 degrees" \
  --description "Living room thermostat at 14 °C at 8 pm." \
  --significance "Shows the unit was below a reasonable temperature."
rtb -C ~/rtb/heat stamp
```

A few hours later, once Bitcoin has confirmed the timestamps:

```bash
rtb -C ~/rtb/heat upgrade
rtb -C ~/rtb/heat check
rtb -C ~/rtb/heat export --zip
```

Other commands: `note`, `reattest`, `move`, `remove`, `verify`, `fit`, `case show`, `case rtb-details`, `case backup`, `case import`. Run `rtb help <command>` for details. Set `RTB_PASSPHRASE` to skip the passphrase prompt in scripts.

## Privacy

No accounts, no servers, no analytics. Your evidence stays in the case folder on your computer. The only network calls are `rtb stamp` and `rtb upgrade`, which send SHA-256 fingerprints (mixed with a random value first) to public OpenTimestamps calendar servers. A fingerprint reveals nothing about a file's contents.

## Licence

MIT. Release notes are in [CHANGELOG.md](CHANGELOG.md).
