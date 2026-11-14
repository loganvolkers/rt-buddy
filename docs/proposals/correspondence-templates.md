# Draft correspondence templates (BC)

Status: **draft wording, not reviewed.** These are original drafts for RT Buddy, written from the RTB and TRAC guidance summarised in [correspondence-log.md](correspondence-log.md#rtb-process-and-the-flow-it-suggests). They aren't legal advice, and no lawyer or tenant advocate has reviewed them yet. Before shipping, check every section reference against the [Residential Tenancy Act](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/02078_01) and compare the wording with [TRAC's template letters](https://tenants.bc.ca/?p=5805).

When built, these move to `packages/core/templates/bc-rtb-letters.<version>.json` with `reviewedAt: null` and stable ids, like the rules file.

## Writing rules for every template

- **Facts, dates and a clear request.** No adjectives about the landlord, no threats, no legal argument. The RTB arbitrator will read these.
- **Name the specific problem and where it is.** "Bathroom sink leaks under the cabinet", not "plumbing issues".
- **Ask for a reply by a date**, because "reasonable time" has no fixed number.
- **Mention the photos** and keep the originals in RT Buddy.
- **Say how you're sending it.** For formal notices (C-3, C-4, C-9), use an RTB service method. Text messages are fine for C-1, C-2 and C-6, but aren't valid service for notices.
- Each template has a **short version** (text or WhatsApp, under about 600 characters) and a **full version** (email or printed letter).

Placeholders: `{{tenantName}}`, `{{unitAddress}}`, `{{landlordName}}`, `{{today}}`, `{{issueTitle}}`, `{{issueDetail}}`, `{{location}}`, `{{noticedOn}}`, `{{photoCount}}`, `{{firstReportOn}}`, `{{firstReportBy}}` (e.g. "email"), `{{replyBy}}`, `{{deadline}}`, `{{previousMessages}}` (an automatic list of dates and methods from the log), `{{fileNumber}}`, `{{hearingDate}}`. Optional lines are shown as `[if …]`.

---

## C-1 Report a problem / request a repair

*Stage: Report. Basis: RTA s. 32 (landlord's duty to repair and maintain). Send by: email, text, or letter.*

**Short**

> Hi {{landlordName}}, this is {{tenantName}} at {{unitAddress}}. I'm writing to report a problem that needs repair: {{issueTitle}} ({{location}}). I first noticed it on {{noticedOn}}. {{issueDetail}} I have photos and can send them. Could you let me know by {{replyBy}} when it will be repaired? Thank you.

**Full**

> Subject: Repair request – {{issueTitle}} – {{unitAddress}}
>
> Dear {{landlordName}},
>
> I am writing to ask for a repair at {{unitAddress}}.
>
> **Problem:** {{issueTitle}}
> **Where:** {{location}}
> **First noticed:** {{noticedOn}}
> **Details:** {{issueDetail}}
>
> [if photoCount] I have attached {{photoCount}} photo(s) taken on {{noticedOn}}.
>
> Under section 32 of the Residential Tenancy Act, the landlord is responsible for keeping the rental unit in a reasonable state of repair. Please let me know by {{replyBy}} when the repair will be done, and give me notice before anyone comes into the unit.
>
> [if access] I am usually home {{availability}}. I am happy to arrange access.
>
> Thank you,
> {{tenantName}}
> {{unitAddress}}

---

## C-2 Reminder: not fixed yet

*Stage: Follow up. Send by the same method as C-1, or a more formal one.*

**Short**

> Hi {{landlordName}}, following up on my repair request of {{firstReportOn}} about {{issueTitle}} at {{unitAddress}}. [if noReply] I haven't had a reply yet. [else] It hasn't been fixed yet. It is still {{currentState}}. Please let me know by {{replyBy}} when it will be repaired. Thanks, {{tenantName}}

**Full**

> Subject: Second request – {{issueTitle}} – {{unitAddress}}
>
> Dear {{landlordName}},
>
> On {{firstReportOn}} I asked by {{firstReportBy}} for a repair of {{issueTitle}} at {{unitAddress}}. {{previousMessages}}
>
> [if noReply] I have not received a reply. [else] As of today, {{today}}, the problem has not been fixed. {{currentState}}
>
> [if impact] This is affecting my use of the unit: {{impact}}.
>
> Please confirm in writing by {{replyBy}} the date the repair will be done.
>
> Thank you,
> {{tenantName}}

---

## C-3 Notice of intention to apply for dispute resolution

*Stage: Final notice. This is the "threat of dispute" step, worded as a factual notice. Basis: RTA s. 32 (repairs); the remedies an arbitrator may order (repair order, rent reduction, compensation). **Send by an RTB service method:** hand delivery, registered mail, the mailbox or mail slot, attached to the door, or email **only if** the landlord gave an email for service (RTB-51). The app records the method and shows the deemed-received date.*

**Short** (as a heads-up alongside the formal copy, never instead of it)

> Hi {{landlordName}}, I've sent you a formal letter by {{serviceMethod}} today about {{issueTitle}}, which I first reported on {{firstReportOn}}. If it isn't repaired by {{deadline}}, I plan to apply to the Residential Tenancy Branch for dispute resolution. I'd much rather it just got fixed. {{tenantName}}

**Full**

> Subject: Notice – unresolved repair – {{issueTitle}} – {{unitAddress}}
>
> Dear {{landlordName}},
>
> I have asked for the following repair at {{unitAddress}}:
>
> **Problem:** {{issueTitle}} ({{location}})
> **Requests made:** {{previousMessages}}
>
> As of {{today}}, the repair has not been completed [if noReply]and I have not received a reply[/if].
>
> If the repair is not completed by **{{deadline}}**, I intend to apply to the Residential Tenancy Branch for dispute resolution. I may ask for:
>
> - an order that the repair be made;
> - a reduction in rent until the repair is completed; and
> - compensation for the loss of use of the unit, and recovery of the filing fee.
>
> I would prefer to resolve this without a hearing. If there is a reason for the delay, or you need access to the unit, please contact me in writing before {{deadline}}.
>
> I am delivering this letter by {{serviceMethod}} on {{today}}.
>
> Sincerely,
> {{tenantName}}
> {{unitAddress}}

*In-app note at this step:* "Keep paying your full rent. Deducting rent for repairs without an order, or without following the emergency repair rules exactly, can lead to eviction. Unsure? Call TRAC first."

---

## C-4 Cover letter: Notice of Dispute Resolution Proceeding

*Stage: Serve. The RTB produces the Notice of Dispute Resolution Proceeding package. This letter only goes with it. Serve within **3 days** of the package becoming available (**1 day** for expedited hearings), by an allowed method; registered mail is recommended. Then submit proof of service (RTB-55). The app counts down both.*

> Subject: Residential Tenancy Branch file {{fileNumber}} – Notice of Dispute Resolution Proceeding
>
> Dear {{landlordName}},
>
> I have applied to the Residential Tenancy Branch for dispute resolution about {{issueTitle}} at {{unitAddress}}. The RTB file number is {{fileNumber}}.
>
> Enclosed is the Notice of Dispute Resolution Proceeding package from the Residential Tenancy Branch. It gives the hearing date ({{hearingDate}}), how to join the hearing, and how to respond.
>
> [if evidenceIncluded] My evidence is also enclosed ({{evidenceCount}} items, with a summary and index).
>
> I am still open to resolving this before the hearing. If the repair is completed, please let me know in writing.
>
> {{tenantName}}

---

## C-5 Cover letter: evidence package

*Stage: Evidence. Must reach the RTB **and** the landlord at least **14 days before the hearing**. Goes with the USB stick or printed copy from the existing export. The landlord gets an identical copy.*

> Subject: Evidence – RTB file {{fileNumber}} – hearing {{hearingDate}}
>
> Dear {{landlordName}},
>
> Enclosed is my evidence for the hearing on {{hearingDate}} (RTB file {{fileNumber}}). It contains {{evidenceCount}} numbered items, a Digital Evidence Details summary (RTB-43 layout), and a correspondence log. It is the same set of files I have submitted to the Residential Tenancy Branch.
>
> [if usb] The files are on the enclosed USB drive. A README file explains how to open them.
>
> I am delivering this by {{serviceMethod}} on {{today}}.
>
> {{tenantName}}

---

## C-6 Confirming our conversation

*Any stage. Turns a phone call or doorstep chat into a written record. The RTB suggests written communication for exactly this reason. Send by: text or email, the same day.*

**Short**

> Hi {{landlordName}}, thanks for {{talkedHow}} today ({{callTime}}). To confirm what we discussed: {{summary}}. Please let me know if I've got anything wrong. {{tenantName}}

**Full**

> Subject: Confirming our conversation on {{callDate}} – {{issueTitle}}
>
> Dear {{landlordName}},
>
> Thank you for {{talkedHow}} on {{callDate}} at {{callTime}}. To make sure we have the same understanding, this is what I understood:
>
> - {{point1}}
> - {{point2}}
>
> If any of this is not what you meant, please reply in writing. Otherwise I will go ahead on this basis.
>
> {{tenantName}}

---

## C-7 Landlord entry without proper notice

*Stage: Report. Basis: RTA s. 29 (landlord's right to enter; written notice with the purpose and a reasonable time, unless it's an emergency or the tenant agrees). TRAC's matching letter is "Landlord Entry Restricted". Check the notice period and the time-of-day window in s. 29 before shipping.*

> Subject: Entry to {{unitAddress}} on {{entryDate}}
>
> Dear {{landlordName}},
>
> On {{entryDate}} at about {{entryTime}}, {{whoEntered}} entered my unit at {{unitAddress}}. I did not receive written notice of this entry [if noAgreement]and I did not agree to it at the time[/if]. {{entryDetail}}
>
> Under section 29 of the Residential Tenancy Act, a landlord may enter a rental unit only with the tenant's agreement at the time, after giving written notice that states the purpose and the date and time, or in an emergency. Please give me written notice before any future entry.
>
> {{tenantName}}

---

## C-8 Loss of quiet enjoyment (noise, disturbance, harassment)

*Stage: Report. Basis: RTA s. 28. TRAC's matching letter is "Loss of Quiet Enjoyment". Each new incident should be logged with a date and time. This letter refers to the log rather than repeating it.*

> Subject: Ongoing disturbance – {{unitAddress}}
>
> Dear {{landlordName}},
>
> I am writing about repeated disturbance that is affecting my quiet enjoyment of {{unitAddress}}. Since {{firstIncidentOn}}, {{incidentSummary}}. I have recorded {{incidentCount}} incidents, most recently on {{lastIncidentOn}}.
>
> Under section 28 of the Residential Tenancy Act, a tenant is entitled to quiet enjoyment, including freedom from unreasonable disturbance. Please tell me in writing by {{replyBy}} what steps you will take.
>
> {{tenantName}}

---

## C-9 Forwarding address for the deposit

*Stage: Move-out. The landlord's time limit to return the deposit or apply to keep it starts after the tenancy ends **and** they have the forwarding address **in writing** (RTA s. 38; check the 15-day figure and the double-the-deposit rule before shipping). **Send by an RTB service method** and keep proof. TRAC's matching letter is the deposit-return request.*

> Subject: Forwarding address and return of deposit – {{unitAddress}}
>
> Dear {{landlordName}},
>
> My tenancy at {{unitAddress}} ended on {{tenancyEndDate}}. My forwarding address is:
>
> {{forwardingAddress}}
>
> Please return my security deposit of {{depositAmount}} [if petDeposit]and pet damage deposit of {{petDepositAmount}}[/if], with any interest owed, to this address [if eTransfer]or by e-transfer to {{eTransferEmail}}[/if].
>
> I [if agreed]agreed[else]did not agree[/if] in writing to any deductions.
>
> I am delivering this by {{serviceMethod}} on {{today}}.
>
> {{tenantName}}

---

## C-10 Confirming it's fixed (resolution)

*Stage: Resolved. Closes the record cleanly, which also helps if the problem comes back.*

**Short**

> Hi {{landlordName}}, confirming that {{issueTitle}} was repaired on {{fixedOn}}. Thank you! {{tenantName}}

**Full**

> Subject: Repair completed – {{issueTitle}} – {{unitAddress}}
>
> Dear {{landlordName}},
>
> Thank you. I am confirming that {{issueTitle}}, which I first reported on {{firstReportOn}}, was repaired on {{fixedOn}}. [if partial]Still outstanding: {{outstanding}}.[/if]
>
> {{tenantName}}

---

## Emergency repairs (s. 33)

*Basis: RTA s. 33. Emergency repairs are urgent and necessary for health or safety or to preserve the property. Examples from the Act include major leaks in pipes or the roof, blocked or damaged water or sewer pipes or plumbing fixtures, the primary heating system, damaged locks, and electrical systems (check the full list in s. 33(1)). The tenant may arrange the repair only after calling the landlord's **emergency contact at least twice** and allowing reasonable time. Repayment needs **receipts and a written account**.*

The app flow is **Log call 1 → Log call 2** (time, number, answered or not) **→ C-E1 → photos → (repair arranged) → C-E2 with receipts attached.**

### C-E1 Emergency: urgent repair needed now

> URGENT – {{tenantName}} at {{unitAddress}}. {{issueTitle}}: {{issueDetail}}. This is an emergency repair. I called {{emergencyContact}} at {{call1Time}} and {{call2Time}} today and could not reach anyone. Please call me at {{tenantPhone}} as soon as you get this. [if willArrange] If I can't reach you by {{arrangeAfter}}, I will arrange the emergency repair myself and keep the receipts, as section 33 of the Residential Tenancy Act allows.

### C-E2 Request for reimbursement of emergency repairs

> Subject: Reimbursement for emergency repair – {{unitAddress}}
>
> Dear {{landlordName}},
>
> On {{emergencyDate}}, {{issueTitle}} at {{unitAddress}} needed an emergency repair. I called the emergency contact, {{emergencyContact}}, at {{call1Time}} and {{call2Time}} and [if noAnswer]could not reach anyone[else]{{callOutcome}}[/if]. I sent a message at {{messageTime}}.
>
> I arranged the repair with {{contractor}} on {{repairDate}}. The work done was: {{workDone}}. It cost {{amount}}. The receipts are attached, together with photos from before and after the repair.
>
> Under section 33 of the Residential Tenancy Act, please reimburse me {{amount}} by {{replyBy}}.
>
> {{tenantName}}

---

## Ideas from other apps, applied to the templates

- **Checklist to letter** (JustFix): for the *Repair* issue type, offer a checklist of common problems (no heat, no hot water, leak, mould, pests, broken appliance, lock or door, window, electrical, smoke alarm). Picking items fills in `{{issueTitle}}` and suggests the urgency, which sets the default reminder.
- **Auto-filled history:** `{{previousMessages}}` comes from the correspondence log ("email on 3 Nov; text on 10 Nov; no reply"), so later letters always carry the dates of earlier requests.
- **Tone check:** before sending, warn if the text contains words that tend to backfire at a hearing (insults, ALL CAPS, threats outside the RTB process). Make this a simple local word list, not AI.
