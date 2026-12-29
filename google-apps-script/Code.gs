/**
 * Google Apps Script for DASHBOARD LOGIN & ADMIN CONTROL SHEET
 * 
 * Paste this in:
 * Extensions > Apps Script inside your Admin / Dashboard Google Spreadsheet.
 *
 * CONFIGURATION (Zero Hardcoded Secrets / IDs):
 * 1. Bound Mode: When pasted into your Admin spreadsheet, SpreadsheetApp.getActiveSpreadsheet()
 *    is used automatically with zero setup required.
 * 2. Request Mode: The frontend passes spreadsheetId and rootFolderId dynamically with each request.
 * 3. Script Properties (Optional for standalone deployments):
 *    Project Settings (gear icon) > Script Properties:
 *    - ADMIN_SPREADSHEET_ID
 *    - NOTICES_SPREADSHEET_ID
 *    - NOTICES_ROOT_FOLDER_ID
 *    - SEMESTER_1_DRIVE_FOLDER_ID
 *    - SEMESTER_2_DRIVE_FOLDER_ID
 *    - SEMESTER_3_DRIVE_FOLDER_ID
 */

function getScriptProperty(key, fallback) {
  try {
    var val = PropertiesService.getScriptProperties().getProperty(key);
    if (val && String(val).trim().length > 0) return String(val).trim();
  } catch (e) {}
  return fallback || "";
}

var ADMIN_SPREADSHEET_ID = getScriptProperty("ADMIN_SPREADSHEET_ID", "");
var NOTICES_SPREADSHEET_ID = getScriptProperty("NOTICES_SPREADSHEET_ID", "");

/**
 * ----------------------------------------------------
 * ONE-TIME AUTHORIZATION TRIGGER
 * ----------------------------------------------------
 * If you see: "You do not have permission to call DriveApp... Required permissions: https://www.googleapis.com/auth/drive"
 * 
 * Simply:
 * 1. Select 'authorizeScript' from the function dropdown at the top of the Google Apps Script toolbar.
 * 2. Click the 'Run' (▶) button.
 * 3. In the popup, click 'Review permissions' -> select your Google account -> click 'Advanced' -> click 'Go to ... (unsafe)' -> click 'Allow'.
 * 4. Re-deploy: Deploy -> Manage deployments -> Edit -> select 'New version' -> Deploy!
 */
function authorizeScript() {
  var rootFolder = getNoticesRootFolder();
  var folderName = rootFolder ? rootFolder.getName() : "Root";
  var testCreate = rootFolder ? rootFolder.createFolder("AUTH_TEST_DELETE_ME") : null;
  if (testCreate) {
    testCreate.setTrashed(true);
  }
  var ss = getAdminSpreadsheet();
  var ssName = ss ? ss.getName() : "Admin Sheet";
  Logger.log("✅ Successfully authorized DriveApp & SpreadsheetApp!");
  Logger.log("Connected Drive Folder: " + folderName);
  Logger.log("Connected Spreadsheet: " + ssName);
  return "Authorization successful! All Drive and Spreadsheet permissions are active.";
}

function getAdminSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("ADMIN_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById failed: " + err);
    }
  }
  try {
    var active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) return active;
  } catch (err) {}
  return null;
}

function getNoticesSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("NOTICES_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById notices failed: " + err);
    }
  }
  return getAdminSpreadsheet(customId);
}

function getTargetSpreadsheet(customId) {
  return getAdminSpreadsheet(customId);
}

function getBlockedUsersSheet(ss, createIfMissing) {
  if (!ss) return null;
  var exact = ss.getSheetByName("blocked users");
  if (exact) {
    ensureBlockedUsersHeader(exact);
    return exact;
  }
  var candidates = ["Blocked Users", "blockedusers"];
  for (var i = 0; i < candidates.length; i++) {
    var found = ss.getSheetByName(candidates[i]);
    if (found) {
      ensureBlockedUsersHeader(found);
      return found;
    }
  }
  var allSheets = ss.getSheets();
  var legacySheet = null;
  for (var j = 0; j < allSheets.length; j++) {
    var rawName = String(allSheets[j].getName() || "").trim();
    var norm = rawName.toLowerCase().replace(/\s+/g, "");
    if (rawName.toLowerCase() === "blocked users") {
      ensureBlockedUsersHeader(allSheets[j]);
      return allSheets[j];
    }
    if (norm === "blockedusers") {
      legacySheet = allSheets[j];
    }
  }
  if (!createIfMissing) {
    if (legacySheet) ensureBlockedUsersHeader(legacySheet);
    return legacySheet;
  }
  var created = ss.insertSheet("blocked users");
  ensureBlockedUsersHeader(created);
  if (legacySheet) {
    try {
      var legacyRows = legacySheet.getDataRange().getValues();
      for (var li = 1; li < legacyRows.length; li++) {
        if (legacyRows[li] && legacyRows[li][1]) {
          created.appendRow(legacyRows[li].slice(0, 5));
        }
      }
    } catch (e) {}
  }
  return created;
}

function ensureBlockedUsersHeader(bSheet) {
  if (bSheet && bSheet.getLastRow() === 0) {
    bSheet.appendRow(["Timestamp", "User ID", "Student Name", "Reason", "Blocked By"]);
    try {
      var bHr = bSheet.getRange(1, 1, 1, 5);
      bHr.setFontWeight("bold");
      bHr.setBackground("#FEE2E2");
      bSheet.setFrozenRows(1);
    } catch (e) {}
  }
}

function blockUserInSheet(ss, data) {
  var blockSheet = getBlockedUsersSheet(ss, true);
  if (!blockSheet) {
    return { success: false, error: "Could not open Admin Spreadsheet" };
  }
  var targetUserId = String((data && (data.userId || data.user_id)) || "").trim();
  if (!targetUserId) {
    return { success: false, error: "User ID is required" };
  }

  var bTimestamp = (data && data.timestamp) || new Date().toISOString();
  var bName = (data && (data.studentName || data.student_name)) || "";
  var bReason = (data && data.reason) || "Blocked by administrator";
  var bBlockedBy = (data && (data.blockedBy || data.blocked_by)) || "Admin";
  var targetEmail = String((data && data.email) || "").trim().toLowerCase();

  var existingData = blockSheet.getDataRange().getValues();
  var alreadyBlocked = false;
  for (var bi = 1; bi < existingData.length; bi++) {
    var existingId = String(existingData[bi][1] || "").trim().toLowerCase();
    if (existingId === targetUserId.toLowerCase() || (targetEmail && existingId === targetEmail)) {
      alreadyBlocked = true;
      blockSheet.getRange(bi + 1, 1).setValue(bTimestamp);
      if (bName) blockSheet.getRange(bi + 1, 3).setValue(bName);
      blockSheet.getRange(bi + 1, 4).setValue(bReason);
      blockSheet.getRange(bi + 1, 5).setValue(bBlockedBy);
      break;
    }
  }

  if (!alreadyBlocked) {
    blockSheet.appendRow([bTimestamp, targetUserId, bName, bReason, bBlockedBy]);
  }
  SpreadsheetApp.flush();
  invalidatePolicyCache_();

  return {
    success: true,
    user: {
      timestamp: bTimestamp,
      userId: targetUserId,
      studentName: bName,
      reason: bReason,
      blockedBy: bBlockedBy
    }
  };
}

function unblockUserInSheet(ss, data) {
  var blockSheet = getBlockedUsersSheet(ss, false);
  var rawIds = [];
  if (data) {
    if (data.userId) rawIds.push(String(data.userId));
    if (data.user_id) rawIds.push(String(data.user_id));
    if (data.email) rawIds.push(String(data.email));
    if (Array.isArray(data.altIds)) {
      for (var ai = 0; ai < data.altIds.length; ai++) {
        if (data.altIds[ai]) rawIds.push(String(data.altIds[ai]));
      }
    } else if (typeof data.altIds === "string" && data.altIds) {
      var parts = data.altIds.split(",");
      for (var pi = 0; pi < parts.length; pi++) {
        if (parts[pi]) rawIds.push(parts[pi]);
      }
    }
  }
  var matchSet = {};
  for (var mi = 0; mi < rawIds.length; mi++) {
    var clean = String(rawIds[mi] || "").trim().toLowerCase();
    if (clean) matchSet[clean] = true;
  }

  if (blockSheet && Object.keys(matchSet).length > 0) {
    var existingData = blockSheet.getDataRange().getValues();
    for (var bi = existingData.length - 1; bi >= 1; bi--) {
      var existingId = String(existingData[bi][1] || "").trim().toLowerCase();
      if (matchSet[existingId]) {
        blockSheet.deleteRow(bi + 1);
      }
    }
    SpreadsheetApp.flush();
    invalidatePolicyCache_();
  }
  return { success: true, userId: (data && (data.userId || data.user_id)) || "" };
}

var DEFAULT_PORTAL_SECTIONS_ROWS = [
  ["notices", "Notices"],
  ["marks", "Semester Marks"],
  ["attendance", "Attendance"],
  ["timetable", "Timetable"],
  ["exam_dates", "Exam Dates"],
  ["academic_calendar", "Academic Calendar"],
  ["events", "Events & Competitions"],
  ["faculty_directory", "Faculty Directory"],
  ["seating", "Exam Seating"],
  ["assignments", "Assignments & Deadlines"],
  ["forms", "Forms"],
  ["semester_data", "Semester Data"],
  ["study_material", "Study Material"],
  ["profile", "Profile"],
  ["settings", "Settings"]
];

