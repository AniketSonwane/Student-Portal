# Student Portal V5 deployment

This revision requires the web client, Netlify Functions and Apps Script changes together. An old script cannot authenticate the new server requests. Use a staging copy of the spreadsheets and a preview site first. Never paste real credentials into a tracked file.

## Configuration

1. Install dependencies with npm ci on Node 22.12 or newer. Run npm test, npm run typecheck and npm run build. Use npm run dev on http://localhost:3000 for local development. The Vite development server includes the portal API. Static preview alone cannot run it.
2. Generate two independent random values of 32 bytes or more with a password manager. Store PORTAL_SESSION_SECRET only on Netlify Functions. Store PORTAL_SCRIPT_SECRET on Netlify Functions and in Project Settings → Script Properties for **each** deployed Apps Script. Local development needs both values in the untracked .env file. Never prefix either secret with VITE_. Rotating the session secret signs everyone out.
3. Supply GOOGLE_CLIENT_ID, ADMIN_EMAIL, optional ADMIN_EMAILS, GOOGLE_SHEETS_ADMIN_API_URL, optional GOOGLE_SHEETS_EXAM_DATES_API_URL and GOOGLE_SHEETS_TIMETABLE_API_URL, sheet IDs and folder IDs to the function runtime. Existing VITE_ versions are supported for non-secret configuration. Server names without VITE_ take precedence. Keep the client ID, sheet IDs and public configuration used by the UI in the build environment. Restrict the browser Drive API key to the needed API and site origins.
4. The first profile tab must use the existing schema with USN in B and college email in D. Each student must have one unique USN and one unique @sbjit.edu.in address. Student aliases and personal addresses are excluded. The admin Settings tab needs is_locked in A1 and TRUE or FALSE in B1. Missing lock configuration stops student sign-in. Use the existing blocked users tab. Configure each attendance source ID on the server and build. Additional tab names go in ATTENDANCE_TABS, comma separated. TLN, TL and T are accepted by default.
5. Set SEMESTER_DATA_ROOT_FOLDER_ID, SEMESTER_4_DRIVE_FOLDER_ID and ACTIVITY_LOGS_FOLDER_ID in the main script properties if used. The previous hardcoded fallbacks were removed. Ensure the deploying account has access to all required sheets and Drive folders.

## Deployment order

- Update the main project with Code.gs. If dedicated timetable and exam deployments are configured, update each separately with its matching .gs file. Each project must have exactly one doPost and doGet. Keep older versions for rollback only during the maintenance window. The new handlers reject requests without the shared secret. A reachable script web app does not require making its underlying sheets public.
- In Google Drive restrict sharing for student profiles, marks, attendance, seating, admin records and activity logs to the deploying account and authorized staff. Disable published-to-web copies and remove legacy public links. Check inherited folder permissions. Only use direct CSV or Drive reads for intentionally shared, non-sensitive course materials and schedules.
- Deploy the client and functions together, update OAuth origins and retire older script web app deployments that accept unsigned requests. Verify Netlify resolves /api/admin-proxy to the new function. Previously installed app versions should reload. Clear old portal storage on shared devices.
- For rollback restore the compatible client, functions and script versions together in a restricted environment. Keep private data restricted.

## Acceptance checks

Use synthetic data. Confirm an enrolled Google user receives only their profile, electives, marks, attendance and exam seat. Check a second account in another browser. Verify a personal account, removed student, blocked user and unauthenticated browser are denied private data. Confirm a maintenance lock prevents student access and an admin can undo it. Student sessions last 30 minutes and admin sessions last eight hours. Admin inspection retains admin privileges.

Save and reload a timetable, exam, notice, profile request, block and notification. Simulate a failed save in staging and check that the UI shows an error. Verify Drive uploads against the configured function payload limit. The app does not queue admin changes offline. Check the newest data before retrying an interrupted write.

The primary working copy mirrors src additions and edits to github_repo/src after a successful build. Run npm run sync for a manual update. Review deletions and changes outside src separately. Never copy .env into the mirror.