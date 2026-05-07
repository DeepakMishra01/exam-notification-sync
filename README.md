# Exam Notification Sync

A Google Apps Script that copies exam-notification PDFs from the **WISE Partner** shared drive into the **Assessment & Certification** shared drive, organising them under `Exam Notices/[Session]/EP_[PartnerCode]_[Month'Year]/`.

## Files

- **[`ExamNotificationSync.gs`](ExamNotificationSync.gs)** — the Apps Script source. Paste into `Code.gs` in your Apps Script project.
- **[`SETUP.md`](SETUP.md)** — step-by-step setup guide with caveats and troubleshooting.
- **[`CONVERSATION.md`](CONVERSATION.md)** — record of the working session that produced this script (decisions, open questions, gotchas).
- **[`ExamNotificationSync_FullPackage.pdf`](ExamNotificationSync_FullPackage.pdf)** — the script + setup guide + conversation in one printable PDF.
- **[`CONVERSATION.pdf`](CONVERSATION.pdf)** — just the conversation, as a PDF.

## Quick start

See `SETUP.md` for the full walkthrough. High level:

1. Create an Apps Script project at <https://script.google.com>
2. Paste `ExamNotificationSync.gs` into `Code.gs`
3. Enable the Drive Advanced Service (`Drive` v3)
4. Fill in the three IDs at the top of `CONFIG` (source folder, destination folder, lookup spreadsheet)
5. Populate the `CampusMapping` and `PF` tabs in the lookup sheet
6. Run `runSync` once with `DRY_RUN: true` to preview
7. Flip to `DRY_RUN: false` for the real run
8. Run `installDailyTrigger` once to schedule it daily

## Status

Setup in progress — see `CONVERSATION.md` for current open items (lookup-tab name, duplicate program/intake rows, CampusMapping population).
