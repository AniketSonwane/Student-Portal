export interface SemesterSheetConfig {
  semester: number;
  spreadsheetId: string;
  sheetName: string;
  label: string;
}

export const SEMESTER_SHEETS_CONFIG: Record<number, SemesterSheetConfig> = {
  1: {
    semester: 1,
    spreadsheetId: (import.meta.env.VITE_GOOGLE_SHEETS_SEM1_ID as string) || '',
    sheetName: 'Master-Sheet',
    label: 'Semester 1',
  },
  2: {
    semester: 2,
    spreadsheetId: (import.meta.env.VITE_GOOGLE_SHEETS_SEM2_ID as string) || '',
    sheetName: 'Master-Sheet',
    label: 'Semester 2',
  },
  3: {
    semester: 3,
    spreadsheetId: (import.meta.env.VITE_GOOGLE_SHEETS_SEM3_ID as string) || '',
    sheetName: 'Master-Sheet',
    label: 'Semester 3',
  },
  4: {
    semester: 4,
    spreadsheetId: (import.meta.env.VITE_GOOGLE_SHEETS_SEM4_ID as string) || '',
    sheetName: 'Master-Sheet',
    label: 'Semester 4',
  },
  5: {
    semester: 5,
    spreadsheetId: (import.meta.env.VITE_GOOGLE_SHEETS_SEM5_ID as string) || '',
    sheetName: 'Master-Sheet',
    label: 'Semester 5',
  },
  6: {
    semester: 6,
    spreadsheetId: (import.meta.env.VITE_GOOGLE_SHEETS_SEM6_ID as string) || '',
    sheetName: 'Master-Sheet',
    label: 'Semester 6',
  },
  7: {
    semester: 7,
    spreadsheetId: (import.meta.env.VITE_GOOGLE_SHEETS_SEM7_ID as string) || '',
    sheetName: 'Master-Sheet',
    label: 'Semester 7',
  },
  8: {
    semester: 8,
    spreadsheetId: (import.meta.env.VITE_GOOGLE_SHEETS_SEM8_ID as string) || '',
    sheetName: 'Master-Sheet',
    label: 'Semester 8',
  },
};

export const ALL_SEMESTERS: number[] = [1, 2, 3, 4, 5, 6, 7, 8];
export const SUPPORTED_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

export const EXAM_DATES_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_EXAM_DATES_ID as string) || '';

export const TIMETABLE_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_TIMETABLE_ID as string) || '';

export const ACADEMIC_CALENDAR_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_ACADEMIC_CALENDAR_ID as string) || '';

export const EVENTS_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_EVENTS_ID as string) || '';

export const FACULTY_DIRECTORY_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_FACULTY_ID as string) || '1Fp7-gznLdSql9ViHuRmubtA7MdPy0qngYzUJR0KWua4';

export const SEATING_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_SEATING_ID as string) || '1FGD9VH8tqgWtk525-JPegvGg7VbFJ19AU4MnZOtYyeU';

export const ASSIGNMENTS_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_ASSIGNMENTS_ID as string) || '1dFHojERwo2zeLhu4qDwEYNlftwnq9AVlnBD70L_9exE';

export const ADMIN_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_ADMIN_ID as string) || '';

export const PROFILE_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_PROFILE_ID as string) || '';

export const ATTENDANCE_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_ATTENDANCE_ID as string) || '';

export const ATTENDANCE_SCHEME2_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_ATTENDANCE_SCHEME2_ID as string) || '';

export const ATTENDANCE_SCHEME3_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_ATTENDANCE_SCHEME3_ID as string) || '';

export const SEMESTER_ATTENDANCE_SHEETS: Record<number, string> = {
  1: (import.meta.env.VITE_GOOGLE_SHEETS_ATTENDANCE_SEM1_ID as string) || '',
  2: (import.meta.env.VITE_GOOGLE_SHEETS_ATTENDANCE_SEM2_ID as string) || '',
  3: ATTENDANCE_SPREADSHEET_ID,
  4: (import.meta.env.VITE_GOOGLE_SHEETS_ATTENDANCE_SEM4_ID as string) || '',
  5: (import.meta.env.VITE_GOOGLE_SHEETS_ATTENDANCE_SEM5_ID as string) || '',
  6: (import.meta.env.VITE_GOOGLE_SHEETS_ATTENDANCE_SEM6_ID as string) || '',
  7: (import.meta.env.VITE_GOOGLE_SHEETS_ATTENDANCE_SEM7_ID as string) || '',
  8: (import.meta.env.VITE_GOOGLE_SHEETS_ATTENDANCE_SEM8_ID as string) || '',
};

export const NOTICES_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_NOTICES_ID as string) || '';

export const NOTICES_ROOT_DRIVE_FOLDER_ID =
  (import.meta.env.VITE_GOOGLE_DRIVE_NOTICES_FOLDER_ID as string) || '';

export const NOTICES_ROOT_DRIVE_FOLDER_URL = NOTICES_ROOT_DRIVE_FOLDER_ID
  ? `https://drive.google.com/drive/folders/${NOTICES_ROOT_DRIVE_FOLDER_ID}`
  : '';

export const SEMESTER_DATA_ROOT_FOLDER_ID =
  (import.meta.env.VITE_GOOGLE_DRIVE_SEMESTER_ROOT_FOLDER_ID as string) ||
  '1TpDvYL3tJRy7B8CTiUVpZ3X2Tny1B7SE';

