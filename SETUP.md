# Exam Notification Sync — Setup Guide

This Apps Script automates copying exam-notification PDFs from the **WISE Partner**
shared drive into the **Assessment & Certification** shared drive, organising
them under `Exam Notices/[Session]/EP_[PartnerCode]_[Month'Year]/`.

---

## ⚠️ Important caveats — read these first

1. **Folder name normalization is the #1 source of failure.** The script does
   **exact string matching** on folder names. Variants like `July-2022` vs
   `July 2022` vs `Jul-22`, or `B.Voc in Aesthetics` vs `B.Voc in Aesthetics and Skincare`,
   will all be logged as `ERROR` with a "lookup miss" message. **Do a one-time
   audit/cleanup of the source folder names (and the matching values in the
   `PF` and `CampusMapping` tabs) before going live.** The Sync Log identifies
   the exact folder that failed to match.

2. **Apps Script has a hard execution-time limit** (6 min consumer / 30 min
   Workspace). Very large backlogs may take several daily runs to fully sync.
   This is expected and safe — the Source File ID idempotency check prevents
   any duplicates across runs.

3. **Drive API quotas.** Copying ~1,000 files/day is well within the per-user
   quota, but extreme bulk operations (tens of thousands) can hit per-user
   limits. If you see quota errors in the Sync Log, throttle by lowering
   `MAX_RUNTIME_MINUTES` and letting the daily trigger spread the work.

---

## Prerequisites

- A Google account with **Manager** or **Content Manager** access to **both**:
  - The WISE Partner shared drive (source — read access required)
  - The Assessment & Certification shared drive (destination — write access required)
- Edit access to the Google Sheet that holds the `PF`, `CampusMapping`, and
  `Sync Log` tabs.

---

## Step 1 — Create the Apps Script project

1. Go to <https://script.google.com>.
2. Click **New project**.
3. Rename it (top-left) to e.g. `Exam Notification Sync`.
4. Delete the default `Code.gs` contents — you'll paste the script in Step 4.

## Step 2 — Enable the Advanced Drive Service

The plain `DriveApp` library has known issues with shared drives. Use the
Advanced Drive Service (Drive API v3) instead.

1. In the Apps Script editor, click **Services** (the **+** icon next to
   "Services" in the left rail).
2. Find **Drive API**, set **Identifier** to `Drive`, **Version** to `v3`,
   click **Add**.

## Step 3 — Find your folder IDs and sheet ID

You can read each ID from its URL:

| Resource | URL pattern | What to copy |
|---|---|---|
| Drive folder | `https://drive.google.com/drive/folders/`**`<FOLDER_ID>`** | the segment after `/folders/` |
| Spreadsheet | `https://docs.google.com/spreadsheets/d/`**`<SHEET_ID>`**`/edit` | the segment between `/d/` and `/edit` |

Collect:
- `SOURCE_ROOT_FOLDER_ID` — the **`Sectoral`** folder in the WISE Partner drive.
- `DEST_EXAM_NOTICES_FOLDER_ID` — the **`Exam Notices`** folder in the
  Assessment & Certification drive.
- `LOOKUP_SHEET_ID` — the spreadsheet containing the `PF` and
  `CampusMapping` tabs.

## Step 4 — Paste the script and populate CONFIG

1. Open `ExamNotificationSync.gs` from this repo and paste its contents into
   `Code.gs` in the Apps Script editor.
2. At the top of the file, fill in the three IDs from Step 3:

```js
const CONFIG = {
  SOURCE_ROOT_FOLDER_ID: 'PASTE_SECTORAL_FOLDER_ID',
  DEST_EXAM_NOTICES_FOLDER_ID: 'PASTE_EXAM_NOTICES_FOLDER_ID',
  LOOKUP_SHEET_ID: 'PASTE_SPREADSHEET_ID',
  EXAM_NOTIFICATION_FOLDER_NAME: 'Exam Notification',
  PF_TAB_NAME: 'PF',
  CAMPUS_MAPPING_TAB_NAME: 'CampusMapping',
  SYNC_LOG_TAB_NAME: 'Sync Log',
  DRY_RUN: true,                   // leave true for first runs
  MAX_RUNTIME_MINUTES: 5           // 25 if you're on Workspace
};
```

