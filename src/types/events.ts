export interface PortalEventItem {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD (or raw string fallback)
  formattedDate: string;
  dayOfWeek: string;
  timing: string;
  description: string;
  link?: string;
  contact?: string;
}

export interface PortalEventsResponse {
  success: boolean;
  data?: PortalEventItem[];
  error?: string;
}
