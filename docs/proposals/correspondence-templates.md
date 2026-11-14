# Letter templates (BC)

The letters RT Buddy fills in now live as data in [`packages/core/templates/bc-letters.2026-1.json`](../../packages/core/templates/bc-letters.2026-1.json). Their sources and licence are set out in [`NOTICE.md`](../../packages/core/templates/NOTICE.md). The first drafts that used to be here have been replaced. Where TRAC has a template letter, RT Buddy uses TRAC's wording with attribution, so that RT Buddy stays aligned with TRAC.

| Id | Letter | Source | Used for | Moves the issue to |
|---|---|---|---|---|
| `trac-repairs-and-maintenance` | Repairs and Maintenance | TRAC (plus an optional sentence about photos) | Repair: first written request | reported |
| `trac-infestation` | Bedbugs and Other Infestations | TRAC | Pests: first written notice | reported |
| `trac-essential-services` | Termination of Essential Services or Facilities | TRAC | Heat, water or another service cut off | reported |
| `trac-landlord-entry` | Landlord Entry Restricted | TRAC | Entry without proper notice (s. 29) | reported |
| `trac-quiet-enjoyment` | Loss of Quiet Enjoyment | TRAC | Noise, disturbance, harassment (s. 28) | reported |
| `trac-emergency-reimbursement` | Reimbursement for Emergency Repairs | TRAC | After an emergency repair the tenant paid for (s. 33) | — |
| `trac-deposit-return` | Return of Security / Pet Damage Deposit | TRAC (one typo fixed) | Forwarding address and deposit (s. 38). A formal notice. | reported |
| `rtb-emergency-message` | Emergency: repair needed now | RT Buddy | Short urgent message after calling the emergency contact | reported |
| `rtb-follow-up` | Follow-up: still not resolved | RT Buddy | No reply, or not fixed | following-up |
| `rtb-final-notice` | Notice: I intend to apply for dispute resolution | RT Buddy, adapted from TRAC | Last letter before applying. A formal notice. | final-notice |
| `rtb-confirm-conversation` | Confirming our conversation | RT Buddy | Turns a call or a chat at the door into a written record | — |
| `rtb-resolved` | Confirming it is fixed | RT Buddy | Closes the record | resolved |
| `rtb-notice-of-proceeding-cover` | Cover letter for the Notice of Dispute Resolution Proceeding | RT Buddy | Goes with the RTB package (s. 89 service only) | served |

## Editing

- Never change TRAC wording silently. Fill blanks with `{{placeholders}}`, and list every other change in the template's `source.changes`.
- `{{#key}}…{{/key}}` is an optional section, kept only when `key` has a value.
- `parseLetters` rejects placeholders that aren't fields, unknown issue types and unbalanced sections, and the core tests run it.
- Copy the file to a new version rather than editing a published one, as with the rules file.
- `checkInDays` on each issue type is RT Buddy's suggested reminder, not a legal deadline.

## Before release

- Ask TRAC for written permission to reuse their letters (see `NOTICE.md`), and invite TRAC to review the RT Buddy letters.
- Have a tenant advocate or lawyer review the whole set, then set `reviewedAt`.
