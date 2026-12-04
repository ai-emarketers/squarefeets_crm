// Small helpers shared by the operations services (tasks, vendors, renewals ...).
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AuthUser } from '../auth/auth.decorators';
import { PermissionsService } from '../auth/permissions.service';

/** Today's date (yyyy-mm-dd) in India, whatever time zone the server runs in. */
export const todayIST = (now = Date.now()) => new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
/** Whole days from date a to date b (both yyyy-mm-dd). */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
/** Trimmed, length-limited text. */
export const text = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);
/** A yyyy-mm-dd date or ''. */
export const dateStr = (v: unknown, label = 'Date') => {
  const s = text(v, 10);
  if (!s) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new BadRequestException(`${label} is not a valid date.`);
  return s;
};
/** An optional non-negative number. */
export const money = (v: unknown, label = 'Amount'): number | null => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(String(v).replace(/[,₹\s]/g, ''));
  if (!Number.isFinite(n) || n < 0) throw new BadRequestException(`${label} must be a number.`);
  return Math.round(n * 100) / 100;
};
export const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** Refuse unless the user's role has the needed access to a module. */
export async function need(perms: PermissionsService, user: AuthUser, module: string, level: 'read' | 'write') {
  const l = await perms.level(user, module);
  if (l === 'none' || (level === 'write' && l !== 'write')) throw new ForbiddenException(`You do not have ${level} access to ${module}.`);
}
