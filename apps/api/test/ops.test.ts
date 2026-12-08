// Rules behind tasks, vendor bills, renewals, double-selling and owner transfer. Runs without a database:
// a small in-memory stand-in replaces Prisma. Run:  npm run test:ops   (from apps/api)
import 'reflect-metadata';
import * as assert from 'assert';
import { assertNotDoubleSold, keepSoldOwner, transferOwnership } from '../src/deals/deal-rules';
import { TasksService } from '../src/ops/tasks.service';
import { VendorsService } from '../src/ops/vendors.service';
import { RenewalsService } from '../src/ops/renewals.service';
import { RemindersService } from '../src/ops/reminders.service';
import { NotifyService } from '../src/ops/notify.service';
import { InterestService, recordOffered } from '../src/ops/interest.service';
import { makeState, readState, seal, unseal } from '../src/ops/google.service';

let seq = 0;
const match = (row: any, where: any): boolean => Object.entries(where || {}).every(([k, v]: any) => {
  if (k === 'OR') return v.some((w: any) => match(row, w));
  if (v && typeof v === 'object') return 'in' in v ? v.in.includes(row[k]) : 'startsWith' in v ? String(row[k]).startsWith(v.startsWith) : false;
  return row[k] === v;
});
function table(rows: any[] = [], defaults: any = {}) {
  const find = (where: any) => rows.find((r) => match(r, where));
  return {
    rows,
    findUnique: async ({ where }: any) => { const r = find(where); return r ? { ...r } : null; },
    findFirst: async ({ where }: any) => { const r = find(where); return r ? { ...r } : null; },
    findMany: async ({ where }: any = {}) => rows.filter((r) => match(r, where)).map((r) => ({ ...r })),
    count: async ({ where }: any = {}) => rows.filter((r) => match(r, where)).length,
    create: async ({ data }: any) => { const r = { id: 'id' + ++seq, createdAt: new Date(), updatedAt: new Date(), ...defaults, ...data }; rows.push(r); return { ...r }; },
    update: async ({ where, data }: any) => { const r = find(where); Object.assign(r, data, { updatedAt: new Date() }); return { ...r }; },
    updateMany: async ({ where, data }: any) => { rows.filter((r) => match(r, where)).forEach((r) => Object.assign(r, data)); },
    delete: async ({ where }: any) => { rows.splice(rows.indexOf(find(where)), 1); },
  };
}

function setup() {
  const db: any = {
    user: table([{ id: 'u1', name: 'Owner One', role: 'Owner', status: 'Active' }, { id: 'u2', name: 'Agent Two', role: 'Agent', status: 'Active' }, { id: 'u3', name: 'Gone', role: 'Agent', status: 'Disabled' }]),
    property: table([{ id: 'RS001', title: '3 BHK Flat', owner: 'Mr Seller', source: 'Owner', status: 'Available', data: { ownerPhone: '+91 9000000001', form: { owner: { name: 'Mr Seller', mobile: '9000000001' }, src: { owner: true } } } }]),
    prospect: table([{ id: 'c1', name: 'Priya Buyer', phone: '+91 9000000002' }, { id: 'c2', name: 'Ravi Second', phone: '' }]),
    deal: table(), visit: table(), task: table([], { status: 'Open', remindDays: 1, due: '', log: [] }),
    vendor: table(), vendorBill: table(), vendorPayment: table(), agreement: table([], { status: 'Active', remindDays: [60, 30, 7] }),
    propertyInterest: table(), ownershipTransfer: table(), notification: table([], { readAt: null }), fileRecord: table(), organization: table(),
  };
  const perms: any = { level: async () => 'write', canSeeNumbers: async () => true };
  const mail: any = { configured: () => false };
  const google: any = { touch: async () => {}, drop: async () => {} };
  const audit: any = { log: async () => {} };
  const notify = new NotifyService(db, mail);
  const renewals = new RenewalsService(db, perms);
  return {
    db, notify, renewals,
    tasks: new TasksService(db, perms, notify, google),
    vendors: new VendorsService(db, perms, audit),
    reminders: new RemindersService(db, notify, renewals, google),
    interest: new InterestService(db, perms),
  };
}

const owner: any = { id: 'u1', name: 'Owner One', role: 'Owner' };
const agent: any = { id: 'u2', name: 'Agent Two', role: 'Agent' };
const tests: [string, () => Promise<void>][] = [];
const test = (name: string, fn: () => Promise<void>) => tests.push([name, fn]);

test('a property under agreed terms cannot be committed to a second buyer', async () => {
  const { db } = setup();
  db.deal.rows.push({ id: 'D1', prop: 'RS001', kind: 'sale', stage: 'token_paid', data: {} });
  const d2 = { id: 'D2', prop: 'RS001', kind: 'sale', stage: 'negotiation', data: {} };
  await assert.rejects(assertNotDoubleSold(db, d2, { stage: 'agreed' }), /already committed under D1/);
  await assert.rejects(assertNotDoubleSold(db, d2, { stage: 'closed_won' }), /D1/);
  await assertNotDoubleSold(db, d2, { stage: 'negotiation' }); // talking is still allowed
  await assertNotDoubleSold(db, db.deal.rows[0], { stage: 'registration' }); // the holder moves on
  db.deal.rows[0].stage = 'lost';
  await assertNotDoubleSold(db, d2, { stage: 'agreed' });
});

