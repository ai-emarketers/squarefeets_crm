// Two rules that protect the inventory:
//  1) a property cannot be committed to two buyers (no double selling);
//  2) when a sale deal closes, the buyer becomes the owner and the previous owner is kept as history.
import { BadRequestException } from '@nestjs/common';
import { todayIST } from '../ops/ops.util';

/** Terms are agreed or money has moved, and the deal is not finished yet. */
export const COMMITTED = ['agreed', 'token_paid', 'agreement', 'registration'];

/** The other deal that blocks `me` from moving forward, if any. */
export function findConflict(others: any[], me: { id: string; kind: string; opened: string }, today = todayIST()) {
  return others.find((o) => {
    if (o.id === me.id) return false;
    if (COMMITTED.includes(o.stage)) return true;
    if (o.stage !== 'closed_won' || o.kind !== me.kind) return false;
    // A finished deal only blocks competitors that were opened before it closed (a later resale / re-let is fine).
    const x = o.data || {};
    if (o.kind === 'rent' && x.leaseEnd && x.leaseEnd < today) return false;
    return !!x.closedOn && me.opened <= x.closedOn;
  });
}

/** Throws when this change would commit a property that is already committed to someone else. */
export async function assertNotDoubleSold(db: any, before: any | null, body: any) {
  const stage = body?.stage ?? before?.stage;
  const prop = body?.prop ?? before?.prop;
  if (!prop || !(COMMITTED.includes(stage) || stage === 'closed_won')) return;
  // no new commitment: same stage, or moving between committed stages
  if (before && before.prop === prop && (before.stage === stage || (stage !== 'closed_won' && COMMITTED.includes(before.stage)))) return;
  const others = (await db.deal?.findMany({ where: { prop } })) || [];
  const me = { id: body?.id ?? before?.id ?? '', kind: body?.kind ?? before?.kind ?? 'sale', opened: body?.created || before?.data?.created || todayIST() };
  const clash = findConflict(others, me);
  if (clash) {
    throw new BadRequestException(`${prop} is already ${clash.stage === 'closed_won' ? 'closed' : 'committed'} under ${clash.id}. Mark that deal Lost before moving this one ahead.`);
  }
}

const bare = (p: string) => String(p || '').replace(/^\+91\s*/, '').trim();

/** Make the buyer of a closed sale the property's owner. Runs once per deal; returns true when it did something. */
export async function transferOwnership(db: any, deal: any, by: string): Promise<boolean> {
  if (!db.ownershipTransfer || deal?.kind !== 'sale' || deal?.stage !== 'closed_won') return false;
  if (await db.ownershipTransfer.findUnique({ where: { dealId: deal.id } })) return false;
  const [p, buyer] = await Promise.all([db.property.findUnique({ where: { id: deal.prop } }), db.prospect.findUnique({ where: { id: deal.cid } })]);
  if (!p || !buyer) return false;
  const data: any = p.data || {};
  const form: any = data.form;
  const x: any = deal.data || {};
  const t = await db.ownershipTransfer.create({
    data: {
      propertyId: p.id, dealId: deal.id, fromName: p.owner || '', fromPhone: data.ownerPhone || form?.owner?.mobile || '',
      toName: buyer.name, toPhone: buyer.phone || '', toProspectId: buyer.id, price: deal.close ?? deal.bid ?? deal.ask ?? null,
      soldOn: x.closedOn || todayIST(), by,
    },
  });
  const owner = { name: buyer.name, mobile: bare(buyer.phone), waSame: true, wa: '', email: buyer.email || '' };
  await db.property.update({
    where: { id: p.id },
    data: {
      owner: buyer.name, source: 'Owner', status: 'Sold',
      // ownerSince lets PropertiesService recognise copies loaded before the sale
      data: { ...data, ownerSince: t.id, ownerPhone: buyer.phone || '', sources: ['owner'], ...(form ? { form: { ...form, owner, src: { owner: true, broker: false, portal: false } } } : {}) },
    },
  });
  // brokerage screens bill the seller, who is no longer the property's owner
  await db.deal.update({ where: { id: deal.id }, data: { data: { ...x, sellerName: x.sellerName || p.owner || '' } } });
  return true;
}

/** A browser still holding the pre-sale copy of a property must not hand it back to the old owner. */
export async function keepSoldOwner(db: any, before: any, body: any) {
  const d: any = before?.data;
  if (!d?.ownerSince || body?.ownerSince === d.ownerSince) return body;
  const form = d.form ? { ...(body.form || d.form), owner: d.form.owner, src: d.form.src } : body.form;
  return { ...body, owner: before.owner, source: before.source, status: before.status, ownerPhone: d.ownerPhone, ownerSince: d.ownerSince, sources: d.sources, ...(form ? { form } : {}) };
}
