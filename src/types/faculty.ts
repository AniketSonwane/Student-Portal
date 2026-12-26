export interface FacultyMember {
  id: string;
  semester: number;
  name: string;
  subject: string;
  contactNumber: string;
  seatingRoom: string;
  batch: string;
}

export interface FacultyDirectoryResponse {
  success: boolean;
  data?: FacultyMember[];
  error?: string;
}
