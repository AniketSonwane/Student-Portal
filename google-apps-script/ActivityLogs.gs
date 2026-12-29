// ============================================================================

// STUDENT ACTIVITY LOGS & ANALYTICS (PER-STUDENT JSONL IN DRIVE)

// ============================================================================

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

function readActivityFilesParallel_(fileEntries) {
  var contents = new Array(fileEntries.length);
  for (var init = 0; init < fileEntries.length; init++) contents[init] = "";
  if (fileEntries.length === 0) return contents;

  var useFetchAll = false;
  var token = "";
  try {
    if (typeof UrlFetchApp !== "undefined" && typeof ScriptApp !== "undefined") {
      token = ScriptApp.getOAuthToken();
      useFetchAll = !!token;
    }
  } catch (tokErr) {
    useFetchAll = false;
  }

  if (useFetchAll) {
    var batchSize = 20;
    for (var start = 0; start < fileEntries.length; start += batchSize) {
      var end = Math.min(start + batchSize, fileEntries.length);
      var reqs = [];
      for (var i = start; i < end; i++) {
        reqs.push({
          url: "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileEntries[i].id) + "?alt=media&supportsAllDrives=true",
          method: "get",
          headers: { Authorization: "Bearer " + token },
          muteHttpExceptions: true
        });
      }
      try {
        var responses = UrlFetchApp.fetchAll(reqs);
        for (var j = 0; j < responses.length; j++) {
          var res = responses[j];
          var code = res ? res.getResponseCode() : 0;
          if (code >= 200 && code < 300) {
            contents[start + j] = res.getContentText("UTF-8") || "";
          } else {
            try {
              contents[start + j] = fileEntries[start + j].file.getBlob().getDataAsString("UTF-8") || "";
            } catch (fbErr) {
              contents[start + j] = "";
            }
          }
        }
      } catch (batchErr) {
        for (var k = start; k < end; k++) {
          try {
            contents[k] = fileEntries[k].file.getBlob().getDataAsString("UTF-8") || "";
          } catch (seqErr) {
            contents[k] = "";
          }
        }
      }
    }
    return contents;
  }

  for (var m = 0; m < fileEntries.length; m++) {
    try {
      contents[m] = fileEntries[m].file.getBlob().getDataAsString("UTF-8") || "";
    } catch (readErr) {
      contents[m] = "";
    }
  }
  return contents;
}

function getActivityAnalytics(customFolderId, customSheetId, daysWindow) {
  var normDays = Number(daysWindow) || 0;
  var folderTag = String(customFolderId || "default").replace(/[^A-Za-z0-9]/g, "").slice(-8) || "default";
  var dynVer = typeof getDynamicCacheVersion_ === "function" ? getDynamicCacheVersion_() : "1";
  var cacheKey = "portal_activity_analytics_" + dynVer + "_" + folderTag + "_" + normDays + "_v1";

  var compute = function () {
    try {
      var folder = getActivityLogsFolder(customFolderId, customSheetId);
      var files = folder.getFiles();
      var cutoffMs = normDays > 0 ? Date.now() - normDays * 24 * 60 * 60 * 1000 : 0;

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

      var fileEntries = [];
      while (files.hasNext()) {
        var f = files.next();
        var name = f.getName();
        if (name.slice(-6).toLowerCase() !== ".jsonl") continue;
        if (name.indexOf("_archive") !== -1) continue;
        fileEntries.push({
          file: f,
          id: f.getId(),
          usnFromFile: name.slice(0, -6).toUpperCase()
        });
      }

      var fileContents = readActivityFilesParallel_(fileEntries);

      for (var fi = 0; fi < fileEntries.length; fi++) {
        var usnFromFile = fileEntries[fi].usnFromFile;
        var raw = fileContents[fi];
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
        daysWindow: normDays,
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
  };

  if (typeof cachedReadJson_ === "function") {
    return cachedReadJson_(cacheKey, 300, compute);
  }
  return compute();
}

