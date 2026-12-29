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
      return { success: true };
    }
    var rows = nSheet.getDataRange().getValues();
    for (var i = rows.length - 1; i >= 1; i--) {
      if (String(rows[i][0] || "").trim() === targetId) {
        nSheet.deleteRow(i + 1);
      }
    }
    SpreadsheetApp.flush();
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
      var notifSheet = getNotificationsSheet(ss, true);
      var notifRows = notifSheet ? notifSheet.getDataRange().getValues() : [];
      return jsonResponse({ success: true, notifications: notifRows });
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
      var setSheet = ss ? ss.getSheetByName("Settings") : null;
      var sData = setSheet ? setSheet.getDataRange().getValues() : [];
      return jsonResponse({ success: true, settings: sData });
    }

    if (action === "SET_LOCK" || action === "LOCK_PORTAL") {
      var isLocked = (e && e.parameter && (e.parameter.is_locked === "true" || e.parameter.is_locked === "TRUE"));
      var lockReason = (e && e.parameter && e.parameter.lock_reason) || "";
      var setSheet = ss ? (ss.getSheetByName("Settings") || ss.insertSheet("Settings")) : null;
      if (setSheet) {
        setSheet.getRange("A1:B1").setValues([["is_locked", isLocked ? "TRUE" : "FALSE"]]);
        setSheet.getRange("A2:B2").setValues([["lock_reason", lockReason]]);
        SpreadsheetApp.flush();
        return jsonResponse({ success: true, is_locked: isLocked, lock_reason: lockReason });
      }
      return jsonResponse({ success: false, error: "Settings sheet not found" });
    }

    if (action === "SET_CURRENT_SEMESTER") {
      var semSS = getAdminSpreadsheet(customId);
      var semParams = e && e.parameter ? e.parameter : {};
      return jsonResponse(setCurrentSemesterInSheets(semSS, semParams));
    }

    if (action === "SET_ATTENDANCE_SCHEME") {
      var attSS = getAdminSpreadsheet(customId);
      var attParams = e && e.parameter ? e.parameter : {};
      return jsonResponse(setAttendanceSchemeInSheets(attSS, attParams));
    }

    if (action === "SET_SCHEDULE_STATUS") {
      var schSS = getAdminSpreadsheet(customId);
      var schParams = e && e.parameter ? e.parameter : {};
      return jsonResponse(setScheduleStatusInSheets(schSS, schParams));
    }

    if (action === "GET_SEMESTER_FILES" || action === "SEMESTER_FILES") {
      var targetSemester = (e && e.parameter && e.parameter.semester) ? Number(e.parameter.semester) : null;
      var rootFolderId = (e && e.parameter && e.parameter.folderId) || resolveOrCreateSemesterFolder(targetSemester, false, e && e.parameter && e.parameter.rootFolderId);
      var result = getSemesterFilesFromDrive(rootFolderId, targetSemester);
      return jsonResponse({
        success: true,
        files: result.files,
        folderName: result.folderName,
        errors: result.errors.length > 0 ? result.errors : undefined
      });
    }

    if (action === "ENSURE_SEMESTER_FOLDERS") {
      var ensureRoot = (e && e.parameter && e.parameter.rootFolderId) || "";
      return jsonResponse(ensureSemesterDataFolders(ensureRoot));
    }

    if (action === "GET_STUDY_MATERIAL" || action === "STUDY_MATERIAL") {
      var smSem = (e && e.parameter && e.parameter.semester) ? Number(e.parameter.semester) : 3;
      var smFolderId = (e && e.parameter && e.parameter.folderId) || "";
      return jsonResponse(getStudyMaterialTreeFromDrive(smFolderId, smSem));
    }

    if (action === "GET_NOTICES" || action === "NOTICES") {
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
      return jsonResponse({ success: true, notices: nRows });
    }

    if (action === "GET_BLOCKED_USERS" || action === "BLOCKED_USERS" || action === "BLOCKED") {
      var bSS = getAdminSpreadsheet(customId);
      var bSheet = getBlockedUsersSheet(bSS, true);
      var bRows = bSheet ? bSheet.getDataRange().getValues() : [];
      return jsonResponse({ success: true, blocked: bRows });
    }

    if (action === "GET_PORTAL_SECTIONS" || action === "PORTAL_SECTIONS") {
      var secSS = getAdminSpreadsheet(customId);
      var secSheet = getPortalSectionsSheet(secSS, true);
      var secRows = secSheet ? secSheet.getDataRange().getValues() : [];
      return jsonResponse({ success: true, sections: secRows });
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
      return jsonResponse(getAcademicCalendarFromSheet(acId, acSem));
    }

    if (action === "SAVE_ACADEMIC_CALENDAR") {
      var acSaveId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      var acSaveSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var rawEvents = (e && e.parameter && e.parameter.events) || "[]";
      var parsedEvents = [];
      try {
        parsedEvents = JSON.parse(rawEvents);
      } catch (err) {}
      return jsonResponse(saveAcademicCalendarToSheet(acSaveId, acSaveSem, parsedEvents));
    }

    if (action === "GET_EVENTS") {
      var evId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      return jsonResponse(getEventsFromSheet(evId));
    }

    if (action === "SAVE_EVENTS") {
      var evSaveId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      var rawPortalEvents = (e && e.parameter && e.parameter.events) || "[]";
      var parsedPortalEvents = [];
      try {
        parsedPortalEvents = JSON.parse(rawPortalEvents);
      } catch (err) {}
      return jsonResponse(saveEventsToSheet(evSaveId, parsedPortalEvents));
    }

    if (action === "GET_FACULTY_DIRECTORY") {
      var facSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var facId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      return jsonResponse(getFacultyDirectoryFromSheet(facId, facSem));
    }

    if (action === "SAVE_FACULTY_DIRECTORY") {
      var facSaveId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      var facSaveSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var rawFaculty = (e && e.parameter && e.parameter.faculty) || "[]";
      var parsedFaculty = [];
      try {
        parsedFaculty = JSON.parse(rawFaculty);
      } catch (err) {}
      return jsonResponse(saveFacultyDirectoryToSheet(facSaveId, facSaveSem, parsedFaculty));
    }

    if (action === "GET_EXAM_SEATING") {
      var seatSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var seatId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      return jsonResponse(getExamSeatingFromSheet(seatId, seatSem));
    }

    if (action === "SAVE_EXAM_SEATING") {
      var seatSaveId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      var seatSaveSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var rawSeating = (e && e.parameter && e.parameter.entries) || "[]";
      var parsedSeating = [];
      try {
        parsedSeating = JSON.parse(rawSeating);
      } catch (err) {}
      return jsonResponse(
        saveExamSeatingToSheet(
          seatSaveId,
          seatSaveSem,
          parsedSeating,
          (e && e.parameter && e.parameter.mergeMode) || "replace_all"
        )
      );
    }

    if (action === "GET_ASSIGNMENTS") {
      var asgnSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var asgnId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      return jsonResponse(getAssignmentsFromSheet(asgnId, asgnSem));
    }

    if (action === "SAVE_ASSIGNMENTS") {
      var asgnSaveId = (e && e.parameter && e.parameter.spreadsheetId) || customId;
      var asgnSaveSem = Number((e && e.parameter && e.parameter.semester) || 3) || 3;
      var rawAsgn = (e && e.parameter && e.parameter.assignments) || "[]";
      var parsedAsgn = [];
      try {
        parsedAsgn = JSON.parse(rawAsgn);
      } catch (err) {}
      return jsonResponse(saveAssignmentsToSheet(asgnSaveId, asgnSaveSem, parsedAsgn));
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
      return jsonResponse(updateChangeRequestInSheet(activeSS, body));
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
      return jsonResponse({ success: true });
    }

    if (body.action === "SET_CURRENT_SEMESTER") {
      return jsonResponse(setCurrentSemesterInSheets(activeSS, body));
    }

    if (body.action === "SET_ATTENDANCE_SCHEME") {
      return jsonResponse(setAttendanceSchemeInSheets(activeSS, body));
    }

    if (body.action === "SET_SCHEDULE_STATUS") {
      return jsonResponse(setScheduleStatusInSheets(activeSS, body));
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
      return jsonResponse(
        saveAcademicCalendarToSheet(
          body.spreadsheetId,
          Number(body.semester) || 3,
          body.events || []
        )
      );
    }

    // ----------------------------------------------------
    // 4c. SAVE EVENTS & COMPETITIONS
    // ----------------------------------------------------
    if (body.action === "SAVE_EVENTS") {
      return jsonResponse(
        saveEventsToSheet(
          body.spreadsheetId,
          body.events || []
        )
      );
    }

    // ----------------------------------------------------
    // 4d. SAVE FACULTY DIRECTORY (1 dedicated tab per semester: Sem-1 .. Sem-8)
    // ----------------------------------------------------
    if (body.action === "SAVE_FACULTY_DIRECTORY") {
      return jsonResponse(
        saveFacultyDirectoryToSheet(
          body.spreadsheetId,
          Number(body.semester) || 3,
          body.faculty || []
        )
      );
    }

    // ----------------------------------------------------
    // 4e. SAVE EXAM SEATING (1 dedicated tab per semester: Sem-1 .. Sem-8)
    // ----------------------------------------------------
    if (body.action === "SAVE_EXAM_SEATING") {
      return jsonResponse(
        saveExamSeatingToSheet(
          body.spreadsheetId,
          Number(body.semester) || 3,
          body.entries || [],
          body.mergeMode || "replace_all"
        )
      );
    }

    // ----------------------------------------------------
    // 4f. SAVE ASSIGNMENTS & DEADLINES (1 dedicated tab per semester: Sem-1 .. Sem-8)
    // ----------------------------------------------------
    if (body.action === "SAVE_ASSIGNMENTS") {
      return jsonResponse(
        saveAssignmentsToSheet(
          body.spreadsheetId,
          Number(body.semester) || 3,
          body.assignments || []
        )
      );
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

function handleSemesterDrivePostAction(body) {
  if (body.action === "ENSURE_SEMESTER_FOLDERS") {
    return jsonResponse(ensureSemesterDataFolders(body.rootFolderId || ""));
  }

  if (body.action === "UPLOAD_SEMESTER_FILES" || body.action === "UPLOAD_SEMESTER_FILE") {
    var targetSem = Number(body.semester) || 3;
    var targetFolderId = body.folderId || resolveOrCreateSemesterFolder(targetSem, true, body.rootFolderId || "");
    if (!targetFolderId) {
      return jsonResponse({ success: false, error: "No target folder ID found for Semester " + targetSem });
    }

    var targetFolder = null;
    try {
      targetFolder = DriveApp.getFolderById(targetFolderId);
    } catch (fErr) {
      return jsonResponse({ success: false, error: "Could not open Google Drive folder: " + fErr.toString() });
    }

    // Files ALWAYS go directly into the root semester folder (NO subject subfolders)
    var uploadFolder = targetFolder;

    // Auto-flatten: If any files were previously placed in subfolders (e.g. 'DSA'), move them up to the root folder & trash the empty subfolders
    try {
      var existingSubs = targetFolder.getFolders();
      while (existingSubs.hasNext()) {
        var sub = existingSubs.next();
        var subFiles = sub.getFiles();
        while (subFiles.hasNext()) {
          var sf = subFiles.next();
          targetFolder.addFile(sf);
          sub.removeFile(sf);
        }
        sub.setTrashed(true);
      }
    } catch (cleanErr) {
      Logger.log("Auto-flatten note: " + cleanErr);
    }

    var uploadedFiles = [];
    var inputFiles = [];
    if (Array.isArray(body.files) && body.files.length > 0) {
      inputFiles = body.files;
    } else if (body.file && body.file.base64 && body.file.name) {
      inputFiles = [body.file];
    }

    for (var ufi = 0; ufi < inputFiles.length; ufi++) {
      var ufItem = inputFiles[ufi];
      if (!ufItem || !ufItem.base64 || !ufItem.name) continue;
      try {
        var cleanBase64 = String(ufItem.base64).replace(/^data:[^;]+;base64,/, "");
        var fileBlob = Utilities.newBlob(
          Utilities.base64Decode(cleanBase64),
          ufItem.type || "application/octet-stream",
          ufItem.name
        );
        var newFile = uploadFolder.createFile(fileBlob);
        try {
          newFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        } catch (nfErr) {}

        var formatted = formatDriveFile(newFile, targetSem, uploadFolder.getName());
        uploadedFiles.push(formatted);
      } catch (uErr) {
        Logger.log("Error uploading semester file #" + ufi + ": " + uErr);
      }
    }

    return jsonResponse({
      success: true,
      files: uploadedFiles,
      folderName: uploadFolder.getName(),
      folderUrl: uploadFolder.getUrl(),
      count: uploadedFiles.length
    });
  }

  if (body.action === "DELETE_SEMESTER_FILE") {
    var fileId = body.fileId;
    if (!fileId) {
      return jsonResponse({ success: false, error: "Missing fileId parameter" });
    }
    try {
      var fileToTrash = DriveApp.getFileById(fileId);
      fileToTrash.setTrashed(true);
      return jsonResponse({ success: true, fileId: fileId, message: "File trashed successfully" });
    } catch (trErr) {
      return jsonResponse({ success: false, error: "Failed to trash file: " + trErr.toString() });
    }
  }

  if (body.action === "FLATTEN_SEMESTER_FILES" || body.action === "FLATTEN_SEMESTER_FOLDER") {
    var flatSem = Number(body.semester) || 3;
    var fFolderId = body.folderId || resolveOrCreateSemesterFolder(flatSem, false, body.rootFolderId || "");
    var movedCount = 0;
    if (fFolderId) {
      try {
        var semRoot = DriveApp.getFolderById(fFolderId);
        var subFolders = semRoot.getFolders();
        while (subFolders.hasNext()) {
          var subF = subFolders.next();
          var sfList = subF.getFiles();
          while (sfList.hasNext()) {
            var oneFile = sfList.next();
            semRoot.addFile(oneFile);
            subF.removeFile(oneFile);
            movedCount++;
          }
          subF.setTrashed(true);
        }
      } catch (fErr) {
        return jsonResponse({ success: false, error: fErr.toString() });
      }
    }
    return jsonResponse({ success: true, movedCount: movedCount });
  }

  return jsonResponse({ success: false, error: "Unknown Drive action" });
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ----------------------------------------------------
// GOOGLE DRIVE SEMESTER FILES RETRIEVER
// ----------------------------------------------------
function getSemesterDriveFolderConfig() {
  return {
    1: getScriptProperty("SEMESTER_1_DRIVE_FOLDER_ID", ""),
    2: getScriptProperty("SEMESTER_2_DRIVE_FOLDER_ID", ""),
    3: getScriptProperty("SEMESTER_3_DRIVE_FOLDER_ID", ""),
    4: getScriptProperty("SEMESTER_4_DRIVE_FOLDER_ID", ""),
    5: getScriptProperty("SEMESTER_5_DRIVE_FOLDER_ID", ""),
    6: getScriptProperty("SEMESTER_6_DRIVE_FOLDER_ID", ""),
    7: getScriptProperty("SEMESTER_7_DRIVE_FOLDER_ID", ""),
    8: getScriptProperty("SEMESTER_8_DRIVE_FOLDER_ID", "")
  };
}

function getSemesterDataRootFolderId(customRootId) {
  return (customRootId && String(customRootId).trim()) ||
    getScriptProperty("SEMESTER_DATA_ROOT_FOLDER_ID", "");
}

function resolveOrCreateSemesterFolder(sem, createIfMissing, customRootId) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(sem || 3), 10) || 3));
  var cfg = getSemesterDriveFolderConfig();
  if (cfg[semNum] && String(cfg[semNum]).length > 10) {
    return cfg[semNum];
  }
  var rootId = getSemesterDataRootFolderId(customRootId);
  if (!rootId) return "";
  try {
    var rootFolder = DriveApp.getFolderById(rootId);
    var subs = rootFolder.getFolders();
    var targetPattern = new RegExp("(?:sem|semester)[\\s\\-_]*" + semNum + "\\b", "i");
    while (subs.hasNext()) {
      var sf = subs.next();
      if (targetPattern.test(String(sf.getName() || ""))) {
        var foundId = sf.getId();
        try { PropertiesService.getScriptProperties().setProperty("SEMESTER_" + semNum + "_DRIVE_FOLDER_ID", foundId); } catch (e) {}
        return foundId;
      }
    }
    if (!createIfMissing) return "";
    var created = rootFolder.createFolder("SBJIT-SP-SD-SEM" + semNum);
    try { created.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (sErr) {}
    var createdId = created.getId();
    try { PropertiesService.getScriptProperties().setProperty("SEMESTER_" + semNum + "_DRIVE_FOLDER_ID", createdId); } catch (e) {}
    return createdId;
  } catch (err) {
    Logger.log("resolveOrCreateSemesterFolder failed: " + err);
    return "";
  }
}

/**
 * Run directly in Apps Script (`ensureSemesterDataFolders`) or via Web App
 * to create missing SBJIT-SP-SD-SEM1..8 folders inside SBJIT-SP-Semester_Data.
 */
