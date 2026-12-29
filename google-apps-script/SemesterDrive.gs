// ============================================================================

// SEMESTER DATA, STUDY MATERIAL & NOTICES GOOGLE DRIVE HELPERS

// ============================================================================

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

    invalidateDriveCache_(targetSem);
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
      invalidateDriveCache_(body.semester ? Number(body.semester) : 0);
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
    invalidateDriveCache_(flatSem);
    return jsonResponse({ success: true, movedCount: movedCount });
  }

  return jsonResponse({ success: false, error: "Unknown Drive action" });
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

