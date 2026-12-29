// ============================================================================
// CACHE & FAST VERIFICATION HELPERS (Apps Script CacheService)
// ============================================================================
// Safe ScriptCache helpers (shared across all students & invalidated on Admin writes)
var PORTAL_CACHE_POLICY_KEY = "portal_policy_v1";
var PORTAL_CACHE_ROSTER_KEY = "portal_roster_v1";
var PORTAL_CACHE_PROFILE_CSV_KEY = "portal_profile_csv_v1";
var PORTAL_CACHE_FORMS_KEY = "portal_forms_v1";
var PORTAL_CACHE_SETTINGS_KEY = "portal_settings_v1";
var PORTAL_CACHE_SECTIONS_KEY = "portal_sections_v1";
var PORTAL_CACHE_NOTIFS_KEY = "portal_notifs_v1";
var PORTAL_CACHE_NOTICES_KEY = "portal_notices_v1";
var PORTAL_CACHE_EVENTS_KEY = "portal_events_v1";
var PORTAL_CACHE_DYNAMIC_VER_KEY = "portal_dyn_ver_v1";

function getDynamicCacheVersion_() {
  var c = getScriptCacheSafe_();
  if (!c) return "1";
  try {
    return c.get(PORTAL_CACHE_DYNAMIC_VER_KEY) || "1";
  } catch (e) {
    return "1";
  }
}

function clearAllPortalCaches_() {
  var keys = [
    PORTAL_CACHE_POLICY_KEY,
    PORTAL_CACHE_ROSTER_KEY,
    PORTAL_CACHE_PROFILE_CSV_KEY,
    PORTAL_CACHE_FORMS_KEY,
    PORTAL_CACHE_SETTINGS_KEY,
    PORTAL_CACHE_SECTIONS_KEY,
    PORTAL_CACHE_NOTIFS_KEY,
    PORTAL_CACHE_NOTICES_KEY,
    PORTAL_CACHE_EVENTS_KEY
  ];
  for (var s = 1; s <= 8; s++) {
    keys.push(
      "portal_calendar_" + s + "_v1",
      "portal_faculty_" + s + "_v1",
      "portal_assignments_" + s + "_v1",
      "portal_seating_" + s + "_v1",
      "portal_drive_sem_" + s + "_v1",
      "portal_drive_study_" + s + "_v1"
    );
  }
  cacheRemoveKeys_(keys);
  var nextVer = String(Date.now());
  var c = getScriptCacheSafe_();
  if (c) {
    try {
      c.put(PORTAL_CACHE_DYNAMIC_VER_KEY, nextVer, 21600);
    } catch (e) {}
  }
  return { success: true, clearedKeys: keys.length, cacheVersion: nextVer };
}

function getScriptCacheSafe_() {
  try {
    if (typeof CacheService !== "undefined" && CacheService && CacheService.getScriptCache) {
      return CacheService.getScriptCache();
    }
  } catch (e) {}
  return null;
}

