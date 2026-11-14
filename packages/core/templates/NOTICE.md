# Letter templates: sources and licence

`bc-letters.<version>.json` holds two kinds of wording.

## TRAC template letters (`source.org: "trac"`)

The letters whose `source.org` is `"trac"` reproduce the template letters published by the **Tenant Resource & Advisory Centre (TRAC)** at <https://tenants.bc.ca/resources/template-letters/>. They were retrieved on 2026-11-14 from the `.docx` files linked in each template's `source.url`.

- © Tenant Resource & Advisory Centre. This wording is **not** covered by RT Buddy's MIT licence.
- RT Buddy uses it **with attribution**. The app names TRAC and links to the original letter wherever a TRAC letter is shown, and in the correspondence log of an evidence package.
- TRAC's "Insert …" blanks are replaced by `{{placeholders}}`. Every other change is listed in that template's `source.changes`. Keep the text as TRAC published it, so that TRAC can recognise and update its own letters.
- TRAC's disclaimer applies: *"Since these letters can be edited, TRAC is not responsible for any consequences that arise from their use."*
- **Open item:** TRAC's site gives no explicit licence for reuse. Written permission from TRAC is still to be requested, and that conversation fits the plan to offer RT Buddy to TRAC. If TRAC asks for the wording to be removed or changed, do that first.

## RT Buddy wording (`source.org: "rt-buddy"`)

Letters for steps TRAC has no template for (follow-up, notice of intention to apply, confirming a conversation, confirming a repair, the emergency message, the cover letter for the Notice of Dispute Resolution Proceeding) are RT Buddy's own. They are MIT licensed and written to match the tone and structure of TRAC's letters. `rtb-final-notice` adapts a paragraph from TRAC's *Termination of Essential Services or Facilities* letter and says so in `source.adaptedFrom`. TRAC has not reviewed these.

## Checking

The Residential Tenancy Act sections that the letters quote (ss. 27, 28, 29, 32, 33 and 38) were compared with the Act on BC Laws on 2026-11-14 and match. The RTB phone numbers were checked against the RTB contact page the same day. `reviewedAt` stays `null` until a tenant advocate or lawyer has reviewed the whole set.
