# Draft: asking TRAC for permission to use its template letters

Status: **draft for the owner to edit and send.** Nothing has been sent. TRAC's contact details are on <https://tenants.bc.ca/contact/>.

---

**Subject:** Permission to include TRAC's template letters in RT Buddy, a free tenant evidence app

Hello TRAC team,

I'm [name], and I'm building **RT Buddy**, a free, open-source Android app for tenants in British Columbia. It helps tenants record a problem from the start (photos, notes, every message with the landlord), make that evidence tamper-evident, and, if it comes to that, prepare an evidence package for the Residential Tenancy Branch. It has no accounts, servers or tracking, and everything stays on the tenant's phone.

TRAC encourages tenants to put things in writing, and your template letters are the best starting point we know of. We would like your permission to include seven of them in the app:

- Repairs and Maintenance
- Bedbugs and Other Infestations
- Termination of Essential Services or Facilities
- Landlord Entry Restricted
- Loss of Quiet Enjoyment
- Reimbursement for Emergency Repairs
- Return of Security / Pet Damage Deposit

How we use them:

- **Your wording, unchanged.** The app fills in the "Insert…" blanks from the tenant's case. We made two small changes, both listed in the app's source: an optional sentence saying photos are attached, and a typo fix ("The letter serves" to "This letter serves"). We will change or remove anything you ask.
- **Credit and your disclaimer.** Every TRAC letter in the app says it is TRAC's wording, links to your template letters page, and shows your disclaimer ("Since these letters can be edited, TRAC is not responsible for any consequences that arise from their use."). The app also points tenants to the TRAC Tenant Infoline.
- **Kept up to date.** We have a check that compares our copies with the letters on your website and tells us when you update one.
- **Not part of our open-source licence.** The app's code is MIT licensed, but we mark your letters as © TRAC, used with permission.

For the steps you don't have a template for, we wrote short letters in the same style: a follow-up, a notice that the tenant intends to apply for dispute resolution, confirming a phone conversation, confirming a repair is done, and a cover letter for serving the Notice of Dispute Resolution Proceeding. We would be very grateful if someone at TRAC could review them. We would rather they were right than ours.

Longer term, we would like to talk with you about whether TRAC would want to take on RT Buddy as a TRAC resource, so that it stays aligned with your advice.

Could you let us know whether we may use the letters this way, and whether you would like any changes? A preview build is available if you'd like to try it.

Thank you for the work you do for BC tenants.

[name]
[how to reach you]
RT Buddy — [repository or website link]

---

## After TRAC replies

- **Yes:** record the permission (date, who, and any conditions) in `packages/core/templates/NOTICE.md`, and change "used with attribution" to "used with permission" in the `sources.trac.attribution` field of the letters file.
- **Changes requested:** make them, list each in that template's `source.changes`, and re-run `node scripts/check-trac-letters.mjs`.
- **No:** remove the `trac-*` templates and point tenants to TRAC's template letters page instead.