const sem1DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_SEM1_FOLDER_ID as string) || '';
const sem2DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_SEM2_FOLDER_ID as string) || '';
const sem3DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_SEM3_FOLDER_ID as string) || '';
const sem4DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_SEM4_FOLDER_ID as string) || '';
const sem5DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_SEM5_FOLDER_ID as string) || '';
const sem6DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_SEM6_FOLDER_ID as string) || '';
const sem7DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_SEM7_FOLDER_ID as string) || '';
const sem8DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_SEM8_FOLDER_ID as string) || '';

export const SEMESTER_DRIVE_FOLDERS: Record<number, { id: string; url: string }> = {
  1: { id: sem1DriveFolderId, url: sem1DriveFolderId ? `https://drive.google.com/drive/folders/${sem1DriveFolderId}` : '' },
  2: { id: sem2DriveFolderId, url: sem2DriveFolderId ? `https://drive.google.com/drive/folders/${sem2DriveFolderId}` : '' },
  3: { id: sem3DriveFolderId, url: sem3DriveFolderId ? `https://drive.google.com/drive/folders/${sem3DriveFolderId}` : '' },
  4: { id: sem4DriveFolderId, url: sem4DriveFolderId ? `https://drive.google.com/drive/folders/${sem4DriveFolderId}` : '' },
  5: { id: sem5DriveFolderId, url: sem5DriveFolderId ? `https://drive.google.com/drive/folders/${sem5DriveFolderId}` : '' },
  6: { id: sem6DriveFolderId, url: sem6DriveFolderId ? `https://drive.google.com/drive/folders/${sem6DriveFolderId}` : '' },
  7: { id: sem7DriveFolderId, url: sem7DriveFolderId ? `https://drive.google.com/drive/folders/${sem7DriveFolderId}` : '' },
  8: { id: sem8DriveFolderId, url: sem8DriveFolderId ? `https://drive.google.com/drive/folders/${sem8DriveFolderId}` : '' },
};

export const getSemesterDriveFolderId = (sem: number = 3): string => {
  return SEMESTER_DRIVE_FOLDERS[sem]?.id || '';
};

export const getSemesterDriveFolderUrl = (sem: number = 3): string => {
  return SEMESTER_DRIVE_FOLDERS[sem]?.url || '';
};

export const SEMESTER_DATA_DRIVE_FOLDER_ID = SEMESTER_DRIVE_FOLDERS[3]?.id || '';
export const SEMESTER_DATA_DRIVE_FOLDER_URL = SEMESTER_DRIVE_FOLDERS[3]?.url || '';

const studySem1DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_STUDY_SEM1_FOLDER_ID as string) || '';
const studySem2DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_STUDY_SEM2_FOLDER_ID as string) || '';
const studySem3DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_STUDY_SEM3_FOLDER_ID as string) || '';
const studySem4DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_STUDY_SEM4_FOLDER_ID as string) || '';
const studySem5DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_STUDY_SEM5_FOLDER_ID as string) || '';
const studySem6DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_STUDY_SEM6_FOLDER_ID as string) || '';
const studySem7DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_STUDY_SEM7_FOLDER_ID as string) || '';
const studySem8DriveFolderId = (import.meta.env.VITE_GOOGLE_DRIVE_STUDY_SEM8_FOLDER_ID as string) || '';

export const STUDY_MATERIAL_DRIVE_FOLDERS: Record<number, { id: string; url: string }> = {
  1: { id: studySem1DriveFolderId, url: studySem1DriveFolderId ? `https://drive.google.com/drive/folders/${studySem1DriveFolderId}` : '' },
  2: { id: studySem2DriveFolderId, url: studySem2DriveFolderId ? `https://drive.google.com/drive/folders/${studySem2DriveFolderId}` : '' },
  3: { id: studySem3DriveFolderId, url: studySem3DriveFolderId ? `https://drive.google.com/drive/folders/${studySem3DriveFolderId}` : '' },
  4: { id: studySem4DriveFolderId, url: studySem4DriveFolderId ? `https://drive.google.com/drive/folders/${studySem4DriveFolderId}` : '' },
  5: { id: studySem5DriveFolderId, url: studySem5DriveFolderId ? `https://drive.google.com/drive/folders/${studySem5DriveFolderId}` : '' },
  6: { id: studySem6DriveFolderId, url: studySem6DriveFolderId ? `https://drive.google.com/drive/folders/${studySem6DriveFolderId}` : '' },
  7: { id: studySem7DriveFolderId, url: studySem7DriveFolderId ? `https://drive.google.com/drive/folders/${studySem7DriveFolderId}` : '' },
  8: { id: studySem8DriveFolderId, url: studySem8DriveFolderId ? `https://drive.google.com/drive/folders/${studySem8DriveFolderId}` : '' },
};

export const getStudyMaterialDriveFolderId = (sem: number = 3): string => {
  return STUDY_MATERIAL_DRIVE_FOLDERS[sem]?.id || '';
};

export const getStudyMaterialDriveFolderUrl = (sem: number = 3): string => {
  return STUDY_MATERIAL_DRIVE_FOLDERS[sem]?.url || '';
};

export const GOOGLE_DRIVE_API_KEY =
  (import.meta.env.VITE_GOOGLE_DRIVE_API_KEY as string) || '';

export const ACTIVITY_LOGS_DRIVE_FOLDER_ID =
  (import.meta.env.VITE_GOOGLE_DRIVE_ACTIVITY_LOGS_FOLDER_ID as string) ||
  '1aw1mQm3Jc3lv7rrwbN_B7V5t6JCM84fr';
