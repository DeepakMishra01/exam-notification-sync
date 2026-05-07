# Exam Notification Sync — Setup Conversation

A working session between Pranjali and Claude Code to build and deploy a Google Apps Script that syncs exam notification PDFs from the WISE Partner shared drive into the Assessment & Certification shared drive.

---

## 1. Initial request — build the script

**User:**
Build a Google Apps Script that automates copying exam notification PDFs between two Google Shared Drives.

(Full spec provided: source/destination folder structures, lookup logic across three sheet tabs — `PF`, `CampusMapping`, `Sync Log` — destination naming convention `EP_[PartnerCode]_[Month'Year]`, idempotency on Source File ID, dry-run mode, time-limit safety, daily trigger, error handling. Asked for the `.gs` file plus a `SETUP.md`.)

**Assistant:**
Created two files in `/Users/deepakmishra/Pranjali/`:

- **`ExamNotificationSync.gs`** — full Apps Script with:
  - `runSync()` entry point
  - `installDailyTrigger()` / `removeAllTriggers()`
  - Helpers: `loadLookups_`, `loadAlreadyCopiedIds_`, `walkAndProcess_`, `processExamNotificationFolder_`, `resolveDestination_`, `getOrCreateFolder_`, `copyWithCollisionHandling_`, `logEntry_`, `ensureSyncLogTab_`
  - Uses Drive Advanced Service v3 with `supportsAllDrives` / `includeItemsFromAllDrives` everywhere
  - Idempotency keyed on Source File ID (loaded once at run start)
  - Per-file try/catch
  - Deadline checks at every walker/file iteration
  - DRY_RUN short-circuit
  - `(n)` collision-suffix logic

- **`SETUP.md`** — caveats up top (folder-name normalization, time limits, quotas), then 8 ordered setup steps, then troubleshooting.

Flagged one spec ambiguity: the requirements say destination = `EP_[PartnerCode]_[Month'Year]` but the example `CampusMapping` shows `EP_NIFG` (already prefixed). Followed the example — output is `EP_NIFG_July'2022`.

---

## 2. "Guide me step by step"

**User:** what to do now please guide me step by step

**Assistant:** Gave a 10-step end-to-end walkthrough:

1. Open the two files in Finder
2. Confirm Manager / Content Manager access on both drives
3. Collect 3 IDs (Sectoral folder, Exam Notices folder, lookup spreadsheet) from URLs
4. Create the Apps Script project at script.google.com
5. Paste the script and fill in CONFIG
6. Enable the Advanced Drive Service (identifier `Drive`, version `v3`)
7. Set up the `CampusMapping` tab in the spreadsheet
8. Run the DRY_RUN, inspect Sync Log
9. Switch `DRY_RUN: false`, run real sync
10. Install the daily trigger

---

## 3. Access concern

**User:** in assessment and certification drive i have content manager access but in the WISE Shared drive i have viewer access

**Assistant:** Clarified that:

- Viewer on WISE blocks copying **only if** the drive's sharing settings disable copy/download for viewers
- Suggested doing steps 1–8 (which only read from WISE) with current access, then asking the WISE drive owner for at least Commenter (with copy enabled) before going live
- Recommended testing whether "Make a copy" works on a single PDF in WISE as a quick way to confirm permissions before requesting an upgrade

---

**User:** in the wise drive i have the viewer access but i can copy the files from it

**Assistant:** Confirmed that's enough — the script only reads + copies *out* of WISE, never writes back. No access upgrade needed. Told user to start at Step 1 and walk through Steps 1–10.

---

## 4. Testing in an isolated folder

**User:** but i want that in the assessments drive the data doesn't directly gets updated in the required folder for now i want to only test if this is working or not so i want that i have created a `testing2` folder inside under that only everything happens

**Assistant:** Confirmed this is the right approach — just point `DEST_EXAM_NOTICES_FOLDER_ID` at the test folder. Script will create `[Session]/EP_..._...` subfolders inside whatever folder ID it gets, so the real `Exam Notices` stays untouched.

Flagged the **Sync Log idempotency gotcha**: once a Source File ID is logged as `COPIED` (even into the test folder), the script will refuse to copy that file again — including to the real destination. Two clean cutover options:

- **Option A** — duplicate the lookup spreadsheet, use the duplicate for testing. Real sheet stays clean. **Recommended.**
- **Option B** — use real sheet; clear `COPIED` rows before going live.

---

## 5. Collecting the IDs

**User:** the folder i have created is `testing3` — link: `https://drive.google.com/drive/folders/15MqCHBVmghCLkD5z8VX1-1cFd_44P1ff?usp=drive_link`

**Assistant:** Extracted destination folder ID `15MqCHBVmghCLkD5z8VX1-1cFd_44P1ff`. Asked for the source folder (Sectoral) URL and a decision on Option A vs B for the spreadsheet.

---

**User:** Source folder ID: `https://drive.google.com/drive/folders/1ko1ORY0hMsCfbnXsjOWAD149eb7CZDag?usp=drive_link`

**Assistant:** Extracted source folder ID `1ko1ORY0hMsCfbnXsjOWAD149eb7CZDag`. Asked for the lookup spreadsheet URL and whether it's a duplicate or the real one.

---