function getPortalSectionsSheet(ss, createIfMissing) {
  if (!ss) return null;
  var candidates = ["PortalSections", "portal sections", "Portal Sections", "portalsections"];
  var found = null;
  for (var i = 0; i < candidates.length; i++) {
    found = ss.getSheetByName(candidates[i]);
    if (found) break;
  }
  if (!found) {
    var allSheets = ss.getSheets();
    for (var j = 0; j < allSheets.length; j++) {
      var norm = String(allSheets[j].getName() || "").trim().toLowerCase().replace(/\s+/g, "");
      if (norm === "portalsections") {
        found = allSheets[j];
        break;
      }
    }
  }
  if (!found) {
    if (!createIfMissing) return null;
    found = ss.insertSheet("PortalSections");
  }
  ensurePortalSectionsSeeded(found);
  return found;
}

function ensurePortalSectionsSeeded(sSheet) {
  if (!sSheet) return;
  if (sSheet.getLastRow() === 0) {
    sSheet.appendRow(["Section Key", "Label", "Enabled", "Updated At", "Updated By"]);
    try {
      var hr = sSheet.getRange(1, 1, 1, 5);
      hr.setFontWeight("bold");
      hr.setBackground("#EDE9FE");
      sSheet.setFrozenRows(1);
    } catch (e) {}
    var nowStr = new Date().toISOString();
    for (var i = 0; i < DEFAULT_PORTAL_SECTIONS_ROWS.length; i++) {
      sSheet.appendRow([
        DEFAULT_PORTAL_SECTIONS_ROWS[i][0],
        DEFAULT_PORTAL_SECTIONS_ROWS[i][1],
        "ENABLED",
        nowStr,
        "System Default"
      ]);
    }
    SpreadsheetApp.flush();
  }
}

function normalizeSectionStatusCell(rawVal) {
  if (rawVal === true) return "ENABLED";
  if (rawVal === false) return "DISABLED";
  var s = String(rawVal || "").trim().toUpperCase();
  if (s === "MAINTENANCE" || s === "MAINT" || s === "LOCKED") return "MAINTENANCE";
  if (s === "DISABLED" || s === "FALSE" || s === "0" || s === "NO" || s === "OFF" || s === "HIDDEN") return "DISABLED";
  return "ENABLED";
}

function savePortalSectionsToSheet(ss, sectionsObj, updatedBy) {
  var sSheet = getPortalSectionsSheet(ss, true);
  if (!sSheet) {
    return { success: false, error: "Could not open Admin Spreadsheet" };
  }
  var nowStr = new Date().toISOString();
  var actor = updatedBy || "Administrator";
  var existingData = sSheet.getDataRange().getValues();
  var rowIndexByKey = {};
  for (var i = 1; i < existingData.length; i++) {
    var k = String(existingData[i][0] || "").trim().toLowerCase();
    if (k) rowIndexByKey[k] = i + 1;
  }

  for (var d = 0; d < DEFAULT_PORTAL_SECTIONS_ROWS.length; d++) {
    var key = DEFAULT_PORTAL_SECTIONS_ROWS[d][0];
    var label = DEFAULT_PORTAL_SECTIONS_ROWS[d][1];
    var hasKey = sectionsObj && Object.prototype.hasOwnProperty.call(sectionsObj, key);
    var valStr = hasKey ? normalizeSectionStatusCell(sectionsObj[key]) : "ENABLED";

    if (rowIndexByKey[key]) {
      var rowNum = rowIndexByKey[key];
      sSheet.getRange(rowNum, 2, 1, 4).setValues([[label, valStr, nowStr, actor]]);
    } else {
      sSheet.appendRow([key, label, valStr, nowStr, actor]);
    }
  }

  SpreadsheetApp.flush();
  invalidateSectionsCache_();
  return { success: true, sections: sSheet.getDataRange().getValues() };
}

// ----------------------------------------------------
// LIVE PORTAL NOTIFICATIONS TAB (Notifications)
// ----------------------------------------------------
var MAX_NOTIFICATIONS_ROWS = 300;

function getNotificationsSheet(ss, createIfMissing) {
  if (!ss) return null;
  var candidates = ["Notifications", "notifications", "PortalNotifications"];
  var found = null;
  for (var i = 0; i < candidates.length; i++) {
    found = ss.getSheetByName(candidates[i]);
    if (found) break;
  }
  if (!found) {
    var allSheets = ss.getSheets();
    for (var j = 0; j < allSheets.length; j++) {
      var norm = String(allSheets[j].getName() || "").trim().toLowerCase().replace(/\s+/g, "");
      if (norm === "notifications" || norm === "portalnotifications") {
        found = allSheets[j];
        break;
      }
    }
  }
  if (!found) {
    if (!createIfMissing) return null;
    found = ss.insertSheet("Notifications");
  }
  if (found.getLastRow() === 0) {
    found.appendRow([
      "ID",
      "Timestamp",
      "Type",
      "Title",
      "Message",
      "Section",
      "Target Semester",
      "Route",
      "Created By",
      "Login Popup"
    ]);
    try {
      var hr = found.getRange(1, 1, 1, 10);
      hr.setFontWeight("bold");
      hr.setBackground("#EDE9FE");
      found.setFrozenRows(1);
    } catch (e) {}
  } else {
    try {
      var col10Header = String(found.getRange(1, 10).getValue() || "").trim();
      if (!col10Header) {
        found.getRange(1, 10).setValue("Login Popup").setFontWeight("bold").setBackground("#EDE9FE");
      }
    } catch (e) {}
  }
  return found;
}

function addNotificationToSheet(ss, data) {
  if (!ss) {
    return { success: false, error: "Could not open Admin Spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var nSheet = getNotificationsSheet(ss, true);
    if (!nSheet) {
      return { success: false, error: "Could not open Notifications tab" };
    }
    var id = String((data && data.id) || ("notif-" + Date.now() + "-" + Math.floor(100 + Math.random() * 900)));
    var timestamp = String((data && data.timestamp) || new Date().toISOString());
    var type = String((data && data.type) || "CUSTOM").trim().toUpperCase();
    var title = String((data && data.title) || "Portal Update").trim();
    var message = String((data && data.message) || "").trim();
    var section = String((data && data.section) || "Portal").trim();
    var targetSemester = String((data && data.targetSemester) || "ALL").trim().toUpperCase();
    var route = String((data && data.route) || "/dashboard").trim();
    var createdBy = String((data && data.createdBy) || "Administrator").trim();
    var loginPopup = (data && (data.loginPopup === true || String(data.loginPopup).trim().toLowerCase() === "true")) ? "TRUE" : "FALSE";

    var rowValues = [id, timestamp, type, title, message, section, targetSemester, route, createdBy, loginPopup];
    if (nSheet.getLastRow() > 1) {
      nSheet.insertRowBefore(2);
      nSheet.getRange(2, 1, 1, 10).setValues([rowValues]);
    } else {
      nSheet.appendRow(rowValues);
    }

    // Trim oldest rows beyond MAX_NOTIFICATIONS_ROWS
    var lastRow = nSheet.getLastRow();
    if (lastRow > MAX_NOTIFICATIONS_ROWS + 1) {
      nSheet.deleteRows(MAX_NOTIFICATIONS_ROWS + 2, lastRow - (MAX_NOTIFICATIONS_ROWS + 1));
    }

    SpreadsheetApp.flush();
    invalidateNotifsCache_();
    return {
      success: true,
      notification: {
        id: id,
        timestamp: timestamp,
        type: type,
        title: title,
        message: message,
        section: section,
        targetSemester: targetSemester,
        route: route,
        createdBy: createdBy,
        loginPopup: loginPopup === "TRUE"
      }
    };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try {
        lock.releaseLock();
      } catch (e) {}
    }
  }
}

function deleteNotificationFromSheet(ss, notifId) {
  if (!ss) {
    return { success: false, error: "Could not open Admin Spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var nSheet = getNotificationsSheet(ss, false);
    if (!nSheet) {
      return { success: true };
    }
    var targetId = String(notifId || "").trim();
    if (!targetId) {
      return { success: false, error: "Notification ID is required" };
    }
    if (targetId === "ALL") {
      var lr = nSheet.getLastRow();
      if (lr > 1) {
        nSheet.deleteRows(2, lr - 1);
      }
      SpreadsheetApp.flush();
      invalidateNotifsCache_();
      return { success: true };
    }
    var rows = nSheet.getDataRange().getValues();
    for (var i = rows.length - 1; i >= 1; i--) {
      if (String(rows[i][0] || "").trim() === targetId) {
        nSheet.deleteRow(i + 1);
      }
    }
    SpreadsheetApp.flush();
    invalidateNotifsCache_();
    return { success: true };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try {
        lock.releaseLock();
      } catch (e) {}
    }
  }
}