function ensureSemesterDataFolders(customRootId) {
  var rootId = getSemesterDataRootFolderId(customRootId);
  if (!rootId) {
    return { success: false, error: "SEMESTER_DATA_ROOT_FOLDER_ID is not configured." };
  }
  try {
    var rootFolder = DriveApp.getFolderById(rootId);
    var existingBySem = {};
    var subs = rootFolder.getFolders();
    while (subs.hasNext()) {
      var sf = subs.next();
      var m = String(sf.getName() || "").match(/(?:sem|semester)[\s\-_]*([1-8])\b/i);
      if (m) {
        existingBySem[parseInt(m[1], 10)] = sf.getId();
      }
    }
    var createdNames = [];
    for (var s = 1; s <= 8; s++) {
      if (!existingBySem[s]) {
        var newName = "SBJIT-SP-SD-SEM" + s;
        var nf = rootFolder.createFolder(newName);
        try { nf.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (sErr) {}
        existingBySem[s] = nf.getId();
        createdNames.push(newName);
      }
      try { PropertiesService.getScriptProperties().setProperty("SEMESTER_" + s + "_DRIVE_FOLDER_ID", existingBySem[s]); } catch (e) {}
    }
    Logger.log("Semester Data Folders ready: " + JSON.stringify(existingBySem));
    return { success: true, folders: existingBySem, created: createdNames };
  } catch (err) {
    return { success: false, error: err.toString() };
  }
}

function getSemesterFilesFromDrive(targetFolderId, requestedSem) {
  var results = [];
  var errors = [];
  var folderName = "";
  var semesterFolders = getSemesterDriveFolderConfig();

  try {
    var targets = [];
    if (targetFolderId && String(targetFolderId).trim().length > 10) {
      targets.push({ id: String(targetFolderId).trim(), sem: requestedSem || 3 });
    } else if (requestedSem && semesterFolders[requestedSem] && semesterFolders[requestedSem].length > 10) {
      targets.push({ id: semesterFolders[requestedSem], sem: requestedSem });
    } else {
      for (var s in semesterFolders) {
        if (semesterFolders[s] && semesterFolders[s].length > 10) {
          targets.push({ id: semesterFolders[s], sem: Number(s) });
        }
      }
    }

    for (var i = 0; i < targets.length; i++) {
      var item = targets[i];
      try {
        var folder = DriveApp.getFolderById(item.id);
        var sem = item.sem;
        folderName = folder.getName();

        // 1. Files in the semester folder directly
        var directFiles = folder.getFiles();
        while (directFiles.hasNext()) {
          var f = directFiles.next();
          if (f.isTrashed()) continue;
          results.push(formatDriveFile(f, sem, folderName));
        }

        // 2. Files in subfolders (e.g. subject folders or units)
        var subFolders = folder.getFolders();
        while (subFolders.hasNext()) {
          var sub = subFolders.next();
          var subFiles = sub.getFiles();
          while (subFiles.hasNext()) {
            var sf = subFiles.next();
            if (sf.isTrashed()) continue;
            results.push(formatDriveFile(sf, sem, sub.getName()));
          }
        }
      } catch (fErr) {
        errors.push("Folder " + item.id + " error: " + fErr.toString());
      }
    }
  } catch (err) {
    errors.push("General DriveApp error: " + err.toString());
  }
  return { files: results, folderName: folderName, errors: errors };
}

/**
 * Run this function directly inside Google Apps Script editor
 * to move any files trapped in subfolders (e.g. 'DSA') directly into the root semester folder
 * and delete the empty subfolders!
 */
function flattenSemesterFolders(customFolderMap) {
  var folders = customFolderMap || getSemesterDriveFolderConfig();
  for (var s in folders) {
    if (!folders[s] || folders[s].length <= 10) continue;
    try {
      var root = DriveApp.getFolderById(folders[s]);
      var subs = root.getFolders();
      while (subs.hasNext()) {
        var sub = subs.next();
        var files = sub.getFiles();
        while (files.hasNext()) {
          var f = files.next();
          root.addFile(f);
          sub.removeFile(f);
          Logger.log("Moved file: " + f.getName() + " to root folder: " + root.getName());
        }
        sub.setTrashed(true);
        Logger.log("Trashed subfolder: " + sub.getName());
      }
    } catch (e) {
      Logger.log("Flatten semester " + s + " error: " + e);
    }
  }
  Logger.log("Finished flattening all semester folders! All files are now in the root semester folders.");
}

/**
 * 1. SELECT THIS FUNCTION IN TOOLBAR AND CLICK 'RUN'
 * Automatically sets all semester folders and all existing files inside them
 * to "Anyone with the link: Viewer".
 * This immediately eliminates the "403 Forbidden" error on file downloads!
 */
function makeDriveFoldersPublic(customFolderIds) {
  var folderIds = Array.isArray(customFolderIds) && customFolderIds.length > 0 ? customFolderIds : [];
  if (folderIds.length === 0) {
    var semFolders = getSemesterDriveFolderConfig();
    for (var k in semFolders) {
      if (semFolders[k] && semFolders[k].length > 10) folderIds.push(semFolders[k]);
    }
    var noticesRoot = getNoticesRootFolder();
    if (noticesRoot) folderIds.push(noticesRoot.getId());
  }

  folderIds.forEach(function(fid) {
    try {
      var folder = DriveApp.getFolderById(fid);
      folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      Logger.log("Folder '" + folder.getName() + "' set to ANYONE_WITH_LINK.");

      var files = folder.getFiles();
      var count = 0;
      while (files.hasNext()) {
        var f = files.next();
        f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        count++;
      }
      Logger.log("Updated " + count + " files in '" + folder.getName() + "'.");

      var subFolders = folder.getFolders();
      while (subFolders.hasNext()) {
        var sub = subFolders.next();
        sub.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        var subFiles = sub.getFiles();
        while (subFiles.hasNext()) {
          var sf = subFiles.next();
          sf.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        }
      }
    } catch (e) {
      Logger.log("Folder " + fid + " update error: " + e.toString());
    }
  });
  Logger.log("All semester folders & files are now shared with Anyone With Link!");
}

/**
 * Run this function directly inside the Google Apps Script editor
 * to test that files are found!
 */
function testDriveAccess(folderId, sem) {
  var targetFolderId = folderId || getSemesterDriveFolderConfig()[sem || 3];
  var testSem3 = getSemesterFilesFromDrive(targetFolderId, sem || 3);
  Logger.log("Semester " + (sem || 3) + " Files: " + JSON.stringify(testSem3));
  return testSem3;
}

function formatDriveFile(file, semester, folderName) {
  var id = file.getId();
  try {
    if (file.getSharingAccess() !== DriveApp.Access.ANYONE_WITH_LINK) {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    }
  } catch (e) {}

  return {
    id: id,
    name: file.getName(),
    semester: semester,
    folderName: folderName,
    mimeType: file.getMimeType(),
    size: file.getSize(),
    lastUpdated: file.getLastUpdated().toISOString(),
    viewUrl: file.getUrl(),
    previewUrl: "https://drive.google.com/file/d/" + id + "/preview",
    downloadUrl: "https://drive.google.com/uc?export=download&id=" + id + "&confirm=t"
  };
}

// ----------------------------------------------------
// NOTICES GOOGLE DRIVE ROOT FOLDER
// ----------------------------------------------------
function getNoticesRootFolderId() {
  return getScriptProperty("NOTICES_ROOT_FOLDER_ID", "");
}

function getNoticesRootFolder(customFolderId) {
  var folderId = (customFolderId && String(customFolderId).trim().length > 10) ? String(customFolderId).trim() : getNoticesRootFolderId();
  if (folderId && folderId.length > 10) {
    try {
      return DriveApp.getFolderById(folderId);
    } catch (e) {
      Logger.log("getNoticesRootFolder ID " + folderId + " failed: " + e);
    }
  }
  try {
    var folders = DriveApp.getFoldersByName("Student Portal Notices");
    if (folders.hasNext()) {
      return folders.next();
    }
    var newFolder = DriveApp.createFolder("Student Portal Notices");
    newFolder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return newFolder;
  } catch (err) {
    Logger.log("getNoticesRootFolder default failed: " + err);
    return DriveApp.getRootFolder();
  }
}

// ----------------------------------------------------
// STUDENT ACTIVITY LOGS (PER-STUDENT JSONL IN DRIVE)
// ----------------------------------------------------
var MAX_ACTIVITY_EVENTS_PER_STUDENT = 5000;
var ACTIVITY_ARCHIVE_HYSTERESIS = 500;
var MAX_ARCHIVE_LINES_PER_FILE = 25000;

function sanitizeUsnFileKey(usn) {
  var clean = String(usn || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  return clean || "";
}

var DEFAULT_ACTIVITY_LOGS_FOLDER_ID = "";

function getActivityLogsFolder(customFolderId, customSheetId) {
  var folderId = "";
  if (customFolderId && String(customFolderId).trim().length > 10) {
    folderId = String(customFolderId).trim();
  } else {
    folderId = getScriptProperty("ACTIVITY_LOGS_FOLDER_ID", DEFAULT_ACTIVITY_LOGS_FOLDER_ID);
  }
  if (folderId && folderId.length > 10) {
    try {
      return DriveApp.getFolderById(folderId);
    } catch (e) {
      Logger.log("getActivityLogsFolder ID failed: " + e);
    }
  }

  var parentFolder = DriveApp.getRootFolder();
  try {
    var ss = getAdminSpreadsheet(customSheetId);
    if (ss) {
      var ssFile = DriveApp.getFileById(ss.getId());
      var parents = ssFile.getParents();
      if (parents.hasNext()) {
        parentFolder = parents.next();
      }
    }
  } catch (err) {}

  try {
    var existing = parentFolder.getFoldersByName("Student Activity Logs");
    if (existing.hasNext()) {
      return existing.next();
    }
    return parentFolder.createFolder("Student Activity Logs");
  } catch (err2) {
    Logger.log("getActivityLogsFolder create failed: " + err2);
    return parentFolder;
  }
}

function findStudentActivityFile(folder, usnKey) {
  var fileName = usnKey + ".jsonl";
  var files = folder.getFilesByName(fileName);
  if (files.hasNext()) {
    return files.next();
  }
  return null;
}

function appendOverflowToArchive(parentFolder, usnKey, overflowLines) {
  if (!parentFolder || !overflowLines || overflowLines.length === 0) return;
  try {
    var subFolders = parentFolder.getFoldersByName("Archive");
    var archiveFolder = subFolders.hasNext() ? subFolders.next() : parentFolder.createFolder("Archive");
    var baseName = usnKey + ".jsonl";
    var archiveFile = null;
    var iter = archiveFolder.getFilesByName(baseName);
    if (iter.hasNext()) {
      archiveFile = iter.next();
    }

    var combined = [];
    if (archiveFile) {
      var prevRaw = "";
      try {
        prevRaw = archiveFile.getBlob().getDataAsString("UTF-8") || "";
      } catch (e) {}
      if (prevRaw) {
        var prevSplit = prevRaw.split(/\r?\n/);
        for (var i = 0; i < prevSplit.length; i++) {
          var t = String(prevSplit[i] || "").trim();
          if (t) combined.push(t);
        }
      }
    }

    combined = combined.concat(overflowLines);
    // Keep Archive well under DriveApp's 10 MB setContent limit by rotating if ever huge
    if (combined.length > MAX_ARCHIVE_LINES_PER_FILE) {
      var rotatedName = usnKey + "-" + Utilities.formatDate(new Date(), "UTC", "yyyyMMddHHmmss") + ".jsonl";
      archiveFolder.createFile(rotatedName, combined.join("\n"), MimeType.PLAIN_TEXT);
      if (archiveFile) archiveFile.setTrashed(true);
      return;
    }

    var text = combined.join("\n");
    if (archiveFile) {
      archiveFile.setContent(text);
    } else {
      archiveFolder.createFile(baseName, text, MimeType.PLAIN_TEXT);
    }
  } catch (archErr) {
    Logger.log("appendOverflowToArchive note: " + archErr);
  }
}

function appendStudentActivityEvents(usn, incomingEvents, customFolderId, customSheetId) {
  var usnKey = sanitizeUsnFileKey(usn);
  if (!usnKey) {
    return { success: false, error: "Valid USN is required" };
  }
  if (!Array.isArray(incomingEvents) || incomingEvents.length === 0) {
    return { success: true, appended: 0, totalCount: 0 };
  }

  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(12000);
    if (!hasLock) {
      return { success: false, retryable: true, error: "Activity log writer busy, please retry" };
    }
    var folder = getActivityLogsFolder(customFolderId, customSheetId);
    var file = findStudentActivityFile(folder, usnKey);

    var existingLines = [];
    var seenIds = {};
    if (file) {
      var raw = "";
      try {
        raw = file.getBlob().getDataAsString("UTF-8") || "";
      } catch (readErr) {
        raw = "";
      }
      if (raw) {
        var splitLines = raw.split(/\r?\n/);
        for (var i = 0; i < splitLines.length; i++) {
          var trimmed = String(splitLines[i] || "").trim();
          if (!trimmed) continue;
          existingLines.push(trimmed);
        }
        // Index tail IDs to prevent duplicate retries cleanly without parsing old lines
        var startIdx = Math.max(0, existingLines.length - 400);
        for (var k = startIdx; k < existingLines.length; k++) {
          var m = existingLines[k].match(/"id"\s*:\s*"([^"]+)"/);
          if (m && m[1]) seenIds[m[1]] = true;
        }
      }
    }

    var cappedIncoming = incomingEvents.slice(0, 200);
    var appendedCount = 0;
    for (var j = 0; j < cappedIncoming.length; j++) {
      var ev = cappedIncoming[j];
      if (!ev || typeof ev !== "object") continue;
      var evId = String(ev.id || ("act-" + Date.now() + "-" + j));
      if (seenIds[evId]) continue;
      seenIds[evId] = true;
      var compact = {
        id: evId,
        sessionId: String(ev.sessionId || ""),
        timestamp: String(ev.timestamp || new Date().toISOString()),
        usn: usnKey,
        studentName: String(ev.studentName || ""),
        email: String(ev.email || ""),
        type: String(ev.type || "PAGE_OPEN"),
        section: String(ev.section || "Portal"),
        detail: String(ev.detail || "").slice(0, 300),
        device: String(ev.device || "")
      };
      existingLines.push(JSON.stringify(compact));
      appendedCount++;
    }

    if (appendedCount === 0) {
      return { success: true, usn: usnKey, appended: 0, totalCount: existingLines.length };
    }

    if (existingLines.length > MAX_ACTIVITY_EVENTS_PER_STUDENT + ACTIVITY_ARCHIVE_HYSTERESIS) {
      var cutIndex = existingLines.length - MAX_ACTIVITY_EVENTS_PER_STUDENT;
      var overflow = existingLines.slice(0, cutIndex);
      existingLines = existingLines.slice(cutIndex);
      appendOverflowToArchive(folder, usnKey, overflow);
    }

    var serialized = existingLines.join("\n");
    if (file) {
      file.setContent(serialized);
    } else {
      folder.createFile(usnKey + ".jsonl", serialized, MimeType.PLAIN_TEXT);
    }

    return {
      success: true,
      usn: usnKey,
      appended: appendedCount,
      totalCount: existingLines.length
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

function readStudentActivityEvents(usn, customFolderId, customSheetId) {
  var usnKey = sanitizeUsnFileKey(usn);
  if (!usnKey) {
    return { success: false, error: "Valid USN is required", events: [] };
  }
  try {
    var folder = getActivityLogsFolder(customFolderId, customSheetId);
    var file = findStudentActivityFile(folder, usnKey);
    if (!file) {
      return {
        success: true,
        usn: usnKey,
        events: [],
        totalCount: 0,
        lastUpdated: null
      };
    }

    var raw = file.getBlob().getDataAsString("UTF-8") || "";
    var lines = raw.split(/\r?\n/);
    var events = [];
    for (var i = lines.length - 1; i >= 0; i--) {
      var line = String(lines[i] || "").trim();
      if (!line) continue;
      try {
        events.push(JSON.parse(line));
      } catch (parseErr) {}
    }

    return {
      success: true,
      usn: usnKey,
      events: events,
      totalCount: events.length,
      lastUpdated: file.getLastUpdated().toISOString(),
      fileSizeBytes: file.getSize()
    };
  } catch (err) {
    return { success: false, error: err.toString(), events: [] };
  }
}

function getActivityLogsSummary(customFolderId, customSheetId) {
  try {
    var folder = getActivityLogsFolder(customFolderId, customSheetId);
    var files = folder.getFiles();
    var summary = [];
    while (files.hasNext()) {
      var f = files.next();
      var name = f.getName();
      if (name.slice(-6).toLowerCase() === ".jsonl") {
        summary.push({
          usn: name.slice(0, -6),
          lastUpdated: f.getLastUpdated().toISOString(),
          sizeBytes: f.getSize()
        });
      }
    }
    return { success: true, files: summary };
  } catch (err) {
    return { success: false, error: err.toString(), files: [] };
  }
}

function getActivityAnalytics(customFolderId, customSheetId, daysWindow) {
  try {
    var folder = getActivityLogsFolder(customFolderId, customSheetId);
    var files = folder.getFiles();
    var cutoffMs = daysWindow > 0 ? Date.now() - daysWindow * 24 * 60 * 60 * 1000 : 0;

    var totalEvents = 0;
    var pageOpens = 0;
    var downloads = 0;
    var searches = 0;
    var itemOpens = 0;

    var sectionMap = {};
    var downloadMap = {};
    var searchMap = {};
    var deviceMap = {};
    var studentMap = {};

    while (files.hasNext()) {
      var f = files.next();
      var name = f.getName();
      if (name.slice(-6).toLowerCase() !== ".jsonl") continue;
      if (name.indexOf("_archive") !== -1) continue;

      var usnFromFile = name.slice(0, -6).toUpperCase();
      var raw = "";
      try {
        raw = f.getBlob().getDataAsString("UTF-8") || "";
      } catch (readErr) {
        raw = "";
      }
      if (!raw) continue;

      var lines = raw.split(/\r?\n/);
      for (var i = 0; i < lines.length; i++) {
        var line = String(lines[i] || "").trim();
        if (!line) continue;
        var ev;
        try {
          ev = JSON.parse(line);
        } catch (pErr) {
          continue;
        }
        if (!ev || typeof ev !== "object") continue;

        var tsMs = ev.timestamp ? new Date(ev.timestamp).getTime() : 0;
        if (cutoffMs && tsMs && tsMs < cutoffMs) continue;

        var usn = String(ev.usn || usnFromFile).trim().toUpperCase();
        var type = String(ev.type || "PAGE_OPEN").trim().toUpperCase();
        var section = String(ev.section || "Portal").trim() || "Portal";
        var detail = String(ev.detail || "").trim();
        var device = String(ev.device || "Unknown").trim() || "Unknown";

        totalEvents++;

        if (!studentMap[usn]) {
          studentMap[usn] = {
            usn: usn,
            name: String(ev.studentName || ""),
            count: 0,
            lastAt: ev.timestamp || ""
          };
        }
        studentMap[usn].count++;
        if (ev.studentName && !studentMap[usn].name) {
          studentMap[usn].name = String(ev.studentName);
        }
        if (ev.timestamp && String(ev.timestamp) > String(studentMap[usn].lastAt || "")) {
          studentMap[usn].lastAt = String(ev.timestamp);
        }

        deviceMap[device] = (deviceMap[device] || 0) + 1;

        if (!sectionMap[section]) {
          sectionMap[section] = { name: section, total: 0, pageOpens: 0, users: {} };
        }
        sectionMap[section].total++;
        sectionMap[section].users[usn] = true;

        if (type === "PAGE_OPEN") {
          pageOpens++;
          sectionMap[section].pageOpens++;
        } else if (type === "DOWNLOAD") {
          downloads++;
          var dlName = detail.replace(/^Downloaded:\s*/i, "").trim() || section;
          var dlKey = dlName + "||" + section;
          if (!downloadMap[dlKey]) {
            downloadMap[dlKey] = { label: dlName, section: section, count: 0, users: {} };
          }
          downloadMap[dlKey].count++;
          downloadMap[dlKey].users[usn] = true;
        } else if (type === "SEARCH") {
          searches++;
          var qClean = detail.replace(/^Searched:\s*/i, "").replace(/^"(.*)"$/, "$1").trim();
          if (qClean) {
            var qKey = qClean.toLowerCase() + "||" + section;
            if (!searchMap[qKey]) {
              searchMap[qKey] = { query: qClean, section: section, count: 0, users: {} };
            }
            searchMap[qKey].count++;
            searchMap[qKey].users[usn] = true;
          }
        } else if (type === "ITEM_OPEN") {
          itemOpens++;
        }
      }
    }

    var topSections = Object.keys(sectionMap).map(function (k) {
      var s = sectionMap[k];
      return {
        section: s.name,
        totalEvents: s.total,
        pageOpens: s.pageOpens,
        uniqueStudents: Object.keys(s.users).length
      };
    }).sort(function (a, b) { return b.totalEvents - a.totalEvents; });

    var topDownloads = Object.keys(downloadMap).map(function (k) {
      var d = downloadMap[k];
      return {
        item: d.label,
        section: d.section,
        count: d.count,
        uniqueStudents: Object.keys(d.users).length
      };
    }).sort(function (a, b) { return b.count - a.count; }).slice(0, 30);

    var topSearches = Object.keys(searchMap).map(function (k) {
      var q = searchMap[k];
      return {
        query: q.query,
        section: q.section,
        count: q.count,
        uniqueStudents: Object.keys(q.users).length
      };
    }).sort(function (a, b) { return b.count - a.count; }).slice(0, 30);

    var topStudents = Object.keys(studentMap).map(function (k) {
      return studentMap[k];
    }).sort(function (a, b) { return b.count - a.count; }).slice(0, 25);

    var devices = Object.keys(deviceMap).map(function (k) {
      return { device: k, count: deviceMap[k] };
    }).sort(function (a, b) { return b.count - a.count; });

    return {
      success: true,
      daysWindow: daysWindow || 0,
      summary: {
        totalEvents: totalEvents,
        activeStudents: Object.keys(studentMap).length,
        pageOpens: pageOpens,
        downloads: downloads,
        searches: searches,
        itemOpens: itemOpens
      },
      topSections: topSections,
      topDownloads: topDownloads,
      topSearches: topSearches,
      topStudents: topStudents,
      devices: devices
    };
  } catch (err) {
    return { success: false, error: err.toString() };
  }
}

// ----------------------------------------------------
// CHANGE REQUESTS & LIVE PROFILE SHEET UPDATE HELPERS
// ----------------------------------------------------
function getChangeRequestsSheet(ss, createIfMissing) {
  if (!ss) return null;
  var reqSheet = ss.getSheetByName("ChangeRequests");
  if (!reqSheet) {
    if (!createIfMissing) return null;
    reqSheet = ss.insertSheet("ChangeRequests");
  }
  if (reqSheet.getLastRow() === 0) {
    reqSheet.appendRow([
      "ID",
      "Submitted At",
      "USN",
      "Name",
      "Field",
      "Old Value",
      "New Value",
      "Reason",
      "Status",
      "Admin Note"
    ]);
    try {
      var hr = reqSheet.getRange(1, 1, 1, 10);
      hr.setFontWeight("bold");
      hr.setBackground("#ECFDF5");
      reqSheet.setFrozenRows(1);
    } catch (e) {}
  } else {
    try {
      var noteColVal = String(reqSheet.getRange(1, 10).getValue() || "").trim();
      if (!noteColVal) {
        reqSheet.getRange(1, 10).setValue("Admin Note").setFontWeight("bold");
      }
    } catch (e) {}
  }
  return reqSheet;
}

function addChangeRequestsBatchToSheet(ss, requests) {
  if (!ss) return { success: false, error: "Could not open Admin Spreadsheet" };
  if (!Array.isArray(requests) || requests.length === 0) {
    return { success: true, count: 0 };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var reqSheet = getChangeRequestsSheet(ss, true);
    var rowsToWrite = [];
    for (var i = 0; i < requests.length; i++) {
      var req = requests[i];
      if (!req) continue;
      rowsToWrite.push([
        String(req.id || ("req-" + Date.now() + "-" + i)),
        String(req.submitted_at || new Date().toISOString()),
        String(req.student_usn || "").trim().toUpperCase(),
        String(req.student_name || ""),
        String(req.field_name || ""),
        String(req.old_value || "NA"),
        String(req.new_value || ""),
        String(req.reason || ""),
        String(req.status || "PENDING").toUpperCase(),
        String(req.admin_note || "")
      ]);
    }
    if (rowsToWrite.length > 0) {
      var startRow = reqSheet.getLastRow() + 1;
      reqSheet.getRange(startRow, 1, rowsToWrite.length, 10).setValues(rowsToWrite);
      SpreadsheetApp.flush();
    }
    return { success: true, count: rowsToWrite.length };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}


// ----------------------------------------------------
// ASSIGNMENTS & DEADLINES HELPERS (1 Tab per Semester: Sem-1 .. Sem-8)
// ----------------------------------------------------
function getAssignmentsSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("ASSIGNMENTS_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById assignments failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getAssignmentsTab(ss, semester, createIfMissing) {
  if (!ss) return null;
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var preferredName = "Sem-" + semNum;
  var candidates = [
    preferredName,
    "Sem " + semNum,
    "Semester " + semNum,
    "Semester-" + semNum,
    "Sem" + semNum
  ];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var allSheets = ss.getSheets();
  var targetNorm = "sem" + semNum;
  var altNorm = "semester" + semNum;
  for (var j = 0; j < allSheets.length; j++) {
    var norm = String(allSheets[j].getName() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm === targetNorm || norm === altNorm) {
      return allSheets[j];
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferredName);
  created.appendRow(["ID", "Name", "Deadline", "Subject", "Details", "Document"]);
  try {
    var hr = created.getRange(1, 1, 1, 6);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getAssignmentsFromSheet(customId, semester) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, semester: semNum, assignments: [], error: "Could not open Assignments spreadsheet" };
  }
  var tab = getAssignmentsTab(ss, semNum, false);
  if (!tab) {
    return { success: true, semester: semNum, tabName: "Sem-" + semNum, assignments: [] };
  }
  var rows = tab.getDataRange().getValues();
  if (!rows || rows.length < 2) {
    return { success: true, semester: semNum, tabName: tab.getName(), assignments: [] };
  }
  var header = rows[0].map(function (h) {
    return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var findCol = function (aliases, fallbackIdx) {
    for (var k = 0; k < aliases.length; k++) {
      for (var c = 0; c < header.length; c++) {
        if (header[c].indexOf(aliases[k]) !== -1) return c;
      }
    }
    return fallbackIdx;
  };
  var hasIdCol = header.some(function (h) { return h === "id" || h.indexOf("assignmentid") !== -1; });
  var idCol = hasIdCol ? findCol(["assignmentid", "id"], 0) : -1;
  var nameCol = findCol(["assignmentname", "assignment", "name", "title"], hasIdCol ? 1 : 0);
  var deadlineCol = findCol(["deadline", "duedate", "due", "submission", "date"], hasIdCol ? 2 : 1);
  var subjectCol = findCol(["subject", "course", "paper"], hasIdCol ? 3 : 2);
  var detailsCol = findCol(["details", "description", "desc", "instructions", "notes"], hasIdCol ? 4 : 3);
  var docCol = findCol(["document", "doc", "semesterdata", "redirect", "link", "file"], hasIdCol ? 5 : 4);

  var assignments = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r) continue;
    var nameVal = String(r[nameCol] || "").trim();
    var subjVal = String(r[subjectCol] || "").trim();
    if (!nameVal && !subjVal) continue;
    var rawDeadline = r[deadlineCol] instanceof Date
      ? Utilities.formatDate(r[deadlineCol], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[deadlineCol] || "").trim();

    assignments.push({
      id: (idCol >= 0 && r[idCol]) ? String(r[idCol]).trim() : ("asgn-s" + semNum + "-" + i),
      semester: semNum,
      name: nameVal,
      deadline: rawDeadline,
      subject: subjVal,
      details: detailsCol >= 0 ? String(r[detailsCol] || "").trim() : "",
      documentRef: docCol >= 0 ? String(r[docCol] || "").trim() : ""
    });
  }
  return { success: true, semester: semNum, tabName: tab.getName(), assignments: assignments };
}

function saveAssignmentsToSheet(customId, semester, assignmentList) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Assignments spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var tab = getAssignmentsTab(ss, semNum, true);
    var header = ["ID", "Name", "Deadline", "Subject", "Details", "Document"];
    var rows = [header];
    var list = Array.isArray(assignmentList) ? assignmentList : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || (!item.name && !item.subject)) continue;
      rows.push([
        String(item.id || ("asgn-s" + semNum + "-" + Date.now() + "-" + i)),
        String(item.name || "").trim(),
        String(item.deadline || "").trim(),
        String(item.subject || "").trim(),
        String(item.details || "").trim(),
        String(item.documentRef || item.document || "").trim()
      ]);
    }
    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    if (rows.length > 1) {
      try {
        tab.getRange(2, 3, rows.length - 1, 1).setNumberFormat("@");
      } catch (e) {}
    }
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return { success: true, semester: semNum, tabName: tab.getName(), count: rows.length - 1 };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

function getProfileColumnForFieldName(fieldName) {
  var norm = String(fieldName || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (norm === "name" || norm === "full name" || norm === "student name") return 3;
  if (norm === "college email" || norm === "college mail") return 4;
  if (norm === "personal email" || norm === "personal mail") return 5;
  if (norm === "phone" || norm === "phone number" || norm === "mobile" || norm === "mobile number") return 6;
  if (norm === "gender" || norm === "sex") return 7;
  if (norm === "blood group" || norm === "blood_group") return 8;
  if (norm === "age") return 9;
  if (norm === "dob" || norm === "date of birth") return 10;
  if (norm === "pob" || norm === "pob / address" || norm === "place of birth" || norm === "place of birth / city" || norm === "address") return 11;
  if (norm === "leetcode" || norm === "leetcode url") return 12;
  if (norm === "linkedin" || norm === "linkedin url") return 13;
  if (norm === "github" || norm === "github url") return 14;
  if (norm === "instagram" || norm === "instagram url") return 15;
  if (norm === "category" || norm === "admission quota") return 19;
  return 0;
}

function applyProfileChangeToSheet(profileSheetId, usn, fieldName, newValue) {
  var targetSheetId = (profileSheetId && String(profileSheetId).trim().length > 10)
    ? String(profileSheetId).trim()
    : getScriptProperty("PROFILE_SPREADSHEET_ID", "");
  if (!targetSheetId) {
    return { updated: false, reason: "PROFILE_SPREADSHEET_ID not configured" };
  }
  var cleanUsn = String(usn || "").trim().toUpperCase();
  if (!cleanUsn) {
    return { updated: false, reason: "USN is missing" };
  }
  var colNum = getProfileColumnForFieldName(fieldName);
  if (!colNum) {
    return { updated: false, reason: "Field does not map to a single Profile column" };
  }

  try {
    var pSS = SpreadsheetApp.openById(targetSheetId);
    var pSheet = pSS.getSheets()[0];
    if (!pSheet) {
      return { updated: false, reason: "Profile sheet tab not found" };
    }
    var rows = pSheet.getDataRange().getValues();
    var targetRow = -1;
    for (var r = 1; r < rows.length; r++) {
      var rowUsn = String(rows[r][1] || "").trim().toUpperCase();
      if (rowUsn === cleanUsn) {
        targetRow = r + 1;
        break;
      }
    }
    if (targetRow === -1) {
      return { updated: false, reason: "Student USN not found in Profile sheet" };
    }

    var rawVal = String(newValue === undefined || newValue === null ? "" : newValue).trim();
    // Strip leading sanitization quote if stored cleanly via text format
    if (rawVal.charAt(0) === "'") {
      rawVal = rawVal.slice(1);
    }
    var cell = pSheet.getRange(targetRow, colNum);
    if (colNum === 6 || colNum === 10 || colNum === 11 || rawVal.charAt(0) === "+" || rawVal.charAt(0) === "=") {
      cell.setNumberFormat("@");
    }
    cell.setValue(rawVal || "NA");
    SpreadsheetApp.flush();
    return { updated: true, row: targetRow, column: colNum, value: rawVal || "NA" };
  } catch (err) {
    return { updated: false, reason: err.toString() };
  }
}

function parseMarksRequestField(fieldName) {
  var raw = String(fieldName || "").trim();
  if (raw.toLowerCase().indexOf("marks |") !== 0) return null;
  var parts = raw.split("|");
  if (parts.length < 4) return null;
  var semStr = String(parts[1] || "").trim();
  var semMatch = semStr.match(/\d+/);
  var semester = semMatch ? parseInt(semMatch[0], 10) : 0;
  var subjectCode = String(parts[2] || "").trim().toUpperCase();
  var metric = String(parts.slice(3).join("|") || "").trim().toUpperCase();
  if (!semester || !subjectCode || !metric) return null;
  return {
    isMarks: true,
    semester: semester,
    subjectCode: subjectCode,
    metric: metric
  };
}

function getSemesterMarksColumnIndex(semester, subjectCode, metric, rows) {
  var code = String(subjectCode || "").trim().toUpperCase();
  var m = String(metric || "").trim().toUpperCase();

  var SEM1_COLS = {
    "SDDE": { "CAE-1": 2, "CAE-2": 3, "TAE-1": 4, "TAE-2": 5, "TAE-3": 6, "ESE": 7, "INTERNALS": 8, "TOTAL": 9, "GRADE": 10, "GRADE POINT": 72, "CREDIT POINTS": 83 },
    "AP": { "CAE-1": 11, "CAE-2": 12, "TAE-1": 13, "TAE-2": 14, "TAE-3": 15, "ESE": 16, "INTERNALS": 17, "TOTAL": 18, "GRADE": 19, "GRADE POINT": 73, "CREDIT POINTS": 84 },
    "APL": { "CONTINUOUS ASSESSMENT": 20, "EXPERIENTIAL LEARNING": 21, "PRACTICAL": 22, "TOTAL": 23, "GRADE": 24, "GRADE POINT": 74, "CREDIT POINTS": 85 },
    "EGD": { "CAE-1": 25, "CAE-2": 26, "TAE-1": 27, "TAE-2": 28, "TAE-3": 29, "ESE": 30, "INTERNALS": 31, "TOTAL": 32, "GRADE": 33, "GRADE POINT": 75, "CREDIT POINTS": 86 },
    "EGDL": { "CONTINUOUS ASSESSMENT": 34, "EXPERIENTIAL LEARNING": 35, "PRACTICAL": 36, "TOTAL": 37, "GRADE": 38, "GRADE POINT": 76, "CREDIT POINTS": 87 },
    "HN": { "CONTINUOUS ASSESSMENT": 39, "EXPERIENTIAL LEARNING": 40, "PRACTICAL": 41, "TOTAL": 42, "GRADE": 43, "GRADE POINT": 77, "CREDIT POINTS": 88 },
    "PPS": { "UNIT TEST 1": 44, "UNIT TEST 2": 45, "UNIT TEST 3": 46, "UNIT TEST 4": 47, "UNIT TEST 5": 48, "UNIT TEST 6": 49, "ESE": 50, "INTERNALS": 51, "TOTAL": 52, "GRADE": 53, "GRADE POINT": 78, "CREDIT POINTS": 89 },
    "PPSL": { "CONTINUOUS ASSESSMENT": 54, "EXPERIENTIAL LEARNING": 55, "PRACTICAL": 56, "TOTAL": 57, "GRADE": 58, "GRADE POINT": 79, "CREDIT POINTS": 90 },
    "IKS": { "CAE-1": 59, "CAE-2": 60, "ESE": 61, "INTERNALS": 62, "TOTAL": 63, "GRADE": 64, "GRADE POINT": 80, "CREDIT POINTS": 91 },
    "LLC-1": { "OBJECTIVE TEST": 65, "REPORT": 66, "ATTENDANCE": 67, "TOTAL": 68, "GRADE": 69, "GRADE POINT": 81, "CREDIT POINTS": 92 },
    "INCENTIVES": { "GRADE": 70, "INCENTIVES SCORE": 71, "TOTAL": 71, "GRADE POINT": 82, "CREDIT POINTS": 93 },
    "INC": { "GRADE": 70, "INCENTIVES SCORE": 71, "TOTAL": 71, "GRADE POINT": 82, "CREDIT POINTS": 93 },
    "SUMMARY": { "TOTAL GRADE POINTS": 94, "SGPA": 95, "RESULT STATUS": 96, "STATUS": 96 }
  };

  var SEM2_COLS = {
    "ICLA": { "CAE-1": 2, "CAE-2": 3, "TAE-1": 4, "TAE-2": 5, "TAE-3": 6, "ESE": 7, "INTERNALS": 8, "TOTAL": 9, "GRADE": 10, "GRADE POINT": 78, "CREDIT POINTS": 90 },
    "CFE": { "CAE-1": 11, "CAE-2": 12, "TAE-1": 13, "TAE-2": 14, "TAE-3": 15, "INTERNALS": 16, "ESE": 17, "TOTAL": 18, "GRADE": 19, "GRADE POINT": 79, "CREDIT POINTS": 91 },
    "ECL": { "CONTINUOUS ASSESSMENT": 20, "EXPERIENTIAL LEARNING": 21, "PRACTICAL": 22, "TOTAL": 23, "GRADE": 24, "GRADE POINT": 80, "CREDIT POINTS": 92 },
    "EE": { "CAE-1": 25, "CAE-2": 26, "TAE-1": 27, "TAE-2": 28, "TAE-3": 29, "INTERNALS": 30, "ESE": 31, "TOTAL": 32, "GRADE": 33, "GRADE POINT": 81, "CREDIT POINTS": 93 },
    "EEL": { "CONTINUOUS ASSESSMENT": 34, "EXPERIENTIAL LEARNING": 35, "PRACTICAL": 36, "TOTAL": 37, "GRADE": 38, "GRADE POINT": 82, "CREDIT POINTS": 94 },
    "WDL": { "CONTINUOUS ASSESSMENT": 39, "EXPERIENTIAL LEARNING": 40, "PRACTICAL": 41, "TOTAL": 42, "GRADE": 43, "GRADE POINT": 83, "CREDIT POINTS": 95 },
    "CE": { "CAE-1": 44, "CAE-2": 45, "TAE-1": 46, "TAE-2": 47, "TAE-3": 48, "INTERNALS": 49, "ESE": 50, "TOTAL": 51, "GRADE": 52, "GRADE POINT": 84, "CREDIT POINTS": 96 },
    "CEL": { "CONTINUOUS ASSESSMENT": 53, "EXPERIENTIAL LEARNING": 54, "PRACTICAL": 55, "TOTAL": 56, "GRADE": 57, "GRADE POINT": 85, "CREDIT POINTS": 97 },
    "SMP": { "UNIT TEST 1": 58, "UNIT TEST 2": 59, "UNIT TEST 3": 60, "UNIT TEST 4": 61, "INTERNALS": 62, "ESE": 63, "TOTAL": 64, "GRADE": 65, "GRADE POINT": 86, "CREDIT POINTS": 98 },
    "SMPL": { "CONTINUOUS ASSESSMENT": 66, "EXPERIENTIAL LEARNING": 67, "PRACTICAL": 68, "TOTAL": 69, "GRADE": 70, "GRADE POINT": 87, "CREDIT POINTS": 99 },
    "LLC": { "OBJECTIVE TEST": 71, "REPORT": 72, "ATTENDANCE": 73, "TOTAL": 74, "GRADE": 75, "GRADE POINT": 88, "CREDIT POINTS": 100 },
    "LLC-2": { "OBJECTIVE TEST": 71, "REPORT": 72, "ATTENDANCE": 73, "TOTAL": 74, "GRADE": 75, "GRADE POINT": 88, "CREDIT POINTS": 100 },
    "INCENTIVES": { "GRADE": 76, "INCENTIVES SCORE": 77, "TOTAL": 77, "GRADE POINT": 89, "CREDIT POINTS": 101 },
    "INC": { "GRADE": 76, "INCENTIVES SCORE": 77, "TOTAL": 77, "GRADE POINT": 89, "CREDIT POINTS": 101 },
    "SUMMARY": { "TOTAL GRADE POINTS": 102, "SGPA": 103, "RESULT STATUS": 104, "STATUS": 104 }
  };

  if (semester === 1 && SEM1_COLS[code] && SEM1_COLS[code][m] !== undefined) {
    return SEM1_COLS[code][m];
  }
  if (semester === 2 && SEM2_COLS[code] && SEM2_COLS[code][m] !== undefined) {
    return SEM2_COLS[code][m];
  }

  if (semester === 3) {
    var headerRow = rows && rows[0] ? rows[0] : [];
    var secondRow = rows && rows[1] ? rows[1] : [];
    var isNewLayout =
      headerRow.length >= 165 ||
      secondRow.length >= 165 ||
      String(headerRow[124] || "").toUpperCase().indexOf("SOLAR") !== -1 ||
      String(secondRow[100] || "").toUpperCase().indexOf("TAE") !== -1;
    var gpOffset = isNewLayout ? 142 : 130;
    var cpOffset = isNewLayout ? 155 : 143;

    var SEM3_COLS = {
      "DMGT": { "CAE-1": 2, "CAE-2": 3, "TAE-1": 4, "TAE-2": 5, "TAE-3": 6, "ESE": 7, "INTERNALS": 8, "TOTAL": 9, "GRADE": 10, "GRADE POINT": gpOffset, "CREDIT POINTS": cpOffset },
      "CAO": { "CAE-1": 11, "CAE-2": 12, "TAE-1": 13, "TAE-2": 14, "TAE-3": 15, "ESE": 16, "INTERNALS": 17, "TOTAL": 18, "GRADE": 19, "GRADE POINT": gpOffset + 1, "CREDIT POINTS": cpOffset + 1 },
      "DSA": { "UNIT TEST 1": 20, "UNIT TEST 2": 21, "UNIT TEST 3": 22, "UNIT TEST 4": 23, "UNIT TEST 5": 24, "UNIT TEST 6": 25, "ESE": 26, "INTERNALS": 27, "TOTAL": 28, "GRADE": 29, "GRADE POINT": gpOffset + 2, "CREDIT POINTS": cpOffset + 2 },
      "DSAL": { "CONTINUOUS ASSESSMENT": 30, "EXPERIENTIAL LEARNING": 31, "PRACTICAL": 32, "TOTAL": 33, "GRADE": 34, "GRADE POINT": gpOffset + 3, "CREDIT POINTS": cpOffset + 3 },
      "FCC": { "CONTINUOUS ASSESSMENT": 35, "EXPERIENTIAL LEARNING": 36, "PRACTICAL": 37, "TOTAL": 38, "GRADE": 39, "GRADE POINT": gpOffset + 4, "CREDIT POINTS": cpOffset + 4 },
      "ED": { "CAE-2": 40, "TAE-1": 41, "TAE-2": 42, "TAE-3": 43, "TOTAL": 44, "GRADE": 45, "GRADE POINT": gpOffset + 5, "CREDIT POINTS": cpOffset + 5 },
      "ES": { "OBJECTIVE TEST": 46, "REPORT": 47, "ATTENDANCE": 48, "TOTAL": 49, "GRADE": 50, "GRADE POINT": gpOffset + 6, "CREDIT POINTS": cpOffset + 6 },
      "WFBFD": { "CAE-1": 51, "CAE-2": 52, "TAE-1": 53, "TAE-2": 54, "TAE-3": 55, "ESE": 56, "INTERNALS": 57, "TOTAL": 58, "GRADE": 59, "GRADE POINT": gpOffset + 7, "CREDIT POINTS": cpOffset + 7 },
      "WFBFDL": { "CONTINUOUS ASSESSMENT": 60, "EXPERIENTIAL LEARNING": 61, "PRACTICAL": 62, "TOTAL": 63, "GRADE": 64, "GRADE POINT": gpOffset + 8, "CREDIT POINTS": cpOffset + 8 },
      "DEFM": { "CAE-1": 65, "CAE-2": 66, "TAE-1": 67, "TAE-2": 68, "TAE-3": 69, "ESE": 70, "INTERNALS": 71, "TOTAL": 72, "GRADE": 73, "GRADE POINT": gpOffset + 7, "CREDIT POINTS": cpOffset + 7 },
      "DEFML": { "CONTINUOUS ASSESSMENT": 74, "EXPERIENTIAL LEARNING": 75, "PRACTICAL": 76, "TOTAL": 77, "GRADE": 78, "GRADE POINT": gpOffset + 8, "CREDIT POINTS": cpOffset + 8 },
      "BE": { "CAE-1": 79, "CAE-2": 80, "TAE-1": 81, "TAE-2": 82, "TAE-3": 83, "ESE": 84, "INTERNALS": 85, "TOTAL": 86, "GRADE": 87, "GRADE POINT": gpOffset + 7, "CREDIT POINTS": cpOffset + 7 },
      "BA": { "CAE-1": 88, "CAE-2": 89, "TAE-1": 90, "TAE-2": 91, "TAE-3": 92, "ESE": 93, "INTERNALS": 94, "TOTAL": 95, "GRADE": 96, "GRADE POINT": gpOffset + 7, "CREDIT POINTS": cpOffset + 7 },
      "DCD": isNewLayout
        ? { "CAE-1": 97, "CAE-2": 98, "ESE": 99, "TAE-1": 100, "TAE-2": 101, "TAE-3": 102, "INTERNALS": 103, "TOTAL": 104, "GRADE": 105, "GRADE POINT": gpOffset + 9, "CREDIT POINTS": cpOffset + 9 }
        : { "CAE-1": 97, "CAE-2": 98, "ESE": 99, "INTERNALS": 100, "TOTAL": 101, "GRADE": 102, "GRADE POINT": gpOffset + 9, "CREDIT POINTS": cpOffset + 9 },
      "EST": isNewLayout
        ? { "CAE-1": 106, "CAE-2": 107, "ESE": 108, "TAE-1": 109, "TAE-2": 110, "TAE-3": 111, "INTERNALS": 112, "TOTAL": 113, "GRADE": 114, "GRADE POINT": gpOffset + 9, "CREDIT POINTS": cpOffset + 9 }
        : { "CAE-1": 103, "CAE-2": 104, "ESE": 105, "INTERNALS": 106, "TOTAL": 107, "GRADE": 108, "GRADE POINT": gpOffset + 9, "CREDIT POINTS": cpOffset + 9 },
      "EDP": isNewLayout
        ? { "CAE-1": 115, "CAE-2": 116, "ESE": 117, "TAE-1": 118, "TAE-2": 119, "TAE-3": 120, "INTERNALS": 121, "TOTAL": 122, "GRADE": 123, "GRADE POINT": gpOffset + 9, "CREDIT POINTS": cpOffset + 9 }
        : { "CAE-1": 109, "CAE-2": 110, "ESE": 111, "INTERNALS": 112, "TOTAL": 113, "GRADE": 114, "GRADE POINT": gpOffset + 9, "CREDIT POINTS": cpOffset + 9 },
      "SPS": isNewLayout
        ? { "CAE-1": 124, "CAE-2": 125, "ESE": 126, "TAE-1": 127, "TAE-2": 128, "TAE-3": 129, "INTERNALS": 130, "TOTAL": 131, "GRADE": 132, "GRADE POINT": gpOffset + 9, "CREDIT POINTS": cpOffset + 9 }
        : { "CAE-1": 115, "CAE-2": 116, "ESE": 117, "INTERNALS": 118, "TOTAL": 119, "GRADE": 120, "GRADE POINT": gpOffset + 9, "CREDIT POINTS": cpOffset + 9 },
      "CEP/FP": isNewLayout
        ? { "OBJECTIVE TEST": 133, "REPORT": 134, "ATTENDANCE": 135, "TOTAL": 136, "GRADE": 137, "GRADE POINT": gpOffset + 10, "CREDIT POINTS": cpOffset + 10 }
        : { "OBJECTIVE TEST": 121, "REPORT": 122, "ATTENDANCE": 123, "TOTAL": 124, "GRADE": 125, "GRADE POINT": gpOffset + 10, "CREDIT POINTS": cpOffset + 10 },
      "NPTEL": isNewLayout
        ? { "NPTEL SCORE": 138, "TOTAL": 138, "GRADE": 139, "GRADE POINT": gpOffset + 11, "CREDIT POINTS": cpOffset + 11 }
        : { "NPTEL SCORE": 126, "TOTAL": 126, "GRADE": 127, "GRADE POINT": gpOffset + 11, "CREDIT POINTS": cpOffset + 11 },
      "INC": isNewLayout
        ? { "GRADE": 140, "INCENTIVES SCORE": 141, "TOTAL": 141, "GRADE POINT": gpOffset + 12, "CREDIT POINTS": cpOffset + 12 }
        : { "GRADE": 128, "INCENTIVES SCORE": 129, "TOTAL": 129, "GRADE POINT": gpOffset + 12, "CREDIT POINTS": cpOffset + 12 },
      "INCENTIVES": isNewLayout
        ? { "GRADE": 140, "INCENTIVES SCORE": 141, "TOTAL": 141, "GRADE POINT": gpOffset + 12, "CREDIT POINTS": cpOffset + 12 }
        : { "GRADE": 128, "INCENTIVES SCORE": 129, "TOTAL": 129, "GRADE POINT": gpOffset + 12, "CREDIT POINTS": cpOffset + 12 },
      "SUMMARY": isNewLayout
        ? { "TOTAL CREDITS": 168, "SGPA": 169, "RESULT STATUS": 170, "STATUS": 170 }
        : { "TOTAL CREDITS": 156, "SGPA": 157, "RESULT STATUS": 158, "STATUS": 158 }
    };

    if (SEM3_COLS[code] && SEM3_COLS[code][m] !== undefined) {
      return SEM3_COLS[code][m];
    }
  }

  return -1;
}

function normalizeMarksText(str) {
  return String(str || "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[\r\n]+/g, " ")
    .replace(/continious/gi, "continuous")
    .replace(/&/g, " and ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function normalizeMarksToken(str) {
  return normalizeMarksText(str).replace(/[^A-Z0-9]/g, "");
}

function normalizeMarksMetricKey(metric) {
  var text = normalizeMarksText(metric);
  var compact = text.replace(/[^A-Z0-9]/g, "");
  if (!compact) return "";

  if (compact === "GRADEPOINTS" || compact === "GRADEPOINT") return "GRADE_POINT";
  if (compact === "CREDITPOINTS" || compact === "CREDITPOINT") return "CREDIT_POINT";
  if (compact === "CONTINUOUSASSESSMENT" || compact === "CA") return "CONTINUOUS_ASSESSMENT";
  if (compact === "EXPERIENTIALLEARNING" || compact === "EL") return "EXPERIENTIAL_LEARNING";
  if (compact === "OBJECTIVETEST") return "OBJECTIVE_TEST";
  if (compact === "INTERNAL" || compact === "INTERNALS") return "INTERNALS";
  if (compact === "TOTALCREDITS") return "TOTAL_CREDITS";
  if (compact === "TOTALGRADEPOINTS") return "TOTAL_GRADE_POINTS";
  if (compact === "RESULTSTATUS" || compact === "STATUS" || compact === "PASSORFAIL") return "RESULT_STATUS";
  if (compact === "INCENTIVESSCORE" || compact === "INCENTIVES") return "INCENTIVES_SCORE";
  if (compact === "NPTELSCORE" || compact === "NPTELMARKS" || compact === "MARKS") return "MARKS";
  return compact;
}

function buildMarksAcronym(phrase) {
  var stop = { AND: true, OF: true, FOR: true, TO: true, IN: true, THE: true, WITH: true, ON: true };
  var words = normalizeMarksText(phrase).split(/[^A-Z0-9]+/);
  var out = "";
  for (var i = 0; i < words.length; i++) {
    var w = words[i];
    if (!w || stop[w]) continue;
    out += w.charAt(0);
  }
  return out;
}

function isSystemMarksSummaryTab(name) {
  var norm = normalizeMarksToken(name);
  if (!norm) return true;
  if (norm === "MASTERSHEET" || norm === "MASTER" || norm === "RESULT" || norm === "RESULTS") return true;
  if (/^SEM\d*DETAILS$/.test(norm)) return true;
  return false;
}

function getSemesterDetailsLookup(mSS, semester) {
  var map = {};
  if (!mSS) return map;

  var allSheets = mSS.getSheets();
  var detailsSheet = null;
  var targetToken = "SEM" + semester + "DETAILS";

  for (var i = 0; i < allSheets.length; i++) {
    var tok = normalizeMarksToken(allSheets[i].getName());
    if (tok === targetToken) {
      detailsSheet = allSheets[i];
      break;
    }
    if (!detailsSheet && /^SEM\d*DETAILS$/.test(tok)) {
      detailsSheet = allSheets[i];
    }
  }
  if (!detailsSheet) return map;

  var rows = detailsSheet.getDataRange().getValues();
  var currentGroup = "";
  for (var r = 1; r < rows.length; r++) {
    var row = rows[r];
    if (!row) continue;
    var col1 = String(row[1] || "").trim();
    var col2 = String(row[2] || "").trim();
    var col3 = String(row[3] || "").trim();

    // SEM3-Details format: [Sr, GroupCode|Code, SubCode, SubjectName, Credits, MaxMarks]
    if (rows[0] && rows[0].length >= 6) {
      if (col2) {
        if (col1) currentGroup = col1.toUpperCase();
        var subKey = col2.toUpperCase();
        map[subKey] = {
          groupCode: currentGroup,
          subjectName: col3
        };
      } else if (col1) {
        currentGroup = "";
        map[col1.toUpperCase()] = {
          groupCode: "",
          subjectName: col3 || col2
        };
      }
    } else if (col1) {
      // SEM1 / SEM2 format: [Sr, Code, SubjectName, Credits, MaxMarks]
      map[col1.toUpperCase()] = {
        groupCode: "",
        subjectName: col2 || col3
      };
    }
  }
  return map;
}

function getSubjectNameAliases(semester, subjectCode, detailsMap) {
  var code = String(subjectCode || "").trim().toUpperCase();
  var names = [];
  if (detailsMap && detailsMap[code] && detailsMap[code].subjectName) {
    names.push(detailsMap[code].subjectName);
  }
  var fallbackNames = {
    WFBFD: "Web Fundamentals and Basic Frontend Design",
    WFBFDL: "Web Fundamentals and Basic Frontend Design Lab",
    DEFM: "Digital Electronics and Fundamentals of Microcontroller",
    DEFML: "Digital Electronics and Fundamentals of Microcontroller Lab",
    BE: "Business Economics",
    BA: "Introduction to Business Analytics",
    DCD: "Digital Circuit Design",
    EST: "Energy Systems and Technologies",
    EDP: "Ethics and Data Privacy",
    SPS: "Solar Photovoltaic Systems"
  };
  if (fallbackNames[code]) names.push(fallbackNames[code]);
  return names;
}

function doesHeaderBlockMatchSubject(headerText, subjectCode, subjectNames) {
  var rawHdr = String(headerText || "").trim();
  if (!rawHdr) return false;
  var hdrToken = normalizeMarksToken(rawHdr);
  var codeToken = normalizeMarksToken(subjectCode);
  if (!hdrToken || !codeToken) return false;

  if (hdrToken === codeToken) return true;
  if (codeToken === "INC" && hdrToken === "INCENTIVES") return true;
  if (codeToken === "INCENTIVES" && hdrToken === "INC") return true;

  for (var i = 0; i < subjectNames.length; i++) {
    var nameToken = normalizeMarksToken(subjectNames[i]);
    if (nameToken && hdrToken === nameToken) {
      return true;
    }
  }

  // Exact acronym match (e.g. "Web Fundamentals & Basic Frontend Design" -> WFBFD)
  var acronym = buildMarksAcronym(rawHdr);
  if (acronym && acronym === codeToken) return true;

  // Handle "Introduction to <Subject>" -> e.g. "Introduction to Business Analytics" -> BA
  var cleanIntro = normalizeMarksText(rawHdr).replace(/^INTRODUCTION\s+TO\s+/, "");
  if (cleanIntro && buildMarksAcronym(cleanIntro) === codeToken) return true;

  return false;
}

function findSubjectHeaderBlocks(rows) {
  var blocks = [];
  if (!rows || rows.length === 0) return blocks;
  var row0 = rows[0] || [];
  var col = 2;
  while (col < row0.length) {
    var title = String(row0[col] || "").trim();
    if (!title) {
      col++;
      continue;
    }
    var endCol = col + 1;
    while (endCol < row0.length && !String(row0[endCol] || "").trim()) {
      endCol++;
    }
    blocks.push({
      title: title,
      startCol: col,
      endCol: endCol
    });
    col = endCol;
  }
  return blocks;
}

function detectSubjectHeaderRowCount(rows) {
  if (!rows || rows.length < 2) return 1;
  var r1c0 = String(rows[1][0] || "").trim().toUpperCase();
  var r0c0 = String(rows[0][0] || "").trim().toUpperCase();
  if (r1c0 === "USN" || r0c0.indexOf("STUDENT DETAILS") === 0 && r1c0.indexOf("USN") !== -1) {
    return 2;
  }
  return 1;
}

function findSubjectColumnInRange(rows, headerRowCount, startCol, endCol, subjectCode, metric) {
  var targetMetricKey = normalizeMarksMetricKey(metric);
  if (!targetMetricKey) return -1;

  var codeToken = normalizeMarksToken(subjectCode);
  var headerRow = headerRowCount >= 2 ? (rows[1] || []) : (rows[0] || []);
  var limit = Math.min(endCol, headerRow.length);

  for (var c = Math.max(0, startCol); c < limit; c++) {
    var rawHeader = String(headerRow[c] || "");
    var cellKey = normalizeMarksMetricKey(rawHeader);
    if (!cellKey) continue;

    // Strip optional subject-code prefix from cell header (e.g. "DSAL Continious Assessment")
    var cellToken = normalizeMarksToken(rawHeader);
    var strippedKey = "";
    if (codeToken && cellToken.indexOf(codeToken) === 0 && cellToken.length > codeToken.length) {
      strippedKey = normalizeMarksMetricKey(cellToken.slice(codeToken.length));
    }

    if (cellKey === targetMetricKey || (strippedKey && strippedKey === targetMetricKey)) return c;

    // NPTEL stores total/score in column labeled "Marks"
    if (
      subjectCode === "NPTEL" &&
      (targetMetricKey === "MARKS" || targetMetricKey === "TOTAL") &&
      (cellKey === "MARKS" || cellKey === "TOTAL" || strippedKey === "MARKS" || strippedKey === "TOTAL")
    ) {
      return c;
    }

    // Incentives stores score in column labeled "Incentives" (or Incentives Score) and Grade in "INCENTIVES Grade" / "Grade"
    if (subjectCode === "INC" || subjectCode === "INCENTIVES") {
      if (targetMetricKey === "GRADE" && (cellKey === "GRADE" || cellKey === "INCENTIVESGRADE" || strippedKey === "GRADE")) {
        return c;
      }
      if (
        (targetMetricKey === "INCENTIVES_SCORE" || targetMetricKey === "TOTAL") &&
        (cellKey === "INCENTIVES_SCORE" || cellKey === "TOTAL" || strippedKey === "TOTAL")
      ) {
        return c;
      }
    }
  }

  // Sem 2 Incentives sheet leaves row 2 col D blank even though values live in col D (index 3)
  if ((subjectCode === "INC" || subjectCode === "INCENTIVES") && (targetMetricKey === "INCENTIVES_SCORE" || targetMetricKey === "TOTAL")) {
    return 3;
  }
  if ((subjectCode === "INC" || subjectCode === "INCENTIVES") && targetMetricKey === "GRADE") {
    return 2;
  }

  return -1;
}

function resolveSubjectTargetTab(mSS, semester, subjectCode, detailsMap) {
  var allSheets = mSS.getSheets();
  var code = String(subjectCode || "").trim().toUpperCase();
  var detailsEntry = detailsMap && detailsMap[code] ? detailsMap[code] : null;
  var subjectNames = getSubjectNameAliases(semester, code, detailsMap);

  var directTokens = [normalizeMarksToken(code)];
  if (code === "INC" || code === "INCENTIVES") {
    directTokens.push("INCENTIVES");
    directTokens.push("INC");
  }
  if (code === "LLC") {
    directTokens.push("LLC" + semester);
    directTokens.push("LLC1");
    directTokens.push("LLC2");
  }

  // 1. Direct standalone subject tab (DSA, DSAL, DMGT, CAO, SDDE, ICLA, NPTEL, Incentives, CEP/FP, etc.)
  for (var i = 0; i < allSheets.length; i++) {
    var sheet = allSheets[i];
    var sName = sheet.getName();
    if (isSystemMarksSummaryTab(sName)) continue;
    var sToken = normalizeMarksToken(sName);
    if (directTokens.indexOf(sToken) !== -1) {
      var rows = sheet.getDataRange().getValues();
      var headerCount = detectSubjectHeaderRowCount(rows);
      var maxCols = Math.max(
        rows[0] ? rows[0].length : 0,
        headerCount >= 2 && rows[1] ? rows[1].length : 0
      );
      return {
        sheet: sheet,
        rows: rows,
        headerRowCount: headerCount,
        startCol: 2,
        endCol: maxCols
      };
    }
  }

  // 2. Shared/group tab lookup (e.g. WFBFD/DCD inside MDM or OE, or future Sem 4-8 group tabs)
  var fallbackGroupMap = {
    WFBFD: "MDM", WFBFDL: "MDM", DEFM: "MDM", DEFML: "MDM", BE: "MDM", BA: "MDM",
    DCD: "OE", EST: "OE", EDP: "OE", SPS: "OE"
  };
  var preferredGroup = (detailsEntry && detailsEntry.groupCode) || fallbackGroupMap[code] || "";
  var candidateSheets = [];

  if (preferredGroup) {
    var grpTok = normalizeMarksToken(preferredGroup);
    for (var g = 0; g < allSheets.length; g++) {
      if (!isSystemMarksSummaryTab(allSheets[g].getName()) && normalizeMarksToken(allSheets[g].getName()) === grpTok) {
        candidateSheets.push(allSheets[g]);
      }
    }
  }
  for (var a = 0; a < allSheets.length; a++) {
    var cand = allSheets[a];
    if (isSystemMarksSummaryTab(cand.getName())) continue;
    if (candidateSheets.indexOf(cand) === -1) {
      candidateSheets.push(cand);
    }
  }

  for (var s = 0; s < candidateSheets.length; s++) {
    var grpSheet = candidateSheets[s];
    var grpRows = grpSheet.getDataRange().getValues();
    if (!grpRows || grpRows.length === 0) continue;
    var grpBlocks = findSubjectHeaderBlocks(grpRows);
    for (var b = 0; b < grpBlocks.length; b++) {
      if (doesHeaderBlockMatchSubject(grpBlocks[b].title, code, subjectNames)) {
        return {
          sheet: grpSheet,
          rows: grpRows,
          headerRowCount: detectSubjectHeaderRowCount(grpRows),
          startCol: grpBlocks[b].startCol,
          endCol: grpBlocks[b].endCol
        };
      }
    }
  }

  return null;
}

function applyMarksChangeToSheet(semesterSpreadsheetId, usn, fieldName, newValue) {
  var parsed = parseMarksRequestField(fieldName);
  if (!parsed) {
    return { updated: false, isMarks: false, reason: "Not a semester marks request" };
  }
  var targetSheetId = (semesterSpreadsheetId && String(semesterSpreadsheetId).trim().length > 10)
    ? String(semesterSpreadsheetId).trim()
    : getScriptProperty("SEM" + parsed.semester + "_SPREADSHEET_ID", "");
  if (!targetSheetId) {
    return { updated: false, isMarks: true, reason: "Semester " + parsed.semester + " spreadsheet ID is missing" };
  }
  var cleanUsn = String(usn || "").trim().toUpperCase();
  if (!cleanUsn) {
    return { updated: false, isMarks: true, reason: "USN is missing" };
  }

  try {
    var mSS = SpreadsheetApp.openById(targetSheetId);

    var rawVal = String(newValue === undefined || newValue === null ? "" : newValue).trim();
    if (rawVal.charAt(0) === "'") {
      rawVal = rawVal.slice(1);
    }

    var isTextMetric = parsed.metric === "GRADE" || parsed.metric === "RESULT STATUS" || parsed.metric === "STATUS";
    var writeVal = rawVal || "-";
    if (!isTextMetric && rawVal !== "" && rawVal !== "-" && rawVal !== "AB" && rawVal !== "PASS" && rawVal !== "FAIL" && rawVal !== "IP" && !isNaN(Number(rawVal))) {
      writeVal = Number(rawVal);
    }

    // 1. Summary fields (SGPA / Result Status) have no dedicated subject sheet; update only if non-formula
    if (parsed.subjectCode === "SUMMARY") {
      var mSheet = mSS.getSheetByName("Master-Sheet") || mSS.getSheets()[0];
      if (!mSheet) {
        return { updated: false, isMarks: true, reason: "Master-Sheet tab not found" };
      }
      var mRows = mSheet.getDataRange().getValues();
      var mTargetRow = -1;
      for (var mr = 1; mr < mRows.length; mr++) {
        if (String(mRows[mr][0] || "").trim().toUpperCase() === cleanUsn) {
          mTargetRow = mr + 1;
          break;
        }
      }
      if (mTargetRow === -1) {
        return { updated: false, isMarks: true, reason: "Student USN not found in Semester " + parsed.semester + " sheet" };
      }
      var sumColIdx = getSemesterMarksColumnIndex(parsed.semester, parsed.subjectCode, parsed.metric, mRows);
      if (sumColIdx < 0) {
        // Dynamic summary header fallback for Sem 4-8 Master-Sheet
        sumColIdx = findSubjectColumnInRange(
          mRows,
          detectSubjectHeaderRowCount(mRows),
          0,
          mRows[0] ? mRows[0].length : 0,
          "SUMMARY",
          parsed.metric
        );
      }
      if (sumColIdx < 0) {
        return {
          updated: false,
          isMarks: true,
          reason: "Summary column mapping not found for Sem " + parsed.semester + " (" + parsed.metric + ")"
        };
      }
      var sumCell = mSheet.getRange(mTargetRow, sumColIdx + 1);
      if (sumCell.getFormula()) {
        return {
          updated: false,
          isMarks: true,
          reason: "Summary (" + parsed.metric + ") on Master-Sheet is calculated by a formula; update the subject marks directly instead."
        };
      }
      if (typeof writeVal === "string" && (writeVal.charAt(0) === "+" || writeVal.charAt(0) === "=")) {
        sumCell.setNumberFormat("@");
      }
      sumCell.setValue(writeVal);
      SpreadsheetApp.flush();
      return {
        updated: true,
        isMarks: true,
        semester: parsed.semester,
        sheetName: mSheet.getName(),
        row: mTargetRow,
        column: sumColIdx + 1,
        value: String(writeVal)
      };
    }

    // 2. Subject-wise sheet resolution (works dynamically for Sem 1-8 including group tabs like MDM / OE)
    var detailsMap = getSemesterDetailsLookup(mSS, parsed.semester);
    var resolved = resolveSubjectTargetTab(mSS, parsed.semester, parsed.subjectCode, detailsMap);
    if (!resolved || !resolved.sheet) {
      return {
        updated: false,
        isMarks: true,
        reason: "Subject sheet tab not found for Sem " + parsed.semester + " '" + parsed.subjectCode + "' (Master-Sheet kept formula-safe)."
      };
    }

    var targetSheet = resolved.sheet;
    var rows = resolved.rows;
    var targetRow = -1;
    for (var r = resolved.headerRowCount; r < rows.length; r++) {
      var rowUsn = String(rows[r][0] || "").trim().toUpperCase();
      if (rowUsn === cleanUsn) {
        targetRow = r + 1;
        break;
      }
    }
    if (targetRow === -1) {
      return {
        updated: false,
        isMarks: true,
        reason: "Student USN " + cleanUsn + " not found in '" + targetSheet.getName() + "' sheet (Sem " + parsed.semester + ")."
      };
    }

    var colIdx = findSubjectColumnInRange(
      rows,
      resolved.headerRowCount,
      resolved.startCol,
      resolved.endCol,
      parsed.subjectCode,
      parsed.metric
    );
    if (colIdx < 0) {
      return {
        updated: false,
        isMarks: true,
        reason: "Column '" + parsed.metric + "' not found in '" + targetSheet.getName() + "' sheet for " + parsed.subjectCode + " (Sem " + parsed.semester + ")."
      };
    }

    var cell = targetSheet.getRange(targetRow, colIdx + 1);
    if (typeof writeVal === "string" && (writeVal.charAt(0) === "+" || writeVal.charAt(0) === "=")) {
      cell.setNumberFormat("@");
    }
    cell.setValue(writeVal);

    SpreadsheetApp.flush();
    return {
      updated: true,
      isMarks: true,
      semester: parsed.semester,
      sheetName: targetSheet.getName(),
      row: targetRow,
      column: colIdx + 1,
      value: String(writeVal)
    };
  } catch (err) {
    return { updated: false, isMarks: true, reason: err.toString() };
  }
}

function setCurrentSemesterInSheets(ss, data) {
  var semNum = parseInt(String((data && data.semester) || ""), 10);
  if (isNaN(semNum) || semNum < 1 || semNum > 8) {
    return { success: false, error: "Semester must be a number between 1 and 8." };
  }
  var yearNum = Math.ceil(semNum / 2);
  var rawTarget = String((data && (data.targetUsn || data.usn)) || "ALL").trim().toUpperCase();
  var isAllStudents = !rawTarget || rawTarget === "ALL";
  var profileSheetId = (data && data.profileSpreadsheetId) || "";
  var targetProfileId = (profileSheetId && String(profileSheetId).trim().length > 10)
    ? String(profileSheetId).trim()
    : getScriptProperty("PROFILE_SPREADSHEET_ID", "");

  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);

    // 1. Persist active portal current_semester in Admin Settings sheet (row 3)
    if (ss && isAllStudents) {
      var setSheet = ss.getSheetByName("Settings") || ss.insertSheet("Settings");
      setSheet.getRange("A3:B3").setValues([["current_semester", semNum]]);
    }

    // 2. Update Profile Google Sheet columns 17 (Current Semester) & 18 (Current Year)
    var updatedCount = 0;
    var profileSheetUpdated = false;
    if (targetProfileId) {
      var pSS = SpreadsheetApp.openById(targetProfileId);
      var pSheet = pSS.getSheets()[0];
      if (!pSheet) {
        return { success: false, error: "Profile sheet tab not found." };
      }
      var rows = pSheet.getDataRange().getValues();
      if (isAllStudents) {
        var studentRows = [];
        for (var r = 1; r < rows.length; r++) {
          var rowUsn = String(rows[r][1] || "").trim();
          if (rowUsn) {
            studentRows.push(r + 1);
          }
        }
        if (studentRows.length > 0) {
          var firstRow = studentRows[0];
          var lastRow = studentRows[studentRows.length - 1];
          // Fast batch write if contiguous (no gaps); otherwise update matching rows
          if (lastRow - firstRow + 1 === studentRows.length) {
            var batchVals = [];
            for (var k = 0; k < studentRows.length; k++) {
              batchVals.push([semNum, yearNum]);
            }
            pSheet.getRange(firstRow, 17, studentRows.length, 2).setValues(batchVals);
          } else {
            for (var idx = 0; idx < studentRows.length; idx++) {
              pSheet.getRange(studentRows[idx], 17, 1, 2).setValues([[semNum, yearNum]]);
            }
          }
          updatedCount = studentRows.length;
          profileSheetUpdated = true;
        }
      } else {
        var matchedRow = -1;
        for (var sr = 1; sr < rows.length; sr++) {
          var cleanRowUsn = String(rows[sr][1] || "").trim().toUpperCase();
          if (cleanRowUsn === rawTarget) {
            matchedRow = sr + 1;
            break;
          }
        }
        if (matchedRow === -1) {
          return { success: false, error: "Student USN " + rawTarget + " not found in Profile sheet." };
        }
        pSheet.getRange(matchedRow, 17, 1, 2).setValues([[semNum, yearNum]]);
        updatedCount = 1;
        profileSheetUpdated = true;
      }
    }

    SpreadsheetApp.flush();
    return {
      success: true,
      semester: semNum,
      year: yearNum,
      scope: isAllStudents ? "ALL" : rawTarget,
      updatedCount: updatedCount,
      profileSheetUpdated: profileSheetUpdated
    };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}


// ----------------------------------------------------
// ASSIGNMENTS & DEADLINES HELPERS (1 Tab per Semester: Sem-1 .. Sem-8)
// ----------------------------------------------------
function getAssignmentsSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("ASSIGNMENTS_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById assignments failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getAssignmentsTab(ss, semester, createIfMissing) {
  if (!ss) return null;
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var preferredName = "Sem-" + semNum;
  var candidates = [
    preferredName,
    "Sem " + semNum,
    "Semester " + semNum,
    "Semester-" + semNum,
    "Sem" + semNum
  ];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var allSheets = ss.getSheets();
  var targetNorm = "sem" + semNum;
  var altNorm = "semester" + semNum;
  for (var j = 0; j < allSheets.length; j++) {
    var norm = String(allSheets[j].getName() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm === targetNorm || norm === altNorm) {
      return allSheets[j];
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferredName);
  created.appendRow(["ID", "Name", "Deadline", "Subject", "Details", "Document"]);
  try {
    var hr = created.getRange(1, 1, 1, 6);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getAssignmentsFromSheet(customId, semester) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, semester: semNum, assignments: [], error: "Could not open Assignments spreadsheet" };
  }
  var tab = getAssignmentsTab(ss, semNum, false);
  if (!tab) {
    return { success: true, semester: semNum, tabName: "Sem-" + semNum, assignments: [] };
  }
  var rows = tab.getDataRange().getValues();
  if (!rows || rows.length < 2) {
    return { success: true, semester: semNum, tabName: tab.getName(), assignments: [] };
  }
  var header = rows[0].map(function (h) {
    return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var findCol = function (aliases, fallbackIdx) {
    for (var k = 0; k < aliases.length; k++) {
      for (var c = 0; c < header.length; c++) {
        if (header[c].indexOf(aliases[k]) !== -1) return c;
      }
    }
    return fallbackIdx;
  };
  var hasIdCol = header.some(function (h) { return h === "id" || h.indexOf("assignmentid") !== -1; });
  var idCol = hasIdCol ? findCol(["assignmentid", "id"], 0) : -1;
  var nameCol = findCol(["assignmentname", "assignment", "name", "title"], hasIdCol ? 1 : 0);
  var deadlineCol = findCol(["deadline", "duedate", "due", "submission", "date"], hasIdCol ? 2 : 1);
  var subjectCol = findCol(["subject", "course", "paper"], hasIdCol ? 3 : 2);
  var detailsCol = findCol(["details", "description", "desc", "instructions", "notes"], hasIdCol ? 4 : 3);
  var docCol = findCol(["document", "doc", "semesterdata", "redirect", "link", "file"], hasIdCol ? 5 : 4);

  var assignments = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r) continue;
    var nameVal = String(r[nameCol] || "").trim();
    var subjVal = String(r[subjectCol] || "").trim();
    if (!nameVal && !subjVal) continue;
    var rawDeadline = r[deadlineCol] instanceof Date
      ? Utilities.formatDate(r[deadlineCol], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[deadlineCol] || "").trim();

    assignments.push({
      id: (idCol >= 0 && r[idCol]) ? String(r[idCol]).trim() : ("asgn-s" + semNum + "-" + i),
      semester: semNum,
      name: nameVal,
      deadline: rawDeadline,
      subject: subjVal,
      details: detailsCol >= 0 ? String(r[detailsCol] || "").trim() : "",
      documentRef: docCol >= 0 ? String(r[docCol] || "").trim() : ""
    });
  }
  return { success: true, semester: semNum, tabName: tab.getName(), assignments: assignments };
}

function saveAssignmentsToSheet(customId, semester, assignmentList) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Assignments spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var tab = getAssignmentsTab(ss, semNum, true);
    var header = ["ID", "Name", "Deadline", "Subject", "Details", "Document"];
    var rows = [header];
    var list = Array.isArray(assignmentList) ? assignmentList : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || (!item.name && !item.subject)) continue;
      rows.push([
        String(item.id || ("asgn-s" + semNum + "-" + Date.now() + "-" + i)),
        String(item.name || "").trim(),
        String(item.deadline || "").trim(),
        String(item.subject || "").trim(),
        String(item.details || "").trim(),
        String(item.documentRef || item.document || "").trim()
      ]);
    }
    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    if (rows.length > 1) {
      try {
        tab.getRange(2, 3, rows.length - 1, 1).setNumberFormat("@");
      } catch (e) {}
    }
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return { success: true, semester: semNum, tabName: tab.getName(), count: rows.length - 1 };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

function setAttendanceSchemeInSheets(ss, data) {
  if (!ss) return { success: false, error: "Could not open Admin Spreadsheet" };
  var raw = String(
    (data && (data.format || data.attendance_format || data.mode || data.attendance_sheet_mode)) || "TLN"
  ).trim().toLowerCase();

  var formatLabel = "TLN";
  if (raw === "tl" || raw === "2" || raw === "subject_total") {
    formatLabel = "TL";
  } else if (raw === "t" || raw === "3" || raw === "total_only") {
    formatLabel = "T";
  }

  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var setSheet = ss.getSheetByName("Settings") || ss.insertSheet("Settings");
    var existingRows = setSheet.getDataRange().getValues();
    var targetRow = 0;
    for (var i = 0; i < existingRows.length; i++) {
      var k = String((existingRows[i] && existingRows[i][0]) || "").trim().toLowerCase();
      if (k === "attendance_format" || k === "attendance_sheet_mode") {
        targetRow = i + 1;
        break;
      }
    }
    if (!targetRow) {
      targetRow = Math.max(4, existingRows.length + 1);
    }

    setSheet.getRange(targetRow, 1, 1, 2).setValues([["attendance_format", formatLabel]]);
    SpreadsheetApp.flush();
    return { success: true, attendance_format: formatLabel, mode: formatLabel };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}


// ----------------------------------------------------
// ASSIGNMENTS & DEADLINES HELPERS (1 Tab per Semester: Sem-1 .. Sem-8)
// ----------------------------------------------------
function getAssignmentsSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("ASSIGNMENTS_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById assignments failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getAssignmentsTab(ss, semester, createIfMissing) {
  if (!ss) return null;
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var preferredName = "Sem-" + semNum;
  var candidates = [
    preferredName,
    "Sem " + semNum,
    "Semester " + semNum,
    "Semester-" + semNum,
    "Sem" + semNum
  ];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var allSheets = ss.getSheets();
  var targetNorm = "sem" + semNum;
  var altNorm = "semester" + semNum;
  for (var j = 0; j < allSheets.length; j++) {
    var norm = String(allSheets[j].getName() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm === targetNorm || norm === altNorm) {
      return allSheets[j];
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferredName);
  created.appendRow(["ID", "Name", "Deadline", "Subject", "Details", "Document"]);
  try {
    var hr = created.getRange(1, 1, 1, 6);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getAssignmentsFromSheet(customId, semester) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, semester: semNum, assignments: [], error: "Could not open Assignments spreadsheet" };
  }
  var tab = getAssignmentsTab(ss, semNum, false);
  if (!tab) {
    return { success: true, semester: semNum, tabName: "Sem-" + semNum, assignments: [] };
  }
  var rows = tab.getDataRange().getValues();
  if (!rows || rows.length < 2) {
    return { success: true, semester: semNum, tabName: tab.getName(), assignments: [] };
  }
  var header = rows[0].map(function (h) {
    return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var findCol = function (aliases, fallbackIdx) {
    for (var k = 0; k < aliases.length; k++) {
      for (var c = 0; c < header.length; c++) {
        if (header[c].indexOf(aliases[k]) !== -1) return c;
      }
    }
    return fallbackIdx;
  };
  var hasIdCol = header.some(function (h) { return h === "id" || h.indexOf("assignmentid") !== -1; });
  var idCol = hasIdCol ? findCol(["assignmentid", "id"], 0) : -1;
  var nameCol = findCol(["assignmentname", "assignment", "name", "title"], hasIdCol ? 1 : 0);
  var deadlineCol = findCol(["deadline", "duedate", "due", "submission", "date"], hasIdCol ? 2 : 1);
  var subjectCol = findCol(["subject", "course", "paper"], hasIdCol ? 3 : 2);
  var detailsCol = findCol(["details", "description", "desc", "instructions", "notes"], hasIdCol ? 4 : 3);
  var docCol = findCol(["document", "doc", "semesterdata", "redirect", "link", "file"], hasIdCol ? 5 : 4);

  var assignments = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r) continue;
    var nameVal = String(r[nameCol] || "").trim();
    var subjVal = String(r[subjectCol] || "").trim();
    if (!nameVal && !subjVal) continue;
    var rawDeadline = r[deadlineCol] instanceof Date
      ? Utilities.formatDate(r[deadlineCol], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[deadlineCol] || "").trim();

    assignments.push({
      id: (idCol >= 0 && r[idCol]) ? String(r[idCol]).trim() : ("asgn-s" + semNum + "-" + i),
      semester: semNum,
      name: nameVal,
      deadline: rawDeadline,
      subject: subjVal,
      details: detailsCol >= 0 ? String(r[detailsCol] || "").trim() : "",
      documentRef: docCol >= 0 ? String(r[docCol] || "").trim() : ""
    });
  }
  return { success: true, semester: semNum, tabName: tab.getName(), assignments: assignments };
}

function saveAssignmentsToSheet(customId, semester, assignmentList) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Assignments spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var tab = getAssignmentsTab(ss, semNum, true);
    var header = ["ID", "Name", "Deadline", "Subject", "Details", "Document"];
    var rows = [header];
    var list = Array.isArray(assignmentList) ? assignmentList : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || (!item.name && !item.subject)) continue;
      rows.push([
        String(item.id || ("asgn-s" + semNum + "-" + Date.now() + "-" + i)),
        String(item.name || "").trim(),
        String(item.deadline || "").trim(),
        String(item.subject || "").trim(),
        String(item.details || "").trim(),
        String(item.documentRef || item.document || "").trim()
      ]);
    }
    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    if (rows.length > 1) {
      try {
        tab.getRange(2, 3, rows.length - 1, 1).setNumberFormat("@");
      } catch (e) {}
    }
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return { success: true, semester: semNum, tabName: tab.getName(), count: rows.length - 1 };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