test('a completed sale blocks older competing deals but not a later resale', async () => {
  const { db } = setup();
  db.deal.rows.push({ id: 'D1', prop: 'RS001', kind: 'sale', stage: 'closed_won', data: { closedOn: '2026-05-10' } });
  await assert.rejects(assertNotDoubleSold(db, { id: 'D2', prop: 'RS001', kind: 'sale', stage: 'negotiation', data: { created: '2026-04-01' } }, { stage: 'agreed' }), /closed under D1/);
  await assertNotDoubleSold(db, { id: 'D3', prop: 'RS001', kind: 'sale', stage: 'negotiation', data: { created: '2026-11-01' } }, { stage: 'agreed' });
});

test('closing a sale makes the buyer the owner, keeps the previous owner, and runs once', async () => {
  const { db, interest } = setup();
  const deal = { id: 'D1', prop: 'RS001', cid: 'c1', kind: 'sale', stage: 'closed_won', close: 85, data: { closedOn: '2026-12-01' } };
  db.deal.rows.push(deal);
  const before = JSON.parse(JSON.stringify(db.property.rows[0]));
  assert.strictEqual(await transferOwnership(db, deal, 'Owner One'), true);
  assert.strictEqual(await transferOwnership(db, deal, 'Owner One'), false);
  const p = db.property.rows[0];
  assert.strictEqual(p.owner, 'Priya Buyer');
  assert.strictEqual(p.status, 'Sold');
  assert.strictEqual(p.data.form.owner.name, 'Priya Buyer');
  assert.strictEqual(p.data.form.owner.mobile, '9000000002');
  assert.strictEqual((db.deal.rows[0] as any).data.sellerName, 'Mr Seller');
  const s = await interest.state(owner);
  assert.deepStrictEqual([s.transfers.length, s.transfers[0].fromName, s.transfers[0].toName, s.transfers[0].price], [1, 'Mr Seller', 'Priya Buyer', 85]);

  // a browser that still holds the old copy must not give the property back to the seller
  const stale = { ...before.data, owner: 'Mr Seller', status: 'Available', source: 'Owner', title: 'Edited title' };
  const kept: any = await keepSoldOwner(db, p, stale);
  assert.deepStrictEqual([kept.owner, kept.status, kept.title, kept.form.owner.name], ['Priya Buyer', 'Sold', 'Edited title', 'Priya Buyer']);
  // a copy loaded after the sale can edit normally (e.g. listing it for resale)
  const fresh = { ownerSince: p.data.ownerSince, owner: 'Priya Buyer', status: 'Available' };
  assert.strictEqual((await keepSoldOwner(db, p, fresh)).status, 'Available');
});

test('rent deals never change the owner', async () => {
  const { db } = setup();
  assert.strictEqual(await transferOwnership(db, { id: 'D9', prop: 'RS001', cid: 'c1', kind: 'rent', stage: 'closed_won', data: {} }, 'x'), false);
  assert.strictEqual(db.property.rows[0].owner, 'Mr Seller');
});

test('assigning work notifies the assignee; follow-ups notify the other side', async () => {
  const { db, tasks, notify } = setup();
  await assert.rejects(tasks.create(owner, { title: 'Fix', assignee: 'Gone' }), /not an active/);
  await assert.rejects(tasks.create(owner, { title: '  ', assignee: 'Agent Two' }), /title/);
  const t = await tasks.create(owner, { title: 'Fix leaking tap', kind: 'Repair', assignee: 'Agent Two', propertyId: 'RS001' });
  let mine = await notify.list('Agent Two');
  assert.strictEqual(mine.length, 1);
  assert.match(mine[0].title, /New work assigned/);
  await tasks.comment(agent, t.id, 'Plumber booked');
  assert.strictEqual((await notify.list('Owner One')).length, 1);
  const done = await tasks.update(agent, t.id, { status: 'Done' });
  assert.strictEqual(done.completedBy, 'Agent Two');
  assert.strictEqual(done.log.length, 3);
  await notify.markRead('Agent Two');
  mine = db.notification.rows.filter((n: any) => n.userName === 'Agent Two');
  assert.ok(mine.every((n: any) => n.readAt));
  await assert.rejects(tasks.remove(agent, t.id), /Only the person who raised/);
});

test('reminders are raised once for due tasks and lease renewals', async () => {
  const { db, reminders } = setup();
  db.task.rows.push({ id: 't1', title: 'Collect keys', status: 'Open', due: '2026-12-05', remindDays: 1, assignee: 'Agent Two', requestedBy: 'Owner One' });
  db.agreement.rows.push({ id: 'g1', propertyId: 'RS001', tenantName: 'T', ownerName: 'O', endDate: '2026-12-30', remindDays: [60, 30, 7], status: 'Active', createdBy: 'Agent Two' });
  assert.strictEqual(await reminders.sweep('2026-12-04'), 3); // task -> assignee, lease -> owner + handler
  assert.strictEqual(await reminders.sweep('2026-12-04'), 0);
  assert.strictEqual(await reminders.sweep('2026-12-24'), 4); // 7-day step (2) + task overdue (2)
});