3. **Save** (`⌘/Ctrl + S`).

## Step 5 — Populate the `CampusMapping` tab

In the lookup spreadsheet, create (or confirm) a tab named exactly
`CampusMapping` with these headers in row 1:

| A: Campus Folder Name | B: Partner Code |
|---|---|
| AIHBA | EP_NIFG |
| (next campus) | (next code) |

Notes:
- Column A must match the **exact** campus folder name as it appears in the
  WISE drive (case- and punctuation-sensitive).
- The `PF` tab is assumed to already exist with columns
  `A` Partner code, `B` Program name code, `C` Program Name,
  `D` Intake, `E` Session.

The `Sync Log` tab will be auto-created with headers on the first run — you
do not need to create it manually.

## Step 6 — Run a DRY_RUN first ✅

While `CONFIG.DRY_RUN` is `true` the script performs **no copies and no
folder creations**. It just logs what it *would* do.

1. In the Apps Script editor, choose the function dropdown → `runSync`.
2. Click **Run**.
3. Authorize the requested permissions when prompted (Drive + Sheets).
4. Open the spreadsheet and inspect the **Sync Log** tab:
   - Every PDF that would be copied appears with status `SKIPPED_DRY_RUN`
     and the resolved destination path.
   - Lookup failures appear with status `ERROR` and a message like
     `CampusMapping miss for campus folder "AIHBA"` or
     `PF lookup miss for program "..." + intake "July-2022"`.
5. **Fix any ERROR rows** by either correcting the source folder name or
   adding the missing entry to `CampusMapping` / `PF`. Re-run `runSync`
   until the dry run is clean.

## Step 7 — Switch to a real run

1. Set `DRY_RUN: false` in CONFIG and **Save**.
2. Run `runSync` once manually to perform the first real sync.
3. Confirm in the destination drive that
   `Exam Notices/<Session>/EP_<PartnerCode>_<Month'Year>/` folders now
   contain the expected PDFs, and that the Sync Log shows `COPIED` rows.

If the first run hits the time limit, you'll see a final
`Run paused — will resume on next trigger` row. Just run `runSync` again
manually, or wait for the daily trigger — already-copied files are skipped.

## Step 8 — Install the daily trigger

Run the function `installDailyTrigger` once. This schedules `runSync` to
fire every day at ~02:00 in the script's timezone. It also clears any
previously-installed `runSync` triggers, so it's safe to run again later.

To remove all triggers, run `removeAllTriggers`.

---

## Troubleshooting

**"Folder not found" / lookup miss errors**
The source folder name doesn't match what's in `CampusMapping` (campus) or
`PF` (program/intake). The Sync Log row identifies the exact folder name
that failed. Either rename the source folder or update the lookup tab.

**Lookup miss on PF**
Confirm that the `PF` tab has both Column C (Program Name) **and** Column D
(Intake) populated and matching the source folders character-for-character
(including hyphens vs spaces, e.g. `July-2022` not `July 2022`).

**"Execution timeout" / "Exceeded maximum execution time"**
Expected on the first run with a large backlog. Wait for the next daily
trigger or run `runSync` manually again — the Source File ID idempotency
key ensures no duplicates. If it keeps timing out, lower
`MAX_RUNTIME_MINUTES` (so the script exits *gracefully* before the hard
limit) and let multiple daily runs catch up.

**Permission errors on copy / folder create**
Re-check that the running account has **Manager** or **Content Manager**
access on both shared drives. Viewer/Commenter is not enough to create
folders or copy into the destination.

**Drive API not found / `Drive is not defined`**
You skipped Step 2. Go back and add the Advanced Drive Service with
identifier `Drive`, version `v3`.

**Duplicate files appearing in destination**
Should not happen — the script keys off Source File ID. If you see
duplicates, check whether the source file was *re-uploaded* (new ID) rather
than edited in-place, and whether prior `Sync Log` rows were manually
deleted (which would erase the idempotency record).