function cacheGetJson_(key) {
  var c = getScriptCacheSafe_();
  if (!c) return null;
  try {
    var raw = c.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function cachePutJson_(key, value, ttlSec) {
  var c = getScriptCacheSafe_();
  if (!c) return;
  try {
    var raw = JSON.stringify(value);
    if (raw.length < 90000) c.put(key, raw, ttlSec || 60);
  } catch (e) {}
}

function cachedReadJson_(key, ttlSec, loader) {
  var cached = cacheGetJson_(key);
  if (cached !== null) return cached;
  var fresh = loader();
  if (fresh && fresh.success !== false) {
    cachePutJson_(key, fresh, ttlSec);
  }
  return fresh;
}

function cacheRemoveKeys_(keys) {
  var c = getScriptCacheSafe_();
  if (!c) return;
  try {
    c.removeAll(keys);
  } catch (e) {}
}

function invalidatePolicyCache_() {
  cacheRemoveKeys_([PORTAL_CACHE_POLICY_KEY, PORTAL_CACHE_SETTINGS_KEY]);
}

function invalidateSettingsCache_() {
  cacheRemoveKeys_([PORTAL_CACHE_SETTINGS_KEY, PORTAL_CACHE_POLICY_KEY]);
}

function invalidateSectionsCache_() {
  cacheRemoveKeys_([PORTAL_CACHE_SECTIONS_KEY]);
}

function invalidateNotifsCache_() {
  cacheRemoveKeys_([PORTAL_CACHE_NOTIFS_KEY]);
}

function invalidateNoticesCache_() {
  cacheRemoveKeys_([PORTAL_CACHE_NOTICES_KEY]);
}

function invalidateEventsCache_() {
  cacheRemoveKeys_([PORTAL_CACHE_EVENTS_KEY]);
}

function invalidateCalendarCache_(sem) {
  if (sem) cacheRemoveKeys_(["portal_calendar_" + sem + "_v1"]);
  else {
    var keys = [];
    for (var s = 1; s <= 8; s++) keys.push("portal_calendar_" + s + "_v1");
    cacheRemoveKeys_(keys);
  }
}

function invalidateFacultyCache_(sem) {
  if (sem) cacheRemoveKeys_(["portal_faculty_" + sem + "_v1"]);
  else {
    var keys = [];
    for (var s = 1; s <= 8; s++) keys.push("portal_faculty_" + s + "_v1");
    cacheRemoveKeys_(keys);
  }
}

function invalidateAssignmentsCache_(sem) {
  if (sem) cacheRemoveKeys_(["portal_assignments_" + sem + "_v1"]);
  else {
    var keys = [];
    for (var s = 1; s <= 8; s++) keys.push("portal_assignments_" + s + "_v1");
    cacheRemoveKeys_(keys);
  }
}

function invalidateSeatingCache_(sem) {
  if (sem) cacheRemoveKeys_(["portal_seating_" + sem + "_v1"]);
  else {
    var keys = [];
    for (var s = 1; s <= 8; s++) keys.push("portal_seating_" + s + "_v1");
    cacheRemoveKeys_(keys);
  }
}

function invalidateDriveCache_(sem) {
  var keys = [];
  if (sem) {
    keys.push("portal_drive_sem_" + sem + "_v1", "portal_drive_study_" + sem + "_v1");
  } else {
    for (var s = 1; s <= 8; s++) {
      keys.push("portal_drive_sem_" + s + "_v1", "portal_drive_study_" + s + "_v1");
    }
  }
  cacheRemoveKeys_(keys);
}

function invalidateRosterCache_() {
  cacheRemoveKeys_([PORTAL_CACHE_ROSTER_KEY, PORTAL_CACHE_PROFILE_CSV_KEY]);
}

function invalidateFormsCache_() {
  cacheRemoveKeys_([PORTAL_CACHE_FORMS_KEY]);
}

function bumpCachedFormCount_(formId, nextCount) {
  var cached = cacheGetJson_(PORTAL_CACHE_FORMS_KEY);
  if (!cached || !Array.isArray(cached.entries)) return;
  var changed = false;
  for (var i = 0; i < cached.entries.length; i++) {
    if (cached.entries[i].form && cached.entries[i].form.id === formId) {
      cached.entries[i].form.responseCount = nextCount;
      changed = true;
      break;
    }
  }
  if (changed) cachePutJson_(PORTAL_CACHE_FORMS_KEY, cached, 120);
}

function getCachedPolicy_(adminId, preopenedAdminSS) {
  var cached = cacheGetJson_(PORTAL_CACHE_POLICY_KEY);
  if (cached && typeof cached.locked === "boolean" && Array.isArray(cached.blocked)) {
    return { policy: cached, adminSS: preopenedAdminSS || null };
  }
  var adminSS = preopenedAdminSS || SpreadsheetApp.openById(adminId);
  var settings = adminSS.getSheetByName("Settings").getDataRange().getDisplayValues();
  var lock = settings.find(function (row) { return String(row[0]).trim().toLowerCase() === "is_locked"; });
  if (!lock || !/^(true|false)$/i.test(lock[1])) {
    return { policy: null, adminSS: adminSS };
  }
  var semRow = settings.find(function (row) { return String(row[0]).trim().toLowerCase() === "current_semester"; });
  var currentSemester = semRow ? (parseInt(String(semRow[1] || "3"), 10) || 3) : 3;
  var blockedSheet = getBlockedUsersSheet(adminSS, false);
  var blocked = blockedSheet ? blockedSheet.getDataRange().getDisplayValues() : [];
  var policy = {
    locked: String(lock[1]).toUpperCase() === "TRUE",
    currentSemester: currentSemester,
    blocked: blocked
  };
  cachePutJson_(PORTAL_CACHE_POLICY_KEY, policy, 60);
  return { policy: policy, adminSS: adminSS };
}

function getCachedRoster_(profileId) {
  var cached = cacheGetJson_(PORTAL_CACHE_ROSTER_KEY);
  if (cached && cached.byEmail && cached.usnCounts) return cached;
  var pRows = SpreadsheetApp.openById(profileId).getSheets()[0].getDataRange().getDisplayValues();
  var byEmail = {};
  var dupEmails = {};
  var usnCounts = {};
  for (var pi = 1; pi < pRows.length; pi++) {
    var pr = pRows[pi];
    if (!pr || pr.length < 4 || !pr[1]) continue;
    var u = String(pr[1] || "").trim();
    var em = String(pr[3] || "").trim().toLowerCase();
    if (u) {
      var uLow = u.toLowerCase();
      usnCounts[uLow] = (usnCounts[uLow] || 0) + 1;
    }
    if (!em) continue;
    if (byEmail[em]) {
      dupEmails[em] = true;
    } else {
      var ph = String(pr[5] || "").trim();
      byEmail[em] = [u, String(pr[2] || "").trim(), String(pr[4] || "").trim().toLowerCase(), ph.toLowerCase() === "na" ? "" : ph];
    }
  }
  var rosterObj = { byEmail: byEmail, dupEmails: dupEmails, usnCounts: usnCounts };
  cachePutJson_(PORTAL_CACHE_ROSTER_KEY, rosterObj, 120);
  return rosterObj;
}

function verifyStudentFast_(adminId, profileId, rawEmail) {
  var cleanEmail = String(rawEmail || "").trim().toLowerCase();
  if (!/^[^@\s]+@sbjit\.edu\.in$/.test(cleanEmail)) return { ok: false, error: "Access denied." };
  var pWrap = getCachedPolicy_(adminId, null);
  if (!pWrap.policy || pWrap.policy.locked) return { ok: false, error: "Portal is locked." };
  var roster = getCachedRoster_(profileId);
  if (roster.dupEmails[cleanEmail] || !roster.byEmail[cleanEmail]) return { ok: false, error: "Access denied." };
  var rec = roster.byEmail[cleanEmail];
  var mUsn = rec[0];
  if (!mUsn || mUsn.toLowerCase() === "na" || roster.usnCounts[mUsn.toLowerCase()] !== 1) {
    return { ok: false, error: "Access denied." };
  }
  var ids = [cleanEmail, mUsn.toLowerCase(), rec[2]].filter(Boolean);
  var isBlocked = pWrap.policy.blocked.some(function (row) {
    return ids.indexOf(String((row && row[1]) || "").trim().toLowerCase()) !== -1;
  });
  if (isBlocked) return { ok: false, error: "Account is blocked." };
  return {
    ok: true,
    adminSS: pWrap.adminSS,
    student: {
      usn: mUsn,
      name: rec[1],
      email: cleanEmail,
      semester: pWrap.policy.currentSemester || 3,
      phone: rec[3]
    }
  };
}