function setScheduleStatusInSheets(ss, data) {
  if (!ss) return { success: false, error: "Could not open Admin Spreadsheet" };
  var rawMode = String((data && (data.schedule_mode || data.mode)) || "auto").trim().toLowerCase();
  var mode = (rawMode === "holiday" || rawMode === "break") ? rawMode : "auto";
  var holidayDate = String((data && (data.schedule_holiday_date !== undefined ? data.schedule_holiday_date : data.holidayDate)) || "").trim();
  var resumeDate = String((data && (data.schedule_resume_date !== undefined ? data.schedule_resume_date : data.resumeDate)) || "").trim();
  var reason = String((data && (data.schedule_reason !== undefined ? data.schedule_reason : data.reason)) || "").trim();

  var pairs = [
    ["schedule_mode", mode],
    ["schedule_holiday_date", holidayDate],
    ["schedule_resume_date", resumeDate],
    ["schedule_reason", reason]
  ];

  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var setSheet = ss.getSheetByName("Settings") || ss.insertSheet("Settings");
    var existingRows = setSheet.getDataRange().getValues();
    var rowByKey = {};
    for (var i = 0; i < existingRows.length; i++) {
      var k = String((existingRows[i] && existingRows[i][0]) || "").trim().toLowerCase();
      if (k) rowByKey[k] = i + 1;
    }

    var nextAppendRow = Math.max(5, existingRows.length + 1);
    for (var p = 0; p < pairs.length; p++) {
      var key = pairs[p][0];
      var val = pairs[p][1];
      var targetRow = rowByKey[key];
      if (!targetRow) {
        targetRow = nextAppendRow++;
      }
      setSheet.getRange(targetRow, 1, 1, 2).setValues([[key, val]]);
    }

    SpreadsheetApp.flush();
    return {
      success: true,
      schedule_mode: mode,
      schedule_holiday_date: holidayDate,
      schedule_resume_date: resumeDate,
      schedule_reason: reason
    };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}


