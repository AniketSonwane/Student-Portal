import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { activityService } from '../../services/activityService';
import { ROUTES } from '../../utils/constants';

const getSectionNameForPath = (pathname: string): string | null => {
  switch (pathname) {
    case ROUTES.DASHBOARD:
      return 'Dashboard';
    case ROUTES.MARKS:
      return 'Semester Marks';
    case ROUTES.ATTENDANCE:
      return 'Attendance';
    case ROUTES.TIMETABLE:
      return 'Timetable';
    case ROUTES.EXAM_DATES:
      return 'Exam Dates';
    case ROUTES.ACADEMIC_CALENDAR:
      return 'Academic Calendar';
    case ROUTES.EVENTS:
      return 'Events & Competitions';
    case ROUTES.FACULTY_DIRECTORY:
      return 'Faculty Directory';
    case ROUTES.SEATING:
      return 'Exam Seating';
    case ROUTES.ASSIGNMENTS:
      return 'Assignments & Deadlines';
    case ROUTES.FORMS:
      return 'Forms';
    case ROUTES.STUDY_MATERIAL:
      return 'Study Material';
    case ROUTES.NOTICES:
      return 'Notices';
    case ROUTES.SEMESTER_DATA:
      return 'Semester Data';
    case ROUTES.STATEMENT:
      return 'Grade Statement';
    case ROUTES.PROFILE:
      return 'Profile';
    case ROUTES.SETTINGS:
      return 'Settings';
    default:
      return null;
  }
};

export const ActivityTracker: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const location = useLocation();
  const lastTrackedPathRef = useRef<string>('');

  // Keep active student bound to idle-flush tracker
  useEffect(() => {
    if (isAuthenticated && user) {
      activityService.setActiveStudent(user);
    } else {
      activityService.setActiveStudent(null);
    }
  }, [isAuthenticated, user]);

  // Track every portal page/route opened by a student
  useEffect(() => {
    if (!isAuthenticated || !user) {
      lastTrackedPathRef.current = '';
      return;
    }

    const section = getSectionNameForPath(location.pathname);
    if (!section) return;

    const fullPath = `${location.pathname}${location.search}`;
    if (lastTrackedPathRef.current === fullPath) return;
    lastTrackedPathRef.current = fullPath;

    const params = new URLSearchParams(location.search);
    const semParam = params.get('sem');
    const detail = semParam ? `Opened ${section} (Sem ${semParam})` : `Opened ${section}`;

    activityService.trackPageOpen(section, detail);
  }, [isAuthenticated, user, location.pathname, location.search]);

  return null;
};
