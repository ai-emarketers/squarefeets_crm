// TemplatesService — follow-up templates: a name, an email subject and body, and a WhatsApp text. Everyone signed in can
// read them (they are picked when sending a follow-up); adding and changing them needs the "masters" action.
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.decorators';

const LIMIT: Record<string, [number, string]> = { name: [80, 'Template name'], emailSubject: [150, 'Email subject'], emailBody: [5000, 'Email body'], whatsapp: [3000, 'WhatsApp text'] };

@Injectable()
export class TemplatesService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}
  private get db(): any { return (this.prisma as any).messageTemplate; }

  list() { return this.db.findMany({ orderBy: { name: 'asc' } }); }

  /** Create (no id) or change a template. Fields left out of a change keep their value. */
  async save(u: AuthUser, b: any, id?: string) {
    const old = id ? await this.db.findUnique({ where: { id } }) : null;
    if (id && !old) throw new NotFoundException('Template not found.');
    const t: any = {};
    for (const [k, [max, label]] of Object.entries(LIMIT)) {
      t[k] = String(b?.[k] ?? old?.[k] ?? '').trim();
      if (t[k].length > max) throw new BadRequestException(`${label} can be at most ${max} characters.`);
    }
    if (!t.name) throw new BadRequestException('Enter a template name.');
    if (!!t.emailSubject !== !!t.emailBody) throw new BadRequestException('An email needs both a subject and a body.');
    if (!t.emailBody && !t.whatsapp) throw new BadRequestException('Enter the email or the WhatsApp text.');
    const same = (await this.list()).find((x: any) => x.id !== id && x.name.toLowerCase() === t.name.toLowerCase());
    if (same) throw new BadRequestException(`There is already a template called “${same.name}”.`);
    const row = id ? await this.db.update({ where: { id }, data: { ...t, updatedBy: u.name } }) : await this.db.create({ data: { ...t, createdBy: u.name, updatedBy: u.name } });
    await this.audit.log(u.name, id ? 'Changed message template' : 'Added message template', row.name, { id: row.id });
    return row;
  }

  async remove(u: AuthUser, id: string) {
    const t = await this.db.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Template not found.');
    await this.db.delete({ where: { id } });
    await this.audit.log(u.name, 'Deleted message template', t.name, { id });
    return { ok: true };
  }
}
