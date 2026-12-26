> **Deployment update** — Follow [the secure rollout guide](docs/SECURE_ROLLOUT.md) before deploying. It supersedes legacy instructions for sign-in, read paths, sharing, scripts and sessions. Keep all personal data private.

# 🧠 Project Memory & Technical Knowledge Base
**Repository / Workspace**: `Student-Portal V5`  
**Last Updated**: December 2026  
**Purpose**: Comprehensive technical reference for future developers and AI agents. Read this file before inspecting or modifying code to avoid redundant scans and architectural mistakes.

---

## 🚫 Critical Project Rules (NEVER VIOLATE)

1. **PROHIBITED WORDS**:
   - The terms **`official`** and **`unofficial`** are **strictly forbidden** anywhere in user-facing UI, comments, console messages, commit notes, or backend code. Use words like *Institutional*, *Academic*, *Main*, *Standard*, *Student*, etc.
2. **NO HARDCODED SPREADSHEET OR FOLDER IDS**:
   - Never hardcode Google Sheet IDs (`1[a-zA-Z0-9_-]{25,}`), Google Drive Folder IDs, Google Apps Script URLs (`AKfycb...`), or sensitive credentials into any file in `src/` or `google-apps-script/`.
   - All IDs must come from `import.meta.env` (frontend) or `PropertiesService.getScriptProperties().getProperty(...)` / request payload (Apps Script backend).
3. **SYNC REQUIREMENT**:
   - Whenever any file in `src/` is added, edited, or deleted, `github_repo/src/` **must** be mirrored using:
     ```powershell
     robocopy "src" "github_repo\src" /MIR /NDL /NFL /NJH /NJS ; exit 0
     ```
   - Always run `npx.cmd tsc --noEmit ; npm.cmd run build` before declaring a task complete.

---

## 🏗️ Architecture & Tech Stack

- **Framework**: React 18 with TypeScript (`.tsx`, `.ts`)
- **Build Tool**: Vite (`vite.config.ts`), runs on `http://localhost:3000/` in dev mode
- **Styling**: Tailwind CSS with custom dark/light theme variables in `src/styles/`
- **Database / CMS Backend**: Google Sheets & Google Drive accessed via Google Apps Script Web App (`google-apps-script/Code.gs`) and GViz CSV endpoints
- **Deployment Target**: Netlify (`netlify.toml` redirects `/api/*` and SPA routes `/* -> /index.html`)

---

## 📂 Key Directory & File Map

### 1. Root & Configuration
| Path | Purpose |
| :--- | :--- |
| `.env` / `.env.example` | All environment variables (`VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_SHEETS_*_ID`, `VITE_GOOGLE_DRIVE_*_ID`, etc.) |
| `src/config/sheetsConfig.ts` | Centralized config reading from `import.meta.env`. Fallbacks return empty strings (never hardcoded IDs). |
| `src/vite-env.d.ts` | TypeScript declarations for all Vite environment variables. |
| `src/utils/constants.ts` | Route paths (`ROUTES`), UI constants, navigation definitions. |
| `src/utils/cleanStorage.ts` | Startup storage janitor cleaning legacy mock keys from `localStorage` & `sessionStorage`. |

### 2. Authentication, Session & Access Control
| Path | Purpose |
| :--- | :--- |
| `src/context/AuthContext.tsx` | Global authentication provider. Manages Google OAuth, student session, portal lock checking (3s poll), and blocked user modal handling. |
| `src/services/auth.ts` | Student directory matching, session token management (30-minute auto-expiry in `sessionStorage`/`localStorage`). |
| `src/components/common/BlockedAccountModal.tsx` | Modal displayed to students when blocked in real time (shows 5s countdown then terminates session). |
| `src/pages/Login/LoginPage.tsx` | Google One Tap & button sign-in with instant admin routing and blocked user error notices. |

