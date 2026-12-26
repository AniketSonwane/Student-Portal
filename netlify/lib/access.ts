import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Student } from '../../src/types/auth';

export class Denied extends Error {}
export function requireAccess(condition: unknown): asserts condition {
  if (!condition) throw new Denied();
}
export const normalized = (value: unknown) => String(value ?? '').trim().toLowerCase();
export function matchStudent(email: string, roster: Student[], blocked: string[][], locked: boolean) {
  requireAccess(!locked && /^[^@\s]+@sbjit\.edu\.in$/.test(email));
  const matches = roster.filter(s => normalized(s.college_email) === email);
  const student = matches[0];
  requireAccess(matches.length === 1 && student.usn && normalized(student.usn) !== 'na');
  const ids = [email, student.usn, student.personal_email, student.google_email].map(normalized).filter(Boolean);
  requireAccess(!blocked.some(row => ids.includes(normalized(row[1]))));
  requireAccess(roster.filter(s => normalized(s.usn) === normalized(student.usn)).length === 1);
  return student;
}
export function scope<T extends {usn:string}>(rows: T[], student: Student | null) {
  return student ? rows.filter(row => normalized(row.usn) === normalized(student.usn)) : rows;
}
export function sign(email: string, expires: number, secret: string) {
  const value = Buffer.from(JSON.stringify({email, expires})).toString('base64url');
  return value + '.' + createHmac('sha256', secret).update(value).digest('base64url');
}
export function session(token: string, secret: string) {
  const [value] = token.split('.');
  requireAccess(value && token.length < 2048);
  let payload;
  try { payload = JSON.parse(Buffer.from(value,'base64url').toString()); } catch { throw new Denied(); }
  requireAccess(payload?.expires > Date.now() && typeof payload.email === 'string');
  const expected = Buffer.from(sign(payload.email, payload.expires, secret));
  const received = Buffer.from(token);
  requireAccess(received.length === expected.length && timingSafeEqual(received, expected));
  return payload.email as string;
}