function portalRead_(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || "";
    var customId = (e && e.parameter && e.parameter.spreadsheetId) || "";
    var ss = getAdminSpreadsheet(customId);

    if (action === "GET_ACTIVITY_LOGS") {
      var actUsn = (e && e.parameter && e.parameter.usn) || "";
      var actFolderId = (e && e.parameter && e.parameter.folderId) || "";
      return jsonResponse(readStudentActivityEvents(actUsn, actFolderId, customId));
    }

    if (action === "GET_ACTIVITY_SUMMARY") {
      var sumFolderId = (e && e.parameter && e.parameter.folderId) || "";
      return jsonResponse(getActivityLogsSummary(sumFolderId, customId));
    }

    if (action === "GET_ACTIVITY_ANALYTICS") {
      var anaFolderId = (e && e.parameter && e.parameter.folderId) || "";
      var anaDays = Number((e && e.parameter && e.parameter.days) || 0) || 0;
      return jsonResponse(getActivityAnalytics(anaFolderId, customId, anaDays));
    }

    if (action === "GET_STUDENT_REQUESTS") {
      var reqSS = getAdminSpreadsheet(customId);
      var targetUsn = String((e && e.parameter && e.parameter.usn) || "").trim().toUpperCase();
      var rqSheet = reqSS ? reqSS.getSheetByName("ChangeRequests") : null;
      var rqRows = rqSheet ? rqSheet.getDataRange().getValues() : [];
      var filtered = [];
      for (var ri = 1; ri < rqRows.length; ri++) {
        var rUsn = String(rqRows[ri][2] || "").trim().toUpperCase();
        if (!targetUsn || rUsn === targetUsn) {
          filtered.push({
            id: String(rqRows[ri][0] || ""),
            submitted_at: String(rqRows[ri][1] || ""),
            student_usn: rUsn,
            student_name: String(rqRows[ri][3] || ""),
            field_name: String(rqRows[ri][4] || ""),
            old_value: String(rqRows[ri][5] || ""),
            new_value: String(rqRows[ri][6] || ""),
            reason: String(rqRows[ri][7] || ""),
            status: String(rqRows[ri][8] || "PENDING").toUpperCase(),
            admin_note: String(rqRows[ri][9] || "")
          });
        }
      }
      return jsonResponse({ success: true, requests: filtered.reverse() });
    }

    if (action === "UPDATE_REQUEST" || action === "APPROVE_CHANGE_REQUEST" || action === "REJECT_CHANGE_REQUEST") {
      var upSS = getAdminSpreadsheet(customId);
      var upParams = e && e.parameter ? e.parameter : {};
      return jsonResponse(updateChangeRequestInSheet(upSS, upParams));
    }

    if (action === "GET_NOTIFICATIONS") {
      return jsonResponse(cachedReadJson_(PORTAL_CACHE_NOTIFS_KEY, 60, function () {
        var notifSheet = getNotificationsSheet(ss, true);
        var notifRows = notifSheet ? notifSheet.getDataRange().getValues() : [];
        return { success: true, notifications: notifRows };
      }));
    }

    if (action === "ADD_NOTIFICATION") {
      var nAddSS = getAdminSpreadsheet(customId);
      var np = e && e.parameter ? e.parameter : {};
      return jsonResponse(addNotificationToSheet(nAddSS, np));
    }

    if (action === "DELETE_NOTIFICATION") {
      var nDelSS = getAdminSpreadsheet(customId);
      var dId = (e && e.parameter && e.parameter.id) || "";
      return jsonResponse(deleteNotificationFromSheet(nDelSS, dId));
    }

    if (action === "SETTINGS") {
      return jsonResponse(cachedReadJson_(PORTAL_CACHE_SETTINGS_KEY, 60, function () {
        var setSheet = ss ? ss.getSheetByName("Settings") : null;
        var sData = setSheet ? setSheet.getDataRange().getValues() : [];
        return { success: true, settings: sData };
      }));
    }

    if (action === "SET_LOCK" || action === "LOCK_PORTAL") {
      var isLocked = (e && e.parameter && (e.parameter.is_locked === "true" || e.parameter.is_locked === "TRUE"));
      var lockReason = (e && e.parameter && e.parameter.lock_reason) || "";
      var setSheet = ss ? (ss.getSheetByName("Settings") || ss.insertSheet("Settings")) : null;
      if (setSheet) {
        setSheet.getRange("A1:B1").setValues([["is_locked", isLocked ? "TRUE" : "FALSE"]]);
        setSheet.getRange("A2:B2").setValues([["lock_reason", lockReason]]);
        SpreadsheetApp.flush();
        invalidatePolicyCache_();
        return jsonResponse({ success: true, is_locked: isLocked, lock_reason: lockReason });
      }
      return jsonResponse({ success: false, error: "Settings sheet not found" });
    }

    if (action === "SET_CURRENT_SEMESTER") {
      var semSS = getAdminSpreadsheet(customId);
      var semParams = e && e.parameter ? e.parameter : {};
      var semRes = setCurrentSemesterInSheets(semSS, semParams);
      invalidatePolicyCache_();
      return jsonResponse(semRes);
    }

    if (action === "SET_ATTENDANCE_SCHEME") {
      var attSS = getAdminSpreadsheet(customId);
      var attParams = e && e.parameter ? e.parameter : {};
      var attRes = setAttendanceSchemeInSheets(attSS, attParams);
      invalidateSettingsCache_();
      return jsonResponse(attRes);
    }

    if (action === "SET_SCHEDULE_STATUS") {
      var schSS = getAdminSpreadsheet(customId);
      var schParams = e && e.parameter ? e.parameter : {};
      var schRes = setScheduleStatusInSheets(schSS, schParams);
      invalidateSettingsCache_();
      return jsonResponse(schRes);
    }

    if (action === "GET_SEMESTER_FILES" || action === "SEMESTER_FILES") {
      var targetSemester = (e && e.parameter && e.parameter.semester) ? Number(e.parameter.semester) : null;
      var semCacheKey = targetSemester ? ("portal_drive_sem_" + targetSemester + "_v1") : null;
      var loadSemFiles = function () {
        var rootFolderId = (e && e.parameter && e.parameter.folderId) || resolveOrCreateSemesterFolder(targetSemester, false, e && e.parameter && e.parameter.rootFolderId);
        var result = getSemesterFilesFromDrive(rootFolderId, targetSemester);
        return {
          success: true,
          files: result.files,
          folderName: result.folderName,
          errors: result.errors.length > 0 ? result.errors : undefined
        };
      };
      return jsonResponse(semCacheKey ? cachedReadJson_(semCacheKey, 120, loadSemFiles) : loadSemFiles());
    }

    if (action === "ENSURE_SEMESTER_FOLDERS") {
      var ensureRoot = (e && e.parameter && e.parameter.rootFolderId) || "";
      return jsonResponse(ensureSemesterDataFolders(ensureRoot));
    }

    if (action === "GET_STUDY_MATERIAL" || action === "STUDY_MATERIAL") {
      var smSem = (e && e.parameter && e.parameter.semester) ? Number(e.parameter.semester) : 3;
      var smFolderId = (e && e.parameter && e.parameter.folderId) || "";
      return jsonResponse(cachedReadJson_("portal_drive_study_" + smSem + "_v1", 120, function () {
        return getStudyMaterialTreeFromDrive(smFolderId, smSem);
      }));
    }

    if (action === "GET_NOTICES" || action === "NOTICES") {
      return jsonResponse(cachedReadJson_(PORTAL_CACHE_NOTICES_KEY, 120, function () {
        var nSS = getNoticesSpreadsheet(customId);
        var nSheet = nSS ? (nSS.getSheetByName("Notices") || nSS.getSheets()[0]) : null;
        if (nSheet && nSheet.getLastRow() === 0) {
          nSheet.setName("Notices");
          nSheet.appendRow([
            "Timestamp",
            "Notice ID",
            "Semester",
            "Title",
            "Content",
            "Links",
            "Document Name",
            "Document URL",
            "Folder ID",
            "Folder URL"
          ]);
          try {
            var hr = nSheet.getRange(1, 1, 1, 10);
            hr.setFontWeight("bold");
            hr.setBackground("#F3E8FF");
            nSheet.setFrozenRows(1);
          } catch (e) {}
        }
        var nRows = nSheet ? nSheet.getDataRange().getValues() : [];
        return { success: true, notices: nRows };
      }));
    }

    if (action === "GET_BLOCKED_USERS" || action === "BLOCKED_USERS" || action === "BLOCKED") {
      var bSS = getAdminSpreadsheet(customId);
      var bSheet = getBlockedUsersSheet(bSS, true);
      var bRows = bSheet ? bSheet.getDataRange().getValues() : [];
      return jsonResponse({ success: true, blocked: bRows });
    }

    if (action === "GET_PORTAL_SECTIONS" || action === "PORTAL_SECTIONS") {
      return jsonResponse(cachedReadJson_(PORTAL_CACHE_SECTIONS_KEY, 60, function () {
        var secSS = getAdminSpreadsheet(customId);
        var secSheet = getPortalSectionsSheet(secSS, true);
        var secRows = secSheet ? secSheet.getDataRange().getValues() : [];
        return { success: true, sections: secRows };
      }));
    }

    if (action === "SET_PORTAL_SECTIONS") {
      var secSS = getAdminSpreadsheet(customId);
      var rawSections = (e && e.parameter && e.parameter.sections) || "{}";
      var parsedSections = {};
      try {
        parsedSections = JSON.parse(rawSections);
      } catch (err) {}
      var secActor = (e && e.parameter && e.parameter.updatedBy) || "Administrator";
      return jsonResponse(savePortalSectionsToSheet(secSS, parsedSections, secActor));
    }

    // ----------------------------------------------------
    // GET-based Fallback for BLOCK_USER (guarantees cross-origin writes on Netlify/browsers)
    // ----------------------------------------------------
    if (action === "BLOCK_USER") {
      var bSS = getAdminSpreadsheet(customId);
      return jsonResponse(blockUserInSheet(bSS, e && e.parameter ? e.parameter : {}));
    }

    // ----------------------------------------------------
    // GET-based Fallback for UNBLOCK_USER
    // ----------------------------------------------------
    if (action === "UNBLOCK_USER") {
      var bSS = getAdminSpreadsheet(customId);
      return jsonResponse(unblockUserInSheet(bSS, e && e.parameter ? e.parameter : {}));
    }

    // ----------------------------------------------------
    // GET-based Fallback for ADD_LOG
    // ----------------------------------------------------
    if (action === "ADD_LOG") {
      var logSS = getAdminSpreadsheet(customId);
      var logSheet = logSS ? (logSS.getSheetByName("Logins") || logSS.insertSheet("Logins")) : null;
      if (logSheet) {
        if (logSheet.getLastRow() === 0) {
          logSheet.appendRow(["ID", "Timestamp", "Student Name", "USN", "Email", "Status", "Device", "Reason"]);
        }
        var p = e && e.parameter ? e.parameter : {};
        logSheet.appendRow([
          p.id || ("log-" + Date.now()),
          p.timestamp || new Date().toISOString(),
          p.student_name || "Unknown User",
          p.usn || "N/A",
          p.email || "",
          p.status || "SUCCESS",
          p.device || "",
          p.reason || ""
        ]);
        SpreadsheetApp.flush();
        return jsonResponse({ success: true });
      }
    }

    if (action === "GET_ACADEMIC_CALENDAR") {
      var acSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var acId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      return jsonResponse(cachedReadJson_("portal_calendar_" + acSem + "_v1", 300, function () {
        return getAcademicCalendarFromSheet(acId, acSem);
      }));
    }

    if (action === "SAVE_ACADEMIC_CALENDAR") {
      var acSaveId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      var acSaveSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var rawEvents = (e && e.parameter && e.parameter.events) || "[]";
      var parsedEvents = [];
      try {
        parsedEvents = JSON.parse(rawEvents);
      } catch (err) {}
      var acSaveRes = saveAcademicCalendarToSheet(acSaveId, acSaveSem, parsedEvents);
      invalidateCalendarCache_(acSaveSem);
      return jsonResponse(acSaveRes);
    }

    if (action === "GET_EVENTS") {
      var evId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      return jsonResponse(cachedReadJson_(PORTAL_CACHE_EVENTS_KEY, 300, function () {
        return getEventsFromSheet(evId);
      }));
    }

    if (action === "SAVE_EVENTS") {
      var evSaveId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      var rawPortalEvents = (e && e.parameter && e.parameter.events) || "[]";
      var parsedPortalEvents = [];
      try {
        parsedPortalEvents = JSON.parse(rawPortalEvents);
      } catch (err) {}
      var evSaveRes = saveEventsToSheet(evSaveId, parsedPortalEvents);
      invalidateEventsCache_();
      return jsonResponse(evSaveRes);
    }

    if (action === "GET_FACULTY_DIRECTORY") {
      var facSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var facId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      return jsonResponse(cachedReadJson_("portal_faculty_" + facSem + "_v1", 300, function () {
        return getFacultyDirectoryFromSheet(facId, facSem);
      }));
    }

    if (action === "SAVE_FACULTY_DIRECTORY") {
      var facSaveId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      var facSaveSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var rawFaculty = (e && e.parameter && e.parameter.faculty) || "[]";
      var parsedFaculty = [];
      try {
        parsedFaculty = JSON.parse(rawFaculty);
      } catch (err) {}
      var facSaveRes = saveFacultyDirectoryToSheet(facSaveId, facSaveSem, parsedFaculty);
      invalidateFacultyCache_(facSaveSem);
      return jsonResponse(facSaveRes);
    }

    if (action === "GET_EXAM_SEATING") {
      var seatSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var seatId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      return jsonResponse(cachedReadJson_("portal_seating_" + seatSem + "_v1", 120, function () {
        return getExamSeatingFromSheet(seatId, seatSem);
      }));
    }

    if (action === "SAVE_EXAM_SEATING") {
      var seatSaveId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      var seatSaveSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var rawSeating = (e && e.parameter && e.parameter.entries) || "[]";
      var parsedSeating = [];
      try {
        parsedSeating = JSON.parse(rawSeating);
      } catch (err) {}
      var seatSaveRes = saveExamSeatingToSheet(
        seatSaveId,
        seatSaveSem,
        parsedSeating,
        (e && e.parameter && e.parameter.mergeMode) || "replace_all"
      );
      invalidateSeatingCache_(seatSaveSem);
      return jsonResponse(seatSaveRes);
    }

    if (action === "GET_ASSIGNMENTS") {
      var asgnSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var asgnId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      return jsonResponse(cachedReadJson_("portal_assignments_" + asgnSem + "_v1", 120, function () {
        return getAssignmentsFromSheet(asgnId, asgnSem);
      }));
    }

    if (action === "SAVE_ASSIGNMENTS") {
      var asgnSaveId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      var asgnSaveSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var rawAsgn = (e && e.parameter && e.parameter.assignments) || "[]";
      var parsedAsgn = [];
      try {
        parsedAsgn = JSON.parse(rawAsgn);
      } catch (err) {}
      var asgnSaveRes = saveAssignmentsToSheet(asgnSaveId, asgnSaveSem, parsedAsgn);
      invalidateAssignmentsCache_(asgnSaveSem);
      return jsonResponse(asgnSaveRes);
    }

    if (action === "GET_FORMS") {
      var frmSem = Number((e && e.parameter && e.parameter.semester) || 0) || 0;
      var frmUsn = (e && e.parameter && e.parameter.usn) || "";
      var frmTargetId = (e && e.parameter && e.parameter.formId) || "";
      return jsonResponse(getFormsFromSheet(customId, frmSem, frmUsn, false, frmTargetId));
    }

    if (action === "GET_FORMS_ADMIN") {
      return jsonResponse(getFormsFromSheet(customId, 0, "", true));
    }

    if (action === "GET_FORM_RESPONSES") {
      var respFormId = (e && e.parameter && e.parameter.formId) || "";
      return jsonResponse(getFormResponsesFromSheet(customId, respFormId));
    }

    if (action && action !== "GET_ALL") {
      return jsonResponse({ success: false, error: "Unsupported GET action: " + action });
    }

    var logSheet = ss ? ss.getSheetByName("Logins") : null;
    var reqSheet = ss ? ss.getSheetByName("ChangeRequests") : null;
    var setSheet = ss ? ss.getSheetByName("Settings") : null;
    var nSheet = ss ? ss.getSheetByName("Notices") : null;
    var blockSheet = getBlockedUsersSheet(ss, false);
    var sectionsSheet = getPortalSectionsSheet(ss, false);
    var notifSheet = getNotificationsSheet(ss, false);

    var logs = logSheet ? logSheet.getDataRange().getValues() : [];
    var requests = reqSheet ? reqSheet.getDataRange().getValues() : [];
    var settings = setSheet ? setSheet.getDataRange().getValues() : [];
    var notices = nSheet ? nSheet.getDataRange().getValues() : [];
    var blocked = blockSheet ? blockSheet.getDataRange().getValues() : [];
    var sections = sectionsSheet ? sectionsSheet.getDataRange().getValues() : [];
    var notifications = notifSheet ? notifSheet.getDataRange().getValues() : [];

    return jsonResponse({
      success: true,
      data: {
        logs: logs,
        requests: requests,
        settings: settings,
        notices: notices,
        blocked: blocked,
        sections: sections,
        notifications: notifications
      }
    });
  } catch (err) {
    return jsonResponse({
      success: false,
      error: String(err)
    });
  }
}

