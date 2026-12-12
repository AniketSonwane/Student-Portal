export type SeatingMode = 'THEORY' | 'PRACTICAL';

export type ExamCategory = 'CAE-1' | 'CAE-2' | 'ESE' | 'Unit Test';

export interface SeatingEntry {
  id: string;
  semester: number;
  examDate: string; // YYYY-MM-DD
  examTitle: string;
  mode: SeatingMode;
  roomNo: string;
  usn: string;
  studentName: string;
  section: string;
  subject: string;
}

export interface SeatingResponse {
  success: boolean;
  data?: SeatingEntry[];
  error?: string;
}

export interface ParsedTheoryRoomGroup {
  id: string;
  roomNo: string;
  programme: string;
  semesterText: string;
  course: string;
  fromUsn: string;
  toUsn: string;
  total: number;
  roomCapacity: number;
  matchedStudents: Array<{
    usn: string;
    name: string;
    section: string;
  }>;
}