### 3. Institutional Admin Control Center
| Path | Purpose |
| :--- | :--- |
| `src/pages/Admin/AdminPortalPage.tsx` | Core Admin Dashboard. Contains login audit logs, student roster, 17 management tools (Timetable, Classes Status, Exam Schedule, Exam Seating, Assignments, Academic Calendar, Notices, Live Notifications, Semester Files, Events, Faculty Directory, Change Requests, Block User, Portal Sections, Attendance DB, System Health, Portal Statistics), and portal lock switch. |
| `src/components/admin/` | Modular Admin modals: `AdminAcademicCalendarModal`, `AdminAnalyticsModal`, `AdminAssignmentsModal`, `AdminAttendanceDatabaseModal`, `AdminEventsModal`, `AdminFacultyDirectoryModal`, `AdminNotificationsModal`, `AdminScheduleStatusModal`, `AdminSeatingModal`, `AdminSystemHealthModal`, `AdminSavingOverlay`, `StudentActivityModal`. |
| `src/services/adminSheetService.ts` | Communicates with the Admin Google Sheet (`Logins`, `ChangeRequests`, `Settings`, `BlockedUsers`). Implements GViz CSV fast-path with `&_cb=${Date.now()}` cache busting and 5-minute reconciliation buffer. |
| `src/types/admin.ts` | Interfaces for `LoginLog`, `ChangeRequest`, `PortalSettings`, `BlockedUser`, `AdminStats`. |

### 4. Notices & Announcements
| Path | Purpose |
| :--- | :--- |
| `src/pages/Notices/NoticesPage.tsx` | Student view for circulars, notices, search, filtering by semester, and document previews. |
| `src/services/noticeService.ts` | Fetches notices via GViz CSV / Apps Script, publishes notices with multi-file Drive upload, handles update/delete operations. Times out after 12s with non-blocking background fallback. |
| `src/types/notice.ts` | TypeScript interface for `NoticeItem` and documents. |

### 5. Academic Data & Services
| Path | Purpose |
| :--- | :--- |
| `src/services/marks.ts` | Parses Sem 1–8 marks (`Master-Sheet` & subject-wise tabs) from Google Sheets via GViz CSV; calculates SGPA/CGPA, credits, grades, and supports subject-sheet mark updates. |
| `src/services/attendance.ts` | Fetches Sem 1–8 attendance across 3 schemes (`TLN`, `TL`, `T`) configured via Admin Settings (`attendance_format`). |
| `src/services/timetable.ts` | Weekly timetable data (Sem 1–8) and day-by-day periods. |
| `src/services/examDates.ts` | Scheduled Unit Test, CAE-1, CAE-2, and ESE examination dates (Sem 1–8). |
| `src/services/semesterData.ts` | Fetches & uploads Semester Data files (`Sem 1–8`) with automatic parent-folder discovery (`SEMESTER_DATA_ROOT_FOLDER_ID`) + Apps Script `ENSURE_SEMESTER_FOLDERS`. |
| `src/services/studyMaterialService.ts` | Fetches nested Study Material folders & files (`Sem 1–8`) via Drive v3 API / Apps Script with search and multi-file download. |
| `src/services/academicCalendarService.ts` | Semester-wise Academic Calendar dates, holidays, and exams; `LiveScheduleWidget` checks holiday dates automatically. |
| `src/services/eventsService.ts` | Campus events, hackathons, and competitions. |
| `src/services/facultyService.ts` | Semester-wise Faculty Directory (name, subject, contact, seating room, batch). |
| `src/services/seatingService.ts` | Exam Seating management (PDF/Excel parser, MDM/OE mapping, Unit Test / CAE-1 / CAE-2 / ESE, roll-wise seating). |
| `src/services/assignmentsService.ts` | Semester-wise Assignments & Deadlines with optional links to Semester Data files. |
| `src/services/systemHealthService.ts` | Live connectivity diagnostics for Apps Script, Core Sheets, Marks (1–8), Attendance (1–8), and Drive folders. |
| `src/services/activityAnalyticsService.ts` | Aggregates student `.jsonl` activity logs for most used sections, top downloads, top searches, and active students/devices. |
| `src/services/profile.ts` | Fetches and caches the full enrolled student directory from the Profile Sheet. |
| `src/services/sheetParser.ts` | Robust RFC 4180 compliant CSV parser with quote escaping support for GViz CSV outputs. |