// ----------------------------------------------------
// ASSIGNMENTS & DEADLINES HELPERS (1 Tab per Semester: Sem-1 .. Sem-8)
// ----------------------------------------------------
function getAssignmentsSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("ASSIGNMENTS_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById assignments failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getAssignmentsTab(ss, semester, createIfMissing) {
  if (!ss) return null;
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var preferredName = "Sem-" + semNum;
  var candidates = [
    preferredName,
    "Sem " + semNum,
    "Semester " + semNum,
    "Semester-" + semNum,
    "Sem" + semNum
  ];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var allSheets = ss.getSheets();
  var targetNorm = "sem" + semNum;
  var altNorm = "semester" + semNum;
  for (var j = 0; j < allSheets.length; j++) {
    var norm = String(allSheets[j].getName() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm === targetNorm || norm === altNorm) {
      return allSheets[j];
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferredName);
  created.appendRow(["ID", "Name", "Deadline", "Subject", "Details", "Document"]);
  try {
    var hr = created.getRange(1, 1, 1, 6);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getAssignmentsFromSheet(customId, semester) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, semester: semNum, assignments: [], error: "Could not open Assignments spreadsheet" };
  }
  var tab = getAssignmentsTab(ss, semNum, false);
  if (!tab) {
    return { success: true, semester: semNum, tabName: "Sem-" + semNum, assignments: [] };
  }
  var rows = tab.getDataRange().getValues();
  if (!rows || rows.length < 2) {
    return { success: true, semester: semNum, tabName: tab.getName(), assignments: [] };
  }
  var header = rows[0].map(function (h) {
    return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var findCol = function (aliases, fallbackIdx) {
    for (var k = 0; k < aliases.length; k++) {
      for (var c = 0; c < header.length; c++) {
        if (header[c].indexOf(aliases[k]) !== -1) return c;
      }
    }
    return fallbackIdx;
  };
  var hasIdCol = header.some(function (h) { return h === "id" || h.indexOf("assignmentid") !== -1; });
  var idCol = hasIdCol ? findCol(["assignmentid", "id"], 0) : -1;
  var nameCol = findCol(["assignmentname", "assignment", "name", "title"], hasIdCol ? 1 : 0);
  var deadlineCol = findCol(["deadline", "duedate", "due", "submission", "date"], hasIdCol ? 2 : 1);
  var subjectCol = findCol(["subject", "course", "paper"], hasIdCol ? 3 : 2);
  var detailsCol = findCol(["details", "description", "desc", "instructions", "notes"], hasIdCol ? 4 : 3);
  var docCol = findCol(["document", "doc", "semesterdata", "redirect", "link", "file"], hasIdCol ? 5 : 4);

  var assignments = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r) continue;
    var nameVal = String(r[nameCol] || "").trim();
    var subjVal = String(r[subjectCol] || "").trim();
    if (!nameVal && !subjVal) continue;
    var rawDeadline = r[deadlineCol] instanceof Date
      ? Utilities.formatDate(r[deadlineCol], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[deadlineCol] || "").trim();

    assignments.push({
      id: (idCol >= 0 && r[idCol]) ? String(r[idCol]).trim() : ("asgn-s" + semNum + "-" + i),
      semester: semNum,
      name: nameVal,
      deadline: rawDeadline,
      subject: subjVal,
      details: detailsCol >= 0 ? String(r[detailsCol] || "").trim() : "",
      documentRef: docCol >= 0 ? String(r[docCol] || "").trim() : ""
    });
  }
  return { success: true, semester: semNum, tabName: tab.getName(), assignments: assignments };
}

