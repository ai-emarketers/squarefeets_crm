// Rules of the template master and the follow-up email. Runs without a database. Run:  npm run test:templates   (from apps/api)
import 'reflect-metadata';
import * as assert from 'assert';
import { validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { TemplatesService } from '../src/templates/templates.service';
import { TemplatesController } from '../src/templates/templates.controller';
import { ACT_KEY } from '../src/auth/auth.decorators';
import { MailService } from '../src/mail/mail.service';
import { SendMessageMailDto } from '../src/mail/mail.dto';
import { messageHtml } from '../src/mail/mail.template';

const u: any = { id: 'u1', name: 'Asha', role: 'Owner', email: 'asha@x.in' };
const audit: any = { log: async () => {} };

(async () => {
  const rows: any[] = []; let n = 0;
  const db: any = { messageTemplate: {
    findMany: async () => rows.map((r) => ({ ...r })), findUnique: async ({ where }: any) => rows.find((r) => r.id === where.id) || null,
    create: async ({ data }: any) => { const r = { id: 't' + ++n, ...data }; rows.push(r); return r; },
    update: async ({ where, data }: any) => Object.assign(rows.find((r) => r.id === where.id), data),
    delete: async ({ where }: any) => { rows.splice(rows.findIndex((r) => r.id === where.id), 1); },
  } };
  const s = new TemplatesService(db, audit);
  const t = await s.save(u, { name: ' Hello ', emailSubject: 'Hi', emailBody: 'Body', whatsapp: 'Text' });
  assert.equal(t.name, 'Hello'); assert.equal(t.createdBy, 'Asha');
  await assert.rejects(s.save(u, { name: 'hello', whatsapp: 'x' }), /already a template/);
  await assert.rejects(s.save(u, { name: 'E', emailBody: 'x' }), /both a subject and a body/);
  await assert.rejects(s.save(u, { name: 'E', whatsapp: ' ' }), /Enter the email or/);
  await assert.rejects(s.save(u, { name: 'E', whatsapp: 'x'.repeat(3001) }), /at most 3000/);
  await s.save(u, { whatsapp: 'New' }, t.id); assert.equal(rows[0].whatsapp, 'New'); assert.equal(rows[0].emailBody, 'Body');
  await s.save(u, { whatsapp: '' }, t.id); assert.equal(rows[0].whatsapp, '');
  await s.remove(u, t.id); assert.equal(rows.length, 0);
  await assert.rejects(s.remove(u, t.id), /not found/);
  for (const m of ['add', 'edit', 'del'] as const) assert.deepEqual(Reflect.getMetadata(ACT_KEY, TemplatesController.prototype[m]), ['masters']);

  const out: any[] = [];
  const mail = new MailService({ prospect: { findUnique: async ({ where }: any) => (where.id === 'c1' ? { id: 'c1', name: 'Priya', email: 'p@x.in' } : where.id === 'c2' ? { id: 'c2', name: 'NoMail', email: '' } : null) }, lead: { findUnique: async () => ({ id: 'l1', name: 'Lee', data: { email: 'l@x.in' } }) }, organization: { findFirst: async () => ({ name: 'SF' }) } } as any, audit);
  mail.deliver = async (m: any) => { out.push(m); };
  await mail.sendMessage(u, { prospectId: 'c1', subject: 'Hi\r\nBcc: z@z.z', body: 'A\nB' });
  assert.equal(out[0].to, 'p@x.in'); assert.equal(out[0].subject, 'Hi Bcc: z@z.z'); assert.ok(out[0].html.includes('A<br>B'));
  await mail.sendMessage(u, { leadId: 'l1', subject: 'S', body: 'B' }); assert.equal(out[1].to, 'l@x.in');
  await assert.rejects(mail.sendMessage(u, { prospectId: 'c2', subject: 'S', body: 'B' }), /no email/);
  await assert.rejects(mail.sendMessage(u, { prospectId: 'zz', subject: 'S', body: 'B' }), /not found/);
  assert.ok(validateSync(plainToInstance(SendMessageMailDto, { prospectId: 'c1', subject: 'S' })).length > 0);
  const h = messageHtml('<b>x</b> https://a.in/?a=1&b=2', 'SF', '');
  assert.ok(h.includes('&lt;b&gt;') && h.includes('href="https://a.in/?a=1&amp;b=2"'));
  console.log('templates: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
