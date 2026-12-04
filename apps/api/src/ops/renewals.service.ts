// RenewalsService — every rent agreement with an end date: leases closed through a CRM deal, plus agreements typed in by hand.
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionsService } from '../auth/permissions.service';
import { AuthUser } from '../auth/auth.decorators';
import { dateStr, daysBetween, money, need, oneOf, text, todayIST } from './ops.util';

export interface Lease {
  source: 'deal' | 'manual';
  id: string; // deal id or agreement id
  propertyId: string;
  property: string;
  tenantName: string; tenantPhone: string;
  ownerName: string; ownerPhone: string;
  startDate: string; endDate: string;
  rent: number | null; // rupees a month
  remindDays: number[];
  notifyTeam: boolean;
  handledBy: string;
  notes: string;
  daysLeft: number;
}

const steps = (v: unknown, fallback: number[]) => {
  const list = Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 365) : [];
  return list.length ? [...new Set(list)].sort((a, b) => b - a) : fallback;
};

@Injectable()
export class RenewalsService {
  constructor(private prisma: PrismaService, private perms: PermissionsService) {}
  private get db(): any { return this.prisma; }

  /** Unmasked list — only for the reminder sweep and for list(), which masks it. */
  async all(today = todayIST()): Promise<Lease[]> {
    const [deals, manual, props, prospects] = await Promise.all([
      this.db.deal.findMany({ where: { kind: 'rent', stage: 'closed_won' } }),
      this.db.agreement.findMany({ where: { status: 'Active' } }),
      this.db.property.findMany(),
      this.db.prospect.findMany(),
    ]);
    const prop = new Map<string, any>(props.map((p: any) => [p.id, p]));
    const pros = new Map<string, any>(prospects.map((p: any) => [p.id, p]));
    const label = (id: string) => { const p = prop.get(id); return p ? `${p.id} · ${p.title}` : id; };
    const out: Lease[] = [];
    for (const d of deals) {
      const x: any = d.data || {};
      if (!x.leaseEnd) continue;
      const p = prop.get(d.prop);
      const t = pros.get(d.cid);
      out.push({
        source: 'deal', id: d.id, propertyId: d.prop, property: label(d.prop),
        tenantName: t?.name || '', tenantPhone: t?.phone || '',
        ownerName: p?.owner || '', ownerPhone: p?.data?.ownerPhone || p?.data?.form?.owner?.mobile || '',
        startDate: x.leaseStart || '', endDate: x.leaseEnd, rent: d.close ? Math.round(d.close * 1000) : null, // deal.close is in thousands
        remindDays: steps(x.rem?.days, [60, 30]), notifyTeam: x.rem?.to?.team !== false, handledBy: d.closedBy || d.openedBy || '', notes: '',
        daysLeft: daysBetween(today, x.leaseEnd),
      });
    }
    for (const a of manual) {
      out.push({
        source: 'manual', id: a.id, propertyId: a.propertyId, property: a.propertyId ? label(a.propertyId) : 'Property not in inventory',
        tenantName: a.tenantName, tenantPhone: a.tenantPhone, ownerName: a.ownerName, ownerPhone: a.ownerPhone,
        startDate: a.startDate, endDate: a.endDate, rent: a.rent, remindDays: steps(a.remindDays, [60, 30, 7]), notifyTeam: true,
        handledBy: a.createdBy, notes: a.notes, daysLeft: daysBetween(today, a.endDate),
      });
    }
    return out.sort((a, b) => a.endDate.localeCompare(b.endDate));
  }

  async list(user: AuthUser) {
    if ((await this.perms.level(user, 'deals')) === 'none') return [];
    const rows = await this.all();
    if (await this.perms.canSeeNumbers(user)) return rows;
    const mask = (s: string) => (s ? '••••••' + String(s).slice(-3) : '');
    return rows.map((r) => ({ ...r, tenantPhone: mask(r.tenantPhone), ownerPhone: mask(r.ownerPhone) }));
  }

  private fields(b: any, existing?: any) {
    const d: any = {};
    const has = (k: string) => b && b[k] !== undefined;
    if (has('propertyId')) d.propertyId = text(b.propertyId, 40);
    if (has('tenantName')) { d.tenantName = text(b.tenantName, 120); if (!d.tenantName) throw new BadRequestException('Enter the tenant’s name.'); }
    if (has('ownerName')) d.ownerName = text(b.ownerName, 120);
    for (const k of ['tenantPhone', 'ownerPhone'] as const) if (has(k) && !(existing && String(b[k]).includes('•'))) d[k] = text(b[k], 40);
    if (has('startDate')) d.startDate = dateStr(b.startDate, 'Start date');
    if (has('endDate')) { d.endDate = dateStr(b.endDate, 'End date'); if (!d.endDate) throw new BadRequestException('Enter the agreement end date.'); }
    if (has('rent')) d.rent = money(b.rent, 'Rent');
    if (has('remindDays')) d.remindDays = steps(b.remindDays, [60, 30, 7]);
    if (has('notes')) d.notes = text(b.notes, 1000);
    if (has('status')) d.status = oneOf(b.status, ['Active', 'Closed'] as const, 'Active');
    const start = d.startDate ?? existing?.startDate;
    const end = d.endDate ?? existing?.endDate;
    if (start && end && end < start) throw new BadRequestException('The end date is before the start date.');
    return d;
  }

  async save(user: AuthUser, b: any, id?: string) {
    await need(this.perms, user, 'deals', 'write');
    if (!id) return this.db.agreement.create({ data: { ...this.fields({ ...b, tenantName: b?.tenantName ?? '', endDate: b?.endDate ?? '' }), createdBy: user.name } });
    const a = await this.db.agreement.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Agreement not found.');
    return this.db.agreement.update({ where: { id }, data: this.fields(b, a) });
  }

  async remove(user: AuthUser, id: string) {
    await need(this.perms, user, 'deals', 'write');
    await this.db.agreement.delete({ where: { id } });
    return { ok: true };
  }
}
