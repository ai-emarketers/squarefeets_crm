// NotifyService — creates in-app notifications and, when email is set up, mails the same text to the member.
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';

export interface Notice {
  kind: 'assigned' | 'reminder' | 'update' | 'renewal' | 'bill';
  title: string;
  body?: string;
  link?: string;
  /** Same key = same notice: it is raised only once per member. */
  key?: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

@Injectable()
export class NotifyService {
  constructor(private prisma: PrismaService, private mail: MailService) {}
  private get db(): any { return this.prisma; }

  /** Notify members by name. Returns how many notices were new. Never throws: a notice must not block the action. */
  async send(names: string[], n: Notice): Promise<number> {
    let made = 0;
    for (const name of [...new Set(names.filter(Boolean))]) {
      try {
        const user = await this.db.user.findUnique({ where: { name } });
        if (!user || ['Disabled', 'Inactive'].includes(user.status)) continue;
        const dedupeKey = n.key ? `${n.key}:${name}` : null;
        if (dedupeKey && (await this.db.notification.findUnique({ where: { dedupeKey } }))) continue;
        await this.db.notification.create({ data: { userName: name, kind: n.kind, title: n.title, body: n.body || '', link: n.link || '', dedupeKey } });
        made++;
        void this.email(user, n);
      } catch (e: any) {
        console.error('[notify] could not notify', name, e?.message);
      }
    }
    return made;
  }

  /** Best-effort email copy; silently skipped when email is not configured. */
  private async email(user: any, n: Notice) {
    if (!user.email || !this.mail.configured()) return;
    try {
      const org = await this.db.organization.findUnique({ where: { id: 'org' } });
      const orgName = org?.name || 'SquareFeets Realty';
      const web = String(process.env.PUBLIC_WEB_URL || '').replace(/\/$/, '');
      const url = web && n.link ? web + n.link : '';
      const from = this.mail.defaultFrom();
      await this.mail.deliver({
        to: user.email, toName: user.name, fromName: orgName + ' CRM', fromEmail: from, replyTo: from, replyToName: orgName,
        subject: n.title,
        text: [n.title, n.body || '', url].filter(Boolean).join('\n\n'),
        html: `<p><b>${esc(n.title)}</b></p><p>${esc(n.body || '')}</p>${url ? `<p><a href="${esc(url)}">Open in the CRM</a></p>` : ''}`,
      });
    } catch (e: any) {
      console.error('[notify] email failed:', e?.message);
    }
  }

  async list(userName: string) {
    return this.db.notification.findMany({ where: { userName }, orderBy: { createdAt: 'desc' }, take: 40 });
  }

  /** Mark the member's own notices read (all of them when no ids are given). */
  async markRead(userName: string, ids?: string[]) {
    await this.db.notification.updateMany({ where: { userName, readAt: null, ...(ids?.length ? { id: { in: ids.map(String) } } : {}) }, data: { readAt: new Date() } });
    return { ok: true };
  }
}
