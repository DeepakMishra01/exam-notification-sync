/**
 * Exam Notification PDF Sync
 * --------------------------
 * Copies exam-notification PDFs from the WISE Partner shared drive into the
 * Assessment & Certification shared drive, organising them under
 * Exam Notices/[Session]/EP_[PartnerCode]_[Month'Year]/.
 *
 * Uses the Advanced Drive Service (Drive API v3) so that shared drives are
 * fully supported (supportsAllDrives / includeItemsFromAllDrives).
 *
 * Entry points:
 *   - runSync()              : main sync, run by trigger or manually
 *   - installDailyTrigger()  : installs a daily time-based trigger
 *   - removeAllTriggers()    : removes all triggers for this script
 */

const CONFIG = {
  SOURCE_ROOT_FOLDER_ID: '',       // Sectoral folder ID in WISE Partner Drive
  DEST_EXAM_NOTICES_FOLDER_ID: '', // Exam Notices folder ID in Assessment & Certification Drive
  LOOKUP_SHEET_ID: '',             // Google Sheet ID containing PF, CampusMapping, Sync Log tabs
  EXAM_NOTIFICATION_FOLDER_NAME: 'Exam Notification',
  PF_TAB_NAME: 'PF',
  CAMPUS_MAPPING_TAB_NAME: 'CampusMapping',
  SYNC_LOG_TAB_NAME: 'Sync Log',
  DRY_RUN: true,                   // Set to false after successful test runs
  MAX_RUNTIME_MINUTES: 5           // 5 for consumer accounts, 25 for Workspace
};

const SYNC_LOG_HEADERS = [
  'Timestamp',
  'Source File Path',
  'Source File ID',
  'Destination Folder Path',
  'Destination File Name',
  'Status',
  'Error Message'
];

const STATUS = {
  COPIED: 'COPIED',
  SKIPPED_ALREADY_COPIED: 'SKIPPED_ALREADY_COPIED',
  SKIPPED_DRY_RUN: 'SKIPPED_DRY_RUN',
  ERROR: 'ERROR'
};

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

/**
 * Main sync entry point. Walks the source tree, copies new PDFs to the
 * destination drive, and writes one Sync Log row per file processed.
 * Designed to be safe to run repeatedly (idempotent on Source File ID).
 */
function runSync() {
  const startedAt = Date.now();
  const ss = SpreadsheetApp.openById(CONFIG.LOOKUP_SHEET_ID);
  const logSheet = ensureSyncLogTab_(ss);

  const lookups = loadLookups_(ss);
  const alreadyCopiedIds = loadAlreadyCopiedIds_(logSheet);

  const ctx = {
    startedAt,
    deadlineMs: startedAt + CONFIG.MAX_RUNTIME_MINUTES * 60 * 1000,
    logSheet,
    lookups,
    alreadyCopiedIds,
    timedOut: false,
    counts: { copied: 0, skipped: 0, errors: 0, dryRun: 0 }
  };

  try {
    walkAndProcess_(CONFIG.SOURCE_ROOT_FOLDER_ID, ['Sectoral'], ctx);
  } catch (e) {
    console.error('Fatal error in walkAndProcess_: ' + e + '\n' + (e.stack || ''));
  }

  if (ctx.timedOut) {
    logEntry_(logSheet, {
      sourcePath: '(run)',
      sourceFileId: '',
      destFolderPath: '',
      destFileName: '',
      status: STATUS.ERROR,
      errorMessage: 'Run paused — will resume on next trigger'
    });
  }

  console.log('Sync finished. counts=' + JSON.stringify(ctx.counts) +
              ' timedOut=' + ctx.timedOut +
              ' elapsedMs=' + (Date.now() - startedAt));
}

/**
 * Installs a daily time-based trigger that runs runSync() at ~02:00 in the
 * script's timezone. Removes any pre-existing triggers for runSync first.
 */
function installDailyTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'runSync')
    .forEach(t => ScriptApp.deleteTrigger(t));

  ScriptApp.newTrigger('runSync')
    .timeBased()
    .everyDays(1)
    .atHour(2)
    .create();

  console.log('Daily trigger for runSync installed (≈02:00).');
}

/** Removes all triggers owned by this script project. Utility. */
function removeAllTriggers() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  console.log('All triggers removed.');
}

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

/**
 * Loads the PF and CampusMapping tabs into in-memory Maps.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @returns {{ campusToPartner: Map<string,string>,
 *            programIntakeToSession: Map<string,string> }}
 */
