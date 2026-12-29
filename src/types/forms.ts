export type FormFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'email'
  | 'phone'
  | 'url'
  | 'date'
  | 'time'
  | 'dropdown'
  | 'radio'
  | 'checkbox'
  | 'rating'
  | 'yes_no';

export type FormPrefillKey = 'name' | 'email' | 'usn' | 'semester' | 'phone';

export type FormStatus = 'OPEN' | 'CLOSED' | 'DRAFT';

export interface FormField {
  id: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  options?: string[]; // Used by dropdown, radio, checkbox
  min?: number; // Used by number, rating
  max?: number; // Used by number, rating
}

export interface PortalForm {
  id: string;
  title: string;
  description?: string;
  targetSemester: string; // 'ALL' or comma-separated semester numbers e.g. '3' or '3,4'
  status: FormStatus;
  deadline?: string; // YYYY-MM-DD or YYYY-MM-DDTHH:mm
  allowMultiple: boolean;
  allowResubmit?: boolean; // Disabled by default; allows updating existing submission in place
  prefilledFields: FormPrefillKey[];
  prefilledLocked: boolean;
  fields: FormField[];
  sheetId?: string;
  sheetUrl?: string;
  responseCount: number;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  // Student-scoped metadata
  alreadySubmitted?: boolean;
  lastSubmittedAt?: string;
  previousAnswers?: Record<string, string | string[]>;
  previousPrefilled?: Partial<Record<string, string>>;
}

export interface FormResponseRow {
  timestamp: string;
  usn: string;
  name: string;
  email: string;
  semester: string;
  answers: Record<string, string>;
}

export interface FormFieldAnalysis {
  fieldId: string;
  label: string;
  type: FormFieldType;
  answeredCount: number;
  blankCount: number;
  fillRate: number;
  // Choice / dropdown / radio / checkbox / yes_no / rating
  optionCounts?: Array<{ option: string; count: number; percentage: number }>;
  // Number / rating stats
  numericStats?: {
    avg: number;
    min: number;
    max: number;
    sum: number;
  };
}

export interface FormResponsesData {
  formId: string;
  title: string;
  sheetUrl?: string;
  totalResponses: number;
  uniqueStudents: number;
  headers: string[];
  rows: string[][];
  analysis: FormFieldAnalysis[];
}

export interface FormsListResponse {
  success: boolean;
  data?: PortalForm[];
  error?: string;
}

export const FORM_FIELD_TYPE_META: Array<{
  type: FormFieldType;
  label: string;
  needsOptions?: boolean;
  hasRange?: boolean;
}> = [
  { type: 'text', label: 'Short Text' },
  { type: 'textarea', label: 'Paragraph' },
  { type: 'number', label: 'Number', hasRange: true },
  { type: 'email', label: 'Email' },
  { type: 'phone', label: 'Phone' },
  { type: 'url', label: 'Website / URL' },
  { type: 'date', label: 'Date' },
  { type: 'time', label: 'Time' },
  { type: 'dropdown', label: 'Dropdown', needsOptions: true },
  { type: 'radio', label: 'Multiple Choice', needsOptions: true },
  { type: 'checkbox', label: 'Checkboxes', needsOptions: true },
  { type: 'rating', label: 'Rating Scale', hasRange: true },
  { type: 'yes_no', label: 'Yes / No' },
];

export const FORM_PREFILL_OPTIONS: Array<{
  key: FormPrefillKey;
  label: string;
  description: string;
}> = [
  { key: 'name', label: 'Name', description: 'Student full name' },
  { key: 'email', label: 'Email', description: 'College email address' },
  { key: 'usn', label: 'USN', description: 'University Seat Number' },
  { key: 'semester', label: 'Semester', description: 'Current semester' },
  { key: 'phone', label: 'Phone', description: 'Contact number (if available)' },
];