function saveAssignmentsToSheet(customId, semester, assignmentList) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Assignments spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var tab = getAssignmentsTab(ss, semNum, true);
    var header = ["ID", "Name", "Deadline", "Subject", "Details", "Document"];
    var rows = [header];
    var list = Array.isArray(assignmentList) ? assignmentList : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || (!item.name && !item.subject)) continue;
      rows.push([
        String(item.id || ("asgn-s" + semNum + "-" + Date.now() + "-" + i)),
        String(item.name || "").trim(),
        String(item.deadline || "").trim(),
        String(item.subject || "").trim(),
        String(item.details || "").trim(),
        String(item.documentRef || item.document || "").trim()
      ]);
    }
    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    if (rows.length > 1) {
      try {
        tab.getRange(2, 3, rows.length - 1, 1).setNumberFormat("@");
      } catch (e) {}
    }
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return { success: true, semester: semNum, tabName: tab.getName(), count: rows.length - 1 };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

function updateChangeRequestInSheet(ss, data) {
  if (!ss) return { success: false, error: "Could not open Admin Spreadsheet" };
  var targetId = String((data && data.id) || "").trim();
  if (!targetId) return { success: false, error: "Change request ID is required" };

  var nextStatus = String((data && data.status) || "").trim().toUpperCase();
  if (nextStatus !== "APPROVED" && nextStatus !== "REJECTED") {
    nextStatus = data && data.action === "REJECT_CHANGE_REQUEST" ? "REJECTED" : "APPROVED";
  }
  var adminNote = String((data && data.admin_note) || "").trim();
  var profileSheetId = (data && data.profileSpreadsheetId) || "";
  var semesterSheetId = (data && data.semesterSpreadsheetId) || "";

  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var reqSheet = getChangeRequestsSheet(ss, false);
    if (!reqSheet) {
      return { success: false, error: "ChangeRequests sheet not found" };
    }
    var rows = reqSheet.getDataRange().getValues();
    var matchedRow = -1;
    var rowData = null;
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || "").trim() === targetId) {
        matchedRow = i + 1;
        rowData = rows[i];
        break;
      }
    }
    if (matchedRow === -1 || !rowData) {
      return { success: false, error: "Change request row not found" };
    }

    var reqUsn = String((data && data.student_usn) || rowData[2] || "").trim();
    var reqField = String((data && data.field_name) || rowData[4] || "").trim();
    var reqNewVal = (data && data.new_value !== undefined) ? String(data.new_value) : String(rowData[6] || "");

    var parsedMarks = parseMarksRequestField(reqField);
    var syncResult = { updated: false, reason: "Rejected" };

    if (nextStatus === "APPROVED") {
      if (parsedMarks) {
        syncResult = applyMarksChangeToSheet(semesterSheetId, reqUsn, reqField, reqNewVal);
        if (!syncResult.updated) {
          return {
            success: false,
            error: "Could not update Semester Marks sheet: " + (syncResult.reason || "Unknown error")
          };
        }
      } else {
        syncResult = applyProfileChangeToSheet(profileSheetId, reqUsn, reqField, reqNewVal);
        if (getProfileColumnForFieldName(reqField) > 0 && !syncResult.updated) {
          return {
            success: false,
            error: "Could not update Profile sheet: " + (syncResult.reason || "Unknown error")
          };
        }
      }
    }

    reqSheet.getRange(matchedRow, 9).setValue(nextStatus);
    if (adminNote) {
      reqSheet.getRange(matchedRow, 10).setValue(adminNote);
    }
    SpreadsheetApp.flush();

    return {
      success: true,
      id: targetId,
      status: nextStatus,
      admin_note: adminNote,
      sheetUpdated: syncResult.updated === true,
      profileUpdated: !parsedMarks && syncResult.updated === true,
      marksUpdated: Boolean(parsedMarks && syncResult.updated === true),
      semester: parsedMarks ? parsedMarks.semester : undefined,
      sheetName: syncResult.sheetName || undefined
    };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}


// ----------------------------------------------------
// ASSIGNMENTS & DEADLINES HELPERS (1 Tab per Semester: Sem-1 .. Sem-8)
// ----------------------------------------------------
function getAssignmentsSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("ASSIGNMENTS_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById assignments failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getAssignmentsTab(ss, semester, createIfMissing) {
  if (!ss) return null;
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var preferredName = "Sem-" + semNum;
  var candidates = [
    preferredName,
    "Sem " + semNum,
    "Semester " + semNum,
    "Semester-" + semNum,
    "Sem" + semNum
  ];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var allSheets = ss.getSheets();
  var targetNorm = "sem" + semNum;
  var altNorm = "semester" + semNum;
  for (var j = 0; j < allSheets.length; j++) {
    var norm = String(allSheets[j].getName() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm === targetNorm || norm === altNorm) {
      return allSheets[j];
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferredName);
  created.appendRow(["ID", "Name", "Deadline", "Subject", "Details", "Document"]);
  try {
    var hr = created.getRange(1, 1, 1, 6);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getAssignmentsFromSheet(customId, semester) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, semester: semNum, assignments: [], error: "Could not open Assignments spreadsheet" };
  }
  var tab = getAssignmentsTab(ss, semNum, false);
  if (!tab) {
    return { success: true, semester: semNum, tabName: "Sem-" + semNum, assignments: [] };
  }
  var rows = tab.getDataRange().getValues();
  if (!rows || rows.length < 2) {
    return { success: true, semester: semNum, tabName: tab.getName(), assignments: [] };
  }
  var header = rows[0].map(function (h) {
    return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var findCol = function (aliases, fallbackIdx) {
    for (var k = 0; k < aliases.length; k++) {
      for (var c = 0; c < header.length; c++) {
        if (header[c].indexOf(aliases[k]) !== -1) return c;
      }
    }
    return fallbackIdx;
  };
  var hasIdCol = header.some(function (h) { return h === "id" || h.indexOf("assignmentid") !== -1; });
  var idCol = hasIdCol ? findCol(["assignmentid", "id"], 0) : -1;
  var nameCol = findCol(["assignmentname", "assignment", "name", "title"], hasIdCol ? 1 : 0);
  var deadlineCol = findCol(["deadline", "duedate", "due", "submission", "date"], hasIdCol ? 2 : 1);
  var subjectCol = findCol(["subject", "course", "paper"], hasIdCol ? 3 : 2);
  var detailsCol = findCol(["details", "description", "desc", "instructions", "notes"], hasIdCol ? 4 : 3);
  var docCol = findCol(["document", "doc", "semesterdata", "redirect", "link", "file"], hasIdCol ? 5 : 4);

  var assignments = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r) continue;
    var nameVal = String(r[nameCol] || "").trim();
    var subjVal = String(r[subjectCol] || "").trim();
    if (!nameVal && !subjVal) continue;
    var rawDeadline = r[deadlineCol] instanceof Date
      ? Utilities.formatDate(r[deadlineCol], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[deadlineCol] || "").trim();

    assignments.push({
      id: (idCol >= 0 && r[idCol]) ? String(r[idCol]).trim() : ("asgn-s" + semNum + "-" + i),
      semester: semNum,
      name: nameVal,
      deadline: rawDeadline,
      subject: subjVal,
      details: detailsCol >= 0 ? String(r[detailsCol] || "").trim() : "",
      documentRef: docCol >= 0 ? String(r[docCol] || "").trim() : ""
    });
  }
  return { success: true, semester: semNum, tabName: tab.getName(), assignments: assignments };
}

function saveAssignmentsToSheet(customId, semester, assignmentList) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Assignments spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var tab = getAssignmentsTab(ss, semNum, true);
    var header = ["ID", "Name", "Deadline", "Subject", "Details", "Document"];
    var rows = [header];
    var list = Array.isArray(assignmentList) ? assignmentList : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || (!item.name && !item.subject)) continue;
      rows.push([
        String(item.id || ("asgn-s" + semNum + "-" + Date.now() + "-" + i)),
        String(item.name || "").trim(),
        String(item.deadline || "").trim(),
        String(item.subject || "").trim(),
        String(item.details || "").trim(),
        String(item.documentRef || item.document || "").trim()
      ]);
    }
    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    if (rows.length > 1) {
      try {
        tab.getRange(2, 3, rows.length - 1, 1).setNumberFormat("@");
      } catch (e) {}
    }
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return { success: true, semester: semNum, tabName: tab.getName(), count: rows.length - 1 };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

// ----------------------------------------------------
// ACADEMIC CALENDAR HELPERS (1 Tab per Semester: Sem-1 .. Sem-8)
// ----------------------------------------------------
function getAcademicCalendarSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("ACADEMIC_CALENDAR_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById academic calendar failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getAcademicCalendarTab(ss, semester, createIfMissing) {
  if (!ss) return null;
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var preferredName = "Sem-" + semNum;
  var candidates = [
    preferredName,
    "Sem " + semNum,
    "Semester " + semNum,
    "Semester-" + semNum,
    "Sem" + semNum
  ];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var allSheets = ss.getSheets();
  var targetNorm = ("sem" + semNum);
  var altNorm = ("semester" + semNum);
  for (var j = 0; j < allSheets.length; j++) {
    var norm = String(allSheets[j].getName() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm === targetNorm || norm === altNorm) {
      return allSheets[j];
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferredName);
  created.appendRow(["ID", "Date", "End Date", "Title", "Category", "Description"]);
  try {
    var hr = created.getRange(1, 1, 1, 6);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getAcademicCalendarFromSheet(customId, semester) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAcademicCalendarSpreadsheet(customId);
  if (!ss) {
    return { success: false, semester: semNum, events: [], error: "Could not open Academic Calendar spreadsheet" };
  }
  var tab = getAcademicCalendarTab(ss, semNum, false);
  if (!tab) {
    return { success: true, semester: semNum, tabName: "Sem-" + semNum, events: [] };
  }
  var rows = tab.getDataRange().getValues();
  var events = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r || (!r[1] && !r[3])) continue;
    var rawStart = r[1] instanceof Date
      ? Utilities.formatDate(r[1], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[1] || "").trim();
    var rawEnd = r[2] instanceof Date
      ? Utilities.formatDate(r[2], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[2] || "").trim();
    events.push({
      id: String(r[0] || ("cal-s" + semNum + "-" + i)),
      semester: semNum,
      date: rawStart,
      endDate: rawEnd || "",
      title: String(r[3] || "").trim(),
      category: String(r[4] || "Academic").trim(),
      description: String(r[5] || "").trim()
    });
  }
  return { success: true, semester: semNum, tabName: tab.getName(), events: events };
}

function saveAcademicCalendarToSheet(customId, semester, events) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAcademicCalendarSpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Academic Calendar spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var tab = getAcademicCalendarTab(ss, semNum, true);
    var header = ["ID", "Date", "End Date", "Title", "Category", "Description"];
    var rows = [header];
    var list = Array.isArray(events) ? events : [];
    for (var i = 0; i < list.length; i++) {
      var ev = list[i];
      if (!ev || !ev.title || !ev.date) continue;
      rows.push([
        String(ev.id || ("cal-s" + semNum + "-" + Date.now() + "-" + i)),
        String(ev.date || "").trim(),
        String(ev.endDate || "").trim(),
        String(ev.title || "").trim(),
        String(ev.category || "Academic").trim(),
        String(ev.description || "").trim()
      ]);
    }
    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return {
      success: true,
      semester: semNum,
      tabName: tab.getName(),
      count: rows.length - 1
    };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}


// ----------------------------------------------------
// ASSIGNMENTS & DEADLINES HELPERS (1 Tab per Semester: Sem-1 .. Sem-8)
// ----------------------------------------------------
function getAssignmentsSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("ASSIGNMENTS_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById assignments failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getAssignmentsTab(ss, semester, createIfMissing) {
  if (!ss) return null;
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var preferredName = "Sem-" + semNum;
  var candidates = [
    preferredName,
    "Sem " + semNum,
    "Semester " + semNum,
    "Semester-" + semNum,
    "Sem" + semNum
  ];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var allSheets = ss.getSheets();
  var targetNorm = "sem" + semNum;
  var altNorm = "semester" + semNum;
  for (var j = 0; j < allSheets.length; j++) {
    var norm = String(allSheets[j].getName() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm === targetNorm || norm === altNorm) {
      return allSheets[j];
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferredName);
  created.appendRow(["ID", "Name", "Deadline", "Subject", "Details", "Document"]);
  try {
    var hr = created.getRange(1, 1, 1, 6);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getAssignmentsFromSheet(customId, semester) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, semester: semNum, assignments: [], error: "Could not open Assignments spreadsheet" };
  }
  var tab = getAssignmentsTab(ss, semNum, false);
  if (!tab) {
    return { success: true, semester: semNum, tabName: "Sem-" + semNum, assignments: [] };
  }
  var rows = tab.getDataRange().getValues();
  if (!rows || rows.length < 2) {
    return { success: true, semester: semNum, tabName: tab.getName(), assignments: [] };
  }
  var header = rows[0].map(function (h) {
    return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var findCol = function (aliases, fallbackIdx) {
    for (var k = 0; k < aliases.length; k++) {
      for (var c = 0; c < header.length; c++) {
        if (header[c].indexOf(aliases[k]) !== -1) return c;
      }
    }
    return fallbackIdx;
  };
  var hasIdCol = header.some(function (h) { return h === "id" || h.indexOf("assignmentid") !== -1; });
  var idCol = hasIdCol ? findCol(["assignmentid", "id"], 0) : -1;
  var nameCol = findCol(["assignmentname", "assignment", "name", "title"], hasIdCol ? 1 : 0);
  var deadlineCol = findCol(["deadline", "duedate", "due", "submission", "date"], hasIdCol ? 2 : 1);
  var subjectCol = findCol(["subject", "course", "paper"], hasIdCol ? 3 : 2);
  var detailsCol = findCol(["details", "description", "desc", "instructions", "notes"], hasIdCol ? 4 : 3);
  var docCol = findCol(["document", "doc", "semesterdata", "redirect", "link", "file"], hasIdCol ? 5 : 4);

  var assignments = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r) continue;
    var nameVal = String(r[nameCol] || "").trim();
    var subjVal = String(r[subjectCol] || "").trim();
    if (!nameVal && !subjVal) continue;
    var rawDeadline = r[deadlineCol] instanceof Date
      ? Utilities.formatDate(r[deadlineCol], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[deadlineCol] || "").trim();

    assignments.push({
      id: (idCol >= 0 && r[idCol]) ? String(r[idCol]).trim() : ("asgn-s" + semNum + "-" + i),
      semester: semNum,
      name: nameVal,
      deadline: rawDeadline,
      subject: subjVal,
      details: detailsCol >= 0 ? String(r[detailsCol] || "").trim() : "",
      documentRef: docCol >= 0 ? String(r[docCol] || "").trim() : ""
    });
  }
  return { success: true, semester: semNum, tabName: tab.getName(), assignments: assignments };
}

function saveAssignmentsToSheet(customId, semester, assignmentList) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Assignments spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var tab = getAssignmentsTab(ss, semNum, true);
    var header = ["ID", "Name", "Deadline", "Subject", "Details", "Document"];
    var rows = [header];
    var list = Array.isArray(assignmentList) ? assignmentList : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || (!item.name && !item.subject)) continue;
      rows.push([
        String(item.id || ("asgn-s" + semNum + "-" + Date.now() + "-" + i)),
        String(item.name || "").trim(),
        String(item.deadline || "").trim(),
        String(item.subject || "").trim(),
        String(item.details || "").trim(),
        String(item.documentRef || item.document || "").trim()
      ]);
    }
    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    if (rows.length > 1) {
      try {
        tab.getRange(2, 3, rows.length - 1, 1).setNumberFormat("@");
      } catch (e) {}
    }
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return { success: true, semester: semNum, tabName: tab.getName(), count: rows.length - 1 };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