**User:** `https://docs.google.com/spreadsheets/d/17nFGGZa6deDpFc8wMuPxgxQBbXP9z9kHd0hCCCfldcw/edit?gid=1632215930#gid=1632215930`

**Assistant:** Extracted spreadsheet ID `17nFGGZa6deDpFc8wMuPxgxQBbXP9z9kHd0hCCCfldcw`. Provided the final CONFIG block:

```js
const CONFIG = {
  SOURCE_ROOT_FOLDER_ID: '1ko1ORY0hMsCfbnXsjOWAD149eb7CZDag',
  DEST_EXAM_NOTICES_FOLDER_ID: '15MqCHBVmghCLkD5z8VX1-1cFd_44P1ff',
  LOOKUP_SHEET_ID: '17nFGGZa6deDpFc8wMuPxgxQBbXP9z9kHd0hCCCfldcw',
  EXAM_NOTIFICATION_FOLDER_NAME: 'Exam Notification',
  PF_TAB_NAME: 'PF',
  CAMPUS_MAPPING_TAB_NAME: 'CampusMapping',
  SYNC_LOG_TAB_NAME: 'Sync Log',
  DRY_RUN: true,
  MAX_RUNTIME_MINUTES: 5
};
```

Asked user to confirm whether the sheet is the real one or a duplicate. Walked through 4 setup actions (create project, paste + edit CONFIG, enable Drive API, create CampusMapping tab).

---

**User:** it's a duplicate named something like "TEST" → that's Option A. Safer.

**Assistant:** Confirmed Option A. Told user to proceed with the 4 setup actions and reply when done.

---

## 6. Full end-to-end walkthrough

**User:** Please tell me from starting end to end what to do

**Assistant:** Gave a complete 12-step walkthrough with actual IDs baked in:

1. Open `ExamNotificationSync.gs` on the Mac
2. Create the Apps Script project, rename to `Exam Notification Sync`
3. Paste the script
4. Replace the CONFIG block with the values above
5. Enable Drive Advanced Service (identifier `Drive`, version `v3`)
6. Set up `CampusMapping` tab (exact name, headers `Campus Folder Name` / `Partner Code`, rows must match WISE folder names char-for-char)
7. Run the DRY_RUN — function picker → `runSync` → ▶ Run, authorize permissions
8. Inspect Sync Log — fix `ERROR` rows (CampusMapping miss / PF lookup miss / unexpected source path depth), clear log between retries
9. Switch `DRY_RUN: false`, clear log, run real sync
10. Verify in `testing3` — check that `[Session]/EP_..._.../` subfolders contain the PDFs, open one or two to make sure they aren't corrupt
11. Cutover to real `Exam Notices` folder — change `DEST_EXAM_NOTICES_FOLDER_ID` and `LOOKUP_SHEET_ID` (to the real lookup sheet, so its empty Sync Log starts fresh)
12. Install daily trigger — function picker → `installDailyTrigger` → ▶ Run

Reminded user: CampusMapping must be exact, PF lookup uses Program Name + Intake (both exact), first real run might time out but is safe, dry run is risk-free.

---

## 7. Reviewing the actual PF tab

**User:** *(screenshot of the test sheet — tab named `notices`, columns A–G: Partner code, Program code, Program Name, Intake, Session, Subject code, Subject name; many rows show `EP_NIFG` with various Bachelor/Master of Vocation programs across July-2022 / July-2023 / July-2024 intakes)*

**Assistant:** Flagged three issues:

1. **🔴 Tab name mismatch.** Tab is named `notices`, script expects `PF`. Fix: change `PF_TAB_NAME: 'notices'` in CONFIG.

2. **🔴 Duplicate Program+Intake rows with different Sessions.** Examples:

   | Program | Intake | Session |
   |---|---|---|
   | Master of Vocation in Fashion Design | July-2022 | **2022-2023** AND **2022-2024** |
   | Bachelor of Vocation in Fashion Design | July-2022 | **2022-2024** AND **2022-2025** |
   | Bachelor of Vocation in Interior Design | July-2022 | **2022-2024** AND **2022-2025** |

   The script's lookup map keys on `program||intake` and only one wins (last write). Asked: is this intentional? If so, what extra column distinguishes them? If not, which session is correct?

3. **🟡 `CampusMapping` tab missing.** Only the `notices` tab exists. Need to create `CampusMapping` (exact name) with headers `Campus Folder Name` / `Partner Code`, populated based on the actual campus folders inside WISE / Sectoral.

Asked user to:
1. Confirm `PF_TAB_NAME` should change to `'notices'`
2. Explain the Program+Intake duplicates
3. List the campus folders under WISE / Sectoral

---

## 8. Where things stand

- Script + setup guide are written and live in `/Users/deepakmishra/Pranjali/`
- Apps Script project setup pending until the three open questions above are answered:
  1. Tab name → confirm change to `'notices'`
  2. Lookup duplicates → resolve ambiguity (probably need a distinguishing column or a data cleanup)
  3. CampusMapping → create the tab with the correct campus → partner code mappings
- Once those are resolved, the dry run can proceed; if it's clean, real run into `testing3`, then cutover to real `Exam Notices`.

---

## Files in `/Users/deepakmishra/Pranjali/`

- `ExamNotificationSync.gs` — the Apps Script
- `SETUP.md` — step-by-step setup guide with caveats and troubleshooting
- `CONVERSATION.md` — this file
