// RemindersService — raises the due reminders (tasks, lease renewals, vendor bills). Safe to run any number of
// times: every notice carries a key, so each one is raised once. Runs hourly and whenever someone checks the bell.
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotifyService } from './notify.service';
import { RenewalsService } from './renewals.service';
import { GoogleTasksService } from './google.service';
import { daysBetween, todayIST } from './ops.util';

@Injectable()
export class RemindersService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private first?: ReturnType<typeof setTimeout>;
  private last = 0;
  constructor(private prisma: PrismaService, private notify: NotifyService, private renewals: RenewalsService, private google: GoogleTasksService) {}
  private get db(): any { return this.prisma; }

  onModuleInit() {
    const tick = () => void this.sweep().then(() => this.google.syncAll()).catch((e) => console.error('[reminders]', e?.message));
    this.first = setTimeout(tick, 30000);
    this.timer = setInterval(tick, 3600000);
    this.first.unref?.();
    this.timer.unref?.();
  }
  onModuleDestroy() { if (this.first) clearTimeout(this.first); if (this.timer) clearInterval(this.timer); }

  /** Run the sweep at most once every 10 minutes (used by the notification poll). */
  async maybeSweep() {
    if (Date.now() - this.last < 600000) return;
    await this.sweep().catch((e) => console.error('[reminders]', e?.message));
  }

  async sweep(today = todayIST()) {
    this.last = Date.now();
    let made = 0;
    // tasks: "due soon" once, "overdue" once
    for (const t of await this.db.task.findMany({ where: { status: { in: ['Open', 'In progress', 'Waiting'] } } })) {
      if (!t.due) continue;
      const left = daysBetween(today, t.due);
      if (left < 0) {
        made += await this.notify.send([t.assignee, t.requestedBy], { kind: 'reminder', title: `Overdue: ${t.title}`, body: `Was due ${t.due}. Assigned to ${t.assignee}.`, link: `/tasks/${t.id}`, key: `task-late:${t.id}:${t.due}` });
      } else if (left <= t.remindDays) {
        made += await this.notify.send([t.assignee], { kind: 'reminder', title: `${left === 0 ? 'Due today' : left === 1 ? 'Due tomorrow' : `Due in ${left} days`}: ${t.title}`, body: `Due ${t.due}.`, link: `/tasks/${t.id}`, key: `task-due:${t.id}:${t.due}` });
      }
    }
    const managers: string[] = (await this.db.user.findMany()).filter((u: any) => ['Owner', 'Admin'].includes(u.role)).map((u: any) => u.name);
    // rent agreements: one notice per reminder step crossed, plus one when it has expired
    for (const l of await this.renewals.all(today)) {
      if (!l.notifyTeam || l.daysLeft < -30) continue;
      const step = l.daysLeft < 0 ? 'expired' : [...l.remindDays].sort((a, b) => a - b).find((n) => l.daysLeft <= n);
      if (step === undefined) continue;
      made += await this.notify.send([...managers, l.handledBy], {
        kind: 'renewal',
        title: l.daysLeft < 0 ? `Rent agreement expired: ${l.property}` : `Rent agreement ends in ${l.daysLeft} day${l.daysLeft === 1 ? '' : 's'}: ${l.property}`,
        body: `Tenant ${l.tenantName || '—'}, owner ${l.ownerName || '—'}. End date ${l.endDate}.`,
        link: '/renewals', key: `lease:${l.id}:${l.endDate}:${step}`,
      });
    }
    // vendor bills due within two days (or overdue) and not fully paid
    const bills = await this.db.vendorBill.findMany();
    const pays = await this.db.vendorPayment.findMany();
    for (const b of bills) {
      if (!b.dueDate || daysBetween(today, b.dueDate) > 2) continue;
      const paid = pays.filter((p: any) => p.billId === b.id).reduce((a: number, p: any) => a + p.amount, 0);
      if (paid >= b.amount) continue;
      const v = await this.db.vendor.findUnique({ where: { id: b.vendorId } });
      made += await this.notify.send([...managers, b.createdBy], { kind: 'bill', title: `Vendor payment due: ${v?.name || 'vendor'}`, body: `₹${(b.amount - paid).toLocaleString('en-IN')} due ${b.dueDate}.`, link: '/vendors', key: `bill:${b.id}:${b.dueDate}` });
    }
    return made;
  }
}
