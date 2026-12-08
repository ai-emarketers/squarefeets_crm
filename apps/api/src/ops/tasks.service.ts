// TasksService — requests for work (general, repairs, maintenance ...): raise, assign, follow up, complete.
// Every assignment notifies the assignee; comments and completion notify the other side.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionsService } from '../auth/permissions.service';
import { AuthUser } from '../auth/auth.decorators';
import { removeFile } from '../files/files.util';
import { NotifyService } from './notify.service';
import { GoogleTasksService } from './google.service';
import { dateStr, money, need, oneOf, text } from './ops.util';

export const TASK_KINDS = ['General', 'Repair', 'Maintenance', 'Follow-up', 'Documentation', 'Other'] as const;
export const PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'] as const;
export const TASK_STATUSES = ['Open', 'In progress', 'Waiting', 'Done', 'Cancelled'] as const;

@Injectable()
export class TasksService {
  constructor(private prisma: PrismaService, private perms: PermissionsService, private notify: NotifyService, private google: GoogleTasksService) {}
  private get db(): any { return this.prisma; }

  async list(user: AuthUser) {
    if ((await this.perms.level(user, 'tasks')) === 'none') return [];
    return this.db.task.findMany({ orderBy: { createdAt: 'desc' }, take: 1000 });
  }

  private async one(id: string) {
    const t = await this.db.task.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Task not found.');
    return t;
  }

  private async assigneeName(v: unknown) {
    const name = text(v, 80);
    if (!name) throw new BadRequestException('Choose who the task is assigned to.');
    const u = await this.db.user.findUnique({ where: { name } });
    if (!u || ['Disabled', 'Inactive'].includes(u.status)) throw new BadRequestException(`${name} is not an active team member.`);
    return name;
  }

  /** Only the fields present in the body are returned, so the same code serves create and update. */
  private fields(b: any) {
    const d: any = {};
    const has = (k: string) => b && b[k] !== undefined;
    if (has('title')) { d.title = text(b.title, 160); if (!d.title) throw new BadRequestException('Give the task a title.'); }
    if (has('details')) d.details = text(b.details, 4000);
    if (has('kind')) d.kind = oneOf(b.kind, TASK_KINDS, 'General');
    if (has('priority')) d.priority = oneOf(b.priority, PRIORITIES, 'Normal');
    if (has('propertyId')) d.propertyId = text(b.propertyId, 40);
    if (has('vendorId')) d.vendorId = text(b.vendorId, 40);
    if (has('requestedFor')) d.requestedFor = text(b.requestedFor, 120);
    if (has('due')) d.due = dateStr(b.due, 'Due date');
    if (has('remindDays')) d.remindDays = Math.min(30, Math.max(0, Math.round(Number(b.remindDays) || 0)));
    if (has('estCost')) d.estCost = money(b.estCost, 'Estimated cost');
    return d;
  }

  async create(user: AuthUser, b: any) {
    await need(this.perms, user, 'tasks', 'write');
    const data = this.fields({ ...b, title: b?.title ?? '' });
    data.assignee = await this.assigneeName(b?.assignee);
    data.requestedBy = user.name;
    data.log = [{ at: new Date().toISOString(), by: user.name, text: `Raised and assigned to ${data.assignee}` }];
    const t = await this.db.task.create({ data });
    await this.assigned(t, user);
    return t;
  }

  async update(user: AuthUser, id: string, b: any) {
    await need(this.perms, user, 'tasks', 'write');
    const before = await this.one(id);
    const data = this.fields(b);
    const trail: string[] = [];
    const reassigned = b?.assignee !== undefined && b.assignee !== before.assignee;
    if (reassigned) {
      data.assignee = await this.assigneeName(b.assignee);
      trail.push(`Reassigned from ${before.assignee || 'nobody'} to ${data.assignee}`);
    }
    if (b?.status !== undefined && b.status !== before.status) {
      data.status = oneOf(b.status, TASK_STATUSES, before.status);
      trail.push(`Status: ${before.status} → ${data.status}`);
      data.completedAt = data.status === 'Done' ? new Date() : null;
      data.completedBy = data.status === 'Done' ? user.name : '';
    }
    if (data.due !== undefined && data.due !== before.due) trail.push(`Due date: ${before.due || 'none'} → ${data.due || 'none'}`);
    if (trail.length) data.log = [...(Array.isArray(before.log) ? before.log : []), ...trail.map((x) => ({ at: new Date().toISOString(), by: user.name, text: x }))];
    const t = await this.db.task.update({ where: { id }, data });
    if (reassigned) await this.assigned(t, user);
    else if (data.status) {
      await this.notify.send(this.others(t, user), { kind: 'update', title: `${t.status}: ${t.title}`, body: `${user.name} changed the status.`, link: `/tasks/${t.id}` });
    }
    void this.google.touch([t.assignee, before.assignee]);
    return t;
  }

  /** A follow-up note on the task's trail. */
  async comment(user: AuthUser, id: string, note: unknown) {
    await need(this.perms, user, 'tasks', 'write');
    const t = await this.one(id);
    const body = text(note, 1000);
    if (!body) throw new BadRequestException('Write the follow-up note first.');
    const log = [...(Array.isArray(t.log) ? t.log : []), { at: new Date().toISOString(), by: user.name, text: body, note: true }];
    const saved = await this.db.task.update({ where: { id }, data: { log } });
    await this.notify.send(this.others(t, user), { kind: 'update', title: `Follow-up on: ${t.title}`, body: `${user.name}: ${body}`, link: `/tasks/${t.id}` });
    return saved;
  }

  async remove(user: AuthUser, id: string) {
    await need(this.perms, user, 'tasks', 'write');
    const t = await this.one(id);
    if (t.requestedBy !== user.name && !['Owner', 'Admin'].includes(user.role)) throw new ForbiddenException('Only the person who raised it, or an Owner/Admin, can delete a task.');
    if (await this.db.vendorBill.count({ where: { taskId: id } })) throw new BadRequestException('This task has vendor bills. Cancel it instead of deleting.');
    for (const f of await this.db.fileRecord.findMany({ where: { scope: 'task:' + id } })) { await this.db.fileRecord.delete({ where: { id: f.id } }); await removeFile(f.path); }
    await this.db.task.delete({ where: { id } });
    void this.google.drop(t);
    return { ok: true };
  }

  private others(t: any, user: AuthUser): string[] { return [t.requestedBy, t.assignee].filter((n: string) => n && n !== user.name); }

  private async assigned(t: any, user: AuthUser) {
    if (t.assignee !== user.name) {
      await this.notify.send([t.assignee], {
        kind: 'assigned', title: `New work assigned: ${t.title}`,
        body: `${user.name} assigned you a ${String(t.kind).toLowerCase()} task${t.due ? ', due ' + t.due : ''}.`, link: `/tasks/${t.id}`,
      });
    }
    void this.google.touch([t.assignee]);
  }
}
