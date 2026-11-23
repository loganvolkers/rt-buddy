# Proposal: start with RT Buddy, log every message, escalate only if needed

Status: **phase 1 built** (2026-11-14, branch `claude/landlord-correspondence-logging-tpqxia`). Research done 2026-11-14. Letters: [correspondence-templates.md](correspondence-templates.md).

## What phase 1 built, and what changed from this proposal

- **Something's wrong** on the home screen starts a case from a problem (`issue` in `case.json`). The case screen shows the stage and the one next step.
- **Letters are TRAC's.** Where TRAC has a template letter, RT Buddy uses TRAC's wording with attribution (`packages/core/templates/`, see `NOTICE.md`). RT Buddy wrote only the steps TRAC has no template for. Written permission from TRAC is still to be requested.
- **Sending:** email (`mailto:`), text (`smsto:`), the share sheet, or a PDF to print. A signed copy is saved first (`draft-sent`), and the case then asks "did it go out?" and accepts a screenshot as proof. Email with photo attachments (a native module) is still to do.
- **Receiving:** a share target through `expo-sharing` (text, images, video, audio, PDF, `.eml`, zip). Imports go straight into the vault, then `clearSharedPayloads()` runs.
- **Log a message** and **Log a phone call**, including counting calls to the emergency contact (s. 33).
- **Formal notices** offer only the delivery methods the Act allows and show the deemed-receipt date (rules 2026.2 `service`).
- **Correspondence log** in the evidence package (`00-Correspondence-Log.pdf/.html`).
- **Reminders are in the app, not notifications.** `expo-notifications` would add Google's proprietary Firebase Messaging library and new permissions, against the F-Droid and no-proprietary-dependencies goal. Due check-ins show on the case list and the case. A small `AlarmManager` module is the option if notifications are needed later.
- **Corrections from checking the sources:**
  - The dispute resolution package (RTA s. 89(1)) can be served only by hand (to the landlord or their agent), by registered mail, or by email to an address for service. It can't go by ordinary mail, the door or the mailbox.
  - The facts below that were marked "from memory" (s. 90 deemed receipt; s. 29, s. 33 and s. 38 wording; the respondent's 7-day evidence deadline) were checked against BC Laws and gov.bc.ca on 2026-11-14 and are correct.
- **Not yet:** app shortcuts, the text-selection menu, `.eml` and WhatsApp parsing, SMS Backup & Restore import, OCR (phases 2 and 3 below).

## Goal

When something goes wrong in a tenancy, RT Buddy should be the first app the tenant opens. It should make three things quick:

1. **Capture** the problem: photos, video, a note, the time.
2. **Tell the landlord in writing**, using wording that fits the RTB process, and keep a signed copy of what was sent.
3. **Log every reply.** Getting a message from Gmail, Messages or WhatsApp into the case should take one share.

If the problem is fixed, the tenant marks it resolved and they have a clean record. If it isn't, the same case goes on to a dispute application, and its correspondence log is already in RTB evidence form.

Today a case starts at the dispute stage ("Your evidence for the tenancy branch"). This proposal adds the stages before that.

## What other apps do

| App | What it does | What RT Buddy should take from it |
|---|---|---|
| [OurFamilyWizard](https://www.ourfamilywizard.com/practitioners/judges), [TalkingParents](https://legal.talkingparents.com/unalterable-records) (co-parenting) | Both parties message inside the platform. Messages can't be edited or deleted. They're timestamped when sent and when first read. The apps export PDF records with a unique code that courts read routinely. | The **report** is what people value: a chronological, numbered log that can't be altered. RT Buddy can't put the landlord on a platform, but it can make the same kind of log from messages the tenant brings in, with signatures and timestamps as the "can't be altered" part. |
| [JustFix Letter of Complaint](https://app.justfix.org/en/loc) (NYC tenants) | The tenant ticks repairs off a checklist. A letter template reviewed by lawyers turns the list into a letter, JustFix mails it by certified mail, and **texts the tenant a few weeks later** to ask how things are going. | A **checklist that becomes a letter**, plus a **built-in follow-up reminder**. These are the two most useful ideas here. |
| [ProofMode](https://guardianproject.info/2017/02/24/combating-fake-news-with-a-smartphone-proof-mode/) (Guardian Project / WITNESS) | Signs media at capture. Adds a **"Share Proof" entry to the Android share sheet** in Gallery and Photos. | The share sheet is the right place to bring things in from other apps. RT Buddy should sign at the moment of import, as ProofMode signs at capture. |
| SnapProof, DwellProof, Tenant Trace | Photos with timestamps and location, and a chronological PDF report. Usually cloud based. | Confirms demand for "timestamped photos in a dated PDF". RT Buddy already does this better and locally. Those apps don't cover correspondence. |
| SMS-to-email forwarders (iOS) | Forward texts from one number to an evidence inbox in the background ([example](https://sms2email-app.pages.dev/use-cases/legal/how-to-save-landlord-text-messages-as-evidence/)). | Not possible on Android without being the default SMS app (Play restricts `READ_SMS`), and it needs a server. **Rejected.** |
| Landlord portals (TurboTenant, Rentec, Lendlord) | Message history inside the landlord's platform, which the landlord can export. | The tenant can save or print the portal thread as a PDF and share it into RT Buddy. That should be a supported route, not a separate integration. |

Search results agree that a **screenshot alone is weak evidence** ([Avail](https://www.avail.com/education/articles/why-texting-your-tenants-could-be-a-costly-mistake), [Decipher](https://deciphertools.com/blog/documenting-text-messages-for-legal-evidence-or-court/)). Exports that keep the thread structure are better, such as WhatsApp's "Export chat", a PDF from Gmail's Print, or an `.eml` file. So RT Buddy should accept screenshots, because that's what people have, but steer people toward the stronger format where one exists, and sign whatever arrives the moment it arrives.

## How messages get into RT Buddy (Android)

The routes are listed in order of value per unit of work.

### 1. Share sheet target (do first)

**`expo-sharing` 58 can already receive shares.** It is in `apps/mobile/package.json`. I checked the installed 58.0.23 package, which has `useIncomingShare()`, `getResolvedSharedPayloadsAsync()` and `clearSharedPayloads()`. They're marked `@experimental`. A config plugin adds `SEND` and `SEND_MULTIPLE` intent filters to the main activity:

```jsonc
// app.json → expo.plugins
["expo-sharing", { "android": {
  "enabled": true,
  "singleShareMimeTypes":   ["text/plain", "image/*", "video/*", "audio/*", "application/pdf", "message/rfc822", "application/zip"],
  "multipleShareMimeTypes": ["image/*", "video/*", "audio/*", "text/plain", "application/pdf", "*/*"]
}}]
```

How it works: on a share, the native side rewrites the intent to `<scheme>://expo-sharing`, so **`app.json` needs a `scheme`** (for example `rtbuddy`), and React Navigation's `linking` sends that URL to a new `ShareInto` screen. Shared files are copied to `cacheDir/expo-sharing/` and deleted after 24 hours.

**Privacy gotcha:** that cache copy is **plaintext outside the vault**. The `ShareInto` screen must import into the vault right away (through the existing `importFile`, which hashes as it writes), then call `clearSharedPayloads()`. It should also clear on cancel, and when the app starts with leftover payloads. No storage permission is needed, because the sender grants a URI permission. That fits the `blockedPermissions` list.

What each common app sends:

| Source | What the tenant does | What arrives | What RT Buddy does with it |
|---|---|---|---|
| Any app, screenshot | Screenshot preview → Share. Pixel and Samsung "Capture more" makes a scrolling screenshot of a whole thread. | `image/png` | Item kind `screenshot`. Capture time comes from the `Screenshot_YYYYMMDD-HHMMSS` file name if there is one, otherwise the import time. |
| Gmail | ⋮ → **Print** → Save as PDF → share | `application/pdf` | Best Gmail route, because it keeps headers, date and thread. Kind `document`. |
| Gmail / Outlook | Select text → Share | `text/plain` | Becomes a message. The tenant confirms sender and date. |
| Thunderbird for Android, FairEmail | Share or export the message | `message/rfc822` (`.eml`) | Strongest email format. Parse `From`, `To`, `Date` and `Subject` into the log. The original `.eml` stays as the evidence file. |
| Google Messages / Samsung Messages | Long-press a message → Share | `text/plain` (one message) | Becomes a message. For whole threads, take a scrolling screenshot, or ⋮ → Print conversation → PDF where the phone offers it. |
| WhatsApp | Chat → ⋮ → More → **Export chat** → RT Buddy | `.txt`, plus media through `SEND_MULTIPLE` or a `.zip` | Store the export as the original. Parse each line into the log as a derived view. The line format depends on the phone's language, so the parser must accept that and fall back to "one document". |
| Voicemail, call recorder | Share the audio file | `audio/*` | Item kind `audio`, with the existing time codes. |
| Landlord portal or PDF letter | Share or download → share | `application/pdf` | Kind `document`. |

The share flow takes about four taps. The sheet asks "Add to which issue?" and lists recent cases first, with **Start a new issue** at the bottom. Next it asks who it's from (Landlord or property manager / Me to landlord / Someone else). The tenant confirms the date, which RT Buddy has pre-filled from what it could read. Tapping Save signs and timestamps the item, which is the step that already exists.

### 2. Log a call or a conversation (do first, no platform work)

Many landlords phone. RT Buddy can't read the call log (`READ_CALL_LOG` is restricted on Play, and asking for it would hurt trust), so add a quick **Log a call** form with who, when, how long, answered or not, and what was said. Then offer the **"Confirming our conversation"** template (C-6), which turns a phone call into a written record. The same form counts the **two attempts to reach the emergency contact** that RTA s. 33(3) needs before a tenant may arrange an emergency repair. A screenshot of the dialer's recent calls makes a good attachment.

### 3. Send from RT Buddy, keep a signed copy

The tenant picks a template, fills in the blanks (most are pre-filled from the case), and picks how to send:

- **Email:** `mailto:` with `subject` and `body` through `Linking.openURL`, for text only. Photo attachments need `ACTION_SEND_MULTIPLE` with `EXTRA_EMAIL`, `EXTRA_SUBJECT`, `EXTRA_TEXT` and `EXTRA_STREAM`. `expo-sharing`'s `shareAsync` takes one file and no text, so that needs a small Kotlin Expo module (about 80 lines) or `react-native-share`. It would copy the selected photos out of the vault into a cache folder, serve them through a FileProvider, and delete them when the tenant returns to RT Buddy.
- **Text message:** `smsto:<number>?body=…`.
- **WhatsApp or other apps:** React Native `Share.share({ message })`.
- **Paper:** export a PDF letter (the existing PDF code) to print, or for the tenant to deliver or mail.

**Before** handing off, RT Buddy signs the exact text as a `message` item with `status: "draft-sent"`. That shows what was written and when. It doesn't show that the message was sent or received. When the tenant comes back (`AppState` → active), RT Buddy asks **"Did it send?"** and offers to attach proof: a share or screenshot of the sent message, a registered mail receipt, or a photo of the letter on the door. That proof is a separate signed item linked to the draft.

### 4. Quick ways in (later)

- **App shortcuts** (long-press the icon): *Something's wrong*, *Log a message*, *Log a call*, *Take a photo*. Use `expo-quick-actions` or a small config plugin. No permissions needed.
- **Text selection menu** (`ACTION_PROCESS_TEXT`): select text in any app → ⋮ → **RT Buddy**. Needs a config plugin for a second intent filter. It's a useful extra for people who never find the share button.
- **Quick Settings tile** or home screen widget for *Log a message*. More native work, so leave it until later.

### 5. Bulk history import (later)

- The **SMS Backup & Restore** XML export, a widely used free app: pick the file with the document picker, filter by the landlord's number, and import the thread as one document plus parsed log entries.
- **WhatsApp** full export, as above.
- **Google Takeout** doesn't cover Google Messages SMS, so don't build for it.

### 6. Reading text from screenshots (later)

On-device OCR (ML Kit text recognition through an Expo module such as `expo-mlkit-ocr`, with the model **bundled**, not the Play Services version that downloads it) makes screenshots searchable and lets the log show a text preview. The OCR text is derived metadata. The screenshot stays the evidence. This fits the architecture's "on-device AI, later milestone" note.

### Rejected

- **A forwarding email address** (TripIt style): needs a server that holds tenants' mail. That breaks "no servers".
- **Reading SMS or notifications automatically**: needs `READ_SMS` or a notification listener. Both are invasive and restricted on Play, and they would read far more than the landlord thread.
- **Screenshot detection**: Android 14's `ScreenCaptureCallback` only reports screenshots of RT Buddy's own screens.

## RTB process and the flow it suggests

What I could confirm, from gov.bc.ca, TRAC and Clicklaw pages as they appear in search results (the hosts themselves were blocked here, so **every point needs checking against the source before release**):

- Tenants **must request repairs in writing**, by email, letter or text. The request should describe the problem and give the landlord **a reasonable amount of time**, and the tenant should keep a copy ([gov.bc.ca repairs](https://www2.gov.bc.ca/gov/content/housing-tenancy/residential-tenancies/during-a-tenancy/repairs-and-maintenance)). The RTB sets no fixed number of days.
- The RTB **recommends email or text for everyday communication**, because it leaves a record. **Notices can't be served by text**, and email counts as service only if the person gave that email address for service, usually on **form RTB-51** ([communication](https://www2.gov.bc.ca/gov/content/housing-tenancy/residential-tenancies/during-a-tenancy/communication), [RTB-55](https://www2.gov.bc.ca/assets/gov/housing-and-tenancy/residential-tenancies/forms/rtb55.pdf)). An email served that way is **deemed received on the 3rd day** (Residential Tenancy Regulation s. 44).
- **Emergency repairs** (s. 33) cover urgent problems that are necessary for health or safety, or for preserving the property: major pipe or roof leaks, blocked plumbing, the main heating system, damaged locks, electrical systems. The tenant may arrange the repair only after **calling the emergency contact at least twice** and giving reasonable time. To be repaid they need **receipts and a written account** ([Clicklaw](https://wiki.clicklaw.bc.ca/index.php/Repairs_and_Services_When_Renting)). TRAC has a *Reimbursement for Emergency Repairs* letter.
- **Don't withhold rent.** Deducting rent without following s. 33 exactly can lead to eviction for non-payment ([Clicklaw](https://www.clicklaw.bc.ca/common-questions/my-landlord-hasnt-carried-out-repairs-can-i-stop-paying-rent)). The app should say this at the escalation step.
- **Dispute resolution:** apply online for a repair order, a rent reduction until the work is done, and compensation. The fee is **$100** and can be waived ([apply](https://www2.gov.bc.ca/gov/content/housing-tenancy/residential-tenancies/solving-problems/tenancy-dispute-resolution/participatory-process/complete-and-file-application)). The tenant must **serve the Notice of Dispute Resolution Proceeding package within 3 days** of it becoming available, using registered mail or another method on the list, **and submit proof of service (RTB-55)** ([serve](https://www2.gov.bc.ca/gov/content/housing-tenancy/residential-tenancies/solving-problems/tenancy-dispute-resolution/participatory-process/serve-notice-for-dispute-resolution)). TRAC's factsheet says to do that within 2 days of serving. Evidence must reach the RTB and the landlord **at least 14 days before the hearing** ([TRAC DR factsheet](https://tenants.bc.ca/wp-content/uploads/2025/12/DR-Application-Process-Factsheet_013_25.11.18.pdf)). **Expedited hearings** allow only **1 day** to serve.
- TRAC's template letter collection ([tenants.bc.ca template letters](https://tenants.bc.ca/?p=5805)) includes *Repairs and Maintenance*, *Reimbursement for Emergency Repairs*, *Loss of Quiet Enjoyment*, *Landlord Entry Restricted* and a deposit-return request. TRAC says the letters can be edited.

From memory and **not verified** in this session, so check before relying on any of it: deemed receipt for documents under RTA s. 90 (mail: 5th day; attached to the door or left in the mailbox or mail slot: 3rd day; handed over: immediately); s. 29 entry rules (written notice at least 24 hours ahead, stating the purpose, between 8 a.m. and 9 p.m.); s. 38 deposit return (15 days after the later of the end of the tenancy and getting the **forwarding address in writing**, or the landlord may owe double); s. 60 (apply within 2 years of the end of the tenancy); the respondent's evidence deadline.

### Suggested stages

Each stage has a template and a reminder. The tenant can skip a stage, go back, or mark the issue resolved at any point.

```
 ①  Capture       photos · video · note          "Something's wrong" → pick issue type
 ②  Report        C-1 Repair request (or C-7 entry, C-8 quiet enjoyment, C-9 forwarding address)
       │          reminder: check in after N days (tenant picks; defaults by urgency)
 ③  Follow up     C-2 Reminder: still not fixed
       │          reminder again
 ④  Final notice  C-3 Notice of intention to apply for dispute resolution
       │          sent by an RTB service method · deadline date · deemed-received date shown
 ⑤  Apply         link to the RTB online application · save file number (existing RTB details screen)
 ⑥  Serve         C-4 cover letter with the Notice of DR Proceeding package · 3-day countdown · RTB-55 reminder
 ⑦  Evidence      existing export package + correspondence log · C-5 cover letter · "14 days before hearing" countdown
 ⑧  Hearing / Resolved
 ↳  Emergency     Log call ×2 → C-E1 emergency text → (repair done) → C-E2 reimbursement request with receipts
 ✓  Resolved      C-10 Confirming the repair is done → case closed (kept, not deleted)
```

**Default check-in reminders are prompts, not legal deadlines.** Suggested starting values the tenant can change: emergency, same day; essential service out (heat, hot water, fridge, toilet), 2 days; ordinary repair, 7 days. Every screen that shows a reminder should say "The law says 'reasonable time'. TRAC can help you decide what's reasonable for your problem."

~~Reminders use `expo-notifications` local notifications.~~ Built differently: reminders show in the app, because `expo-notifications` brings in Firebase Messaging (see the top of this document).

## Screens

- **Home:** a big **Something's wrong** button above "Your cases". Each case card shows its stage ("Waiting for landlord · check in Thu") instead of only "ready for the RTB".
- **New issue:** pick an issue type from icon tiles (Repair, Emergency, Landlord entered, Noise or disturbance, Deposit, Services cut off, Other). Write a one-line title and an optional location in the home. Take the photos and write the note right away (existing capture screens). Then go to **Tell your landlord**.
- **My tenancy** (once per case, reusable): tenant name, unit address, landlord or agent name, their phone and email, **whether they gave an email for service (RTB-51)**, emergency contact, and tenancy start date. Store it in `secrets.enc.json` next to the RTB file number, because it's personal data.
- **Tell your landlord:** a template preview with the blanks filled in and editable, tick boxes for which photos to attach, and the send method. Short text-message versions sit next to the full letter.
- **Case timeline:** one chronological list. Messages appear as chat-style bubbles (to the landlord on the right, from the landlord on the left), and calls, photos and notes appear between them. The next step sits at the top ("No reply for 8 days. Send a reminder?").
- **Escalate:** "Open a dispute". It explains the stages, shows the don't-withhold-rent warning, links to TRAC and the RTB, and then sets the case to the `applied` stage and asks for the file number.

## Data model (additive to `rt-buddy/case` v1)

Optional fields only, so older readers and the CLI keep working. Document them in `case-folder-format.md` when built.

```ts
// case.json
issue?: {
  type: 'repair' | 'emergency-repair' | 'entry' | 'quiet-enjoyment' | 'deposit' | 'services' | 'other';
  startedAt: string;
  stage: 'capture' | 'reported' | 'following-up' | 'final-notice' | 'applied' | 'served' | 'evidence' | 'hearing' | 'resolved';
  stageHistory: { stage: string; at: string }[];
  reminders: { id: string; due: string; label: string; done?: boolean }[];
};

// on an item
correspondence?: {
  direction: 'to-landlord' | 'from-landlord' | 'other';
  channel: 'email' | 'text' | 'whatsapp' | 'call' | 'in-person' | 'letter' | 'portal' | 'other';
  counterpart: string;            // "Landlord", "Property manager", as the tenant names them
  at: string;                     // when it was sent or received (tenant-confirmed), not the import time
  status: 'draft-sent' | 'sent' | 'received' | 'call-answered' | 'call-unanswered';
  template?: { id: string; version: string };
  serviceMethod?: string;         // when sent as formal service: 'in-person' | 'registered-mail' | 'email-for-service' | ...
  deemedReceivedAt?: string;      // computed from rules JSON
  proofOf?: string;               // item id of the draft this item proves was sent
  inReplyTo?: string;             // item id
};
```

The message text goes in the **evidence file itself** (`originals/<id>/message.txt` or the shared file). Then it's hashed, signed and stamped like everything else. The signed `description` stays `title — description`, so the EAS schema doesn't change.

**Rules and templates as data**, following "Procedure, not advice": add a `service` section to `packages/core/rules/bc-rtb.<next>.json` (methods and deemed-receipt days), and put templates in `packages/core/templates/bc-letters.<version>.json`, each with `id`, `version`, `reviewedAt: null`, sources, channel variants and placeholders. Core renders them. The UI never hard-codes legal wording.

**Package:** add `00-Correspondence-Log.pdf|.html` beside the RTB-43 summary. It's a numbered, chronological table (date, direction, channel, summary, evidence number), like the OFW or TalkingParents report, and each message stays its own numbered evidence file.

## README privacy table, new rows

| | Leaves your device? |
|---|---|
| Messages you send to your landlord | Only through your own email, text or chat app, when you tap Send there. RT Buddy keeps a signed copy. |
| Photos attached to a message | A temporary decrypted copy is handed to your email app and deleted when you come back. |
| Things you share into RT Buddy | Android hands RT Buddy a temporary copy. RT Buddy moves it into the encrypted vault and deletes the copy right away. |
| Reminders | Local notifications on this phone. No server. |

## Phases

1. **Smallest useful slice:** the *Something's wrong* entry, issue type and stages, *My tenancy*, the share sheet target (images, PDF, text) with import and immediate cache clearing, *Log a message* and *Log a call*, templates C-1 to C-3 and C-6 as text through `mailto:`, `smsto:` and `Share.share`, local reminders, and the correspondence log in the package.
2. Email with photo attachments (native module), `.eml` and WhatsApp parsers, the rest of the templates, deemed-receipt dates from the rules JSON, the 3-day and 14-day countdowns, app shortcuts.
3. SMS Backup & Restore import, `PROCESS_TEXT`, OCR, a Quick Settings tile, and on-device AI drafting of the "why it matters" text.

Each phase changes visible text on shared screens (Cases, Case), so per `AGENTS.md`: claim the area on the board, run `pnpm check:flows`, and update the flows in the same commit.

## Open questions for the owner

1. **Template review:** ask TRAC whether we may adapt their letters, or have someone review ours against the RTA. Until then, `reviewedAt: null` and a visible "draft wording" note.
2. **One case per issue**, or one tenancy holding several issues? This proposal assumes one case per issue (as now), with *My tenancy* copied into new cases.
3. **Network allowlist:** gov.bc.ca and tenants.bc.ca were unreachable here, as before (`reviewedAt` is null in the rules file for the same reason). A human or a session with access should check every legal point marked above.

## Release checklist (manual)

Automated: `pnpm check` (core, screen and unit tests, flow selectors), the Android workflow (including `problem-and-reply` and `share-text-into` on an emulator), and Storybook (render, axe, screenshots). Before releasing, also:

1. **TRAC wording:** run `node scripts/check-trac-letters.mjs`. In a proxied environment, set `NODE_USE_ENV_PROXY=1`. Every letter should show ✓.
2. **TRAC permission:** sent and recorded in `packages/core/templates/NOTICE.md` (draft: `trac-permission-request.md`).
3. **Content review:** a tenant advocate or lawyer has read every letter and the in-app guidance; set `reviewedAt` in the letters and rules files.
4. **Sharing on a real phone** (the emulator flow covers text only):
   - Gmail: ⋮ → Print → Save as PDF → Share → RT Buddy. The PDF arrives as a document.
   - Google Messages: long-press a message → Share → RT Buddy. The text arrives as a message.
   - WhatsApp: chat → ⋮ → More → Export chat, with and without media. The `.txt` and media arrive and the channel shows WhatsApp.
   - A screenshot from the screenshot preview → Share. The time comes from the file name.
   - Close RT Buddy from the share screen without saving, open it again, and check nothing is left over.
5. **Sending on a real phone:** email opens with the subject and the letter; a text opens the SMS app with the short version; "Print or deliver it myself" opens the share sheet with a PDF that prints.
6. **Screenshots:** after the last UI change, add the `update-screenshots` label on the PR and review the new images.