test('rent deals closed in the CRM appear in the renewal list in rupees', async () => {
  const { db, renewals } = setup();
  db.deal.rows.push({ id: 'D5', prop: 'RS001', cid: 'c1', kind: 'rent', stage: 'closed_won', close: 28, closedBy: 'Agent Two', data: { leaseStart: '2026-01-01', leaseEnd: '2026-12-01' } });
  const [l] = await renewals.all('2026-12-04');
  assert.deepStrictEqual([l.source, l.rent, l.tenantName, l.ownerName, l.daysLeft], ['deal', 28000, 'Priya Buyer', 'Mr Seller', -3]);
  await assert.rejects(renewals.save(owner, { tenantName: 'x', startDate: '2026-05-01', endDate: '2026-04-01' }), /before the start/);
});

test('vendors: payment details are checked', async () => {
  const { vendors } = setup();
  const v: any = await vendors.saveVendor(owner, { name: 'Pay Me', phone2: '9000000009', payee: 'Pay Me', account: '1234 5678 90', ifsc: 'hdfc0001234', upi: 'pay.me@okbank' });
  assert.strictEqual(v.account, '1234567890'); assert.strictEqual(v.ifsc, 'HDFC0001234'); assert.strictEqual(v.phone2, '9000000009');
  await assert.rejects(vendors.saveVendor(owner, { ifsc: 'HDFC123' }, v.id), /IFSC/);
  await assert.rejects(vendors.saveVendor(owner, { account: '12a' }, v.id), /Account/);
  await assert.rejects(vendors.saveVendor(owner, { upi: 'nobank' }, v.id), /UPI/);
  await vendors.saveVendor(owner, { account: '', ifsc: '', upi: '' }, v.id);
});

test('tasks: deleting a task removes its files', async () => {
  const { tasks, db } = setup();
  const t: any = await tasks.create(owner, { title: 'Fix tap', assignee: 'Owner One' });
  await db.fileRecord.create({ data: { scope: 'task:' + t.id, name: 'a.jpg', path: '' } });
  await db.fileRecord.create({ data: { scope: 'prop:RS001', name: 'b.jpg', path: '' } });
  await tasks.remove(owner, t.id);
  assert.deepStrictEqual(db.fileRecord.rows.map((f: any) => f.name), ['b.jpg']);
});

test('vendor bills: payments cannot exceed the balance', async () => {
  const { vendors } = setup();
  const v: any = await vendors.saveVendor(owner, { name: 'Sharma Electricals', phone: '9000000003' });
  await assert.rejects(vendors.createBill(owner, { vendorId: v.id }), /amount/);
  const b: any = await vendors.createBill(owner, { vendorId: v.id, amount: '12,500', dueDate: '2099-01-01' });
  await vendors.pay(owner, b.id, { amount: 5000 });
  await assert.rejects(vendors.pay(owner, b.id, { amount: 8000 }), /Only ₹7,500/);
  let s: any = await vendors.state(owner);
  assert.deepStrictEqual([s.bills[0].paid, s.bills[0].balance, s.bills[0].status], [5000, 7500, 'Part paid']);
  await assert.rejects(vendors.removeBill(owner, b.id), /payments/);
  await vendors.pay(owner, b.id, { amount: 7500 });
  s = await vendors.state(owner);
  assert.strictEqual(s.bills[0].status, 'Paid');
  await assert.rejects(vendors.removeVendor(owner, v.id), /inactive/);
});

test('sharing records "offered to" once and the list also shows deals', async () => {
  const { db, interest } = setup();
  const share = { propertyIds: ['RS001'], clientId: 'c1', name: 'Priya Buyer', by: 'Agent Two', via: 'email' };
  await recordOffered(db, share);
  await recordOffered(db, share);
  assert.strictEqual(db.propertyInterest.rows.length, 1);
  db.deal.rows.push({ id: 'D1', prop: 'RS001', cid: 'c2', kind: 'sale', stage: 'agreed', data: {} });
  const s = await interest.state(owner);
  assert.deepStrictEqual(s.interests.map((i: any) => [i.name, i.stage]), [['Priya Buyer', 'Offered'], ['Ravi Second', 'Terms agreed']]);
  await recordOffered({}, share); // a missing table must never break sharing
});

test('Google token is encrypted and the sign-in state cannot be forged', async () => {
  assert.strictEqual(unseal(seal('refresh-token')), 'refresh-token');
  assert.ok(!seal('refresh-token').includes('refresh'));
  const s = makeState('u1', 1000);
  assert.strictEqual(readState(s, 2000), 'u1');
  assert.strictEqual(readState(s, 1000 + 700000), null);
  assert.strictEqual(readState(s.replace('u1', 'u2'), 2000), null);
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); } catch (e: any) { failed++; console.log('FAIL  ' + name + '\n      ' + (e?.message || e)); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