### 6. Backend Google Apps Script
| Path | Purpose |
| :--- | :--- |
| `google-apps-script/Code.gs` | Main Apps Script Web App handling POST/GET for logs, change requests, portal lock, notices, Drive file uploads, and blocked users. Dynamically reads sheet IDs from `PropertiesService` or payload. |
| `google-apps-script/ExamDatesSheet.gs` | Web app for CAE/ESE exam schedules. |
| `google-apps-script/TimetableSheet.gs` | Web app for weekly lecture timetables. |

---

## ⚙️ Core Workflows & Logic

### A. Blocking / Unblocking Users
1. **Admin Action**:
   - Admin can block a user from either the **Blocked Users Modal** or directly from the **Activity / Login Logs** table using the `Block` / `Unblock` button.
   - `adminSheetService.blockUser()` immediately updates local memory, sets a 5-minute reconciliation buffer in `localStorage` (`RECENTLY_BLOCKED`), and dispatches a POST to Apps Script (`action: 'BLOCK_USER'`).
2. **Real-time Enforcement**:
   - Every active student tab polls `checkPortalLock(true)` every 3 seconds in `AuthContext.tsx`.
   - `checkIfStudentIsBlocked` checks all student identifiers: `student_id`, `usn`, `college_email`, `personal_email`, `google_email`.
   - When blocked:
     - Sets `blockedInfo` in `AuthContext`.
     - `GlobalBlockedUserHandler` in `App.tsx` pops open `BlockedAccountModal` with reason and a 5-second countdown.
     - On timeout or button click, logs user out (`authService.logout()`), saves reason in `sessionStorage`, and routes to `/login`.
3. **GViz Cache Safeguards**:
   - All GViz fetch URLs append `&_cb=${Date.now()}` to bypass Google CDN edge caching.
   - `reconcileBlockedUsers()` preserves blocked users during the TTL window even if Google Sheets edge proxy returns stale CSV data.

### B. Publishing Notices
1. Admin enters Title, Content, Semester, and optional attachments (PDF, JPG, PNG, etc.).
2. Admin clicks **Publish Notice to Drive & Sheet**.
3. `noticeService.publishNotice()` converts files to base64, dispatches to `Code.gs` with a 12s `AbortController` timeout.
4. `Code.gs` creates a dedicated folder in the notices root Drive folder, stores files with public viewer permissions, and writes a row in the `Notices` sheet tab.
5. Form resets cleanly inside a `try...finally` block in `AdminPortalPage.tsx` so the UI never stays stuck on *"Publishing Notice..."*.

### C. Portal Maintenance Lock
- Admin toggles **Lock Entire Portal** in Settings / Emergency Control.
- Apps Script updates the `Settings` sheet (`is_locked: TRUE`).
- Students are immediately logged out on their next 3s poll and redirected to `/login` with the custom maintenance message.

---

## 🛠️ Common Commands

- **Run Dev Server**:
  ```powershell
  npm run dev
  ```
- **Typecheck & Production Build**:
  ```powershell
  npx.cmd tsc --noEmit ; npm.cmd run build
  ```
- **Sync to GitHub Repo Folder**:
  ```powershell
  robocopy "src" "github_repo\src" /MIR /NDL /NFL /NJH /NJS ; exit 0
  ```
- **Verify No Hardcoded IDs**:
  ```powershell
  git grep -E "1[a-zA-Z0-9_-]{25,}" src/
  ```

---

## 📐 Canonical Navbar & Section Layout Standard (MUST FOLLOW ON ALL STUDENT PAGES)

Every authenticated student section page (`DashboardPage`, `MarksPage`, `AttendancePage`, `TimetablePage`, `ExamDatesPage`, `NoticesPage`, `SemesterDataPage`, `ProfilePage`, `SettingsPage`) and `AdminInspectionBanner` **must** use the exact same header height, horizontal container width, and padding so navigating between sections never shifts the navbar or content edges:

