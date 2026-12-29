// ============================================================================

// ACADEMICS HELPERS (Assignments, Calendar, Events, Faculty, Exam Seating)

// Deduplicated single copy of Assignments helpers

// ============================================================================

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

