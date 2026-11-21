# Security policy

## Supported versions

Security fixes are applied on the default branch (`main`). There are no long-lived release branches yet.

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security problems.

Email the maintainer at the address on the [GitHub profile](https://github.com/loganvolkers) for `loganvolkers`, or use [GitHub private vulnerability reporting](https://github.com/loganvolkers/rt-buddy/security/advisories/new) if it is enabled for this repository.

Include enough detail to reproduce the issue (steps, affected component, impact). Do not attach real tenancy evidence, RTB file numbers, dispute access codes, passphrases, or signing keys — use synthetic fixtures.

## Scope notes

RT Buddy is local-first: case data and keys stay on the device unless the user exports a package. Reports that involve cloud services this repo does not operate (Expo EAS, GitHub Actions, Cloudflare Pages) should also be filed with those providers when appropriate.