// ----------------------------------------------------
// EVENTS & COMPETITIONS HELPERS
// ----------------------------------------------------
function getEventsSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("EVENTS_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById events failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getEventsTab(ss, createIfMissing) {
  if (!ss) return null;
  var preferred = "Events";
  var candidates = ["Events", "Events & Competitions", "EventsAndCompetitions", "Competitions"];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var sheets = ss.getSheets();
  if (sheets && sheets.length > 0 && sheets[0]) {
    var first = sheets[0];
    if (first.getLastRow() > 0 || !createIfMissing) {
      return first;
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferred);
  created.appendRow(["ID", "Title", "Date", "Timing", "Description", "Link", "Contact"]);
  try {
    var hr = created.getRange(1, 1, 1, 7);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getEventsFromSheet(customId) {
  var ss = getEventsSpreadsheet(customId);
  if (!ss) {
    return { success: false, events: [], error: "Could not open Events spreadsheet" };
  }
  var tab = getEventsTab(ss, false);
  if (!tab) {
    return { success: true, tabName: "Events", events: [] };
  }
  var rows = tab.getDataRange().getValues();
  if (!rows || rows.length < 2) {
    return { success: true, tabName: tab.getName(), events: [] };
  }
  var header = rows[0].map(function (h) {
    return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var findIdx = function (aliases, defIdx) {
    for (var k = 0; k < aliases.length; k++) {
      for (var c = 0; c < header.length; c++) {
        if (header[c].indexOf(aliases[k]) !== -1) return c;
      }
    }
    return defIdx;
  };
  var idCol = findIdx(["id"], 0);
  var titleCol = findIdx(["title", "event", "name", "competition"], 1);
  var dateCol = findIdx(["date"], 2);
  var timeCol = findIdx(["timing", "time"], 3);
  var descCol = findIdx(["description", "descriptions", "detail", "about"], 4);
  var linkCol = findIdx(["link", "links", "url", "register"], 5);
  var contactCol = findIdx(["contact", "phone", "email", "coordinator"], 6);

  var events = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r || !r[titleCol]) continue;
    var rawDate = r[dateCol];
    var dateStr = rawDate instanceof Date
      ? Utilities.formatDate(rawDate, Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(rawDate || "").trim();
    events.push({
      id: String(r[idCol] || ("evt-" + i)).trim(),
      title: String(r[titleCol] || "").trim(),
      date: dateStr,
      timing: String(r[timeCol] || "").trim(),
      description: String(r[descCol] || "").trim(),
      link: String(r[linkCol] || "").trim(),
      contact: String(r[contactCol] || "").trim()
    });
  }
  return { success: true, tabName: tab.getName(), events: events };
}

function saveEventsToSheet(customId, events) {
  var ss = getEventsSpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Events spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var tab = getEventsTab(ss, true);
    var header = ["ID", "Title", "Date", "Timing", "Description", "Link", "Contact"];
    var rows = [header];
    var list = Array.isArray(events) ? events : [];
    for (var i = 0; i < list.length; i++) {
      var ev = list[i];
      if (!ev || !ev.title) continue;
      rows.push([
        String(ev.id || ("evt-" + Date.now() + "-" + i)),
        String(ev.title || "").trim(),
        String(ev.date || "").trim(),
        String(ev.timing || "").trim(),
        String(ev.description || "").trim(),
        String(ev.link || "").trim(),
        String(ev.contact || "").trim()
      ]);
    }
    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return {
      success: true,
      tabName: tab.getName(),
      count: rows.length - 1
    };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}


// ----------------------------------------------------
// ASSIGNMENTS & DEADLINES HELPERS (1 Tab per Semester: Sem-1 .. Sem-8)
// ----------------------------------------------------
function getAssignmentsSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("ASSIGNMENTS_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById assignments failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getAssignmentsTab(ss, semester, createIfMissing) {
  if (!ss) return null;
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var preferredName = "Sem-" + semNum;
  var candidates = [
    preferredName,
    "Sem " + semNum,
    "Semester " + semNum,
    "Semester-" + semNum,
    "Sem" + semNum
  ];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var allSheets = ss.getSheets();
  var targetNorm = "sem" + semNum;
  var altNorm = "semester" + semNum;
  for (var j = 0; j < allSheets.length; j++) {
    var norm = String(allSheets[j].getName() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm === targetNorm || norm === altNorm) {
      return allSheets[j];
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferredName);
  created.appendRow(["ID", "Name", "Deadline", "Subject", "Details", "Document"]);
  try {
    var hr = created.getRange(1, 1, 1, 6);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getAssignmentsFromSheet(customId, semester) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, semester: semNum, assignments: [], error: "Could not open Assignments spreadsheet" };
  }
  var tab = getAssignmentsTab(ss, semNum, false);
  if (!tab) {
    return { success: true, semester: semNum, tabName: "Sem-" + semNum, assignments: [] };
  }
  var rows = tab.getDataRange().getValues();
  if (!rows || rows.length < 2) {
    return { success: true, semester: semNum, tabName: tab.getName(), assignments: [] };
  }
  var header = rows[0].map(function (h) {
    return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var findCol = function (aliases, fallbackIdx) {
    for (var k = 0; k < aliases.length; k++) {
      for (var c = 0; c < header.length; c++) {
        if (header[c].indexOf(aliases[k]) !== -1) return c;
      }
    }
    return fallbackIdx;
  };
  var hasIdCol = header.some(function (h) { return h === "id" || h.indexOf("assignmentid") !== -1; });
  var idCol = hasIdCol ? findCol(["assignmentid", "id"], 0) : -1;
  var nameCol = findCol(["assignmentname", "assignment", "name", "title"], hasIdCol ? 1 : 0);
  var deadlineCol = findCol(["deadline", "duedate", "due", "submission", "date"], hasIdCol ? 2 : 1);
  var subjectCol = findCol(["subject", "course", "paper"], hasIdCol ? 3 : 2);
  var detailsCol = findCol(["details", "description", "desc", "instructions", "notes"], hasIdCol ? 4 : 3);
  var docCol = findCol(["document", "doc", "semesterdata", "redirect", "link", "file"], hasIdCol ? 5 : 4);

  var assignments = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r) continue;
    var nameVal = String(r[nameCol] || "").trim();
    var subjVal = String(r[subjectCol] || "").trim();
    if (!nameVal && !subjVal) continue;
    var rawDeadline = r[deadlineCol] instanceof Date
      ? Utilities.formatDate(r[deadlineCol], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[deadlineCol] || "").trim();

    assignments.push({
      id: (idCol >= 0 && r[idCol]) ? String(r[idCol]).trim() : ("asgn-s" + semNum + "-" + i),
      semester: semNum,
      name: nameVal,
      deadline: rawDeadline,
      subject: subjVal,
      details: detailsCol >= 0 ? String(r[detailsCol] || "").trim() : "",
      documentRef: docCol >= 0 ? String(r[docCol] || "").trim() : ""
    });
  }
  return { success: true, semester: semNum, tabName: tab.getName(), assignments: assignments };
}

function saveAssignmentsToSheet(customId, semester, assignmentList) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Assignments spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var tab = getAssignmentsTab(ss, semNum, true);
    var header = ["ID", "Name", "Deadline", "Subject", "Details", "Document"];
    var rows = [header];
    var list = Array.isArray(assignmentList) ? assignmentList : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || (!item.name && !item.subject)) continue;
      rows.push([
        String(item.id || ("asgn-s" + semNum + "-" + Date.now() + "-" + i)),
        String(item.name || "").trim(),
        String(item.deadline || "").trim(),
        String(item.subject || "").trim(),
        String(item.details || "").trim(),
        String(item.documentRef || item.document || "").trim()
      ]);
    }
    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    if (rows.length > 1) {
      try {
        tab.getRange(2, 3, rows.length - 1, 1).setNumberFormat("@");
      } catch (e) {}
    }
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return { success: true, semester: semNum, tabName: tab.getName(), count: rows.length - 1 };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

// ----------------------------------------------------
// FACULTY DIRECTORY HELPERS (1 Tab per Semester: Sem-1 .. Sem-8)
// ----------------------------------------------------
function getFacultyDirectorySpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("FACULTY_DIRECTORY_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById faculty directory failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getFacultyDirectoryTab(ss, semester, createIfMissing) {
  if (!ss) return null;
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var preferredName = "Sem-" + semNum;
  var candidates = [
    preferredName,
    "Sem " + semNum,
    "Semester " + semNum,
    "Semester-" + semNum,
    "Sem" + semNum
  ];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var allSheets = ss.getSheets();
  var targetNorm = ("sem" + semNum);
  var altNorm = ("semester" + semNum);
  for (var j = 0; j < allSheets.length; j++) {
    var norm = String(allSheets[j].getName() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm === targetNorm || norm === altNorm) {
      return allSheets[j];
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferredName);
  created.appendRow(["ID", "Name", "Subject", "Contact Number", "Seating Room", "Batch"]);
  try {
    var hr = created.getRange(1, 1, 1, 6);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getFacultyDirectoryFromSheet(customId, semester) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getFacultyDirectorySpreadsheet(customId);
  if (!ss) {
    return { success: false, semester: semNum, faculty: [], error: "Could not open Faculty Directory spreadsheet" };
  }
  var tab = getFacultyDirectoryTab(ss, semNum, false);
  if (!tab) {
    return { success: true, semester: semNum, tabName: "Sem-" + semNum, faculty: [] };
  }
  var rows = tab.getDataRange().getValues();
  if (!rows || rows.length < 2) {
    return { success: true, semester: semNum, tabName: tab.getName(), faculty: [] };
  }
  var header = rows[0].map(function (h) {
    return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var findCol = function (aliases, fallbackIdx) {
    for (var k = 0; k < aliases.length; k++) {
      for (var c = 0; c < header.length; c++) {
        if (header[c].indexOf(aliases[k]) !== -1) return c;
      }
    }
    return fallbackIdx;
  };
  var hasIdCol = header.some(function (h) { return h === "id" || h.indexOf("facultyid") !== -1; });
  var idCol = hasIdCol ? findCol(["facultyid", "id"], 0) : -1;
  var nameCol = findCol(["facultyname", "name", "teacher", "professor"], hasIdCol ? 1 : 0);
  var subjectCol = findCol(["subject", "course", "paper"], hasIdCol ? 2 : 1);
  var contactCol = findCol(["contact", "phone", "mobile", "number"], hasIdCol ? 3 : 2);
  var roomCol = findCol(["seatingroom", "seating", "room", "cabin", "office", "location"], hasIdCol ? 4 : 3);
  var batchCol = findCol(["batch", "section", "division", "class"], hasIdCol ? 5 : 4);

  var faculty = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r) continue;
    var nameVal = String(r[nameCol] || "").trim();
    var subjectVal = String(r[subjectCol] || "").trim();
    if (!nameVal && !subjectVal) continue;
    faculty.push({
      id: (idCol >= 0 && r[idCol]) ? String(r[idCol]).trim() : ("fac-s" + semNum + "-" + i),
      semester: semNum,
      name: nameVal,
      subject: subjectVal,
      contactNumber: String(r[contactCol] || "").trim(),
      seatingRoom: String(r[roomCol] || "").trim(),
      batch: String(r[batchCol] || "").trim()
    });
  }
  return { success: true, semester: semNum, tabName: tab.getName(), faculty: faculty };
}

function saveFacultyDirectoryToSheet(customId, semester, facultyList) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getFacultyDirectorySpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Faculty Directory spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var tab = getFacultyDirectoryTab(ss, semNum, true);
    var header = ["ID", "Name", "Subject", "Contact Number", "Seating Room", "Batch"];
    var rows = [header];
    var list = Array.isArray(facultyList) ? facultyList : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || (!item.name && !item.subject)) continue;
      rows.push([
        String(item.id || ("fac-s" + semNum + "-" + Date.now() + "-" + i)),
        String(item.name || "").trim(),
        String(item.subject || "").trim(),
        String(item.contactNumber || "").trim(),
        String(item.seatingRoom || "").trim(),
        String(item.batch || "").trim()
      ]);
    }
    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    // Preserve leading zeros/plus signs in phone numbers
    if (rows.length > 1) {
      try {
        tab.getRange(2, 4, rows.length - 1, 1).setNumberFormat("@");
      } catch (e) {}
    }
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return {
      success: true,
      semester: semNum,
      tabName: tab.getName(),
      count: rows.length - 1
    };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}


// ----------------------------------------------------
// ASSIGNMENTS & DEADLINES HELPERS (1 Tab per Semester: Sem-1 .. Sem-8)
// ----------------------------------------------------
function getAssignmentsSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("ASSIGNMENTS_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById assignments failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getAssignmentsTab(ss, semester, createIfMissing) {
  if (!ss) return null;
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var preferredName = "Sem-" + semNum;
  var candidates = [
    preferredName,
    "Sem " + semNum,
    "Semester " + semNum,
    "Semester-" + semNum,
    "Sem" + semNum
  ];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var allSheets = ss.getSheets();
  var targetNorm = "sem" + semNum;
  var altNorm = "semester" + semNum;
  for (var j = 0; j < allSheets.length; j++) {
    var norm = String(allSheets[j].getName() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm === targetNorm || norm === altNorm) {
      return allSheets[j];
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferredName);
  created.appendRow(["ID", "Name", "Deadline", "Subject", "Details", "Document"]);
  try {
    var hr = created.getRange(1, 1, 1, 6);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getAssignmentsFromSheet(customId, semester) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, semester: semNum, assignments: [], error: "Could not open Assignments spreadsheet" };
  }
  var tab = getAssignmentsTab(ss, semNum, false);
  if (!tab) {
    return { success: true, semester: semNum, tabName: "Sem-" + semNum, assignments: [] };
  }
  var rows = tab.getDataRange().getValues();
  if (!rows || rows.length < 2) {
    return { success: true, semester: semNum, tabName: tab.getName(), assignments: [] };
  }
  var header = rows[0].map(function (h) {
    return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var findCol = function (aliases, fallbackIdx) {
    for (var k = 0; k < aliases.length; k++) {
      for (var c = 0; c < header.length; c++) {
        if (header[c].indexOf(aliases[k]) !== -1) return c;
      }
    }
    return fallbackIdx;
  };
  var hasIdCol = header.some(function (h) { return h === "id" || h.indexOf("assignmentid") !== -1; });
  var idCol = hasIdCol ? findCol(["assignmentid", "id"], 0) : -1;
  var nameCol = findCol(["assignmentname", "assignment", "name", "title"], hasIdCol ? 1 : 0);
  var deadlineCol = findCol(["deadline", "duedate", "due", "submission", "date"], hasIdCol ? 2 : 1);
  var subjectCol = findCol(["subject", "course", "paper"], hasIdCol ? 3 : 2);
  var detailsCol = findCol(["details", "description", "desc", "instructions", "notes"], hasIdCol ? 4 : 3);
  var docCol = findCol(["document", "doc", "semesterdata", "redirect", "link", "file"], hasIdCol ? 5 : 4);

  var assignments = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r) continue;
    var nameVal = String(r[nameCol] || "").trim();
    var subjVal = String(r[subjectCol] || "").trim();
    if (!nameVal && !subjVal) continue;
    var rawDeadline = r[deadlineCol] instanceof Date
      ? Utilities.formatDate(r[deadlineCol], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[deadlineCol] || "").trim();

    assignments.push({
      id: (idCol >= 0 && r[idCol]) ? String(r[idCol]).trim() : ("asgn-s" + semNum + "-" + i),
      semester: semNum,
      name: nameVal,
      deadline: rawDeadline,
      subject: subjVal,
      details: detailsCol >= 0 ? String(r[detailsCol] || "").trim() : "",
      documentRef: docCol >= 0 ? String(r[docCol] || "").trim() : ""
    });
  }
  return { success: true, semester: semNum, tabName: tab.getName(), assignments: assignments };
}

function saveAssignmentsToSheet(customId, semester, assignmentList) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Assignments spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var tab = getAssignmentsTab(ss, semNum, true);
    var header = ["ID", "Name", "Deadline", "Subject", "Details", "Document"];
    var rows = [header];
    var list = Array.isArray(assignmentList) ? assignmentList : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || (!item.name && !item.subject)) continue;
      rows.push([
        String(item.id || ("asgn-s" + semNum + "-" + Date.now() + "-" + i)),
        String(item.name || "").trim(),
        String(item.deadline || "").trim(),
        String(item.subject || "").trim(),
        String(item.details || "").trim(),
        String(item.documentRef || item.document || "").trim()
      ]);
    }
    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    if (rows.length > 1) {
      try {
        tab.getRange(2, 3, rows.length - 1, 1).setNumberFormat("@");
      } catch (e) {}
    }
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return { success: true, semester: semNum, tabName: tab.getName(), count: rows.length - 1 };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

// ----------------------------------------------------
// STUDY MATERIAL RECURSIVE DRIVE FOLDER TREE (Fast Drive REST v3 + DriveApp fallback)
// ----------------------------------------------------
function getStudyMaterialTreeViaDriveRest(fid, semNum) {
  try {
    var token = ScriptApp.getOAuthToken();
    if (!token) return null;

    var headers = { Authorization: "Bearer " + token };
    var rootRes = UrlFetchApp.fetch(
      "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fid) + "?fields=id,name&supportsAllDrives=true",
      { method: "get", headers: headers, muteHttpExceptions: true }
    );
    if (rootRes.getResponseCode() !== 200) return null;
    var rootMeta = JSON.parse(rootRes.getContentText() || "{}");
    var rootName = String(rootMeta.name || ("SEM-" + semNum));

    var folderMetaMap = {};
    var folders = [];
    var files = [];
    var queue = [{ id: fid, parentId: null, pathSegments: [], depth: 0 }];


    while (queue.length > 0) {
      var batch = queue.splice(0, 20);
      var requests = batch.map(function (node) {
        var q = "'" + node.id.replace(/'/g, "\\'") + "' in parents and trashed = false";
        var url = "https://www.googleapis.com/drive/v3/files?q=" + encodeURIComponent(q) +
          "&pageSize=1000&fields=nextPageToken,files(id,name,mimeType,size,modifiedTime)&includeItemsFromAllDrives=true&supportsAllDrives=true";
        return { url: url, method: "get", headers: headers, muteHttpExceptions: true };
      });

      var responses = UrlFetchApp.fetchAll(requests);
      for (var b = 0; b < batch.length; b++) {
        var node = batch[b];
        var resp = responses[b];
        if (!resp || resp.getResponseCode() !== 200) return null;
        var data = JSON.parse(resp.getContentText() || "{}");
        var items = Array.isArray(data.files) ? data.files : [];

        // Follow pagination if folder exceeds 1000 items
        var nextToken = data.nextPageToken || "";
        while (nextToken) {
          var pq = "'" + node.id.replace(/'/g, "\\'") + "' in parents and trashed = false";
          var purl = "https://www.googleapis.com/drive/v3/files?q=" + encodeURIComponent(pq) +
            "&pageSize=1000&pageToken=" + encodeURIComponent(nextToken) +
            "&fields=nextPageToken,files(id,name,mimeType,size,modifiedTime)&includeItemsFromAllDrives=true&supportsAllDrives=true";
          var pResp = UrlFetchApp.fetch(purl, { method: "get", headers: headers, muteHttpExceptions: true });
          if (pResp.getResponseCode() !== 200) break;
          var pData = JSON.parse(pResp.getContentText() || "{}");
          if (Array.isArray(pData.files)) items = items.concat(pData.files);
          nextToken = pData.nextPageToken || "";
        }

        var currentPath = node.pathSegments.join(" / ");
        var currentName = node.depth === 0 ? rootName : (node.pathSegments[node.pathSegments.length - 1] || rootName);
        var directFiles = 0;
        var directSubs = 0;

        for (var i = 0; i < items.length; i++) {
          var item = items[i];
          if (!item || !item.id) continue;
          if (item.mimeType === "application/vnd.google-apps.folder") {
            if (item.id !== fid && !folderMetaMap[item.id]) {
              directSubs++;
              var childSegments = node.pathSegments.concat([item.name]);
              var childObj = {
                id: item.id,
                name: item.name,
                parentId: node.id,
                path: childSegments.join(" / "),
                depth: node.depth + 1,
                directFileCount: 0,
                directSubfolderCount: 0,
                totalFileCount: 0,
                webUrl: "https://drive.google.com/drive/folders/" + item.id
              };
              folderMetaMap[item.id] = childObj;
              folders.push(childObj);
              queue.push({ id: item.id, parentId: node.id, pathSegments: childSegments, depth: node.depth + 1 });
            }
          } else {
            directFiles++;
            var id = item.id;
            files.push({
              id: id,
              name: item.name || "",
              semester: semNum,
              mimeType: item.mimeType || "",
              size: Number(item.size) || 0,
              lastUpdated: item.modifiedTime || new Date().toISOString(),
              viewUrl: "https://drive.google.com/file/d/" + id + "/view",
              previewUrl: "https://drive.google.com/file/d/" + id + "/preview",
              downloadUrl: "https://drive.google.com/uc?export=download&id=" + id + "&confirm=t",
              folderId: node.id,
              folderName: currentName,
              folderPath: currentPath
            });
          }
        }

        if (node.depth > 0 && folderMetaMap[node.id]) {
          folderMetaMap[node.id].directFileCount = directFiles;
          folderMetaMap[node.id].directSubfolderCount = directSubs;
          folderMetaMap[node.id].totalFileCount = directFiles;
        }
      }
    }

    // Roll up nested totalFileCount bottom-up (deepest depth first)
    for (var fi = folders.length - 1; fi >= 0; fi--) {
      var fObj = folders[fi];
      if (folderMetaMap[fObj.parentId]) {
        folderMetaMap[fObj.parentId].totalFileCount += fObj.totalFileCount;
      }
    }

    folders.sort(function (a, b) {
      if (a.depth !== b.depth) return a.depth - b.depth;
      return String(a.path || a.name).localeCompare(String(b.path || b.name));
    });

    return {
      success: true,
      semester: semNum,
      rootFolderId: fid,
      rootFolderName: rootName,
      folders: folders,
      files: files
    };
  } catch (e) {
    return null;
  }
}

function getStudyMaterialTreeFromDrive(rootFolderId, semester) {
  var semNum = Number(semester) || 3;
  var fid = String(rootFolderId || "").trim() || getScriptProperty("STUDY_MATERIAL_SEM" + semNum + "_FOLDER_ID", "");
  if (!fid || fid.length < 10) {
    return {
      success: false,
      error: "Study Material Drive folder ID is not configured for Semester " + semNum,
      rootFolderId: "",
      rootFolderName: "",
      folders: [],
      files: []
    };
  }

  // Try fast batched Drive v3 REST API first (~1s vs 25s)
  var fastTree = getStudyMaterialTreeViaDriveRest(fid, semNum);
  if (fastTree && fastTree.success) {
    return fastTree;
  }

  try {
    var rootFolder = DriveApp.getFolderById(fid);
    var rootName = rootFolder.getName();
    var folders = [];
    var files = [];
    var visited = Object.create(null);

    function walkFolder(folder, parentId, pathSegments, depth) {
      var currentId = folder.getId();
      if (visited[currentId]) return 0;
      visited[currentId] = true;
      var currentName = folder.getName();
      var currentPath = pathSegments.join(" / ");
      var directFileCount = 0;
      var directSubfolderCount = 0;

      var fIter = folder.getFiles();
      while (fIter.hasNext()) {
        var file = fIter.next();
        directFileCount++;
        var id = file.getId();
        var updated = "";
        try { updated = file.getLastUpdated().toISOString(); } catch (e) { updated = new Date().toISOString(); }
        var sz = 0;
        try { sz = file.getSize(); } catch (e) {}
        files.push({
          id: id,
          name: file.getName(),
          semester: semNum,
          mimeType: "",
          size: sz,
          lastUpdated: updated,
          viewUrl: "https://drive.google.com/file/d/" + id + "/view",
          previewUrl: "https://drive.google.com/file/d/" + id + "/preview",
          downloadUrl: "https://drive.google.com/uc?export=download&id=" + id + "&confirm=t",
          folderId: currentId,
          folderName: currentName,
          folderPath: currentPath
        });
      }

      var subList = [];
      var subIter = folder.getFolders();
      while (subIter.hasNext()) {
        var sub = subIter.next();
        if (visited[sub.getId()]) continue;
        directSubfolderCount++;
        subList.push(sub);
      }
      subList.sort(function (a, b) {
        return String(a.getName() || "").localeCompare(String(b.getName() || ""));
      });

      var nestedFilesTotal = directFileCount;
      for (var k = 0; k < subList.length; k++) {
        var child = subList[k];
        var childSegments = pathSegments.concat([child.getName()]);
        nestedFilesTotal += walkFolder(child, currentId, childSegments, depth + 1);
      }

      if (depth > 0) {
        folders.push({
          id: currentId,
          name: currentName,
          parentId: parentId,
          path: currentPath,
          depth: depth,
          directFileCount: directFileCount,
          directSubfolderCount: directSubfolderCount,
          totalFileCount: nestedFilesTotal,
          webUrl: "https://drive.google.com/drive/folders/" + currentId
        });
      }

      return nestedFilesTotal;
    }

    walkFolder(rootFolder, null, [], 0);

    folders.sort(function (a, b) {
      if (a.depth !== b.depth) return a.depth - b.depth;
      return String(a.path || a.name).localeCompare(String(b.path || b.name));
    });

    return {
      success: true,
      semester: semNum,
      rootFolderId: fid,
      rootFolderName: rootName,
      folders: folders,
      files: files
    };
  } catch (err) {
    return {
      success: false,
      error: "Could not read Study Material folder: " + err.toString(),
      rootFolderId: fid,
      rootFolderName: "",
      folders: [],
      files: []
    };
  }
}

// ----------------------------------------------------
// EXAM SEATING HELPERS (1 Tab per Semester: Sem-1 .. Sem-8)
// ----------------------------------------------------
function getSeatingSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("SEATING_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById seating failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getSeatingTab(ss, semester, createIfMissing) {
  if (!ss) return null;
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var preferredName = "Sem-" + semNum;
  var candidates = [
    preferredName,
    "Sem " + semNum,
    "Semester " + semNum,
    "Semester-" + semNum,
    "Sem" + semNum
  ];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var allSheets = ss.getSheets();
  var targetNorm = "sem" + semNum;
  var altNorm = "semester" + semNum;
  for (var j = 0; j < allSheets.length; j++) {
    var norm = String(allSheets[j].getName() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm === targetNorm || norm === altNorm) {
      return allSheets[j];
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferredName);
  created.appendRow([
    "ID",
    "Exam Date",
    "Exam Title",
    "Timing",
    "Mode",
    "Room No",
    "Seat No",
    "USN",
    "Student Name",
    "Section",
    "Subject",
    "Partner Info",
    "Room Layout Meta"
  ]);
  try {
    var hr = created.getRange(1, 1, 1, 13);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getExamSeatingFromSheet(customId, semester) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getSeatingSpreadsheet(customId);
  if (!ss) {
    return { success: false, semester: semNum, entries: [], error: "Could not open Exam Seating spreadsheet" };
  }
  var tab = getSeatingTab(ss, semNum, false);
  if (!tab) {
    return { success: true, semester: semNum, tabName: "Sem-" + semNum, entries: [] };
  }
  var rows = tab.getDataRange().getValues();
  if (!rows || rows.length < 2) {
    return { success: true, semester: semNum, tabName: tab.getName(), entries: [] };
  }

  var entries = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r || (!r[7] && !r[5])) continue;
    var rawDate = r[1] instanceof Date
      ? Utilities.formatDate(r[1], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[1] || "").trim();
    entries.push({
      id: String(r[0] || ("seat-s" + semNum + "-" + i)).trim(),
      semester: semNum,
      examDate: rawDate,
      examTitle: String(r[2] || "").trim(),
      timing: String(r[3] || "").trim(),
      mode: String(r[4] || "THEORY").trim().toUpperCase(),
      roomNo: String(r[5] || "").trim(),
      seatNo: String(r[6] || "").trim(),
      usn: String(r[7] || "").trim().toUpperCase(),
      studentName: String(r[8] || "").trim(),
      section: String(r[9] || "").trim(),
      subject: String(r[10] || "").trim(),
      partnerInfo: String(r[11] || "").trim(),
      layoutMeta: String(r[12] || "").trim()
    });
  }
  return { success: true, semester: semNum, tabName: tab.getName(), entries: entries };
}

function saveExamSeatingToSheet(customId, semester, newEntries, mergeMode) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getSeatingSpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Exam Seating spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(10000);
    var tab = getSeatingTab(ss, semNum, true);
    var header = [
      "ID",
      "Exam Date",
      "Exam Title",
      "Timing",
      "Mode",
      "Room No",
      "Seat No",
      "USN",
      "Student Name",
      "Section",
      "Subject",
      "Partner Info",
      "Room Layout Meta"
    ];

    var list = Array.isArray(newEntries) ? newEntries : [];
    var combined = [];

    if (mergeMode === "merge_by_exam" && tab.getLastRow() > 1) {
      var incomingExamKeys = {};
      for (var k = 0; k < list.length; k++) {
        var ne = list[k];
        if (!ne) continue;
        var eKey = [
          String(ne.examDate || "").trim(),
          String(ne.examTitle || "").trim().toUpperCase(),
          String(ne.subject || "").trim().toUpperCase()
        ].join("||");
        incomingExamKeys[eKey] = true;
      }
      var existingResp = getExamSeatingFromSheet(customId, semNum);
      var existingList = (existingResp && existingResp.entries) || [];
      for (var exIdx = 0; exIdx < existingList.length; exIdx++) {
        var ex = existingList[exIdx];
        var exKey = [
          String(ex.examDate || "").trim(),
          String(ex.examTitle || "").trim().toUpperCase(),
          String(ex.subject || "").trim().toUpperCase()
        ].join("||");
        if (!incomingExamKeys[exKey]) {
          combined.push(ex);
        }
      }
    }

    for (var i = 0; i < list.length; i++) {
      if (list[i]) combined.push(list[i]);
    }

    var rows = [header];
    var seenRoomMetaKey = {};
    for (var j = 0; j < combined.length; j++) {
      var item = combined[j];
      if (!item || !item.usn) continue;
      var metaStr = "";
      if (item.layoutMeta) {
        metaStr = typeof item.layoutMeta === "string" ? item.layoutMeta : JSON.stringify(item.layoutMeta);
      }
      var roomMetaKey = [
        String(item.examDate || "").trim(),
        String(item.examTitle || "").trim().toUpperCase(),
        String(item.roomNo || "").trim().toUpperCase(),
        String(item.subject || "").trim().toUpperCase()
      ].join("||");
      // Store Room Layout Meta on first student row of each room group to keep the Google Sheet compact
      var writeMeta = "";
      if (metaStr && !seenRoomMetaKey[roomMetaKey]) {
        seenRoomMetaKey[roomMetaKey] = true;
        writeMeta = metaStr;
      }

      rows.push([
        String(item.id || ("seat-s" + semNum + "-" + Date.now() + "-" + j)),
        String(item.examDate || "").trim(),
        String(item.examTitle || "").trim(),
        String(item.timing || "").trim(),
        String(item.mode || "THEORY").trim().toUpperCase(),
        String(item.roomNo || "").trim(),
        String(item.seatNo || "").trim(),
        String(item.usn || "").trim().toUpperCase(),
        String(item.studentName || "").trim(),
        String(item.section || "").trim(),
        String(item.subject || "").trim(),
        String(item.partnerInfo || "").trim(),
        writeMeta
      ]);
    }

    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    if (rows.length > 1) {
      try {
        tab.getRange(2, 2, rows.length - 1, 1).setNumberFormat("@");
        tab.getRange(2, 7, rows.length - 1, 1).setNumberFormat("@");
      } catch (e) {}
    }
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return {
      success: true,
      semester: semNum,
      tabName: tab.getName(),
      count: rows.length - 1
    };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

// ----------------------------------------------------
// ASSIGNMENTS & DEADLINES HELPERS (1 Tab per Semester: Sem-1 .. Sem-8)
// ----------------------------------------------------
function getAssignmentsSpreadsheet(customId) {
  var id = (customId && String(customId).trim()) || getScriptProperty("ASSIGNMENTS_SPREADSHEET_ID", "");
  if (id && id.length > 10) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      Logger.log("openById assignments failed: " + err);
    }
  }
  return getAdminSpreadsheet("");
}

