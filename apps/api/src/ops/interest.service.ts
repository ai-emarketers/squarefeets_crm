// InterestService — who each property has been offered to and how far the talks are, so it is not sold twice.
// The list combines hand-kept entries, deals and visits for the property.
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionsService } from '../auth/permissions.service';
import { AuthUser } from '../auth/auth.decorators';
import { need, oneOf, text } from './ops.util';

export const INTEREST_STAGES = ['Offered', 'Interested', 'In discussion', 'Negotiating', 'Dropped'] as const;

/** Record "offered to" after a property is shared with a prospect or lead. Never throws: sharing must not fail because of it. */
export async function recordOffered(db: any, x: { propertyIds: string[]; clientId: string; name: string; by: string; via: string }) {
  if (!db.propertyInterest) return;
  for (const propertyId of x.propertyIds) {
    try {
      const found = await db.propertyInterest.findFirst({ where: { propertyId, prospectId: x.clientId } });
      if (!found) await db.propertyInterest.create({ data: { propertyId, prospectId: x.clientId, name: x.name, stage: 'Offered', note: `Shared by ${x.via}`, by: x.by } });
      else if (found.stage === 'Dropped') await db.propertyInterest.update({ where: { id: found.id }, data: { stage: 'Offered', note: `Shared again by ${x.via}`, by: x.by } });
    } catch (e: any) { console.error('[interest] not recorded:', e?.message); }
  }
}

const DEAL_STAGE: Record<string, string> = { negotiation: 'Negotiating', agreed: 'Terms agreed', token_paid: 'Token received', agreement: 'Agreement signed', registration: 'Registration', closed_won: 'Closed', lost: 'Dropped' };

@Injectable()
export class InterestService {
  constructor(private prisma: PrismaService, private perms: PermissionsService) {}
  private get db(): any { return this.prisma; }

  /** Entries, deal and visit rows per property, and ownership history. Names are hidden from roles without access to prospects. */
  async state(user: AuthUser) {
    if ((await this.perms.level(user, 'properties')) === 'none') return { interests: [], transfers: [] };
    const [interests, deals, visits, prospects, transfers] = await Promise.all([
      this.db.propertyInterest.findMany({ orderBy: { updatedAt: 'desc' } }),
      this.db.deal.findMany(),
      this.db.visit.findMany(),
      this.db.prospect.findMany(),
      this.db.ownershipTransfer.findMany({ orderBy: { createdAt: 'desc' } }),
    ]);
    const named = (await this.perms.level(user, 'prospects')) !== 'none';
    const pros = new Map<string, string>(prospects.map((p: any) => [p.id, p.name]));
    const who = (name: string) => (named ? name : 'A prospect (name restricted)');
    const rows: any[] = interests.map((i: any) => ({ id: i.id, source: 'entry', propertyId: i.propertyId, prospectId: i.prospectId, name: who(i.name), stage: i.stage, note: named ? i.note : '', by: i.by, at: i.updatedAt }));
    for (const d of deals) rows.push({ id: d.id, source: 'deal', propertyId: d.prop, prospectId: d.cid, name: who(pros.get(d.cid) || d.cid), stage: DEAL_STAGE[d.stage] || d.stage, note: d.id, by: d.openedBy, at: d.updatedAt });
    for (const v of visits) if (v.status !== 'Cancelled') rows.push({ id: v.id, source: 'visit', propertyId: v.prop, prospectId: v.cid, name: who(pros.get(v.cid) || v.cid), stage: v.status === 'Completed' ? 'Visited' : 'Visit planned', note: `${v.id} · ${v.date}`, by: v.agent, at: v.updatedAt });
    const see = await this.perms.canSeeNumbers(user);
    const mask = (s: string) => (see || !s ? s : '••••••' + s.slice(-3));
    return { interests: rows, transfers: transfers.map((t: any) => ({ ...t, fromPhone: mask(t.fromPhone), toPhone: mask(t.toPhone) })) };
  }

  async save(user: AuthUser, b: any, id?: string) {
    await need(this.perms, user, 'properties', 'write');
    if (id) {
      const row = await this.db.propertyInterest.findUnique({ where: { id } });
      if (!row) throw new NotFoundException('Entry not found.');
      return this.db.propertyInterest.update({ where: { id }, data: { stage: oneOf(b?.stage, INTEREST_STAGES, row.stage), ...(b?.note !== undefined ? { note: text(b.note, 500) } : {}), by: user.name } });
    }
    const propertyId = text(b?.propertyId, 40);
    if (!propertyId || !(await this.db.property.findUnique({ where: { id: propertyId } }))) throw new BadRequestException('Property not found.');
    const prospectId = text(b.prospectId, 40);
    const pros = prospectId ? await this.db.prospect.findUnique({ where: { id: prospectId } }) : null;
    const name = pros?.name || text(b.name, 120);
    if (!name) throw new BadRequestException('Choose a prospect or type a name.');
    const data = { stage: oneOf(b.stage, INTEREST_STAGES, 'Offered'), note: text(b.note, 500), by: user.name };
    const found = pros ? await this.db.propertyInterest.findFirst({ where: { propertyId, prospectId } }) : null;
    return found ? this.db.propertyInterest.update({ where: { id: found.id }, data }) : this.db.propertyInterest.create({ data: { propertyId, prospectId: pros ? prospectId : '', name, ...data } });
  }

  async remove(user: AuthUser, id: string) {
    await need(this.perms, user, 'properties', 'write');
    await this.db.propertyInterest.delete({ where: { id } });
    return { ok: true };
  }
}