1. **Sticky Top Navigation Bar (`<header>`)**:
   - Outer `<header>` classes:
     ```tsx
     sticky top-0 z-30 bg-white/95 dark:bg-[#000000]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#222228] px-3 sm:px-6 transition-colors duration-200
     ```
   - Inner wrapper classes (fixed bar height + `max-w-6xl` alignment):
     ```tsx
     max-w-6xl mx-auto h-14 sm:h-[60px] flex items-center justify-between gap-2 sm:gap-4
     ```
   - Left group (on sub-pages): `<Button variant="ghost" size="sm" onClick={() => navigate(ROUTES.DASHBOARD)} leftIcon={<ArrowLeft className="w-4 h-4" />} className="hidden sm:inline-flex px-2 sm:px-3 text-xs flex-shrink-0 min-h-[36px]">Dashboard</Button>` + divider + `w-7 h-7 sm:w-8 sm:h-8` dark icon tile + concise single-line title (`text-xs sm:text-sm font-bold`).
   - Right group: always ends with `<NotificationBell />` + `<ThemeToggle />` (plus any section-specific button to their left).
   - Never use `max-w-7xl`, `max-w-4xl`, `sm:px-8`, `py-3.5`, or multi-line subtitles inside student page `<header>` bars.

2. **Main Section Container (`<main>`)**:
   - Standard classes across all student sections:
     ```tsx
     max-w-6xl mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 pb-24 sm:pb-8 space-y-4 sm:space-y-6 flex-1
     ```
   - Page root wrapper: `min-h-screen bg-transparent text-slate-900 dark:text-slate-100 flex flex-col justify-between transition-colors duration-200` (put bottom nav clearance `pb-24 sm:pb-8` on `<main>`, not on the root wrapper).
   - Narrow form pages like `SettingsPage` still use `max-w-6xl` on `<header>` and `<main>`, centering a `max-w-2xl w-full mx-auto` inner container inside `<main>`.

3. **Modals (Fixed Viewport-Aware Dimensions)**:
   - All Admin management modals (`Access Any Student`, `Timetable Editor`, `Exam Dates Manager`, `Semester Files Manager`, `Notices & Docs Manager`, `Student Change Requests`, `Block User`, `Portal Sections Control`, `AdminNotificationsModal`, `StudentActivityModal`) **must** use one unified shell size (`w-full max-w-4xl h-[86vh] sm:h-[640px] max-h-[92vh] rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col gap-3 sm:gap-4 overflow-hidden`) with `flex-shrink-0` on headers/controls/footers, `flex-1 min-h-0 overflow-y-auto overscroll-contain` on the scrollable list, `hidden sm:block` on header subtitles for mobile breathing room, and solid-alpha backdrops (`bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]` without heavy `backdrop-blur-md` over animated canvas).
   - Admin dashboard tool cards show only tool index, icon, name, compact status pill (where applicable), and action button (no tool descriptions).

---

## 🔔 Real-Time Notifications & Student Activity Architecture

- **Notifications (`src/services/notificationService.ts`, `NotificationBell.tsx`, `NotificationModal.tsx`)**:
  - Stored in the Admin Sheet **`Notifications`** tab (`GET_NOTIFICATIONS`, `ADD_NOTIFICATION`, `DELETE_NOTIFICATION` in `Code.gs`, including `Login Popup` column 10 for one-time post-login popup modals).
  - Auto-triggered when Admin creates/updates Notices, Exam Dates, Exam Seating, Assignments, or Semester Data uploads, or sends custom broadcasts via `AdminNotificationsModal`.
  - Polled fast via GViz CSV + Apps Script fallback with instant wake-up sync on `visibilitychange`, `focus`, and `online`; read state is persisted locally per USN with 24h auto-read age for stale cross-device badges.
- **Student Activity Logs (`src/services/activityService.ts`, `ActivityTracker.tsx`, `StudentActivityModal.tsx`, `AdminAnalyticsModal.tsx`)**:
  - Buffers `PAGE_OPEN`, `ITEM_OPEN`, `SEARCH`, and `DOWNLOAD` locally in `localStorage` and flushes batches to per-student `.jsonl` files in the Drive Activity folder every 30s (periodic/idle), at `FLUSH_THRESHOLD = 10`, on login (`startNewSession`), or on `pagehide`/`logout`, removing queued events only after confirmed sync on regular flushes. Admin sessions and inspection mode are never recorded.
  - Aggregated in Admin **Portal Statistics** via `GET_ACTIVITY_ANALYTICS` in `Code.gs` (with Drive v3 fallback).
