// ============================================================================

// CHANGE REQUESTS, PROFILE/MARKS UPDATES & PORTAL SETTINGS HELPERS

// ============================================================================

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