function loadLookups_(ss) {
  const campusToPartner = new Map();
  const campusSheet = ss.getSheetByName(CONFIG.CAMPUS_MAPPING_TAB_NAME);
  if (!campusSheet) {
    throw new Error('CampusMapping tab "' + CONFIG.CAMPUS_MAPPING_TAB_NAME + '" not found');
  }
  const campusRows = campusSheet.getDataRange().getValues();
  for (let i = 1; i < campusRows.length; i++) {
    const campus = String(campusRows[i][0] || '').trim();
    const partner = String(campusRows[i][1] || '').trim();
    if (campus && partner) campusToPartner.set(campus, partner);
  }

  const programIntakeToSession = new Map();
  const pfSheet = ss.getSheetByName(CONFIG.PF_TAB_NAME);
  if (!pfSheet) {
    throw new Error('PF tab "' + CONFIG.PF_TAB_NAME + '" not found');
  }
  const pfRows = pfSheet.getDataRange().getValues();
  // Columns: A partner code, B program name code, C program name, D intake, E session
  for (let i = 1; i < pfRows.length; i++) {
    const programName = String(pfRows[i][2] || '').trim();
    const intake = String(pfRows[i][3] || '').trim();
    const session = String(pfRows[i][4] || '').trim();
    if (programName && intake && session) {
      programIntakeToSession.set(programName + '||' + intake, session);
    }
  }

  return { campusToPartner, programIntakeToSession };
}

/**
 * Reads the Sync Log and returns the set of Source File IDs that have been
 * successfully COPIED in any prior run (used as the idempotency key).
 * @param {GoogleAppsScript.Spreadsheet.Sheet} logSheet
 * @returns {Set<string>}
 */
function loadAlreadyCopiedIds_(logSheet) {
  const ids = new Set();
  const lastRow = logSheet.getLastRow();
  if (lastRow < 2) return ids;
  const values = logSheet.getRange(2, 3, lastRow - 1, 4).getValues(); // C..F
  for (let i = 0; i < values.length; i++) {
    const id = String(values[i][0] || '').trim();
    const status = String(values[i][3] || '').trim();
    if (id && status === STATUS.COPIED) ids.add(id);
  }
  return ids;
}

// ---------------------------------------------------------------------------
// Walk + process
// ---------------------------------------------------------------------------

/**
 * Recursively walks the source tree starting at folderId. When a folder
 * named CONFIG.EXAM_NOTIFICATION_FOLDER_NAME is found, processes its PDFs.
 * @param {string} folderId
 * @param {string[]} pathSegments  human-readable path back to Sectoral
 * @param {object} ctx  shared run context
 */
function walkAndProcess_(folderId, pathSegments, ctx) {
  if (ctx.timedOut) return;
  if (Date.now() >= ctx.deadlineMs) { ctx.timedOut = true; return; }

  const children = listChildFolders_(folderId);
  for (const child of children) {
    if (ctx.timedOut) return;
    const childPath = pathSegments.concat([child.name]);

    if (child.name === CONFIG.EXAM_NOTIFICATION_FOLDER_NAME) {
      processExamNotificationFolder_(child, childPath, ctx);
    } else {
      walkAndProcess_(child.id, childPath, ctx);
    }

    if (Date.now() >= ctx.deadlineMs) { ctx.timedOut = true; return; }
  }
}

/**
 * Processes every PDF inside one Exam Notification folder. Each file is
 * wrapped in its own try/catch so one bad file never kills the run.
 * @param {{id:string,name:string}} folder
 * @param {string[]} pathSegments  e.g. [Sectoral, AIHBA, B.Voc..., July-2022, Exam Data, Sem 1, Regular Exam, Exam Notification]
 * @param {object} ctx
 */
