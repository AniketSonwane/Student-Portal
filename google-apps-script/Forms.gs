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

function getCachedFormsEntries_(ss, bypassCache) {
  if (!bypassCache) {
    var cached = cacheGetJson_(PORTAL_CACHE_FORMS_KEY);
    if (cached && Array.isArray(cached.entries)) return cached.entries;
  }
  var sheet = getFormsRegistrySheet_(ss, false);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var rows = sheet.getDataRange().getValues();
  var entries = [];
  for (var i = 1; i < rows.length; i++) {
    var parsed = parseFormRow_(rows[i], true);
    if (!parsed) continue;
    entries.push({ rowIdx: i + 1, form: parsed });
  }
  cachePutJson_(PORTAL_CACHE_FORMS_KEY, { entries: entries }, 120);
  return entries;
}

function getFormsFromSheet(customId, semester, usn, isAdmin, targetFormId, preopenedAdminSS) {
  var ss = preopenedAdminSS || getAdminSpreadsheet(customId);
  if (!ss) return { success: false, forms: [], error: "Could not open Admin spreadsheet" };
  var entries = getCachedFormsEntries_(ss, !!isAdmin);
  if (entries.length === 0) {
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

  var forms = [];
  for (var i = 0; i < entries.length; i++) {
    var rawEntry = entries[i].form;
    if (cleanTargetId && rawEntry.id !== cleanTargetId) continue;
    var parsed = JSON.parse(JSON.stringify(rawEntry));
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
    invalidateFormsCache_();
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
      invalidateFormsCache_();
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
      invalidateFormsCache_();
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

    var entries = getCachedFormsEntries_(ss, false);
    var rowIdx = -1;
    var form = null;
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].form && entries[i].form.id === formId) {
        rowIdx = entries[i].rowIdx;
        form = entries[i].form;
        break;
      }
    }
    if (!form) {
      // Cache may be stale for a newly created form — retry once bypassing cache
      entries = getCachedFormsEntries_(ss, true);
      for (var ri = 0; ri < entries.length; ri++) {
        if (entries[ri].form && entries[ri].form.id === formId) {
          rowIdx = entries[ri].rowIdx;
          form = entries[ri].form;
          break;
        }
      }
    }
    if (!form) {
      return { success: false, code: "VALIDATION_ERROR", error: "Form not found." };
    }
    var sheet = null;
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
    if (usn && (!form.allowMultiple || form.allowResubmit) && subSheet.getLastRow() > 1) {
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
      sheet = sheet || getFormsRegistrySheet_(ss, false);
      if (sheet) sheet.getRange(rowIdx, 13).setValue(nextCount);
      bumpCachedFormCount_(formId, nextCount);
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