function portalWrite_(e) {
  try {
    var body = JSON.parse(e.postData.contents);

    if (body.action === "CLEAR_CACHE") {
      return jsonResponse(clearAllPortalCaches_());
    }

    if (body.action === "ADD_ACTIVITY_LOGS") {
      return jsonResponse(
        appendStudentActivityEvents(
          body.usn,
          body.events,
          body.activityFolderId,
          body.spreadsheetId
        )
      );
    }

    if (
      body.action === "ENSURE_SEMESTER_FOLDERS" ||
      body.action === "UPLOAD_SEMESTER_FILES" ||
      body.action === "UPLOAD_SEMESTER_FILE" ||
      body.action === "DELETE_SEMESTER_FILE" ||
      body.action === "FLATTEN_SEMESTER_FILES" ||
      body.action === "FLATTEN_SEMESTER_FOLDER"
    ) {
      return handleSemesterDrivePostAction(body);
    }

    var activeSS = getAdminSpreadsheet(body.spreadsheetId);
    if (!activeSS) {
      return jsonResponse({ success: false, error: "Could not open Admin Spreadsheet" });
    }

    // ----------------------------------------------------
    // 0. PORTAL NOTIFICATIONS (Notifications tab)
    // ----------------------------------------------------
    if (body.action === "ADD_NOTIFICATION") {
      var nData = body.notification || body;
      return jsonResponse(addNotificationToSheet(activeSS, nData));
    }

    if (body.action === "DELETE_NOTIFICATION") {
      return jsonResponse(deleteNotificationFromSheet(activeSS, body.id));
    }
    
    // ----------------------------------------------------
    // 1. ADD LOGIN AUDIT LOG
    // ----------------------------------------------------
    if (body.action === "ADD_LOG") {
      var logSheet = activeSS.getSheetByName("Logins") || activeSS.insertSheet("Logins");
      if (logSheet.getLastRow() === 0) {
        logSheet.appendRow(["ID", "Timestamp", "Student Name", "USN", "Email", "Status", "Device", "Reason"]);
      }
      var log = body.log;
      logSheet.appendRow([
        log.id,
        log.timestamp,
        log.student_name,
        log.usn,
        log.email,
        log.status,
        log.device || "",
        log.reason || ""
      ]);
      return jsonResponse({ success: true });
    }
    
    // ----------------------------------------------------
    // 2. ADD CHANGE REQUEST (Single or Batch)
    // ----------------------------------------------------
    if (body.action === "ADD_REQUEST") {
      return jsonResponse(addChangeRequestsBatchToSheet(activeSS, [body.request]));
    }

    if (body.action === "ADD_REQUESTS_BATCH") {
      return jsonResponse(addChangeRequestsBatchToSheet(activeSS, body.requests || []));
    }

    // ----------------------------------------------------
    // 2a. APPROVE / REJECT CHANGE REQUEST (+ Update Profile Sheet)
    // ----------------------------------------------------
    if (
      body.action === "UPDATE_REQUEST" ||
      body.action === "APPROVE_CHANGE_REQUEST" ||
      body.action === "REJECT_CHANGE_REQUEST"
    ) {
      var reqRes = updateChangeRequestInSheet(activeSS, body);
      if (reqRes && reqRes.profileUpdated) invalidateRosterCache_();
      return jsonResponse(reqRes);
    }

    // ----------------------------------------------------
    // 2b. DELETE CHANGE REQUEST (Removes row after clicking Done)
    // ----------------------------------------------------
    if (body.action === "DELETE_REQUEST") {
      var rSS = getTargetSpreadsheet(body.spreadsheetId);
      var reqSheet = (rSS && rSS.getSheetByName("ChangeRequests")) || activeSS.getSheetByName("ChangeRequests");
      if (reqSheet) {
        var reqRows = reqSheet.getDataRange().getValues();
        var targetId = String(body.id || "").trim();
        for (var i = reqRows.length - 1; i >= 1; i--) {
          var rowId = String(reqRows[i][0] || "").trim();
          if (rowId === targetId) {
            reqSheet.deleteRow(i + 1);
            break;
          }
        }
      }
      return jsonResponse({ success: true });
    }
    
    // ----------------------------------------------------
    // 3. SET PORTAL LOCK / MAINTENANCE
    // ----------------------------------------------------
    if (body.action === "SET_LOCK") {
      var setSheet = activeSS.getSheetByName("Settings") || activeSS.insertSheet("Settings");
      setSheet.getRange("A1:B1").setValues([["is_locked", body.is_locked ? "TRUE" : "FALSE"]]);
      setSheet.getRange("A2:B2").setValues([["lock_reason", body.lock_reason || ""]]);
      SpreadsheetApp.flush();
      invalidatePolicyCache_();
      return jsonResponse({ success: true });
    }

    if (body.action === "SET_CURRENT_SEMESTER") {
      var semPostRes = setCurrentSemesterInSheets(activeSS, body);
      invalidatePolicyCache_();
      return jsonResponse(semPostRes);
    }

    if (body.action === "SET_ATTENDANCE_SCHEME") {
      var attPostRes = setAttendanceSchemeInSheets(activeSS, body);
      invalidateSettingsCache_();
      return jsonResponse(attPostRes);
    }

    if (body.action === "SET_SCHEDULE_STATUS") {
      var schPostRes = setScheduleStatusInSheets(activeSS, body);
      invalidateSettingsCache_();
      return jsonResponse(schPostRes);
    }

    // ----------------------------------------------------
    // 3b. SET PORTAL SECTIONS VISIBILITY (PortalSections tab)
    // ----------------------------------------------------
    if (body.action === "SET_PORTAL_SECTIONS") {
      return jsonResponse(
        savePortalSectionsToSheet(activeSS, body.sections || {}, body.updatedBy || "Administrator")
      );
    }
    
    // ----------------------------------------------------
    // 4. SAVE TIMETABLE (Directly to Timetable Master Google Sheet)
    // ----------------------------------------------------
    if (body.action === "SAVE_TIMETABLE") {
      var tSS = getTargetSpreadsheet(body.spreadsheetId);
      var tSheet = tSS.getSheetByName("Timetable") || tSS.getSheetByName("Sheet1") || tSS.getSheets()[0];
      
      var existingData = tSheet.getDataRange().getValues();
      var defaultHeader = ["Semester", "Day", "Period", "Timings", "Subject Code", "Subject Name", "Room", "Faculty", "Type"];
      var header = (existingData.length > 0 && existingData[0].length >= 9) ? existingData[0] : defaultHeader;
      
      var targetSem = Number(body.semester) || 3;
      var otherSemRows = [];
      
      // Preserve all rows from other semesters
      for (var r = 1; r < existingData.length; r++) {
        var row = existingData[r];
        if (!row || row.length === 0 || !row[0]) continue;
        var rSem = parseInt(String(row[0]).replace(/\D/g, ""), 10);
        if (rSem !== targetSem) {
          otherSemRows.push(row);
        }
      }
      
      // Build rows for the updated semester from body.schedule
      var newSemRows = [];
      var schedule = body.schedule || [];
      for (var s = 0; s < schedule.length; s++) {
        var daySchedule = schedule[s];
        var dayName = daySchedule.day;
        var lecs = daySchedule.lectures || [];
        for (var l = 0; l < lecs.length; l++) {
          var lec = lecs[l];
          newSemRows.push([
            targetSem,
            dayName,
            lec.period || (l + 1),
            lec.timings || "",
            lec.subjectCode || "",
            lec.subjectName || "",
            lec.room || "—",
            lec.faculty || "—",
            lec.type || "Theory"
          ]);
        }
      }
      
      // Combine: Header + other semesters + updated semester rows
      var finalRows = [header].concat(otherSemRows).concat(newSemRows);
      
      tSheet.clearContents();
      tSheet.getRange(1, 1, finalRows.length, header.length).setValues(finalRows);
      
      return jsonResponse({
        success: true,
        updatedSemester: targetSem,
        totalRows: finalRows.length
      });
    }

    // ----------------------------------------------------
    // 4b. SAVE ACADEMIC CALENDAR (1 dedicated tab per semester: Sem-1 .. Sem-8)
    // ----------------------------------------------------
    if (body.action === "SAVE_ACADEMIC_CALENDAR") {
      var acPostSem = Number(body.semester) || 3;
      var acPostRes = saveAcademicCalendarToSheet(body.spreadsheetId, acPostSem, body.events || []);
      invalidateCalendarCache_(acPostSem);
      return jsonResponse(acPostRes);
    }

    // ----------------------------------------------------
    // 4c. SAVE EVENTS & COMPETITIONS
    // ----------------------------------------------------
    if (body.action === "SAVE_EVENTS") {
      var evPostRes = saveEventsToSheet(body.spreadsheetId, body.events || []);
      invalidateEventsCache_();
      return jsonResponse(evPostRes);
    }

    // ----------------------------------------------------
    // 4d. SAVE FACULTY DIRECTORY (1 dedicated tab per semester: Sem-1 .. Sem-8)
    // ----------------------------------------------------
    if (body.action === "SAVE_FACULTY_DIRECTORY") {
      var facPostSem = Number(body.semester) || 3;
      var facPostRes = saveFacultyDirectoryToSheet(body.spreadsheetId, facPostSem, body.faculty || []);
      invalidateFacultyCache_(facPostSem);
      return jsonResponse(facPostRes);
    }

    // ----------------------------------------------------
    // 4e. SAVE EXAM SEATING (1 dedicated tab per semester: Sem-1 .. Sem-8)
    // ----------------------------------------------------
    if (body.action === "SAVE_EXAM_SEATING") {
      var seatPostSem = Number(body.semester) || 3;
      var seatPostRes = saveExamSeatingToSheet(body.spreadsheetId, seatPostSem, body.entries || [], body.mergeMode || "replace_all");
      invalidateSeatingCache_(seatPostSem);
      return jsonResponse(seatPostRes);
    }

    // ----------------------------------------------------
    // 4f. SAVE ASSIGNMENTS & DEADLINES (1 dedicated tab per semester: Sem-1 .. Sem-8)
    // ----------------------------------------------------
    if (body.action === "SAVE_ASSIGNMENTS") {
      var asgnPostSem = Number(body.semester) || 3;
      var asgnPostRes = saveAssignmentsToSheet(body.spreadsheetId, asgnPostSem, body.assignments || []);
      invalidateAssignmentsCache_(asgnPostSem);
      return jsonResponse(asgnPostRes);
    }

    // ----------------------------------------------------
    // 4g. FORMS MANAGEMENT (1 Google Sheet per Form inside Drive folder)
    // ----------------------------------------------------
    if (body.action === "SAVE_FORM") {
      return jsonResponse(saveFormDefinition(body.spreadsheetId, body.form, body.folderId));
    }

    if (body.action === "SET_FORM_STATUS") {
      return jsonResponse(setFormStatusInSheet(body.spreadsheetId, body.formId, body.status));
    }

    if (body.action === "DUPLICATE_FORM") {
      return jsonResponse(duplicateFormInSheet(body.spreadsheetId, body.formId, body.folderId, body.createdBy));
    }

    if (body.action === "DELETE_FORM") {
      return jsonResponse(deleteFormFromSheet(body.spreadsheetId, body.formId, body.trashSheet !== false));
    }

    if (body.action === "SUBMIT_FORM") {
      return jsonResponse(submitFormResponse(body.spreadsheetId, body));
    }
    
    // ----------------------------------------------------
    // 5. ADD EXAM DATE (Directly to Exam Dates Master Google Sheet)
    // ----------------------------------------------------
    if (body.action === "ADD_EXAM_DATE") {
      var eSS = getTargetSpreadsheet(body.spreadsheetId);
      var eSheet = eSS.getSheetByName("ExamDates") || eSS.getSheetByName("Exams") || eSS.getSheets()[0];
      
      if (eSheet.getLastRow() === 0) {
        eSheet.appendRow(["Semester", "Exam Type", "Date", "Subject Name", "Subject Code", "Timings", "Venue", "Status"]);
      }
      
      var ex = body.exam;
      var dateFormatted = ex.date || "";
      if (dateFormatted && dateFormatted.indexOf("-") !== -1) {
        var dParts = dateFormatted.split("-");
        if (dParts.length === 3 && dParts[0].length === 4) {
          // Convert YYYY-MM-DD -> DD-MM-YY to match existing sheet format (e.g. 26-10-26)
          dateFormatted = dParts[2] + "-" + dParts[1] + "-" + dParts[0].slice(2);
        }
      }
      
      eSheet.appendRow([
        Number(ex.semester) || 3,
        ex.examType || "CAE-1",
        dateFormatted,
        ex.subjectName || "",
        ex.subjectCode || "",
        ex.timings || "10:00 AM - 01:00 PM",
        ex.venue || "—",
        ex.status || "Upcoming"
      ]);
      
      return jsonResponse({ success: true });
    }
    
    // ----------------------------------------------------
    // 6. DELETE EXAM DATE
    // ----------------------------------------------------
    if (body.action === "DELETE_EXAM_DATE") {
      var dSS = getTargetSpreadsheet(body.spreadsheetId);
      var dSheet = dSS.getSheetByName("ExamDates") || dSS.getSheetByName("Exams") || dSS.getSheets()[0];
      var examRows = dSheet.getDataRange().getValues();
      
      var targetSem = body.semester ? Number(body.semester) : null;
      var targetCode = (body.subjectCode || "").trim().toUpperCase();
      
      for (var er = examRows.length - 1; er >= 1; er--) {
        var eRow = examRows[er];
        var matchSem = !targetSem || Number(eRow[0]) === targetSem;
        var matchCode = !targetCode || String(eRow[4]).trim().toUpperCase() === targetCode;
        
        if (matchSem && matchCode) {
          dSheet.deleteRow(er + 1);
          break;
        }
      }
      
      return jsonResponse({ success: true });
    }

    // ----------------------------------------------------
    // 6b. UPDATE / EDIT EXAM DATE
    // ----------------------------------------------------
    if (body.action === "UPDATE_EXAM_DATE" || body.action === "EDIT_EXAM_DATE") {
      var uSS = getTargetSpreadsheet(body.spreadsheetId);
      var uSheet = uSS.getSheetByName("ExamDates") || uSS.getSheetByName("Exams") || uSS.getSheets()[0];
      var uRows = uSheet.getDataRange().getValues();
      
      var origSem = body.originalSemester ? Number(body.originalSemester) : (body.exam ? Number(body.exam.semester) : null);
      var origCode = String(body.originalSubjectCode || (body.exam && body.exam.originalSubjectCode) || (body.exam && body.exam.subjectCode) || "").trim().toUpperCase();
      var origType = String(body.originalExamType || (body.exam && body.exam.originalExamType) || (body.exam && body.exam.examType) || "").trim().toUpperCase();
      
      var ex = body.exam || {};
      var dateFormatted = ex.date || "";
      if (dateFormatted && dateFormatted.indexOf("-") !== -1) {
        var dParts = dateFormatted.split("-");
        if (dParts.length === 3 && dParts[0].length === 4) {
          dateFormatted = dParts[2] + "-" + dParts[1] + "-" + dParts[0].slice(2);
        }
      }

      var rowUpdated = false;
      for (var ur = 1; ur < uRows.length; ur++) {
        var r = uRows[ur];
        var rowSem = Number(r[0]);
        var rowType = String(r[1] || "").trim().toUpperCase();
        var rowCode = String(r[4] || "").trim().toUpperCase();

        var match = (!origSem || rowSem === origSem) &&
                    (!origCode || rowCode === origCode) &&
                    (!origType || rowType === origType);

        if (match) {
          uSheet.getRange(ur + 1, 1, 1, 8).setValues([[
            Number(ex.semester) || rowSem || 3,
            ex.examType || r[1] || "CAE-1",
            dateFormatted || r[2],
            ex.subjectName || r[3] || "",
            ex.subjectCode || r[4] || "",
            ex.timings || r[5] || "10:00 AM - 01:00 PM",
            ex.venue || r[6] || "—",
            ex.status || r[7] || "Upcoming"
          ]]);
          rowUpdated = true;
          break;
        }
      }

      if (!rowUpdated) {
        uSheet.appendRow([
          Number(ex.semester) || 3,
          ex.examType || "CAE-1",
          dateFormatted,
          ex.subjectName || "",
          ex.subjectCode || "",
          ex.timings || "10:00 AM - 01:00 PM",
          ex.venue || "—",
          ex.status || "Upcoming"
        ]);
      }
      SpreadsheetApp.flush();
      return jsonResponse({ success: true, updated: true });
    }

function formatDateToIST(val) {
  var d;
  if (!val) {
    d = new Date();
  } else if (typeof val === "string") {
    var s = val.trim();
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) {
      s += ":00+05:30";
    }
    d = new Date(s);
    if (isNaN(d.getTime())) d = new Date();
  } else if (val instanceof Date) {
    d = val;
  } else {
    d = new Date();
  }
  return Utilities.formatDate(d, "Asia/Kolkata", "yyyy-MM-dd'T'HH:mm:ss'+05:30'");
}

    // ----------------------------------------------------
    // 7. ADD NOTICE (Saves to Google Sheet & uploads document to unique Drive folder)
    // ----------------------------------------------------
    if (body.action === "ADD_NOTICE") {
      var nSS = getNoticesSpreadsheet(body.spreadsheetId);
      if (!nSS) return jsonResponse({ success: false, error: "Could not open Notices spreadsheet." });

      var nSheet = nSS.getSheetByName("Notices");
      if (!nSheet) {
        if (nSS.getSheets().length === 1 && nSS.getSheets()[0].getLastRow() === 0) {
          nSheet = nSS.getSheets()[0];
          nSheet.setName("Notices");
        } else {
          nSheet = nSS.insertSheet("Notices");
        }
      }
      if (nSheet.getLastRow() === 0) {
        nSheet.appendRow([
          "Timestamp",
          "Notice ID",
          "Semester",
          "Title",
          "Content",
          "Links",
          "Document Name",
          "Document URL",
          "Folder ID",
          "Folder URL"
        ]);
        try {
          var hr = nSheet.getRange(1, 1, 1, 10);
          hr.setFontWeight("bold");
          hr.setBackground("#F3E8FF");
          nSheet.setFrozenRows(1);
        } catch (e) {}
      }

      var notice = body.notice || {};
      var noticeId = String(notice.id || ("NTC-" + Date.now())).trim();
      var timestamp = formatDateToIST(notice.timestamp);
      var semester = notice.semester !== undefined ? notice.semester : "ALL";
      var title = notice.title || "";
      var content = notice.content || "";
      var linksJoined = "";
      if (Array.isArray(notice.links)) {
        linksJoined = notice.links.join(", ");
      } else {
        linksJoined = String(notice.links || "");
      }

      // 1. Create unique subfolder for this notice in Google Drive
      var rootFolder = getNoticesRootFolder(body.rootFolderId);
      var noticeFolder = rootFolder.createFolder(noticeId);

      var docNames = [];
      var docUrls = [];
      var documents = [];

      // 2. Put documents into the notice folder if provided (supports multiple files)
      var inputFiles = [];
      if (Array.isArray(notice.files) && notice.files.length > 0) {
        inputFiles = notice.files;
      } else if (notice.file && notice.file.base64 && notice.file.name) {
        inputFiles = [notice.file];
      }

      for (var fi = 0; fi < inputFiles.length; fi++) {
        var fItem = inputFiles[fi];
        if (!fItem || !fItem.base64 || !fItem.name) continue;
        try {
          var cleanBase64 = String(fItem.base64).replace(/^data:[^;]+;base64,/, "");
          var fileBlob = Utilities.newBlob(
            Utilities.base64Decode(cleanBase64),
            fItem.type || "application/octet-stream",
            fItem.name
          );
          var docFile = noticeFolder.createFile(fileBlob);
          var fName = docFile.getName();
          var fUrl = "https://drive.google.com/file/d/" + docFile.getId() + "/view";
          docNames.push(fName);
          docUrls.push(fUrl);
          documents.push({ name: fName, url: fUrl });
        } catch (fErr) {
          Logger.log("Error uploading notice document #" + fi + ": " + fErr);
        }
      }

      var docNameJoined = docNames.join("\n");
      var docUrlJoined = docUrls.join("\n");

      // 3. Append row to Notices sheet
      nSheet.appendRow([
        timestamp,
        noticeId,
        semester,
        title,
        content,
        linksJoined,
        docNameJoined,
        docUrlJoined,
        noticeFolder.getId(),
        noticeFolder.getUrl()
      ]);
      SpreadsheetApp.flush();
      invalidateNoticesCache_();

      return jsonResponse({
        success: true,
        notice: {
          id: noticeId,
          timestamp: timestamp,
          semester: semester,
          title: title,
          content: content,
          links: linksJoined ? linksJoined.split(/[\r\n,]+/).map(function(l) { return l.trim(); }).filter(Boolean) : [],
          documentName: docNames[0] || "",
          documentUrl: docUrls[0] || "",
          documents: documents,
          folderId: noticeFolder.getId(),
          folderUrl: noticeFolder.getUrl()
        }
      });
    }

    // ----------------------------------------------------
    // 8. DELETE NOTICE
    // ----------------------------------------------------
    if (body.action === "DELETE_NOTICE") {
      var nSS = getNoticesSpreadsheet(body.spreadsheetId);
      var nSheet = nSS ? (nSS.getSheetByName("Notices") || nSS.getSheets()[0]) : null;
      if (nSheet) {
        var nRows = nSheet.getDataRange().getValues();
        var targetId = String(body.id || "").trim();
        for (var i = nRows.length - 1; i >= 1; i--) {
          var rowId = String(nRows[i][1] || "").trim();
          if (rowId === targetId) {
            var folderId = String(nRows[i][8] || "").trim();
            if (folderId && folderId.length > 5) {
              try {
                var folder = DriveApp.getFolderById(folderId);
                folder.setTrashed(true);
              } catch (e) {}
            }
            nSheet.deleteRow(i + 1);
            break;
          }
        }
        SpreadsheetApp.flush();
        invalidateNoticesCache_();
      }
      return jsonResponse({ success: true });
    }

    // ----------------------------------------------------
    // 8B. UPDATE / EDIT NOTICE (Updates row in Notices sheet & content in Drive folder)
    // ----------------------------------------------------
    if (body.action === "UPDATE_NOTICE" || body.action === "EDIT_NOTICE") {
      var nSS = getNoticesSpreadsheet(body.spreadsheetId);
      if (!nSS) return jsonResponse({ success: false, error: "Could not open Notices spreadsheet." });

      var nSheet = nSS.getSheetByName("Notices") || nSS.getSheets()[0];
      if (!nSheet) return jsonResponse({ success: false, error: "Notices sheet tab not found." });

      var nRows = nSheet.getDataRange().getValues();
      var targetId = String(body.id || (body.notice && body.notice.id) || "").trim();
      var targetRowIndex = -1;

      for (var i = 1; i < nRows.length; i++) {
        var rowId = String(nRows[i][1] || "").trim();
        if (rowId === targetId) {
          targetRowIndex = i + 1; // 1-based row index
          break;
        }
      }

      if (targetRowIndex === -1) {
        return jsonResponse({ success: false, error: "Notice with ID " + targetId + " not found." });
      }

      var notice = body.notice || {};
      var updatedTimestamp = notice.timestamp ? formatDateToIST(notice.timestamp) : String(nRows[targetRowIndex - 1][0] || "");
      if (notice.timestamp) {
        nSheet.getRange(targetRowIndex, 1).setValue(updatedTimestamp);
      }
      var semester = notice.semester !== undefined ? notice.semester : nRows[targetRowIndex - 1][2];
      var title = notice.title !== undefined ? notice.title : nRows[targetRowIndex - 1][3];
      var content = notice.content !== undefined ? notice.content : nRows[targetRowIndex - 1][4];
      
      var linksJoined = "";
      if (notice.links !== undefined) {
        if (Array.isArray(notice.links)) {
          linksJoined = notice.links.join(", ");
        } else {
          linksJoined = String(notice.links || "");
        }
      } else {
        linksJoined = String(nRows[targetRowIndex - 1][5] || "");
      }

      var existingFolderId = String(nRows[targetRowIndex - 1][8] || "").trim();
      var existingFolderUrl = String(nRows[targetRowIndex - 1][9] || "").trim();

      // Handle documents/files: preserve existing or add new ones
      var existingNames = String(nRows[targetRowIndex - 1][6] || "").split(/\r?\n|\|\|/).map(function(s) { return s.trim(); }).filter(Boolean);
      var existingUrls = String(nRows[targetRowIndex - 1][7] || "").split(/\r?\n|\|\|/).map(function(s) { return s.trim(); }).filter(Boolean);

      var docNames = [];
      var docUrls = [];
      var documents = [];

      if (Array.isArray(notice.documents)) {
        for (var di = 0; di < notice.documents.length; di++) {
          if (notice.documents[di] && notice.documents[di].url) {
            docNames.push(notice.documents[di].name || ("Document " + (di + 1)));
            docUrls.push(notice.documents[di].url);
            documents.push(notice.documents[di]);
          }
        }
      } else {
        docNames = existingNames;
        docUrls = existingUrls;
        for (var k = 0; k < existingUrls.length; k++) {
          documents.push({ name: existingNames[k] || ("Document " + (k + 1)), url: existingUrls[k] });
        }
      }

      // Helper to extract Google Drive file ID from a URL
      function getDriveFileIdFromUrl(u) {
        if (!u) return null;
        var s = String(u).trim();
        var m = s.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) ||
                s.match(/[?&]id=([a-zA-Z0-9_-]+)/) ||
                s.match(/\/d\/([a-zA-Z0-9_-]+)/);
        return m ? m[1] : null;
      }

      // Collect removed / deleted files to trash from Google Drive
      var removedFileIds = [];
      var explicitDeleted = (notice && notice.deletedDocuments) || body.deletedDocuments || (notice && notice.deletedDocumentUrls) || [];
      if (Array.isArray(explicitDeleted)) {
        for (var ed = 0; ed < explicitDeleted.length; ed++) {
          var edItem = explicitDeleted[ed];
          var edUrl = typeof edItem === "string" ? edItem : (edItem && edItem.url);
          var edId = getDriveFileIdFromUrl(edUrl) || (edItem && edItem.id);
          if (edId && removedFileIds.indexOf(edId) === -1) {
            removedFileIds.push(edId);
          }
        }
      }

      // Any file previously attached that is no longer kept in docUrls
      if (Array.isArray(notice.documents)) {
        for (var eu = 0; eu < existingUrls.length; eu++) {
          var oldUrl = existingUrls[eu];
          var isKept = false;
          for (var ku = 0; ku < docUrls.length; ku++) {
            if (docUrls[ku] === oldUrl) {
              isKept = true;
              break;
            }
          }
          if (!isKept && oldUrl) {
            var fId = getDriveFileIdFromUrl(oldUrl);
            if (fId && removedFileIds.indexOf(fId) === -1) {
              removedFileIds.push(fId);
            }
          }
        }
      }

      // Trash removed files from Google Drive by File ID
      for (var rfi = 0; rfi < removedFileIds.length; rfi++) {
        try {
          var fileToTrash = DriveApp.getFileById(removedFileIds[rfi]);
          fileToTrash.setTrashed(true);
          Logger.log("Trashed removed notice file from Drive: " + removedFileIds[rfi]);
        } catch (trashErr) {
          Logger.log("Could not trash file " + removedFileIds[rfi] + ": " + trashErr);
        }
      }

      // Upload new files to the notice folder if provided
      var newFiles = [];
      if (Array.isArray(notice.files) && notice.files.length > 0) {
        newFiles = notice.files;
      } else if (notice.file && notice.file.base64 && notice.file.name) {
        newFiles = [notice.file];
      }

      if (newFiles.length > 0) {
        var noticeFolder = null;
        if (existingFolderId && existingFolderId.length > 5) {
          try {
            noticeFolder = DriveApp.getFolderById(existingFolderId);
          } catch (fe) {}
        }
        if (!noticeFolder) {
          var rootFolder = getNoticesRootFolder(body.rootFolderId);
          noticeFolder = rootFolder.createFolder(targetId);
          existingFolderId = noticeFolder.getId();
          existingFolderUrl = noticeFolder.getUrl();
        }

        for (var fi = 0; fi < newFiles.length; fi++) {
          var fItem = newFiles[fi];
          if (!fItem || !fItem.base64 || !fItem.name) continue;
          try {
            var cleanBase64 = String(fItem.base64).replace(/^data:[^;]+;base64,/, "");
            var fileBlob = Utilities.newBlob(
              Utilities.base64Decode(cleanBase64),
              fItem.type || "application/octet-stream",
              fItem.name
            );
            var docFile = noticeFolder.createFile(fileBlob);
            var fName = docFile.getName();
            var fUrl = "https://drive.google.com/file/d/" + docFile.getId() + "/view";
            docNames.push(fName);
            docUrls.push(fUrl);
            documents.push({ name: fName, url: fUrl });
          } catch (fErr) {
            Logger.log("Error uploading notice document #" + fi + ": " + fErr);
          }
        }
      }

      var docNameJoined = docNames.join("\n");
      var docUrlJoined = docUrls.join("\n");

      // Also clean up notice folder: trash files matching removed IDs
      if (existingFolderId && existingFolderId.length > 5) {
        try {
          var nFolderCheck = DriveApp.getFolderById(existingFolderId);
          if (nFolderCheck) {
            var nFolderFiles = nFolderCheck.getFiles();
            while (nFolderFiles.hasNext()) {
              var nff = nFolderFiles.next();
              var nffId = nff.getId();
              if (removedFileIds.indexOf(nffId) !== -1) {
                try { nff.setTrashed(true); } catch (e) {}
              } else if (docUrls.length === 0 && (!newFiles || newFiles.length === 0)) {
                try { nff.setTrashed(true); } catch (e) {}
              }
            }
          }
        } catch (cleanFolderErr) {
          Logger.log("Error cleaning notice folder: " + cleanFolderErr);
        }
      }

      // Update row in sheet: Semester (Col C/3), Title (Col D/4), Content (Col E/5), Links (Col F/6), Document Name (Col G/7), Document URL (Col H/8), Folder ID (Col I/9), Folder URL (Col J/10)
      nSheet.getRange(targetRowIndex, 3, 1, 8).setValues([[
        semester,
        title,
        content,
        linksJoined,
        docNameJoined,
        docUrlJoined,
        existingFolderId,
        existingFolderUrl
      ]]);
      SpreadsheetApp.flush();
      invalidateNoticesCache_();

      return jsonResponse({
        success: true,
        notice: {
          id: targetId,
          timestamp: updatedTimestamp,
          semester: semester,
          title: title,
          content: content,
          links: linksJoined ? linksJoined.split(/[\r\n,]+/).map(function(s){return s.trim();}).filter(Boolean) : [],
          documents: documents,
          documentName: docNames[0] || "",
          documentUrl: docUrls[0] || "",
          folderId: existingFolderId,
          folderUrl: existingFolderUrl
        }
      });
    }
    
    // ----------------------------------------------------
    // 9. BLOCK USER ID (Stored in 'blocked users' tab of Admin Google Sheet)
    // ----------------------------------------------------
    if (body.action === "BLOCK_USER") {
      return jsonResponse(blockUserInSheet(activeSS, body));
    }

    // ----------------------------------------------------
    // 10. UNBLOCK USER ID (Removes row from 'blocked users' tab)
    // ----------------------------------------------------
    if (body.action === "UNBLOCK_USER") {
      return jsonResponse(unblockUserInSheet(activeSS, body));
    }

    return jsonResponse({ success: true, message: "Action processed" });
  } catch (err) {
    return jsonResponse({ success: false, error: err.toString() });
  }
}


