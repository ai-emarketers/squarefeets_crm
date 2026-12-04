// GoogleTasksService — optional two-way sync between CRM tasks and each member's own Google Tasks.
// Google Tasks has no shared lists, so the CRM is the hub: a task assigned to a member is copied into a
// "SquareFeets CRM" list in THAT member's Google account, and ticking it there marks it Done in the CRM.
// Needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI; without them the feature stays hidden.
import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../auth/auth.decorators';
import { NotifyService } from './notify.service';

const SCOPE = 'https://www.googleapis.com/auth/tasks';
const API = 'https://tasks.googleapis.com/tasks/v1';
const LIST_TITLE = 'SquareFeets CRM';

const key = () => createHash('sha256').update('gtasks:' + (process.env.JWT_SECRET || 'dev-secret-change-me')).digest();

/** AES-256-GCM so a database copy does not expose anyone's Google token. */
export function seal(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}
export function unseal(sealed: string) {
  const b = Buffer.from(sealed, 'base64');
  const d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
// The OAuth "state" is our own signed value (deliberately NOT a login token): <userId>.<expiry>.<signature>
const sign = (s: string) => createHmac('sha256', key()).update(s).digest('base64url');
export const makeState = (userId: string, now = Date.now()) => { const body = `${userId}.${now + 600000}`; return `${body}.${sign(body)}`; };
export function readState(state: string, now = Date.now()): string | null {
  const [userId, exp, mac] = String(state || '').split('.');
  if (!userId || !exp || !mac) return null;
  const good = Buffer.from(sign(`${userId}.${exp}`));
  const got = Buffer.from(mac);
  if (good.length !== got.length || !timingSafeEqual(good, got) || Number(exp) < now) return null;
  return userId;
}

@Injectable()
export class GoogleTasksService {
  constructor(private prisma: PrismaService, private notify: NotifyService) {}
  private get db(): any { return this.prisma; }
  // one sync at a time per member, so a task is never copied twice
  private queue = new Map<string, Promise<unknown>>();

  configured() { return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI); }

  async status(user: AuthUser) {
    const link = this.configured() ? await this.db.googleLink.findUnique({ where: { userId: user.id } }) : null;
    return { configured: this.configured(), connected: !!link, lastSyncAt: link?.lastSyncAt || null, lastError: link?.lastError || '' };
  }

  authUrl(user: AuthUser) {
    if (!this.configured()) throw new ServiceUnavailableException('Google Tasks is not set up yet. Ask the admin to add the Google settings.');
    const q = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: process.env.GOOGLE_REDIRECT_URI!, response_type: 'code',
      scope: SCOPE, access_type: 'offline', prompt: 'consent', state: makeState(user.id),
    });
    return { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q.toString() };
  }

  /** Google redirected back: swap the code for a refresh token and remember it for the member named in `state`. */
  async connect(code: string, state: string) {
    const userId = readState(state);
    if (!this.configured() || !userId || !code) throw new BadRequestException('The Google sign-in link expired. Start again from Tasks.');
    const tok = await this.token({ grant_type: 'authorization_code', code, redirect_uri: process.env.GOOGLE_REDIRECT_URI! });
    if (!tok.refresh_token) throw new BadRequestException('Google did not grant offline access. Start again from Tasks.');
    const data = { refreshToken: seal(tok.refresh_token), listId: '', lastError: '' };
    await this.db.googleLink.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    void this.syncUser(userId);
  }

  async disconnect(user: AuthUser) {
    await this.db.googleLink.deleteMany({ where: { userId: user.id } });
    await this.db.task.updateMany({ where: { gTaskUserId: user.id }, data: { gTaskId: '', gTaskUserId: '' } });
    return { ok: true };
  }

  private async token(extra: Record<string, string>) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...extra }).toString(),
    });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new BadRequestException(j.error === 'invalid_grant' ? 'Google access has expired. Disconnect and connect again.' : 'Google refused the sign-in.');
    return j;
  }

  private async access(link: any): Promise<string> {
    return (await this.token({ grant_type: 'refresh_token', refresh_token: unseal(link.refreshToken) })).access_token;
  }

  private async call(access: string, method: string, url: string, body?: unknown): Promise<any> {
    const res = await fetch(API + url, { method, headers: { authorization: 'Bearer ' + access, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 404) return null;
    if (!res.ok) throw new BadRequestException(`Google Tasks error (${res.status}).`);
    return res.status === 204 ? {} : res.json();
  }

  /** Sync one member now. Errors are stored on the link and returned, never thrown. */
  syncUser(userId: string): Promise<{ ok: boolean; error?: string }> {
    const run = (this.queue.get(userId) || Promise.resolve()).then(() => this.doSync(userId));
    this.queue.set(userId, run.catch(() => undefined));
    return run;
  }

  private async doSync(userId: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.configured()) return { ok: false, error: 'Google Tasks is not set up.' };
    const link = await this.db.googleLink.findUnique({ where: { userId } });
    const user = link && (await this.db.user.findUnique({ where: { id: userId } }));
    if (!link || !user) return { ok: false, error: 'Not connected.' };
    try {
      const access = await this.access(link);
      let listId: string = link.listId;
      if (!listId || !(await this.call(access, 'GET', `/users/@me/lists/${encodeURIComponent(listId)}`))) {
        listId = (await this.call(access, 'POST', '/users/@me/lists', { title: LIST_TITLE })).id;
        await this.db.googleLink.update({ where: { userId }, data: { listId } });
        await this.db.task.updateMany({ where: { gTaskUserId: userId }, data: { gTaskId: '', gTaskUserId: '' } });
      }
      const base = `/lists/${encodeURIComponent(listId)}/tasks`;
      const mine = await this.db.task.findMany({ where: { OR: [{ assignee: user.name }, { gTaskUserId: userId }] } });
      for (const t of mine) {
        const url = t.gTaskUserId === userId && t.gTaskId ? `${base}/${encodeURIComponent(t.gTaskId)}` : '';
        // reassigned or cancelled, or the account is deactivated: remove the copy from this member's list
        if (t.assignee !== user.name || t.status === 'Cancelled' || ['Disabled', 'Inactive'].includes(user.status)) {
          if (url) { await this.call(access, 'DELETE', url); await this.db.task.update({ where: { id: t.id }, data: { gTaskId: '', gTaskUserId: '' } }); }
          continue;
        }
        const remote = url ? await this.call(access, 'GET', url) : null;
        // ticked in Google after the last sync, while still open here -> finish it in the CRM.
        // (A task re-opened in the CRM is newer than the Google tick, so it is pushed back instead.)
        if (remote?.status === 'completed' && t.status !== 'Done' && !(t.updatedAt && remote.completed && new Date(t.updatedAt) > new Date(remote.completed))) {
          const log = [...(Array.isArray(t.log) ? t.log : []), { at: new Date().toISOString(), by: user.name, text: 'Marked done in Google Tasks' }];
          await this.db.task.update({ where: { id: t.id }, data: { status: 'Done', completedAt: new Date(), completedBy: user.name, log } });
          if (t.requestedBy !== user.name) await this.notify.send([t.requestedBy], { kind: 'update', title: `Done: ${t.title}`, body: `${user.name} completed it in Google Tasks.`, link: `/tasks/${t.id}` });
          continue;
        }
        const body = { title: t.title, notes: [t.details, `Raised by ${t.requestedBy}`].filter(Boolean).join('\n'), status: t.status === 'Done' ? 'completed' : 'needsAction', ...(t.due ? { due: t.due + 'T00:00:00.000Z' } : {}) };
        if (remote && !remote.deleted) await this.call(access, 'PATCH', url, body);
        else if (t.status !== 'Done' && !url) {
          const made = await this.call(access, 'POST', base, body);
          await this.db.task.update({ where: { id: t.id }, data: { gTaskId: made.id, gTaskUserId: userId } });
        }
      }
      await this.db.googleLink.update({ where: { userId }, data: { lastSyncAt: new Date(), lastError: '' } });
      return { ok: true };
    } catch (e: any) {
      const error = String(e?.message || 'Sync failed').slice(0, 200);
      console.error('[google] sync failed:', error);
      await this.db.googleLink.update({ where: { userId }, data: { lastError: error } }).catch(() => undefined);
      return { ok: false, error };
    }
  }

  /** Push changes for the named members (fire-and-forget after a task changes). */
  async touch(names: string[]) {
    if (!this.configured()) return;
    try {
      for (const name of [...new Set(names.filter(Boolean))]) {
        const u = await this.db.user.findUnique({ where: { name } });
        if (u && (await this.db.googleLink.findUnique({ where: { userId: u.id } }))) void this.syncUser(u.id);
      }
    } catch (e: any) { console.error('[google]', e?.message); }
  }

  /** Remove a deleted CRM task from the list that holds it. */
  async drop(task: { gTaskId: string; gTaskUserId: string }) {
    if (!this.configured() || !task.gTaskId) return;
    try {
      const link = await this.db.googleLink.findUnique({ where: { userId: task.gTaskUserId } });
      if (!link?.listId) return;
      await this.call(await this.access(link), 'DELETE', `/lists/${encodeURIComponent(link.listId)}/tasks/${encodeURIComponent(task.gTaskId)}`);
    } catch (e: any) { console.error('[google] delete failed:', e?.message); }
  }

  async syncAll() {
    if (!this.configured()) return;
    for (const l of await this.db.googleLink.findMany()) await this.syncUser(l.userId);
  }
}