function getAssignmentsTab(ss, semester, createIfMissing) {
  if (!ss) return null;
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var preferredName = "Sem-" + semNum;
  var candidates = [
    preferredName,
    "Sem " + semNum,
    "Semester " + semNum,
    "Semester-" + semNum,
    "Sem" + semNum
  ];
  for (var i = 0; i < candidates.length; i++) {
    var exact = ss.getSheetByName(candidates[i]);
    if (exact) return exact;
  }
  var allSheets = ss.getSheets();
  var targetNorm = "sem" + semNum;
  var altNorm = "semester" + semNum;
  for (var j = 0; j < allSheets.length; j++) {
    var norm = String(allSheets[j].getName() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm === targetNorm || norm === altNorm) {
      return allSheets[j];
    }
  }
  if (!createIfMissing) return null;
  var created = ss.insertSheet(preferredName);
  created.appendRow(["ID", "Name", "Deadline", "Subject", "Details", "Document"]);
  try {
    var hr = created.getRange(1, 1, 1, 6);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    created.setFrozenRows(1);
  } catch (e) {}
  return created;
}

function getAssignmentsFromSheet(customId, semester) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, semester: semNum, assignments: [], error: "Could not open Assignments spreadsheet" };
  }
  var tab = getAssignmentsTab(ss, semNum, false);
  if (!tab) {
    return { success: true, semester: semNum, tabName: "Sem-" + semNum, assignments: [] };
  }
  var rows = tab.getDataRange().getValues();
  if (!rows || rows.length < 2) {
    return { success: true, semester: semNum, tabName: tab.getName(), assignments: [] };
  }
  var header = rows[0].map(function (h) {
    return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var findCol = function (aliases, fallbackIdx) {
    for (var k = 0; k < aliases.length; k++) {
      for (var c = 0; c < header.length; c++) {
        if (header[c].indexOf(aliases[k]) !== -1) return c;
      }
    }
    return fallbackIdx;
  };
  var hasIdCol = header.some(function (h) { return h === "id" || h.indexOf("assignmentid") !== -1; });
  var idCol = hasIdCol ? findCol(["assignmentid", "id"], 0) : -1;
  var nameCol = findCol(["assignmentname", "assignment", "name", "title"], hasIdCol ? 1 : 0);
  var deadlineCol = findCol(["deadline", "duedate", "due", "submission", "date"], hasIdCol ? 2 : 1);
  var subjectCol = findCol(["subject", "course", "paper"], hasIdCol ? 3 : 2);
  var detailsCol = findCol(["details", "description", "desc", "instructions", "notes"], hasIdCol ? 4 : 3);
  var docCol = findCol(["document", "doc", "semesterdata", "redirect", "link", "file"], hasIdCol ? 5 : 4);

  var assignments = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r) continue;
    var nameVal = String(r[nameCol] || "").trim();
    var subjVal = String(r[subjectCol] || "").trim();
    if (!nameVal && !subjVal) continue;
    var rawDeadline = r[deadlineCol] instanceof Date
      ? Utilities.formatDate(r[deadlineCol], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[deadlineCol] || "").trim();

    assignments.push({
      id: (idCol >= 0 && r[idCol]) ? String(r[idCol]).trim() : ("asgn-s" + semNum + "-" + i),
      semester: semNum,
      name: nameVal,
      deadline: rawDeadline,
      subject: subjVal,
      details: detailsCol >= 0 ? String(r[detailsCol] || "").trim() : "",
      documentRef: docCol >= 0 ? String(r[docCol] || "").trim() : ""
    });
  }
  return { success: true, semester: semNum, tabName: tab.getName(), assignments: assignments };
}

function saveAssignmentsToSheet(customId, semester, assignmentList) {
  var semNum = Math.min(8, Math.max(1, parseInt(String(semester || 3), 10) || 3));
  var ss = getAssignmentsSpreadsheet(customId);
  if (!ss) {
    return { success: false, error: "Could not open Assignments spreadsheet" };
  }
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(8000);
    var tab = getAssignmentsTab(ss, semNum, true);
    var header = ["ID", "Name", "Deadline", "Subject", "Details", "Document"];
    var rows = [header];
    var list = Array.isArray(assignmentList) ? assignmentList : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || (!item.name && !item.subject)) continue;
      rows.push([
        String(item.id || ("asgn-s" + semNum + "-" + Date.now() + "-" + i)),
        String(item.name || "").trim(),
        String(item.deadline || "").trim(),
        String(item.subject || "").trim(),
        String(item.details || "").trim(),
        String(item.documentRef || item.document || "").trim()
      ]);
    }
    tab.clearContents();
    tab.getRange(1, 1, rows.length, header.length).setValues(rows);
    if (rows.length > 1) {
      try {
        tab.getRange(2, 3, rows.length - 1, 1).setNumberFormat("@");
      } catch (e) {}
    }
    try {
      var hr = tab.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      tab.setFrozenRows(1);
    } catch (e) {}
    SpreadsheetApp.flush();
    return { success: true, semester: semNum, tabName: tab.getName(), count: rows.length - 1 };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

// ============================================================================
// PORTAL FORMS HELPERS (1 Google Sheet per Form in Drive folder)
// Each Form Sheet has 2 tabs: "Whole Data" and "Analysis"
// Registry stored in Admin Spreadsheet: "Forms" and "FormSubmissions"
// ============================================================================

var DEFAULT_FORMS_DRIVE_FOLDER_ID = "1AxX5eJUTsWcsbIPzkLvlBcRJPVLV1mmO";

function getFormsDriveFolderId_(customFolderId) {
  var id = (customFolderId && String(customFolderId).trim()) || "";
  if (id) return id;
  try {
    var prop = PropertiesService.getScriptProperties().getProperty("FORMS_DRIVE_FOLDER_ID");
    if (prop && String(prop).trim()) return String(prop).trim();
  } catch (e) {}
  return DEFAULT_FORMS_DRIVE_FOLDER_ID;
}

function formsColLetter_(colIndex) {
  var temp = colIndex;
  var letter = "";
  while (temp > 0) {
    var mod = (temp - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    temp = Math.floor((temp - mod) / 26);
  }
  return letter;
}

function sanitizeFormCell_(val) {
  if (val === null || val === undefined) return "";
  var s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
  return s;
}

function escapeFormulaStr_(val) {
  return String(val === null || val === undefined ? "" : val).replace(/"/g, '""');
}

function getFormsRegistrySheet_(ss, createIfMissing) {
  if (!ss) return null;
  var sheet = ss.getSheetByName("Forms");
  if (!sheet && createIfMissing) {
    sheet = ss.insertSheet("Forms");
    var header = [
      "Form ID",
      "Title",
      "Description",
      "Target Semester",
      "Status",
      "Deadline",
      "Allow Multiple",
      "Prefilled Fields JSON",
      "Prefilled Locked",
      "Fields JSON",
      "Sheet ID",
      "Sheet URL",
      "Response Count",
      "Created At",
      "Updated At",
      "Created By",
      "Allow Resubmit"
    ];
    sheet.getRange(1, 1, 1, header.length).setValues([header]);
    try {
      var hr = sheet.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      sheet.setFrozenRows(1);
    } catch (e) {}
  }
  return sheet;
}

function getFormSubmissionsIndexSheet_(ss, createIfMissing) {
  if (!ss) return null;
  var sheet = ss.getSheetByName("FormSubmissions");
  if (!sheet && createIfMissing) {
    sheet = ss.insertSheet("FormSubmissions");
    var header = ["Form ID", "USN", "Submitted At", "Row Number"];
    sheet.getRange(1, 1, 1, header.length).setValues([header]);
    try {
      var hr = sheet.getRange(1, 1, 1, header.length);
      hr.setFontWeight("bold");
      hr.setBackground("#F3E8FF");
      sheet.setFrozenRows(1);
    } catch (e) {}
  }
  return sheet;
}

function parseFormRow_(row, includeSheetMeta) {
  if (!row || !row[0]) return null;
  var prefilled = ["name", "email", "usn"];
  try {
    var p = JSON.parse(String(row[7] || "[]"));
    if (Array.isArray(p)) prefilled = p;
  } catch (e) {}
  var fields = [];
  try {
    var f = JSON.parse(String(row[9] || "[]"));
    if (Array.isArray(f)) fields = f;
  } catch (e) {}
  var rawStatus = String(row[4] || "OPEN").toUpperCase().trim();
  var status = (rawStatus === "CLOSED" || rawStatus === "DRAFT") ? rawStatus : "OPEN";
  var obj = {
    id: String(row[0]).trim(),
    title: String(row[1] || "Untitled Form").trim(),
    description: String(row[2] || "").trim(),
    targetSemester: String(row[3] || "ALL").trim() || "ALL",
    status: status,
    deadline: String(row[5] || "").trim(),
    allowMultiple: String(row[6] || "").toUpperCase() === "TRUE",
    allowResubmit: String(row[16] || "FALSE").toUpperCase() === "TRUE",
    prefilledFields: prefilled,
    prefilledLocked: String(row[8] || "TRUE").toUpperCase() !== "FALSE",
    fields: fields,
    responseCount: Number(row[12] || 0) || 0,
    createdAt: String(row[13] || "").trim(),
    updatedAt: String(row[14] || "").trim(),
    createdBy: String(row[15] || "").trim()
  };
  if (includeSheetMeta) {
    obj.sheetId = String(row[10] || "").trim();
    obj.sheetUrl = String(row[11] || "").trim();
  }
  return obj;
}

function formMatchesSemester_(targetSemester, semNum) {
  var t = String(targetSemester || "ALL").toUpperCase().trim();
  if (!t || t === "ALL" || !semNum) return true;
  var parts = t.split(/[,;\s]+/).filter(Boolean);
  return parts.indexOf(String(semNum)) !== -1;
}

function getExpectedFormHeaders_(form) {
  var headers = ["Timestamp", "USN", "Name", "Email", "Semester"];
  var prefilled = Array.isArray(form.prefilledFields) ? form.prefilledFields : [];
  if (prefilled.indexOf("phone") !== -1) headers.push("Phone");
  var fields = Array.isArray(form.fields) ? form.fields : [];
  var usedLabels = {};
  for (var i = 0; i < headers.length; i++) {
    usedLabels[headers[i].toLowerCase()] = true;
  }
  for (var j = 0; j < fields.length; j++) {
    var baseLabel = String(fields[j].label || ("Question " + (j + 1))).trim();
    var finalLabel = baseLabel;
    var suffix = 2;
    while (usedLabels[finalLabel.toLowerCase()]) {
      finalLabel = baseLabel + " (" + suffix + ")";
      suffix++;
    }
    usedLabels[finalLabel.toLowerCase()] = true;
    headers.push(finalLabel);
  }
  return headers;
}

function rebuildFormAnalysisTab_(formSS, form, headers) {
  var analysisSheet = formSS.getSheetByName("Analysis");
  if (!analysisSheet) {
    analysisSheet = formSS.insertSheet("Analysis");
  } else {
    analysisSheet.clear();
  }

  var safeTitle = String(form.title || "Form").trim();
  var out = [];
  var styles = []; // {row: 1-based, kind: 'banner'|'section'|'subhead'|'kpi'|'pct'}

  out.push([safeTitle + " — Response Analysis", "", "", ""]);
  styles.push({ row: 1, kind: "banner" });
  out.push(["Target Semester: " + (form.targetSemester || "ALL") + "   |   Status: " + (form.status || "OPEN") + (form.deadline ? "   |   Deadline: " + form.deadline : ""), "", "", ""]);
  out.push(["", "", "", ""]);

  // KPI Section (Rows 4-8)
  out.push(["SUMMARY METRICS", "VALUE", "", ""]);
  styles.push({ row: 4, kind: "section" });
  out.push(["Total Responses", "=MAX(0,COUNTA('Whole Data'!A:A)-1)", "", ""]);
  var totalCell = "$B$5";
  out.push(["Unique Students", "=IF(COUNTA('Whole Data'!B2:B)=0,0,COUNTA(UNIQUE(FILTER('Whole Data'!B2:B,'Whole Data'!B2:B<>\"\"))))", "", ""]);
  out.push(["First Submission", "=IF(COUNTA('Whole Data'!A2:A)=0,\"-\",MIN('Whole Data'!A2:A))", "", ""]);
  out.push(["Latest Submission", "=IF(COUNTA('Whole Data'!A2:A)=0,\"-\",MAX('Whole Data'!A2:A))", "", ""]);
  out.push(["", "", "", ""]);

  // Determine starting column index of custom fields in Whole Data
  var prefilled = Array.isArray(form.prefilledFields) ? form.prefilledFields : [];
  var baseCols = 5 + (prefilled.indexOf("phone") !== -1 ? 1 : 0);
  var fields = Array.isArray(form.fields) ? form.fields : [];

  for (var i = 0; i < fields.length; i++) {
    var field = fields[i];
    var colIdx = baseCols + i + 1; // 1-based
    if (colIdx > headers.length) break;
    var col = formsColLetter_(colIdx);
    var range = "'Whole Data'!" + col + "2:" + col;
    var label = headers[colIdx - 1] || field.label || ("Question " + (i + 1));

    out.push([label + " (" + String(field.type || "text").toUpperCase() + ")", "Metric / Option", "Count / Value", "Percentage"]);
    styles.push({ row: out.length, kind: "section" });

    var type = String(field.type || "text").toLowerCase();

    if (type === "radio" || type === "dropdown" || type === "yes_no" || type === "checkbox" || type === "rating") {
      var opts = [];
      if (type === "yes_no") {
        opts = ["Yes", "No"];
      } else if (type === "rating") {
        var rMin = typeof field.min === "number" ? field.min : 1;
        var rMax = typeof field.max === "number" ? field.max : 5;
        if (rMax < rMin) rMax = rMin + 4;
        if (rMax - rMin > 20) rMax = rMin + 20;
        for (var rv = rMin; rv <= rMax; rv++) opts.push(String(rv));
      } else if (Array.isArray(field.options)) {
        opts = field.options.filter(function (o) { return String(o || "").trim() !== ""; });
      }

      if (type === "rating") {
        out.push(["", "Average Rating", "=IF(COUNT(" + range + ")=0,\"-\",ROUND(AVERAGE(" + range + "),2))", ""]);
        out.push(["", "Min / Max", "=IF(COUNT(" + range + ")=0,\"-\",MIN(" + range + ")&\" / \"&MAX(" + range + "))", ""]);
      }

      for (var oi = 0; oi < opts.length; oi++) {
        var optStr = String(opts[oi]).trim();
        var escOpt = escapeFormulaStr_(optStr);
        var countFormula;
        if (type === "checkbox") {
          countFormula = optStr.indexOf(",") === -1
            ? "=SUMPRODUCT(--ISNUMBER(SEARCH(\", " + escOpt + ", \", \", \"&" + range + "&\", \")))"
            : "=COUNTIF(" + range + ", \"*" + escOpt + "*\")";
        } else if (type === "rating" && !isNaN(Number(optStr))) {
          countFormula = "=COUNTIF(" + range + ", " + Number(optStr) + ")";
        } else {
          countFormula = "=COUNTIF(" + range + ", \"" + escOpt + "\")";
        }
        var rowNum = out.length + 1;
        out.push(["", optStr, countFormula, "=IF(" + totalCell + "=0,0,C" + rowNum + "/" + totalCell + ")"]);
        styles.push({ row: rowNum, kind: "pct" });
      }
      var ansRow = out.length + 1;
      out.push(["", "Answered / Blank", "=COUNTA(" + range + ")", "=IF(" + totalCell + "=0,0,C" + ansRow + "/" + totalCell + ")"]);
      styles.push({ row: ansRow, kind: "pct" });
    } else if (type === "number") {
      var nAnsRow = out.length + 1;
      out.push(["", "Answered Count", "=COUNT(" + range + ")", "=IF(" + totalCell + "=0,0,C" + nAnsRow + "/" + totalCell + ")"]);
      styles.push({ row: nAnsRow, kind: "pct" });
      out.push(["", "Average", "=IF(COUNT(" + range + ")=0,\"-\",ROUND(AVERAGE(" + range + "),2))", ""]);
      out.push(["", "Minimum", "=IF(COUNT(" + range + ")=0,\"-\",MIN(" + range + "))", ""]);
      out.push(["", "Maximum", "=IF(COUNT(" + range + ")=0,\"-\",MAX(" + range + "))", ""]);
      out.push(["", "Sum", "=SUM(" + range + ")", ""]);
    } else {
      var tAnsRow = out.length + 1;
      out.push(["", "Answered", "=COUNTA(" + range + ")", "=IF(" + totalCell + "=0,0,C" + tAnsRow + "/" + totalCell + ")"]);
      styles.push({ row: tAnsRow, kind: "pct" });
      var tBlkRow = out.length + 1;
      out.push(["", "Blank", "=MAX(0," + totalCell + "-COUNTA(" + range + "))", "=IF(" + totalCell + "=0,0,C" + tBlkRow + "/" + totalCell + ")"]);
      styles.push({ row: tBlkRow, kind: "pct" });
    }

    out.push(["", "", "", ""]);
  }

  analysisSheet.getRange(1, 1, out.length, 4).setValues(out);

  try {
    analysisSheet.getRange(1, 1, 1, 4).merge();
    analysisSheet.getRange(2, 1, 1, 4).merge();
    analysisSheet.getRange(1, 1).setFontSize(14).setFontWeight("bold").setBackground("#8048A8").setFontColor("#FFFFFF");
    analysisSheet.getRange(2, 1).setFontSize(10).setFontColor("#475569").setBackground("#F8FAFC");
    analysisSheet.getRange("B5:B6").setNumberFormat("0").setFontWeight("bold");
    analysisSheet.getRange("B7:B8").setNumberFormat("yyyy-mm-dd hh:mm");

    for (var s = 0; s < styles.length; s++) {
      var st = styles[s];
      if (st.kind === "section") {
        analysisSheet.getRange(st.row, 1, 1, 4).setFontWeight("bold").setBackground("#F3E8FF").setFontColor("#3B0764");
      } else if (st.kind === "pct") {
        analysisSheet.getRange(st.row, 4).setNumberFormat("0.0%");
      }
    }

    analysisSheet.setColumnWidth(1, 280);
    analysisSheet.setColumnWidth(2, 240);
    analysisSheet.setColumnWidth(3, 140);
    analysisSheet.setColumnWidth(4, 130);
    analysisSheet.setFrozenRows(2);
  } catch (e) {}
}

function createFormSpreadsheetInDrive_(form, folderId) {
  var title = "Form - " + String(form.title || "Untitled Form").trim().slice(0, 80);
  var newSS = SpreadsheetApp.create(title);
  var ssId = newSS.getId();

  // Move spreadsheet into target Forms Drive folder
  try {
    var folder = DriveApp.getFolderById(getFormsDriveFolderId_(folderId));
    var file = DriveApp.getFileById(ssId);
    file.moveTo(folder);
  } catch (moveErr) {
    Logger.log("Could not move form sheet to folder: " + moveErr);
  }

  // Tab 1: Whole Data
  var dataSheet = newSS.getSheets()[0];
  dataSheet.setName("Whole Data");
  var headers = getExpectedFormHeaders_(form);
  dataSheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  try {
    var hr = dataSheet.getRange(1, 1, 1, headers.length);
    hr.setFontWeight("bold");
    hr.setBackground("#F3E8FF");
    hr.setFontColor("#3B0764");
    dataSheet.setFrozenRows(1);
    dataSheet.setColumnWidth(1, 165);
    dataSheet.setColumnWidth(2, 120);
    dataSheet.setColumnWidth(3, 190);
    dataSheet.setColumnWidth(4, 230);
    dataSheet.setColumnWidth(5, 90);
    dataSheet.getRange("A2:A").setNumberFormat("yyyy-mm-dd hh:mm:ss");
  } catch (e) {}

  // Tab 2: Analysis
  rebuildFormAnalysisTab_(newSS, form, headers);

  SpreadsheetApp.flush();
  return { sheetId: ssId, sheetUrl: newSS.getUrl() };
}

function getFormsFromSheet(customId, semester, usn, isAdmin, targetFormId) {
  var ss = getAdminSpreadsheet(customId);
  if (!ss) return { success: false, forms: [], error: "Could not open Admin spreadsheet" };
  var sheet = getFormsRegistrySheet_(ss, false);
  if (!sheet || sheet.getLastRow() <= 1) {
    return { success: true, forms: [] };
  }

  var cleanTargetId = String(targetFormId || "").trim();
  var submittedMap = {};
  var submittedRowMap = {};
  var cleanUsn = String(usn || "").trim().toUpperCase();
  if (!isAdmin && cleanUsn) {
    var subSheet = getFormSubmissionsIndexSheet_(ss, false);
    if (subSheet && subSheet.getLastRow() > 1) {
      var subRows = subSheet.getDataRange().getValues();
      for (var si = 1; si < subRows.length; si++) {
        var rFormId = String(subRows[si][0] || "").trim();
        var rUsn = String(subRows[si][1] || "").trim().toUpperCase();
        if (rUsn === cleanUsn && rFormId) {
          submittedMap[rFormId] = String(subRows[si][2] || "");
          submittedRowMap[rFormId] = Number(subRows[si][3] || 0) || 0;
        }
      }
    }
  }

  var rows = sheet.getDataRange().getValues();
  var forms = [];
  for (var i = 1; i < rows.length; i++) {
    if (cleanTargetId && String(rows[i][0] || "").trim() !== cleanTargetId) continue;
    var parsed = parseFormRow_(rows[i], !!isAdmin || (Boolean(cleanTargetId) && !isAdmin));
    if (!parsed) continue;
    var internalSheetId = parsed.sheetId || "";
    if (!isAdmin) {
      delete parsed.sheetId;
      delete parsed.sheetUrl;
      if (parsed.status === "DRAFT") continue;
      if (semester && !formMatchesSemester_(parsed.targetSemester, semester)) continue;
      parsed.alreadySubmitted = Boolean(submittedMap[parsed.id]);
      if (submittedMap[parsed.id]) parsed.lastSubmittedAt = submittedMap[parsed.id];

      // For a direct form link with resubmit enabled, attach ONLY this student's own previous row
      if (cleanTargetId && parsed.allowResubmit && parsed.alreadySubmitted && internalSheetId && submittedRowMap[parsed.id] >= 2) {
        try {
          var fss = SpreadsheetApp.openById(internalSheetId);
          var dTab = fss.getSheetByName("Whole Data") || fss.getSheets()[0];
          var lastCol = dTab.getLastColumn();
          var targetRowNum = submittedRowMap[parsed.id];
          if (lastCol > 0 && targetRowNum <= dTab.getLastRow()) {
            var hdrs = dTab.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
            var prevVals = dTab.getRange(targetRowNum, 1, 1, lastCol).getDisplayValues()[0];
            if (String(prevVals[1] || "").trim().toUpperCase() === cleanUsn) {
              var hasPhone = Array.isArray(parsed.prefilledFields) && parsed.prefilledFields.indexOf("phone") !== -1;
              var baseCount = 5 + (hasPhone ? 1 : 0);
              var prevAns = {};
              var flds = Array.isArray(parsed.fields) ? parsed.fields : [];
              for (var fi = 0; fi < flds.length; fi++) {
                var fld = flds[fi];
                var colIdx = hdrs.findIndex(function (h) {
                  return String(h || "").trim().toLowerCase() === String(fld.label || "").trim().toLowerCase();
                });
                if (colIdx === -1) colIdx = baseCount + fi;
                var rawVal = String(prevVals[colIdx] || "");
                prevAns[fld.id] = fld.type === "checkbox"
                  ? (rawVal ? rawVal.split(",").map(function (x) { return x.trim(); }).filter(Boolean) : [])
                  : rawVal;
              }
              parsed.previousAnswers = prevAns;
              if (!parsed.prefilledLocked) {
                parsed.previousPrefilled = {
                  name: String(prevVals[2] || ""),
                  email: String(prevVals[3] || ""),
                  semester: String(prevVals[4] || ""),
                  ...(hasPhone ? { phone: String(prevVals[5] || "") } : {})
                };
              }
            }
          }
        } catch (prevErr) {
          Logger.log("Could not load previous submission: " + prevErr);
        }
      }
    }
    forms.push(parsed);
    if (cleanTargetId) break;
  }
  forms.reverse();
  return { success: true, forms: forms };
}

function saveFormDefinition(customId, rawForm, folderId) {
  if (!rawForm || !String(rawForm.title || "").trim()) {
    return { success: false, error: "Form title is required" };
  }
  var ss = getAdminSpreadsheet(customId);
  if (!ss) return { success: false, error: "Could not open Admin spreadsheet" };

  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(15000);
    var sheet = getFormsRegistrySheet_(ss, true);
    var nowIso = new Date().toISOString();
    var formId = rawForm.id ? String(rawForm.id).trim() : ("frm-" + Date.now() + "-" + Math.floor(Math.random() * 1000));
    var form = {
      id: formId,
      title: String(rawForm.title || "").trim(),
      description: String(rawForm.description || "").trim(),
      targetSemester: String(rawForm.targetSemester || "ALL").trim() || "ALL",
      status: (rawForm.status === "CLOSED" || rawForm.status === "DRAFT") ? rawForm.status : "OPEN",
      deadline: String(rawForm.deadline || "").trim(),
      allowMultiple: Boolean(rawForm.allowMultiple),
      allowResubmit: Boolean(rawForm.allowResubmit),
      prefilledFields: Array.isArray(rawForm.prefilledFields) ? rawForm.prefilledFields : ["name", "email", "usn"],
      prefilledLocked: rawForm.prefilledLocked !== false,
      fields: Array.isArray(rawForm.fields) ? rawForm.fields : [],
      createdBy: String(rawForm.createdBy || "Administrator").trim()
    };

    var rows = sheet.getLastRow() > 1 ? sheet.getDataRange().getValues() : [];
    var existingRowIdx = -1;
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || "").trim() === formId) {
        existingRowIdx = i + 1;
        break;
      }
    }

    var sheetId = "";
    var sheetUrl = "";
    var responseCount = 0;
    var createdAt = nowIso;

    if (existingRowIdx > 0) {
      var prev = rows[existingRowIdx - 1];
      sheetId = String(prev[10] || "").trim();
      sheetUrl = String(prev[11] || "").trim();
      responseCount = Number(prev[12] || 0) || 0;
      createdAt = String(prev[13] || nowIso).trim();

      if (sheetId) {
        try {
          var formSS = SpreadsheetApp.openById(sheetId);
          var dataTab = formSS.getSheetByName("Whole Data") || formSS.getSheets()[0];
          var existingHeaders = dataTab.getLastColumn() > 0
            ? dataTab.getRange(1, 1, 1, dataTab.getLastColumn()).getDisplayValues()[0]
            : [];
          var expectedHeaders = getExpectedFormHeaders_(form);

          // Append any new columns safely without wiping existing data
          var existingLower = existingHeaders.map(function (h) { return String(h || "").trim().toLowerCase(); });
          var updatedHeaders = existingHeaders.slice();
          for (var hi = 0; hi < expectedHeaders.length; hi++) {
            var hName = expectedHeaders[hi];
            if (existingLower.indexOf(hName.toLowerCase()) === -1) {
              updatedHeaders.push(hName);
              existingLower.push(hName.toLowerCase());
            }
          }
          if (updatedHeaders.length > existingHeaders.length) {
            dataTab.getRange(1, 1, 1, updatedHeaders.length).setValues([updatedHeaders]);
            var nhr = dataTab.getRange(1, 1, 1, updatedHeaders.length);
            nhr.setFontWeight("bold");
            nhr.setBackground("#F3E8FF");
            nhr.setFontColor("#3B0764");
          }
          rebuildFormAnalysisTab_(formSS, form, updatedHeaders);
        } catch (syncErr) {
          Logger.log("Form sheet sync warning: " + syncErr);
        }
      } else {
        var createdNew = createFormSpreadsheetInDrive_(form, folderId);
        sheetId = createdNew.sheetId;
        sheetUrl = createdNew.sheetUrl;
      }

      if (sheet.getLastColumn() < 17) {
        sheet.getRange(1, 17).setValue("Allow Resubmit");
      }
      sheet.getRange(existingRowIdx, 1, 1, 17).setValues([[
        form.id,
        form.title,
        form.description,
        form.targetSemester,
        form.status,
        form.deadline,
        form.allowMultiple ? "TRUE" : "FALSE",
        JSON.stringify(form.prefilledFields),
        form.prefilledLocked ? "TRUE" : "FALSE",
        JSON.stringify(form.fields),
        sheetId,
        sheetUrl,
        responseCount,
        createdAt,
        nowIso,
        form.createdBy,
        form.allowResubmit ? "TRUE" : "FALSE"
      ]]);
    } else {
      var created = createFormSpreadsheetInDrive_(form, folderId);
      sheetId = created.sheetId;
      sheetUrl = created.sheetUrl;
      if (sheet.getLastColumn() < 17) {
        sheet.getRange(1, 17).setValue("Allow Resubmit");
      }
      sheet.appendRow([
        form.id,
        form.title,
        form.description,
        form.targetSemester,
        form.status,
        form.deadline,
        form.allowMultiple ? "TRUE" : "FALSE",
        JSON.stringify(form.prefilledFields),
        form.prefilledLocked ? "TRUE" : "FALSE",
        JSON.stringify(form.fields),
        sheetId,
        sheetUrl,
        0,
        createdAt,
        nowIso,
        form.createdBy,
        form.allowResubmit ? "TRUE" : "FALSE"
      ]);
    }

    SpreadsheetApp.flush();
    return {
      success: true,
      form: {
        id: form.id,
        title: form.title,
        description: form.description,
        targetSemester: form.targetSemester,
        status: form.status,
        deadline: form.deadline,
        allowMultiple: form.allowMultiple,
        allowResubmit: form.allowResubmit,
        prefilledFields: form.prefilledFields,
        prefilledLocked: form.prefilledLocked,
        fields: form.fields,
        sheetId: sheetId,
        sheetUrl: sheetUrl,
        responseCount: responseCount,
        createdAt: createdAt,
        updatedAt: nowIso,
        createdBy: form.createdBy
      }
    };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