function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}


function doGet() {
  return jsonResponse({success:false});
}


function doPost(e) {
  try {
    var message = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('PORTAL_SCRIPT_SECRET');
    if (!secret || secret.length < 32 || message.secret !== secret) return jsonResponse({success:false});
    var data = message.data;
    if (message.op === 'GET') return portalRead_({parameter:data});
    if (message.op === 'POST') return portalWrite_({postData:{contents:JSON.stringify(data)}});
    if (message.op === 'access') {
      var pWrap = getCachedPolicy_(data.admin, null);
      if (!pWrap.policy) return jsonResponse({success:false});
      var c = getScriptCacheSafe_();
      var csv = c ? c.get(PORTAL_CACHE_PROFILE_CSV_KEY) : null;
      if (!csv) {
        var rosterTab = SpreadsheetApp.openById(data.profile).getSheets()[0];
        csv = portalCsv_(rosterTab);
        if (c && csv.length < 90000) {
          try { c.put(PORTAL_CACHE_PROFILE_CSV_KEY, csv, 60); } catch (ce) {}
        }
      }
      return jsonResponse({success:true,csv:csv,locked:pWrap.policy.locked,blocked:pWrap.policy.blocked});
    }
    if (message.op === 'get_forms_verified') {
      var vg = verifyStudentFast_(data.admin, data.profile, data.email);
      if (!vg.ok) return jsonResponse({success:false,code:'ACCESS_DENIED',error:vg.error});
      var semToUse = Number(data.semester) || vg.student.semester || 3;
      return jsonResponse(getFormsFromSheet(data.admin, semToUse, vg.student.usn, false, data.formId || '', vg.adminSS));
    }
    if (message.op === 'get_verified') {
      var vGet = verifyStudentFast_(data.admin, data.profile, data.email);
      if (!vGet.ok) return jsonResponse({success:false,code:'ACCESS_DENIED',error:vGet.error});
      var reqParams = data.params || {};
      reqParams.usn = vGet.student.usn;
      if (!reqParams.semester) reqParams.semester = vGet.student.semester || 3;
      var readOut = portalRead_({parameter: reqParams});
      if (reqParams.action === 'GET_EXAM_SEATING' || reqParams.action === 'GET_STUDENT_REQUESTS') {
        try {
          var parsedOut = JSON.parse(readOut.getContent());
          if (reqParams.action === 'GET_EXAM_SEATING' && parsedOut && Array.isArray(parsedOut.entries)) {
            var myUsn = String(vGet.student.usn || '').trim().toLowerCase();
            parsedOut.entries = parsedOut.entries.filter(function(r){ return String((r && r.usn) || '').trim().toLowerCase() === myUsn; });
          }
          return jsonResponse(parsedOut);
        } catch (poErr) {}
      }
      return readOut;
    }
    if (message.op === 'records_verified') {
      var vRec = verifyStudentFast_(data.admin, data.profile, data.email);
      if (!vRec.ok) return jsonResponse({success:false,code:'ACCESS_DENIED',error:vRec.error});
      if (data.kind === 'profile') {
        var rc = getScriptCacheSafe_();
        var rCsv = rc ? rc.get(PORTAL_CACHE_PROFILE_CSV_KEY) : null;
        if (!rCsv) {
          rCsv = portalCsv_(SpreadsheetApp.openById(data.profile).getSheets()[0]);
          if (rc && rCsv.length < 90000) {
            try { rc.put(PORTAL_CACHE_PROFILE_CSV_KEY, rCsv, 60); } catch (ce) {}
          }
        }
        return jsonResponse({success:true,student:{usn:vRec.student.usn,email:vRec.student.email},csv:[rCsv]});
      }
      var recCache = getScriptCacheSafe_();
      var dynVer = getDynamicCacheVersion_();
      var tabTag = (data.tabs || []).map(function(names){ return (names || []).join("."); }).join("__").replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 80);
      var idTag = String(data.id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(-16);
      var recCacheKey = ("portal_rec_" + dynVer + "_" + String(data.kind || "") + "_" + idTag + "_" + tabTag).slice(0, 240);
      var cachedRecRaw = recCache ? recCache.get(recCacheKey) : null;
      var recCsv = null;
      if (cachedRecRaw) {
        try { recCsv = JSON.parse(cachedRecRaw); } catch (rcErr) { recCsv = null; }
      }
      if (!Array.isArray(recCsv)) {
        var rTabs = SpreadsheetApp.openById(data.id).getSheets();
        recCsv = (data.tabs || []).map(function(names){
          if (names[0] === '') return portalCsv_(rTabs[0]);
          for (var i=0;i<names.length;i++){
            var key = String(names[i]).toLowerCase();
            var tab = rTabs.find(function(t){return t.getName().toLowerCase()===key || String(t.getSheetId())===key;});
            if (tab) return portalCsv_(tab);
          }
          return '';
        });
        if (recCache && recCsv[0]) {
          try {
            var serialized = JSON.stringify(recCsv);
            if (serialized.length < 90000) recCache.put(recCacheKey, serialized, 120);
          } catch (putErr) {}
        }
      }
      return jsonResponse({success:!!recCsv[0],student:{usn:vRec.student.usn,email:vRec.student.email},csv:recCsv});
    }
    if (message.op === 'submit_form_verified') {
      var vs = verifyStudentFast_(data.admin, data.profile, data.email);
      if (!vs.ok) return jsonResponse({success:false,code:'ACCESS_DENIED',error:vs.error});
      return jsonResponse(submitFormResponse(data.admin, {
        formId: data.formId,
        answers: data.answers,
        prefilled: data.prefilled,
        resubmit: data.resubmit === true,
        student: vs.student
      }, vs.adminSS));
    }
    if (message.op === 'probe') {
      var book = SpreadsheetApp.openById(data.id);
      var targetTab = data.tab ? book.getSheetByName(data.tab) : book.getSheets()[0];
      return jsonResponse({success:!!targetTab});
    }
    if (message.op === 'sheets') {
      var tabs = SpreadsheetApp.openById(data.id).getSheets();
      var csv = data.tabs.map(function(names){
        if (names[0] === '') return portalCsv_(tabs[0]);
        for (var i=0;i<names.length;i++){
          var key = String(names[i]).toLowerCase();
          var tab = tabs.find(function(t){return t.getName().toLowerCase()===key || String(t.getSheetId())===key;});
          if (tab) return portalCsv_(tab);
        }
        return '';
      });
      return jsonResponse({success:!!csv[0],csv:csv});
    }
  } catch (error) { return jsonResponse({success:false}); }
  return jsonResponse({success:false});
}

function portalCsv_(tab) {
  return tab.getDataRange().getDisplayValues().map(function(row){
    return row.map(function(cell){return '"' + String(cell).replace(/"/g,'""') + '"';}).join(',');
  }).join('\n');
}