function processExamNotificationFolder_(folder, pathSegments, ctx) {
  const pdfs = listPdfsInFolder_(folder.id);

  for (const file of pdfs) {
    if (ctx.timedOut) return;
    if (Date.now() >= ctx.deadlineMs) { ctx.timedOut = true; return; }

    const sourceFilePath = pathSegments.concat([file.name]).join('/');

    try {
      // Idempotency check first — never log a duplicate, never collide-rename.
      if (ctx.alreadyCopiedIds.has(file.id)) {
        ctx.counts.skipped++;
        logEntry_(ctx.logSheet, {
          sourcePath: sourceFilePath,
          sourceFileId: file.id,
          destFolderPath: '',
          destFileName: '',
          status: STATUS.SKIPPED_ALREADY_COPIED,
          errorMessage: ''
        });
        continue;
      }

      const resolved = resolveDestination_(pathSegments, ctx.lookups);
      // resolved = { campus, program, intake, partnerCode, session,
      //              destFolderName, destFolderPathDisplay }

      if (CONFIG.DRY_RUN) {
        ctx.counts.dryRun++;
        logEntry_(ctx.logSheet, {
          sourcePath: sourceFilePath,
          sourceFileId: file.id,
          destFolderPath: resolved.destFolderPathDisplay,
          destFileName: file.name,
          status: STATUS.SKIPPED_DRY_RUN,
          errorMessage: ''
        });
        continue;
      }

      // Real run — make sure destination chain exists.
      const sessionFolderId = getOrCreateFolder_(
        CONFIG.DEST_EXAM_NOTICES_FOLDER_ID, resolved.session);
      const epFolderId = getOrCreateFolder_(
        sessionFolderId, resolved.destFolderName);

      const finalName = copyWithCollisionHandling_(file, epFolderId);

      ctx.alreadyCopiedIds.add(file.id);
      ctx.counts.copied++;

      logEntry_(ctx.logSheet, {
        sourcePath: sourceFilePath,
        sourceFileId: file.id,
        destFolderPath: resolved.destFolderPathDisplay,
        destFileName: finalName,
        status: STATUS.COPIED,
        errorMessage: ''
      });
    } catch (e) {
      ctx.counts.errors++;
      logEntry_(ctx.logSheet, {
        sourcePath: sourceFilePath,
        sourceFileId: file.id,
        destFolderPath: '',
        destFileName: file.name,
        status: STATUS.ERROR,
        errorMessage: (e && e.message) ? e.message : String(e)
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Destination resolution
// ---------------------------------------------------------------------------

/**
 * Builds the destination folder identity using the lookup tables.
 * Path segments come from walkAndProcess_, starting at "Sectoral":
 *   [Sectoral, Campus, Program, Intake, Exam Data, Semester, ExamType, Exam Notification]
 *      0         1       2        3        4          5         6              7
 * @param {string[]} pathSegments
 * @param {{campusToPartner:Map<string,string>,
 *          programIntakeToSession:Map<string,string>}} lookups
 * @returns {{campus:string, program:string, intake:string,
 *            partnerCode:string, session:string,
 *            destFolderName:string, destFolderPathDisplay:string}}
 */
function resolveDestination_(pathSegments, lookups) {
  if (pathSegments.length < 8) {
    throw new Error('Unexpected source path depth (' + pathSegments.length +
                    '): ' + pathSegments.join('/'));
  }
  const campus = pathSegments[1];
  const program = pathSegments[2];
  const intake = pathSegments[3]; // e.g. July-2022

  const partnerCode = lookups.campusToPartner.get(campus);
  if (!partnerCode) {
    throw new Error('CampusMapping miss for campus folder "' + campus + '"');
  }

  const session = lookups.programIntakeToSession.get(program + '||' + intake);
  if (!session) {
    throw new Error('PF lookup miss for program "' + program +
                    '" + intake "' + intake + '"');
  }

  // July-2022 -> July'2022
  const intakeApostrophe = intake.replace('-', "'");
  const destFolderName = partnerCode + '_' + intakeApostrophe; // EP_NIFG_July'2022
  // partnerCode is already e.g. "EP_NIFG"; spec example shows EP_NIFG_July'2022.
  // The spec said "EP_[PartnerCode]_..." but PartnerCode already contains the EP_
  // prefix in the CampusMapping example. We honour the example output verbatim.

  const destFolderPathDisplay =
    'Exam Notices/' + session + '/' + destFolderName;

  return { campus, program, intake, partnerCode, session,
           destFolderName, destFolderPathDisplay };
}

// ---------------------------------------------------------------------------
// Drive helpers (Advanced Drive Service, v3)
// ---------------------------------------------------------------------------

/**
 * Lists immediate child folders of parentId. Shared-drive safe.
 * @param {string} parentId
 * @returns {{id:string,name:string}[]}
 */
function listChildFolders_(parentId) {
  return listChildren_(parentId,
    "mimeType = 'application/vnd.google-apps.folder' and trashed = false");
}

/**
 * Lists immediate child PDF files of parentId. Shared-drive safe.
 * @param {string} parentId
 * @returns {{id:string,name:string}[]}
 */
function listPdfsInFolder_(parentId) {
  return listChildren_(parentId,
    "mimeType = 'application/pdf' and trashed = false");
}

/**
 * Generic paged children lister.
 * @param {string} parentId
 * @param {string} extraQuery
 * @returns {{id:string,name:string}[]}
 */
function listChildren_(parentId, extraQuery) {
  const out = [];
  const q = "'" + parentId + "' in parents and " + extraQuery;
  let pageToken = null;
  do {
    const resp = Drive.Files.list({
      q,
      fields: 'nextPageToken, files(id, name, mimeType)',
      pageSize: 1000,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      corpora: 'allDrives',
      pageToken
    });
    (resp.files || []).forEach(f => out.push({ id: f.id, name: f.name }));
    pageToken = resp.nextPageToken;
  } while (pageToken);
  return out;
}

/**
 * Returns the ID of a child folder named `name` under `parentId`, creating
 * it if it doesn't exist. Shared-drive compatible.
 * @param {string} parentId
 * @param {string} name
 * @returns {string} folderId
 */
function getOrCreateFolder_(parentId, name) {
  const safeName = name.replace(/'/g, "\\'");
  const q = "'" + parentId + "' in parents " +
            "and mimeType = 'application/vnd.google-apps.folder' " +
            "and trashed = false and name = '" + safeName + "'";
  const resp = Drive.Files.list({
    q,
    fields: 'files(id, name)',
    pageSize: 10,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
    corpora: 'allDrives'
  });
  if (resp.files && resp.files.length > 0) return resp.files[0].id;

  const created = Drive.Files.create({
    name,
    mimeType: 'application/vnd.google-apps.folder',
    parents: [parentId]
  }, null, { supportsAllDrives: true });
  return created.id;
}

/**
 * Copies file into destFolderId, applying " (1)", " (2)", ... before the
 * extension if a file of the same name already exists there.
 * @param {{id:string,name:string}} file
 * @param {string} destFolderId
 * @returns {string} the final name used in the destination
 */
function copyWithCollisionHandling_(file, destFolderId) {
  const finalName = nextAvailableName_(destFolderId, file.name);
  Drive.Files.copy(
    { name: finalName, parents: [destFolderId] },
    file.id,
    { supportsAllDrives: true }
  );
  return finalName;
}

/**
 * Computes the next available name in destFolderId, appending " (n)" before
 * the extension when needed.
 * @param {string} destFolderId
 * @param {string} desiredName
 * @returns {string}
 */
function nextAvailableName_(destFolderId, desiredName) {
  if (!nameExistsInFolder_(destFolderId, desiredName)) return desiredName;

  const dot = desiredName.lastIndexOf('.');
  const base = dot > 0 ? desiredName.slice(0, dot) : desiredName;
  const ext = dot > 0 ? desiredName.slice(dot) : '';

  for (let n = 1; n < 1000; n++) {
    const candidate = base + ' (' + n + ')' + ext;
    if (!nameExistsInFolder_(destFolderId, candidate)) return candidate;
  }
  throw new Error('Unable to find free name for ' + desiredName);
}

/**
 * @param {string} parentId
 * @param {string} name
 * @returns {boolean}
 */
function nameExistsInFolder_(parentId, name) {
  const safeName = name.replace(/'/g, "\\'");
  const q = "'" + parentId + "' in parents and trashed = false " +
            "and name = '" + safeName + "'";
  const resp = Drive.Files.list({
    q,
    fields: 'files(id)',
    pageSize: 1,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
    corpora: 'allDrives'
  });
  return !!(resp.files && resp.files.length > 0);
}

// ---------------------------------------------------------------------------
// Sync Log
// ---------------------------------------------------------------------------

/**
 * Returns the Sync Log sheet, creating it (with headers) if missing.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @returns {GoogleAppsScript.Spreadsheet.Sheet}
 */
function ensureSyncLogTab_(ss) {
  let sheet = ss.getSheetByName(CONFIG.SYNC_LOG_TAB_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SYNC_LOG_TAB_NAME);
    sheet.getRange(1, 1, 1, SYNC_LOG_HEADERS.length)
         .setValues([SYNC_LOG_HEADERS])
         .setFontWeight('bold');
    sheet.setFrozenRows(1);
  } else if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, SYNC_LOG_HEADERS.length)
         .setValues([SYNC_LOG_HEADERS])
         .setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * Appends a single row to the Sync Log.
 * @param {GoogleAppsScript.Spreadsheet.Sheet} logSheet
 * @param {{sourcePath:string, sourceFileId:string, destFolderPath:string,
 *          destFileName:string, status:string, errorMessage:string}} entry
 */
function logEntry_(logSheet, entry) {
  logSheet.appendRow([
    new Date(),
    entry.sourcePath,
    entry.sourceFileId,
    entry.destFolderPath,
    entry.destFileName,
    entry.status,
    entry.errorMessage
  ]);
}