function setFormStatusInSheet(customId, formId, status) {
  var ss = getAdminSpreadsheet(customId);
  if (!ss) return { success: false, error: "Could not open Admin spreadsheet" };
  var sheet = getFormsRegistrySheet_(ss, false);
  if (!sheet || sheet.getLastRow() <= 1) return { success: false, error: "Form not found" };
  var cleanStatus = (status === "CLOSED" || status === "DRAFT") ? status : "OPEN";
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || "").trim() === String(formId || "").trim()) {
      sheet.getRange(i + 1, 5).setValue(cleanStatus);
      sheet.getRange(i + 1, 15).setValue(new Date().toISOString());
      SpreadsheetApp.flush();
      return { success: true, formId: formId, status: cleanStatus };
    }
  }
  return { success: false, error: "Form not found" };
}

function duplicateFormInSheet(customId, formId, folderId, createdBy) {
  var ss = getAdminSpreadsheet(customId);
  if (!ss) return { success: false, error: "Could not open Admin spreadsheet" };
  var sheet = getFormsRegistrySheet_(ss, false);
  if (!sheet || sheet.getLastRow() <= 1) return { success: false, error: "Form not found" };
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || "").trim() === String(formId || "").trim()) {
      var orig = parseFormRow_(rows[i], false);
      orig.id = "frm-" + Date.now() + "-" + Math.floor(Math.random() * 1000);
      orig.title = orig.title + " (Copy)";
      orig.status = "DRAFT";
      orig.createdBy = createdBy || orig.createdBy || "Administrator";
      return saveFormDefinition(customId, orig, folderId);
    }
  }
  return { success: false, error: "Form not found" };
}

function deleteFormFromSheet(customId, formId, trashSheet) {
  var ss = getAdminSpreadsheet(customId);
  if (!ss) return { success: false, error: "Could not open Admin spreadsheet" };
  var sheet = getFormsRegistrySheet_(ss, false);
  if (!sheet || sheet.getLastRow() <= 1) return { success: false, error: "Form not found" };
  var rows = sheet.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0] || "").trim() === String(formId || "").trim()) {
      var sId = String(rows[i][10] || "").trim();
      if (trashSheet && sId) {
        try {
          DriveApp.getFileById(sId).setTrashed(true);
        } catch (e) {}
      }
      sheet.deleteRow(i + 1);
      SpreadsheetApp.flush();
      return { success: true, formId: formId };
    }
  }
  return { success: false, error: "Form not found" };
}

function submitFormResponse(customId, payload, preopenedAdminSS) {
  var formId = String((payload && payload.formId) || "").trim();
  if (!formId) return { success: false, code: "VALIDATION_ERROR", error: "Form ID is required." };

  var ss = preopenedAdminSS || getAdminSpreadsheet(customId);
  if (!ss) return { success: false, error: "Could not open Admin spreadsheet." };

  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(15000);
    if (!hasLock) {
      return { success: false, error: "Server busy. Please try submitting again." };
    }

    var sheet = getFormsRegistrySheet_(ss, false);
    if (!sheet || sheet.getLastRow() <= 1) {
      return { success: false, code: "VALIDATION_ERROR", error: "Form not found." };
    }

    var rows = sheet.getDataRange().getValues();
    var rowIdx = -1;
    var form = null;
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || "").trim() === formId) {
        rowIdx = i + 1;
        form = parseFormRow_(rows[i], true);
        break;
      }
    }
    if (!form) {
      return { success: false, code: "VALIDATION_ERROR", error: "Form not found." };
    }
    if (form.status !== "OPEN") {
      return { success: false, code: "FORM_CLOSED", error: "This form is currently closed and no longer accepting responses." };
    }
    if (form.deadline) {
      var dlMs = new Date(form.deadline.length === 10 ? form.deadline + "T23:59:59+05:30" : form.deadline).getTime();
      if (!isNaN(dlMs) && Date.now() > dlMs) {
        return { success: false, code: "DEADLINE_PASSED", error: "The deadline for this form has passed." };
      }
    }

    var studentInfo = payload.student || {};
    var usn = String(studentInfo.usn || payload.usn || "").trim().toUpperCase();
    var name = String(studentInfo.name || "").trim();
    var email = String(studentInfo.email || "").trim();
    var semester = String(studentInfo.semester || "").trim();
    var phone = String(studentInfo.phone || "").trim();

    if (!form.prefilledLocked && payload.prefilled && typeof payload.prefilled === "object") {
      if (payload.prefilled.name) name = String(payload.prefilled.name).trim();
      if (payload.prefilled.email) email = String(payload.prefilled.email).trim();
      if (payload.prefilled.phone) phone = String(payload.prefilled.phone).trim();
      if (payload.prefilled.semester) semester = String(payload.prefilled.semester).trim();
    }

    var isResubmitReq = Boolean(payload.resubmit);
    var subSheet = getFormSubmissionsIndexSheet_(ss, true);
    var existingSubRowIdx = -1;
    var existingDataRowNum = 0;
    if (usn && subSheet.getLastRow() > 1) {
      var subRows = subSheet.getDataRange().getValues();
      for (var si = subRows.length - 1; si >= 1; si--) {
        if (String(subRows[si][0] || "").trim() === formId && String(subRows[si][1] || "").trim().toUpperCase() === usn) {
          existingSubRowIdx = si + 1;
          existingDataRowNum = Number(subRows[si][3] || 0) || 0;
          break;
        }
      }
    }

    var shouldUpdateInPlace = false;
    if (existingSubRowIdx > 0) {
      if (isResubmitReq && form.allowResubmit) {
        shouldUpdateInPlace = true;
      } else if (!form.allowMultiple) {
        return {
          success: false,
          code: "ALREADY_SUBMITTED",
          error: form.allowResubmit
            ? "You have already submitted this form. Use the Resubmit option to update your response."
            : "You have already submitted this form."
        };
      }
    }

    var formSS = SpreadsheetApp.openById(form.sheetId);
    var dataTab = formSS.getSheetByName("Whole Data") || formSS.getSheets()[0];
    var lastCol = dataTab.getLastColumn();
    var lastDataRow = dataTab.getLastRow();
    var headers = lastCol > 0
      ? dataTab.getRange(1, 1, 1, lastCol).getDisplayValues()[0]
      : getExpectedFormHeaders_(form);

    // Fallback scan only when FormSubmissions index is empty/brand-new
    if (existingSubRowIdx === -1 && !form.allowMultiple && usn && lastDataRow > 1) {
      var usnColValues = dataTab.getRange(2, 2, lastDataRow - 1, 1).getDisplayValues();
      for (var ui = usnColValues.length - 1; ui >= 0; ui--) {
        if (String(usnColValues[ui][0] || "").trim().toUpperCase() === usn) {
          if (isResubmitReq && form.allowResubmit) {
            existingDataRowNum = ui + 2;
            shouldUpdateInPlace = true;
          } else {
            return { success: false, code: "ALREADY_SUBMITTED", error: "You have already submitted this form." };
          }
          break;
        }
      }
    }

    var answers = (payload.answers && typeof payload.answers === "object") ? payload.answers : {};
    var nowDate = new Date();
    var nowIso = nowDate.toISOString();

    var hasPhoneCol = Array.isArray(form.prefilledFields) && form.prefilledFields.indexOf("phone") !== -1;
    var baseValues = [nowDate, sanitizeFormCell_(usn), sanitizeFormCell_(name), sanitizeFormCell_(email), sanitizeFormCell_(semester)];
    if (hasPhoneCol) baseValues.push(sanitizeFormCell_(phone));

    var newRow = new Array(headers.length);
    for (var ci = 0; ci < newRow.length; ci++) newRow[ci] = "";
    for (var bi = 0; bi < baseValues.length && bi < newRow.length; bi++) newRow[bi] = baseValues[bi];

    var headerLowerMap = {};
    for (var hl = 0; hl < headers.length; hl++) {
      headerLowerMap[String(headers[hl] || "").trim().toLowerCase()] = hl;
    }

    var fields = Array.isArray(form.fields) ? form.fields : [];
    for (var fi = 0; fi < fields.length; fi++) {
      var f = fields[fi];
      var val = answers[f.id];
      var formatted = Array.isArray(val) ? val.join(", ") : (val === null || val === undefined ? "" : String(val).trim());
      if (f.required && formatted === "") {
        return { success: false, code: "VALIDATION_ERROR", error: "Please fill out required field: " + f.label };
      }
      var targetIdx = headerLowerMap[String(f.label || "").trim().toLowerCase()];
      if (targetIdx === undefined) {
        var fallbackIdx = baseValues.length + fi;
        if (fallbackIdx < newRow.length) targetIdx = fallbackIdx;
      }
      if (targetIdx !== undefined) {
        newRow[targetIdx] = (f.type === "number" || f.type === "rating") && formatted !== "" && !isNaN(Number(formatted))
          ? Number(formatted)
          : sanitizeFormCell_(formatted);
      }
    }

    var nextCount = Number(form.responseCount) || 0;
    var updatedExisting = false;

    if (shouldUpdateInPlace && existingDataRowNum >= 2 && existingDataRowNum <= lastDataRow) {
      var existingUsnCheck = String(dataTab.getRange(existingDataRowNum, 2).getDisplayValue() || "").trim().toUpperCase();
      if (existingUsnCheck === usn) {
        dataTab.getRange(existingDataRowNum, 1, 1, newRow.length).setValues([newRow]);
        if (existingSubRowIdx > 0) {
          subSheet.getRange(existingSubRowIdx, 3).setValue(nowIso);
        }
        updatedExisting = true;
      }
    }

    if (!updatedExisting) {
      var nextRowNum = Math.max(2, lastDataRow + 1);
      dataTab.getRange(nextRowNum, 1, 1, newRow.length).setValues([newRow]);
      subSheet.appendRow([formId, usn, nowIso, nextRowNum]);
      nextCount = Math.max(nextRowNum - 1, nextCount + 1);
      sheet.getRange(rowIdx, 13).setValue(nextCount);
    }

    SpreadsheetApp.flush();
    return {
      success: true,
      formId: formId,
      submittedAt: nowIso,
      responseCount: nextCount,
      updated: updatedExisting
    };
  } catch (err) {
    return { success: false, error: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

function getFormResponsesFromSheet(customId, formId) {
  var ss = getAdminSpreadsheet(customId);
  if (!ss) return { success: false, error: "Could not open Admin spreadsheet" };
  var sheet = getFormsRegistrySheet_(ss, false);
  if (!sheet || sheet.getLastRow() <= 1) return { success: false, error: "Form not found" };

  var rows = sheet.getDataRange().getValues();
  var form = null;
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || "").trim() === String(formId || "").trim()) {
      form = parseFormRow_(rows[i], true);
      break;
    }
  }
  if (!form || !form.sheetId) return { success: false, error: "Form sheet not found" };

  var formSS = SpreadsheetApp.openById(form.sheetId);
  var dataTab = formSS.getSheetByName("Whole Data") || formSS.getSheets()[0];
  var values = dataTab.getDataRange().getDisplayValues();
  var headers = values.length > 0 ? values[0] : getExpectedFormHeaders_(form);
  var dataRows = values.length > 1 ? values.slice(1) : [];

  var uniqueUsn = {};
  for (var ri = 0; ri < dataRows.length; ri++) {
    var u = String(dataRows[ri][1] || "").trim().toUpperCase();
    if (u) uniqueUsn[u] = true;
  }

  var total = dataRows.length;
  var prefilled = Array.isArray(form.prefilledFields) ? form.prefilledFields : [];
  var baseCols = 5 + (prefilled.indexOf("phone") !== -1 ? 1 : 0);
  var fields = Array.isArray(form.fields) ? form.fields : [];
  var analysis = [];

  for (var fi = 0; fi < fields.length; fi++) {
    var f = fields[fi];
    var cIdx = headers.findIndex(function (h) { return String(h || "").trim().toLowerCase() === String(f.label || "").trim().toLowerCase(); });
    if (cIdx === -1) cIdx = baseCols + fi;
    var vals = [];
    for (var dr = 0; dr < dataRows.length; dr++) {
      var cell = String(dataRows[dr][cIdx] || "").trim();
      if (cell !== "") vals.push(cell);
    }
    var item = {
      fieldId: f.id,
      label: f.label,
      type: f.type,
      answeredCount: vals.length,
      blankCount: Math.max(0, total - vals.length),
      fillRate: total > 0 ? Math.round((vals.length / total) * 1000) / 10 : 0
    };

    if (f.type === "radio" || f.type === "dropdown" || f.type === "yes_no" || f.type === "checkbox" || f.type === "rating") {
      var countMap = {};
      var opts = [];
      if (f.type === "yes_no") opts = ["Yes", "No"];
      else if (f.type === "rating") {
        var mn = typeof f.min === "number" ? f.min : 1;
        var mx = typeof f.max === "number" ? f.max : 5;
        for (var k = mn; k <= mx; k++) opts.push(String(k));
      } else if (Array.isArray(f.options)) {
        opts = f.options.map(function (o) { return String(o || "").trim(); }).filter(Boolean);
      }
      for (var ok = 0; ok < opts.length; ok++) countMap[opts[ok]] = 0;
      for (var vi = 0; vi < vals.length; vi++) {
        if (f.type === "checkbox") {
          var parts = vals[vi].split(",").map(function (p) { return p.trim(); }).filter(Boolean);
          for (var pi = 0; pi < parts.length; pi++) {
            countMap[parts[pi]] = (countMap[parts[pi]] || 0) + 1;
          }
        } else {
          countMap[vals[vi]] = (countMap[vals[vi]] || 0) + 1;
        }
      }
      var optionCounts = [];
      var keys = Object.keys(countMap);
      for (var ki = 0; ki < keys.length; ki++) {
        var key = keys[ki];
        optionCounts.push({
          option: key,
          count: countMap[key],
          percentage: total > 0 ? Math.round((countMap[key] / total) * 1000) / 10 : 0
        });
      }
      item.optionCounts = optionCounts;
    }

    if (f.type === "number" || f.type === "rating") {
      var nums = vals.map(function (v) { return Number(v); }).filter(function (n) { return !isNaN(n); });
      if (nums.length > 0) {
        var sum = nums.reduce(function (a, b) { return a + b; }, 0);
        item.numericStats = {
          avg: Math.round((sum / nums.length) * 100) / 100,
          min: Math.min.apply(null, nums),
          max: Math.max.apply(null, nums),
          sum: Math.round(sum * 100) / 100
        };
      }
    }

    analysis.push(item);
  }

  return {
    success: true,
    data: {
      formId: form.id,
      title: form.title,
      sheetUrl: form.sheetUrl,
      totalResponses: total,
      uniqueStudents: Object.keys(uniqueUsn).length,
      headers: headers,
      rows: dataRows,
      analysis: analysis
    }
  };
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
      var admin = SpreadsheetApp.openById(data.admin);
      var settings = admin.getSheetByName('Settings').getDataRange().getDisplayValues();
      var lock = settings.find(function(row){return String(row[0]).trim().toLowerCase() === 'is_locked';});
      if (!lock || !/^(true|false)$/i.test(lock[1])) return jsonResponse({success:false});
      var blocked = getBlockedUsersSheet(admin, false);
      var roster = SpreadsheetApp.openById(data.profile).getSheets()[0];
      return jsonResponse({success:true,csv:portalCsv_(roster),locked:String(lock[1]).toUpperCase()==='TRUE',
        blocked:blocked ? blocked.getDataRange().getDisplayValues() : []});
    }
    if (message.op === 'submit_form_verified') {
      var cleanEmail = String(data.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@sbjit\.edu\.in$/.test(cleanEmail)) {
        return jsonResponse({success:false,code:'ACCESS_DENIED',error:'Access denied.'});
      }
      var sAdmin = SpreadsheetApp.openById(data.admin);
      var sSettings = sAdmin.getSheetByName('Settings').getDataRange().getDisplayValues();
      var sLock = sSettings.find(function(row){return String(row[0]).trim().toLowerCase() === 'is_locked';});
      if (!sLock || !/^(true|false)$/i.test(sLock[1]) || String(sLock[1]).toUpperCase() === 'TRUE') {
        return jsonResponse({success:false,code:'ACCESS_DENIED',error:'Portal is locked.'});
      }
      var semRow = sSettings.find(function(row){return String(row[0]).trim().toLowerCase() === 'current_semester';});
      var activeSem = semRow ? (parseInt(String(semRow[1] || '3'), 10) || 3) : 3;

      var sBlockedSheet = getBlockedUsersSheet(sAdmin, false);
      var sBlocked = sBlockedSheet ? sBlockedSheet.getDataRange().getDisplayValues() : [];

      var pRows = SpreadsheetApp.openById(data.profile).getSheets()[0].getDataRange().getDisplayValues();
      var matches = [];
      for (var pi = 1; pi < pRows.length; pi++) {
        var pr = pRows[pi];
        if (!pr || pr.length < 4 || !pr[1]) continue;
        if (String(pr[3] || '').trim().toLowerCase() === cleanEmail) {
          matches.push(pr);
        }
      }
      if (matches.length !== 1) {
        return jsonResponse({success:false,code:'ACCESS_DENIED',error:'Access denied.'});
      }
      var m = matches[0];
      var mUsn = String(m[1] || '').trim();
      if (!mUsn || mUsn.toLowerCase() === 'na') {
        return jsonResponse({success:false,code:'ACCESS_DENIED',error:'Access denied.'});
      }
      var usnCount = 0;
      for (var ui = 1; ui < pRows.length; ui++) {
        if (String((pRows[ui] && pRows[ui][1]) || '').trim().toLowerCase() === mUsn.toLowerCase()) usnCount++;
      }
      if (usnCount !== 1) {
        return jsonResponse({success:false,code:'ACCESS_DENIED',error:'Access denied.'});
      }
      var ids = [cleanEmail, mUsn.toLowerCase(), String(m[4] || '').trim().toLowerCase()].filter(Boolean);
      var isBlocked = sBlocked.some(function(row){
        return ids.indexOf(String((row && row[1]) || '').trim().toLowerCase()) !== -1;
      });
      if (isBlocked) {
        return jsonResponse({success:false,code:'ACCESS_DENIED',error:'Account is blocked.'});
      }
      var mPhone = String(m[5] || '').trim();
      var verifiedStudent = {
        usn: mUsn,
        name: String(m[2] || '').trim(),
        email: cleanEmail,
        semester: activeSem,
        phone: mPhone.toLowerCase() === 'na' ? '' : mPhone
      };
      return jsonResponse(submitFormResponse(data.admin, {
        formId: data.formId,
        answers: data.answers,
        prefilled: data.prefilled,
        resubmit: data.resubmit === true,
        student: verifiedStudent
      }, sAdmin));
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
