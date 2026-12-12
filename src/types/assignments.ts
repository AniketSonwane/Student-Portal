export interface AssignmentItem {
  id: string;
  semester: number;
  name: string;
  deadline: string; // YYYY-MM-DD (or raw string if custom)
  subject: string;
  details?: string;
  documentRef?: string; // Filename/keyword/URL redirecting to Semester Data
}

export interface AssignmentsResponse {
  success: boolean;
  data?: AssignmentItem[];
  error?: string;
}
