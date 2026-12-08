// ops-screens.ts — Tasks & maintenance, Vendors & bills, Renewals, property discussion list, owner history and
// notifications. Installed by crm-engine.ts, which passes in its helpers. Data comes from /api/ops and is kept in
// S.ops (never part of the /sync diff); every change goes straight to the server and the data is read again.

type Any = any;

const KINDS = ['General', 'Repair', 'Maintenance', 'Follow-up', 'Documentation', 'Other'];
const PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'];
const INTEREST = ['Offered', 'Interested', 'In discussion', 'Negotiating', 'Dropped'];
const COMMITTED = ['agreed', 'token_paid', 'agreement', 'registration'];

/** The other deal that blocks `me` from moving forward (same rule as the server's deals/deal-rules.ts). */
export function findConflict(deals: Any[], me: Any, today: string) {
  return deals.find((o) => {
    if (o.id === me.id || o.prop !== me.prop) return false;
    if (COMMITTED.includes(o.stage)) return true;
    if (o.stage !== 'closed_won' || o.kind !== me.kind) return false;
    if (o.kind === 'rent' && o.leaseEnd && o.leaseEnd < today) return false;
    return !!o.closedOn && (me.created || today) <= o.closedOn;
  });
}

const TRADES = ['Plumbing', 'Electrical', 'Carpentry', 'Painting', 'Civil work', 'Cleaning', 'Pest control', 'AC / appliances', 'Interior', 'Security', 'Legal', 'Movers'];
const VENDOR_KEYS = ['name', 'kind', 'trade', 'phone', 'phone2', 'email', 'gstin', 'address', 'notes', 'payee', 'bankName', 'account', 'ifsc', 'upi'];

export function installOps(c: Any) {
  const { docPanel, S, ADAPTER, ACTS, esc, ico, btn, card, page, fld, badge, kv, empty, seg, tabsBar, inr, dateTxt, iso, today, propById, propLabel, canR, canW, toast, render, go } = c;
  const td = () => iso(today);
  S.ops = { loaded: false, error: '', tasks: [], vendors: [], bills: [], leases: [], interests: [], transfers: [], notifications: [], google: {} };
  S.f.opsWho = 'mine'; S.f.opsState = 'open'; S.f.opsDue = 'all';
  S.tab.opsKind = 'all'; S.tab.opsVen = 'bills';
  S.d.ops = {}; S.d.opsNote = '';
  let files: File[] = []; // chosen bill scans (kept outside S so a re-render does not lose them)
  let busy = false;

  async function load() {
    if (!ADAPTER.api) return;
    try { Object.assign(S.ops, await ADAPTER.api('/ops/state'), { loaded: true, error: '' }); } catch (e: Any) { S.ops.error = (e && e.message) || 'Could not load'; S.ops.loaded = true; }
    render();
  }

  /** Run a server change, read the data again, close the dialog. */
  async function send(path: string, method: string, body: Any, done?: string, keepOpen?: boolean): Promise<Any> {
    if (!ADAPTER.api || busy) return null;
    busy = true;
    try {
      const res = await ADAPTER.api('/ops/' + path, { method, ...(body ? { body } : {}) });
      if (!keepOpen) S.modal = null;
      await load();
      if (done) toast(done);
      return res || {};
    } catch (e: Any) { toast((e && e.message) || 'Could not save.'); return null; } finally { busy = false; }
  }

  /* ---------------- helpers ---------------- */
  const link = (href: string, label: string) => `<a href="#${href}" style="color:var(--p)">${esc(label)}</a>`;
  const propRef = (id: string) => { if (!id) return '—'; const p = propById(id); return p ? link('/properties/' + id, propLabel(p)) : esc(id); };
  const vendorName = (id: string) => (S.ops.vendors.find((v: Any) => v.id === id) || {}).name || '';
  const members = () => S.team.filter((t: Any) => !['Disabled', 'Inactive'].includes(t.status)).map((t: Any) => t.name);
  const propOpts = () => [['', '— none —']].concat(S.props.map((p: Any) => [p.id, propLabel(p)]));
  const waNumber = (n: string) => { const s = String(n || ''); if (s.includes('•')) return ''; const d = s.replace(/\D/g, ''); return d.length === 10 ? '91' + d : d.length > 10 ? d : ''; };
  const waBtn = (phone: string, text: string, label: string) => { const n = waNumber(phone); return n ? `<a class="btn ghost sm" href="https://wa.me/${n}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">${ico('chat', 16)}${esc(label)}</a>` : ''; };
  const rupees = (n: number) => inr(Math.round(Number(n) || 0));
  const when = (s: Any) => { if (!s) return '—'; const d = new Date(s); return Number.isNaN(d.getTime()) ? esc(s) : dateTxt(iso(d)) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const isOpenTask = (t: Any) => !['Done', 'Cancelled'].includes(t.status);
  const late = (t: Any) => isOpenTask(t) && t.due && t.due < td();
  const stBadge = (s: string) => badge(s, s === 'Done' || s === 'Paid' ? 'ok' : s === 'Cancelled' || s === 'Dropped' ? '' : s === 'Overdue' ? 'err' : s === 'Waiting' || s === 'Part paid' || s === 'Unpaid' ? 'warn' : 'blue');
  const prBadge = (p: string) => (p === 'Urgent' ? badge(p, 'err') : p === 'High' ? badge(p, 'warn') : esc(p));
  const table = (heads: string[], rows: string) => `<div class="scroll-x"><table class="tbl"><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  const list = (items: string) => `<div class="list" style="margin:0 calc(var(--pad)*-1) calc(var(--pad)*-1)">${items}</div>`;
  const act = (name: string, id: string, label: string, o: Any = {}) => btn(label, { k: o.k === undefined ? 'ghost' : o.k, c: 'sm', i: o.i, a: `data-act="${name}" data-id="${esc(id)}"${o.v ? ` data-v="${esc(o.v)}"` : ''}` });
  const warnNote = (t: string, err?: boolean) => `<div class="note" style="background:var(--${err ? 'err' : 'warn'}-soft);border-color:var(--${err ? 'err' : 'warn-line'});color:var(--${err ? 'err' : 'warn'})">${ico('info', 18)}<div>${t}</div></div>`;
  const waiting = (title: string) => page(title, '', '', card(`<div class="sub">${S.ops.error ? esc(S.ops.error) : 'Loading…'}</div>${S.ops.error ? `<div>${act('opsReload', '', 'Try again')}</div>` : ''}`));

  /* ---------------- tasks ---------------- */
  function tasksView(id?: string) {
    if (!S.ops.loaded) return waiting('Tasks & maintenance');
    if (id) return taskDetail(id);
    const O = S.ops; const me = S.me; const kind = S.tab.opsKind;
    const rows = O.tasks.filter((t: Any) => (S.f.opsWho === 'all' || (S.f.opsWho === 'mine' ? t.assignee === me : t.requestedBy === me)) && (S.f.opsState === 'all' || (S.f.opsState === 'open' ? isOpenTask(t) : !isOpenTask(t))) && (kind === 'all' || t.kind === kind))
      .sort((a: Any, b: Any) => String(a.due || '9999').localeCompare(String(b.due || '9999')));
    const mine = O.tasks.filter((t: Any) => t.assignee === me && isOpenTask(t)).length; const od = O.tasks.filter(late).length;
    const g = O.google || {};
    // Google Tasks is switched off for now. To bring its buttons back, set GOOGLE_ON to true.
    const GOOGLE_ON: boolean = false;
    const gBtns = !GOOGLE_ON || !g.configured ? '' : g.connected ? act('opsGoogleSync', '', 'Sync Google Tasks', { k: 'sec' }) + act('opsGoogleOff', '', 'Disconnect Google', { k: 'sec' }) : act('opsGoogleOn', '', 'Connect Google Tasks', { k: 'sec' });
    const body = rows.length ? table(['Task', 'Property', 'Assigned to', 'Raised by', 'Due', 'Priority', 'Status'], rows.map((t: Any) => `<tr class="lnk" data-href="#/tasks/${t.id}"><td><b>${esc(t.title)}</b><div class="sub" style="font-size:12px">${esc(t.kind)}${t.vendorId ? ' · ' + esc(vendorName(t.vendorId)) : ''}</div></td><td>${t.propertyId ? esc(t.propertyId) : '—'}</td><td>${esc(t.assignee)}</td><td>${esc(t.requestedBy)}</td><td>${t.due ? esc(dateTxt(t.due)) : '—'} ${late(t) ? badge('Overdue', 'err') : ''}</td><td>${prBadge(t.priority)}</td><td>${stBadge(t.status)}</td></tr>`).join(''))
      : empty('No tasks here', 'Raise a request, assign it to a team member and follow it up until it is done.');
    return page('Tasks & maintenance', `${mine} open for you · ${od} overdue${g.connected ? ' · Google Tasks connected' + (g.lastError ? ' (last sync failed: ' + esc(g.lastError) + ')' : '') : ''}`,
      gBtns + (canW('tasks') ? btn('New task', { i: 'plus', a: 'data-act="opsTaskNew"' }) : ''),
      `<div class="head">${seg([['mine', 'My tasks'], ['raised', 'Raised by me'], ['all', 'All']], S.f.opsWho, 'opsWho')}${seg([['open', 'Open'], ['done', 'Closed'], ['all', 'All']], S.f.opsState, 'opsState')}${fld('', 'tab.opsKind', { opts: [['all', 'All types']].concat(KINDS.map((k) => [k, k])), rer: 1, aria: 'Type', style: 'min-width:0;flex:none' })}</div>${card(body)}`);
  }

  function taskDetail(id: string) {
    const t = S.ops.tasks.find((x: Any) => x.id === id);
    if (!t) return page('Task not found', '', '', card(btn('Back to tasks', { href: '#/tasks' })));
    const w = canW('tasks'); const bills = S.ops.bills.filter((b: Any) => b.taskId === id);
    const who = S.team.find((m: Any) => m.name === t.assignee) || {};
    const moves = !w ? '' : isOpenTask(t)
      ? (t.status !== 'In progress' ? act('opsTaskStatus', id, 'Start', { v: 'In progress' }) : '') + (t.status !== 'Waiting' ? act('opsTaskStatus', id, 'Waiting', { v: 'Waiting', k: 'sec' }) : '') + act('opsTaskStatus', id, 'Mark done', { v: 'Done', k: '', i: 'check' }) + act('opsTaskStatus', id, 'Cancel task', { v: 'Cancelled', k: 'danger' })
      : act('opsTaskStatus', id, 'Reopen', { v: 'Open' });
    const rows = [['Type', esc(t.kind)], ['Status', stBadge(t.status) + (late(t) ? ' ' + badge('Overdue', 'err') : '')], ['Priority', prBadge(t.priority)], ['Assigned to', esc(t.assignee)], ['Raised by', esc(t.requestedBy) + ' · ' + when(t.createdAt)], ['Requested for', esc(t.requestedFor || '—')], ['Property', propRef(t.propertyId)], ['Vendor / contractor', esc(vendorName(t.vendorId) || '—')], ['Due', t.due ? esc(dateTxt(t.due)) + ` <span class="sub">· reminder ${t.remindDays} day(s) before</span>` : '—'], ['Estimated cost', t.estCost != null ? rupees(t.estCost) : '—']];
    if (t.completedAt) rows.push(['Completed', esc(t.completedBy) + ' · ' + when(t.completedAt)]);
    const trail = (t.log || []).slice().reverse().map((l: Any) => `<div class="li" style="min-height:44px"><div class="grow"><${l.note ? 'b' : 'span'}>${esc(l.text)}</${l.note ? 'b' : 'span'}><div class="sub" style="font-size:12px">${esc(l.by)} · ${when(l.at)}</div></div></div>`).join('');
    const ping = t.assignee !== S.me ? waBtn(who.phone || who.corp, `Task for you: ${t.title}${t.due ? ' (due ' + t.due + ')' : ''}\n${location.origin}/tasks/${t.id}`, 'WhatsApp ' + t.assignee) : '';
    return page(esc(t.title), 'Task · ' + esc(t.kind), (w ? btn('Edit', { i: 'edit', k: 'ghost', a: `data-act="opsTaskEdit" data-id="${id}"` }) + btn('Delete', { k: 'danger', a: `data-act="opsTaskDel" data-id="${id}"` }) : ''),
      `<div class="grid2"><div class="stack">${card(`<div class="head">${moves}<div class="grow"></div>${ping}</div>${kv(rows)}${t.details ? `<div style="white-space:pre-wrap">${esc(t.details)}</div>` : ''}`)}
      ${canR('vendors') ? card(`<div class="head"><h2>Bills for this work</h2><div class="grow"></div>${canW('vendors') ? act('opsBillNew', id, 'Add bill', { i: 'plus' }) : ''}</div>${bills.length ? list(bills.map((b: Any) => `<div class="li"><div class="grow"><b>${esc(vendorName(b.vendorId))} · ${rupees(b.amount)}</b><div class="sub">${esc(b.number || 'No bill number')} · ${esc(dateTxt(b.billDate))}</div></div>${stBadge(b.status)}${act('opsBillOpen', b.id, 'Open')}</div>`).join('')) : '<div class="sub">No bills yet.</div>'}`) : ''}</div>
      <div class="stack">${card(`<h2>Follow-up trail</h2>${w ? `<div class="head"><div class="inp grow"><input id="f_d_opsNote" data-f="d.opsNote" value="${esc(S.d.opsNote)}" placeholder="Add a follow-up note…" aria-label="Follow-up note"></div>${act('opsTaskNote', id, 'Add')}</div>` : ''}${list(trail || '<div class="li sub">Nothing yet.</div>')}`)}${card(docPanel('task:' + id))}</div></div>`);
  }

  /* ---------------- vendors & bills ---------------- */
  function vendorsView() {
    if (!S.ops.loaded) return waiting('Vendors & bills');
    const O = S.ops; const w = canW('vendors'); const tab = S.tab.opsVen;
    const sum = (f: (b: Any) => number) => O.bills.reduce((a: number, b: Any) => a + f(b), 0);
    const over = O.bills.filter((b: Any) => b.status === 'Overdue').length;
    const bills = O.bills.length ? table(['Vendor', 'Bill', 'Amount', 'Paid', 'Balance', 'Due', 'Status', ''], O.bills.map((b: Any) => `<tr><td><b>${esc(vendorName(b.vendorId))}</b></td><td>${esc(b.number || '—')}<div class="sub" style="font-size:12px">${esc(dateTxt(b.billDate))}${b.propertyId ? ' · ' + esc(b.propertyId) : ''}${b.files.length ? ' · ' + b.files.length + ' file(s)' : ''}</div></td><td>${rupees(b.amount)}</td><td>${rupees(b.paid)}</td><td><b>${rupees(b.balance)}</b></td><td>${b.dueDate ? esc(dateTxt(b.dueDate)) : '—'}</td><td>${stBadge(b.status)}</td><td style="white-space:nowrap;text-align:right">${act('opsBillOpen', b.id, 'Open')}${w && b.balance > 0 ? ' ' + act('opsPayNew', b.id, 'Pay') : ''}</td></tr>`).join(''))
      : empty('No bills yet', 'Add the vendor first, then record each bill with its scan and payments.');
    const vendors = O.vendors.length ? table(['Name', 'Type', 'Trade', 'Bills', 'Pending', ''], O.vendors.map((v: Any) => { const mine = O.bills.filter((b: Any) => b.vendorId === v.id); return `<tr><td><b>${esc(v.name)}</b> ${v.active ? '' : badge('Inactive')}</td><td>${esc(v.kind)}</td><td>${esc(v.trade || '—')}</td><td>${mine.length}</td><td>${rupees(mine.reduce((a: number, b: Any) => a + b.balance, 0))}</td><td style="white-space:nowrap;text-align:right">${w ? act('opsVendorEdit', v.id, 'Edit') + ' ' + act('opsVendorDel', v.id, 'Delete', { k: 'danger' }) : ''}</td></tr>`; }).join(''))
      : empty('No vendors yet', 'Add contractors, electricians, plumbers and other suppliers.');
    return page('Vendors & bills', `Billed ${rupees(sum((b) => b.amount))} · paid ${rupees(sum((b) => b.paid))} · pending ${rupees(sum((b) => b.balance))}${over ? ' · ' + over + ' overdue' : ''}`,
      w ? btn('Add vendor', { k: 'sec', a: 'data-act="opsVendorNew"' }) + btn('Add bill', { i: 'plus', a: 'data-act="opsBillNew"' }) : '',
      card(tabsBar('opsVen', [['bills', 'Bills (' + O.bills.length + ')'], ['vendors', 'Vendors (' + O.vendors.length + ')']], tab) + (tab === 'bills' ? bills : vendors)));
  }

  /* ---------------- renewals ---------------- */
  function renewalsView() {
    if (!S.ops.loaded) return waiting('Rent renewals');
    const f = S.f.opsDue; const w = canW('deals');
    const rows = S.ops.leases.filter((l: Any) => f === 'all' || (f === 'soon' ? l.daysLeft >= 0 && l.daysLeft <= 60 : l.daysLeft < 0));
    const left = (l: Any) => (l.daysLeft < 0 ? badge('Expired ' + -l.daysLeft + 'd ago', 'err') : badge(l.daysLeft + ' days left', l.daysLeft <= 30 ? 'err' : l.daysLeft <= 60 ? 'warn' : 'ok'));
    const msg = (name: string, l: Any) => `Hello ${name}, the rent agreement for ${l.property} ${l.daysLeft < 0 ? 'ended' : 'ends'} on ${dateTxt(l.endDate)}. Please let us know about renewal. - ${S.org.name}`;
    const body = rows.length ? table(['Property', 'Tenant', 'Owner', 'Ends', 'Rent / month', 'Handled by', ''], rows.map((l: Any) => `<tr><td>${l.propertyId && propById(l.propertyId) ? link('/properties/' + l.propertyId, l.property) : esc(l.property)}</td><td>${esc(l.tenantName || '—')}</td><td>${esc(l.ownerName || '—')}</td><td>${esc(dateTxt(l.endDate))}<div>${left(l)}</div></td><td>${l.rent ? rupees(l.rent) : '—'}</td><td>${esc(l.handledBy || '—')}</td><td style="text-align:right"><div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${waBtn(l.tenantPhone, msg(l.tenantName, l), 'Tenant')}${waBtn(l.ownerPhone, msg(l.ownerName, l), 'Owner')}${l.source === 'deal' ? btn('Open deal', { k: 'sec', c: 'sm', href: '#/deals/' + l.id }) : w ? act('opsAgrEdit', l.id, 'Edit') + act('opsAgrClose', l.id, 'Close', { k: 'sec' }) : ''}</div></td></tr>`).join(''))
      : empty('Nothing to show', 'Rent deals closed in the CRM appear here by themselves. Add older agreements by hand.');
    return page('Rent renewals', 'The team is reminded before each agreement ends. WhatsApp messages to tenant or owner are sent by you.', w ? btn('Add agreement', { i: 'plus', a: 'data-act="opsAgrNew"' }) : '',
      `<div class="head">${seg([['all', 'All'], ['soon', 'Next 60 days'], ['expired', 'Expired']], f, 'opsDue')}</div>${card(body)}`);
  }

  /* ---------------- property: discussions, owners, tasks ---------------- */
  const dealsOn = (pid: string) => S.deals.filter((d: Any) => d.prop === pid);
  /** A deal that already ties the property up (terms agreed or beyond, or a running lease / completed sale). */
  const holding = (pid: string) => dealsOn(pid).find((d: Any) => COMMITTED.includes(d.stage)) || (() => { const p = propById(pid); if (!p || !['Sold', 'Rented/Leased'].includes(p.status)) return undefined; return dealsOn(pid).find((d: Any) => d.stage === 'closed_won'); })();
  /** Distinct parties the property is currently with (offered or further, not dropped). */
  const talks = (pid: string) => new Set(S.ops.interests.filter((i: Any) => i.propertyId === pid && !['Dropped', 'Closed'].includes(i.stage)).map((i: Any) => i.prospectId || i.name)).size;

  function propFlag(pid: string) {
    if (holding(pid) && !['Sold', 'Rented/Leased'].includes((propById(pid) || {}).status)) return ' ' + badge('Committed', 'err');
    const n = talks(pid); const p = propById(pid);
    return n && p && ['Available', 'On hold'].includes(p.status) ? ' ' + badge(n + ' in talks', 'warn') : '';
  }

  /** For a matched property: who else it is already with, and how far (for information; it can still be offered). */
  const FAR = ['Registration', 'Agreement signed', 'Token received', 'Terms agreed', 'Negotiating', 'In discussion', 'Interested', 'Visited', 'Visit planned', 'Offered'];
  function offeredTo(pid: string, who: Any) {
    const own = new Set([...who.reqs.map((r: Any) => r.cid), who.name].filter(Boolean)); const far = (i: Any) => { const n = FAR.indexOf(i.stage); return n < 0 ? FAR.length : n; };
    const best = new Map<string, Any>();
    for (const i of S.ops.interests) { if (i.propertyId !== pid || ['Dropped', 'Closed'].includes(i.stage) || own.has(i.prospectId) || own.has(i.name)) continue; const k = i.prospectId || i.name; const b = best.get(k); if (!b || far(i) < far(b)) best.set(k, i); }
    const rows = [...best.values()].sort((a, b) => far(a) - far(b)); if (!rows.length) return '';
    const line = (i: Any) => `<span class="off-li"><span>${S.prospects.some((x: Any) => x.id === i.prospectId) ? `<a href="#/prospects/${esc(i.prospectId)}">${esc(i.name)}</a>` : `<b>${esc(i.name)}</b>`}${i.by ? `<small>by ${esc(i.by)}</small>` : ''}</span>${stBadge(i.stage)}</span>`;
    return ` · <span class="off"><button type="button" data-act="offTip" aria-label="Already offered: see details">Already offered: ${esc(rows[0].name)} (${esc(rows[0].stage)})${rows.length > 1 ? ' +' + (rows.length - 1) + ' more' : ''}</button><span class="off-pop"><span class="off-box">${rows.map(line).join('')}</span></span></span>`;
  }

  /** Warning shown wherever the property is about to be offered or dealt again. */
  function propWarn(pid: string, dealId?: string) {
    const p = propById(pid); if (!p) return '';
    const h = holding(pid);
    if (h && h.id !== dealId) return warnNote(`<b>${esc(pid)} is already ${h.stage === 'closed_won' ? 'closed' : 'committed'}</b> under ${esc(h.id)}. Do not offer it to someone else.`, true);
    const others = new Set<string>(S.ops.interests.filter((i: Any) => i.propertyId === pid && !['Dropped', 'Closed', 'Offered', 'Visit planned'].includes(i.stage) && i.id !== dealId).map((i: Any) => i.name));
    const mine = dealId ? (S.deals.find((d: Any) => d.id === dealId) || {}).cid : '';
    if (mine) others.delete((S.prospects.find((x: Any) => x.id === mine) || {}).name);
    return others.size ? warnNote(`${esc(pid)} is also under discussion with ${[...others].slice(0, 3).map(esc).join(', ')}${others.size > 3 ? ' and others' : ''}.`) : '';
  }

  function propCards(p: Any) {
    if (!S.ops.loaded) return '';
    const w = canW('properties'); const pid = p.id;
    // one line per party: the most advanced record wins (deal > hand-kept entry > visit)
    const rank: Any = { deal: 3, entry: 2, visit: 1 };
    const by = new Map<string, Any>();
    for (const i of S.ops.interests.filter((x: Any) => x.propertyId === pid)) {
      const k = i.prospectId || i.name; const cur = by.get(k);
      const score = (x: Any) => (x.stage === 'Dropped' ? 0 : 10) + rank[x.source];
      if (!cur || score(i) > score(cur)) by.set(k, i);
    }
    const rows = [...by.values()].sort((a, b) => Number(a.stage === 'Dropped') - Number(b.stage === 'Dropped'));
    const items = rows.map((i) => `<div class="li"><div class="grow"><b>${i.prospectId && canR('prospects') ? link('/prospects/' + i.prospectId, i.name) : esc(i.name)}</b><div class="sub" style="font-size:12px">${i.source === 'deal' ? 'Deal ' + link('/deals/' + i.id, i.id) : i.source === 'visit' ? 'Visit ' + link('/visits/' + i.id, String(i.note)) : esc(i.note || 'Added by ' + i.by)}</div></div>${stBadge(i.stage)}${i.source === 'entry' && w ? act('opsIntEdit', i.id, 'Update') : ''}</div>`).join('');
    const offered = card(`<div class="head"><h2>Offered to / in discussion</h2><div class="grow"></div>${w ? act('opsIntNew', pid, 'Add', { i: 'plus' }) : ''}</div>${propWarn(pid)}${rows.length ? list(items) : '<div class="sub">Not offered to anyone yet.</div>'}`);
    const past = S.ops.transfers.filter((t: Any) => t.propertyId === pid);
    const owners = past.length ? card(`<h2>Previous owners</h2>${list(past.map((t: Any) => `<div class="li"><div class="grow"><b>${esc(t.fromName || 'Not recorded')}</b>${t.fromPhone ? ' <span class="sub">' + esc(t.fromPhone) + '</span>' : ''}<div class="sub" style="font-size:12px">Sold to ${esc(t.toName)} on ${esc(dateTxt(t.soldOn))}${t.price ? ' for ₹' + esc(t.price) + ' L' : ''} · ${link('/deals/' + t.dealId, t.dealId)}</div></div></div>`).join(''))}`) : '';
    const mineT = S.ops.tasks.filter((t: Any) => t.propertyId === pid);
    const tasks = canR('tasks') ? card(`<div class="head"><h2>Tasks &amp; maintenance</h2><div class="grow"></div>${canW('tasks') ? act('opsTaskNew', pid, 'Raise', { i: 'plus' }) : ''}</div>${mineT.length ? list(mineT.slice(0, 8).map((t: Any) => `<a class="li" href="#/tasks/${t.id}"><div class="grow"><b>${esc(t.title)}</b><div class="sub" style="font-size:12px">${esc(t.assignee)}${t.due ? ' · due ' + esc(dateTxt(t.due)) : ''}</div></div>${stBadge(t.status)}</a>`).join('')) : '<div class="sub">No requests for this property.</div>'}`) : '';
    return `<div class="grid2"><div class="stack">${offered}${owners}</div><div class="stack">${tasks}</div></div>`;
  }

  /** Conflict warning at the top of the share / send / agree / sold dialogs. */
  function modalWarn(m: Any) {
    if (m.t === 'share' || m.t === 'send') return String(m.ids || '').split(',').filter(Boolean).map((id: string) => propWarn(id)).join('');
    if (m.t === 'sold' || m.t === 'agree') { const d = S.deals.find((x: Any) => x.id === m.id); return d ? propWarn(d.prop, d.id) : ''; }
    return '';
  }

  /* ---------------- dialogs ---------------- */
  const row = (a: string, b: string) => `<div class="row">${a}${b}</div>`;
  const F = (k: string) => 'd.ops.' + k;
  /** A text box that suggests values while typing. */
  const suggest = (label: string, k: string, values: string[], ph = '') => `<label class="fld"><span class="l">${label}</span><div class="inp"><input id="f_ops_${k}" list="dl_ops_${k}" data-f="${F(k)}" value="${esc(S.d.ops[k] || '')}" placeholder="${esc(ph)}" autocomplete="off"></div><datalist id="dl_ops_${k}">${values.map((v) => `<option value="${esc(v)}"></option>`).join('')}</datalist></label>`;
  const propText = (p: Any) => [p.id, p.title, p.loc].filter(Boolean).join(' · ');
  const trades = () => [...new Set<string>([...TRADES, ...S.ops.vendors.map((v: Any) => v.trade).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
  /** Where to pay a vendor; only the details that are filled in. */
  function payTo(id: string) {
    const v = S.ops.vendors.find((x: Any) => x.id === id) || {};
    const rows = [['Beneficiary', v.payee], ['UPI ID', v.upi], ['Bank', v.bankName], ['Account number', v.account], ['IFSC', v.ifsc]].filter((x) => x[1]).map((x) => [x[0], esc(x[1])]);
    return rows.length ? '<h2>Pay to</h2>' + kv(rows) : '';
  }
  function modal(m: Any, wrap: Any, cancel: string): string | null {
    const save = (a: string, label = 'Save') => cancel + btn(label, { a: `data-act="${a}"` });
    switch (m.t) {
      case 'opsTask': return wrap(m.id ? 'Edit task' : 'New task', `<div class="even">${fld('What needs to be done', F('title'), { req: 1 })}
        ${fld('Type', F('kind'), { opts: KINDS })}${fld('Priority', F('priority'), { opts: PRIORITIES })}
        ${fld('Assign to', F('assignee'), { opts: members(), req: 1 })}${fld('Due date', F('due'), { type: 'date' })}
        ${suggest('Property', 'propText', S.props.map(propText), 'Type an ID, name or area')}${fld('Vendor / contractor', F('vendorId'), { opts: [['', '— none —']].concat(S.ops.vendors.filter((v: Any) => v.active).map((v: Any) => [v.id, v.name])) })}
        ${fld('Requested for (owner, tenant …)', F('requestedFor'))}${fld('Estimated cost', F('estCost'), { pre: '₹' })}
        ${fld('Remind this many days before due', F('remindDays'), { type: 'number' })}</div>${fld('Details', F('details'), { rows: 3 })}`, save('opsTaskSave', m.id ? 'Save' : 'Create & notify'));
      case 'opsVendor': return wrap(m.id ? 'Edit vendor' : 'Add vendor', `${row(fld('Name', F('name'), { req: 1 }), fld('Type', F('kind'), { opts: ['Vendor', 'Contractor'] }))}${row(suggest('Trade', 'trade', trades(), 'Choose, or type a new one'), fld('Email', F('email')))}${row(fld('Phone', F('phone')), fld('Second phone', F('phone2')))}${fld('Address', F('address'))}${fld('GSTIN (optional)', F('gstin'))}<h2>Payment details</h2>${row(fld('Beneficiary name', F('payee')), fld('UPI ID', F('upi'), { ph: 'name@bank' }))}${row(fld('Bank name', F('bankName')), fld('Account number', F('account')))}${fld('IFSC', F('ifsc'), { ph: 'e.g. HDFC0001234' })}${fld('Notes', F('notes'), { rows: 2 })}${m.id ? fld('Status', F('active'), { opts: [['yes', 'Active'], ['no', 'Inactive']] }) : ''}`, save('opsVendorSave'));
      case 'opsBill': return wrap('Add vendor bill', `${S.ops.vendors.length ? '' : warnNote('Add a vendor first (Vendors &amp; bills → Add vendor).')}
        ${row(fld('Vendor', F('vendorId'), { opts: [['', '— choose —']].concat(S.ops.vendors.filter((v: Any) => v.active).map((v: Any) => [v.id, v.name])), req: 1 }), fld('Amount', F('amount'), { pre: '₹', req: 1 }))}
        ${row(fld('Bill number', F('number')), fld('Bill date', F('billDate'), { type: 'date' }))}
        ${row(fld('Payment due by', F('dueDate'), { type: 'date' }), fld('Property', F('propertyId'), { opts: propOpts() }))}
        ${fld('For which task', F('taskId'), { opts: [['', '— none —']].concat(S.ops.tasks.map((t: Any) => [t.id, t.title])) })}
        <label class="fld"><span class="l">Bill scan / photo</span><input type="file" data-ops-file="pick" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx"><small>${files.length ? esc(files.map((f) => f.name).join(', ')) : 'PDF or image, up to 10 MB each'}</small></label>
        ${fld('Notes', F('notes'), { rows: 2 })}`, save('opsBillSave'));
      case 'opsBillView': {
        const b = S.ops.bills.find((x: Any) => x.id === m.id); if (!b) return null; const w = canW('vendors');
        return wrap(esc(vendorName(b.vendorId)) + ' · ' + rupees(b.amount), `${kv([['Bill number', esc(b.number || '—')], ['Bill date', esc(dateTxt(b.billDate))], ['Due', b.dueDate ? esc(dateTxt(b.dueDate)) : '—'], ['Property', esc(b.propertyId || '—')], ['Paid', rupees(b.paid)], ['Balance', rupees(b.balance)], ['Status', stBadge(b.status)]])}
          ${b.notes ? `<div class="sub">${esc(b.notes)}</div>` : ''}${payTo(b.vendorId)}<h2>Payments</h2>${b.payments.length ? b.payments.map((p: Any) => `<div class="head"><div class="grow" style="display:block;flex:1"><b>${rupees(p.amount)}</b> <span class="sub">${esc(dateTxt(p.date))} · ${esc(p.mode)}${p.reference ? ' · ' + esc(p.reference) : ''} · ${esc(p.by)}</span></div>${w ? act('opsPayDel', p.id, 'Remove', { k: 'sec' }) : ''}</div>`).join('') : '<div class="sub">No payments yet.</div>'}
          <h2>Files</h2>${b.files.map((f: Any) => `<div class="head"><span style="flex:1">${esc(f.name)} <span class="sub">· ${esc(f.cat)}</span></span>${act('opsFileOpen', f.id, 'Open')}</div>`).join('') || '<div class="sub">Nothing uploaded.</div>'}
          ${w ? row('<label class="fld"><span class="l">Add bill scan</span><input type="file" data-ops-file="Bill" data-id="' + b.id + '"></label>', '<label class="fld"><span class="l">Add payment proof</span><input type="file" data-ops-file="Payment proof" data-id="' + b.id + '"></label>') : ''}`,
          btn('Close', { k: 'sec', a: 'data-act="closeModal"' }) + (w && !b.payments.length ? act('opsBillDel', b.id, 'Delete bill', { k: 'danger' }) : '') + (w && b.balance > 0 ? act('opsPayNew', b.id, 'Record payment', { k: '' }) : ''), 600);
      }
      case 'opsPay': return wrap('Record payment', `${row(fld('Amount', F('amount'), { pre: '₹', req: 1 }), fld('Mode', F('mode'), { opts: ['UPI', 'NEFT', 'Cheque', 'Cash', 'Card'] }))}${row(fld('Date paid', F('date'), { type: 'date' }), fld('Reference / UTR', F('reference')))}${fld('Note', F('note'))}`, save('opsPaySave', 'Save payment'));
      case 'opsAgr': return wrap(m.id ? 'Edit rent agreement' : 'Add rent agreement', `${fld('Property', F('propertyId'), { opts: propOpts() })}${row(fld('Tenant name', F('tenantName'), { req: 1 }), fld('Tenant phone', F('tenantPhone')))}${row(fld('Owner name', F('ownerName')), fld('Owner phone', F('ownerPhone')))}${row(fld('Start date', F('startDate'), { type: 'date' }), fld('End date', F('endDate'), { type: 'date', req: 1 }))}${row(fld('Rent per month', F('rent'), { pre: '₹' }), fld('Remind days before end', F('remindDays'), { hint: 'Comma separated' }))}${fld('Notes', F('notes'), { rows: 2 })}`, save('opsAgrSave'));
      case 'opsInt': return wrap(m.id ? 'Update discussion' : 'Add to discussion list', `${m.id ? '' : `${fld('Prospect', F('prospectId'), { opts: [['', '— not in prospects: type a name —']].concat(S.prospects.map((x: Any) => [x.id, x.name])), rer: 1 })}${S.d.ops.prospectId ? '' : fld('Name', F('name'))}`}${fld('Stage', F('stage'), { opts: INTEREST })}${fld('Note', F('note'), { rows: 2, ph: 'e.g. Quoted ₹85 L, will revert by Friday' })}`, (m.id ? act('opsIntDel', m.id, 'Remove', { k: 'danger' }) : '') + save('opsIntSave'));
      case 'opsConfirm': return wrap(esc(m.title), `<div class="sub">${esc(m.text)}</div>`, cancel + btn(m.label, { k: 'danger', a: 'data-act="opsConfirmed"' }));
      case 'notif': {
        const mine = S.ops.notifications; const extra = c.hints(); const fu = c.followups();
        const fus = fu.map((n: Any) => `<button type="button" class="li" data-act="fuNotif" data-key="${esc(n.key)}" data-v="${n.tab}" style="border:0;border-bottom:1px solid var(--line2);background:${n.read ? 'none' : 'var(--p-soft)'};width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer"><div class="grow"><b>${esc(n.title)}</b><div class="sub" style="font-size:12.5px">${esc(n.body)}</div></div></button>`).join('');
        const li = (n: Any) => `<button type="button" class="li" data-act="opsNotif" data-id="${n.id}" style="border:0;border-bottom:1px solid var(--line2);background:${n.readAt ? 'none' : 'var(--p-soft)'};width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer"><div class="grow"><b>${esc(n.title)}</b><div class="sub" style="font-size:12.5px">${esc(n.body)} · ${when(n.createdAt)}</div></div></button>`;
        const hint = extra.map((n: Any) => `<a class="li" href="${n[2]}" data-act="closeModal"><div class="grow"><b>${esc(n[0])}</b><div class="sub">${esc(n[1])}</div></div></a>`).join('');
        return wrap('Notifications', `<div class="list" style="margin:-20px">${fus}${mine.map(li).join('')}${hint}${fus || mine.length || hint ? '' : '<div class="li sub">You are all caught up.</div>'}</div>`, (mine.some((n: Any) => !n.readAt) || fu.some((n: Any) => !n.read) ? btn('Mark all read', { k: 'ghost', a: 'data-act="opsReadAll"' }) : '') + btn('Close', { k: 'sec', a: 'data-act="closeModal"' }), 520);
      }
    }
    return null;
  }

  /* ---------------- actions ---------------- */
  const open = (t: string, d: Any, id?: string) => { S.d.ops = d; files = []; S.newMenuOpen = false; S.modal = { t, id }; render(); };
  const confirm = (title: string, text: string, label: string, run: () => void) => { S.modal = { t: 'opsConfirm', title, text, label, run }; render(); };
  const str = (v: Any) => (v == null ? '' : String(v));
  const pick = (o: Any, keys: string[]) => Object.fromEntries(keys.map((k) => [k, str(o[k])]));

  async function upload(billId: string, list_: File[], cat: string) {
    for (const f of list_) {
      if (f.size > 10 * 1048576) { toast(f.name + ' is over 10 MB and was not uploaded.'); continue; }
      const form = new FormData();
      form.append('file', f); form.append('id', 'bf' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)); form.append('scope', 'bill:' + billId); form.append('cat', cat);
      try { await ADAPTER.api('/files/upload', { form }); } catch (e: Any) { toast(`Could not upload ${f.name}: ${(e && e.message) || 'failed'}`); }
    }
  }

  Object.assign(ACTS, {
    offTip(el: Any) { const me = el.closest('.off'); document.querySelectorAll('.off.open').forEach((x) => { if (x !== me) x.classList.remove('open'); }); me.classList.toggle('open'); }, // a tap keeps the details open
    opsReload() { S.ops.loaded = false; S.ops.error = ''; render(); void load(); },
    opsTaskNew(el: Any) {
      const pid = el && el.dataset && propById(el.dataset.id) ? el.dataset.id : '';
      open('opsTask', { propText: pid ? propText(propById(pid)) : '', title: '', kind: pid ? 'Maintenance' : 'General', priority: 'Normal', assignee: S.me, due: '', propertyId: pid, vendorId: '', requestedFor: '', estCost: '', remindDays: '1', details: '' });
    },
    opsTaskEdit(el: Any) { const t = S.ops.tasks.find((x: Any) => x.id === el.dataset.id); if (t) open('opsTask', { propText: propById(t.propertyId) ? propText(propById(t.propertyId)) : t.propertyId || '', ...pick(t, ['title', 'kind', 'priority', 'assignee', 'due', 'propertyId', 'vendorId', 'requestedFor', 'estCost', 'remindDays', 'details']) }, t.id); },
    async opsTaskSave() {
      const id = S.modal.id; const d = S.d.ops;
      if (!str(d.title).trim()) { toast('Give the task a title.'); return; }
      const typed = str(d.propText).trim().toLowerCase(); const hit = typed && S.props.find((p: Any) => propText(p).toLowerCase() === typed || p.id.toLowerCase() === typed.split(' ')[0]);
      if (typed && !hit && typed !== str(d.propertyId).toLowerCase()) { toast('Choose the property from the list, or leave it empty.'); return; }
      d.propertyId = hit ? hit.id : typed ? d.propertyId : '';
      const t = await send(id ? 'tasks/' + id : 'tasks', id ? 'PATCH' : 'POST', d, id ? 'Task saved' : d.assignee === S.me ? 'Task created' : 'Task created · ' + d.assignee + ' notified');
      if (t && t.id && !id) go('#/tasks/' + t.id);
    },
    opsTaskStatus(el: Any) { void send('tasks/' + el.dataset.id, 'PATCH', { status: el.dataset.v }, 'Status: ' + el.dataset.v); },
    async opsTaskNote(el: Any) { const note = str(S.d.opsNote).trim(); if (!note) { toast('Write the note first.'); return; } if (await send(`tasks/${el.dataset.id}/comment`, 'POST', { text: note }, 'Note added', true)) { S.d.opsNote = ''; render(); } },
    opsTaskDel(el: Any) { const id = el.dataset.id; confirm('Delete this task?', 'The task and its follow-up trail are removed for everyone.', 'Delete', async () => { if (await send('tasks/' + id, 'DELETE', null, 'Task deleted')) go('#/tasks'); }); },

    opsVendorNew() { open('opsVendor', { ...pick({ kind: 'Vendor' }, VENDOR_KEYS), active: 'yes' }); },
    opsVendorEdit(el: Any) { const v = S.ops.vendors.find((x: Any) => x.id === el.dataset.id); if (v) open('opsVendor', { ...pick(v, VENDOR_KEYS), active: v.active ? 'yes' : 'no' }, v.id); },
    opsVendorSave() { const id = S.modal.id; const d = S.d.ops; if (!str(d.name).trim()) { toast('Enter the vendor’s name.'); return; } void send(id ? 'vendors/' + id : 'vendors', id ? 'PATCH' : 'POST', { ...d, active: d.active !== 'no' }, 'Vendor saved'); },
    opsVendorDel(el: Any) { const id = el.dataset.id; confirm('Delete this vendor?', 'Only a vendor with no bills or tasks can be deleted.', 'Delete', () => void send('vendors/' + id, 'DELETE', null, 'Vendor deleted')); },

    opsBillNew(el: Any) {
      const t = S.ops.tasks.find((x: Any) => x.id === (el && el.dataset && el.dataset.id));
      open('opsBill', { vendorId: t ? t.vendorId : '', amount: '', number: '', billDate: td(), dueDate: '', propertyId: t ? t.propertyId : '', taskId: t ? t.id : '', notes: '' });
    },
    async opsBillSave() {
      const d = S.d.ops; if (!d.vendorId) { toast('Choose the vendor.'); return; } if (!str(d.amount).trim()) { toast('Enter the bill amount.'); return; }
      const chosen = files.slice();
      const b = await send('bills', 'POST', d, chosen.length ? '' : 'Bill added', true);
      if (!b || !b.id) return;
      await upload(b.id, chosen, 'Bill'); files = []; S.modal = null; await load(); if (chosen.length) toast('Bill added');
    },
    opsBillOpen(el: Any) { S.modal = { t: 'opsBillView', id: el.dataset.id }; render(); },
    opsBillDel(el: Any) { const id = el.dataset.id; confirm('Delete this bill?', 'The bill and its uploaded files are removed.', 'Delete', () => void send('bills/' + id, 'DELETE', null, 'Bill deleted')); },
    opsPayNew(el: Any) { const b = S.ops.bills.find((x: Any) => x.id === el.dataset.id); if (b) open('opsPay', { amount: String(b.balance), mode: 'UPI', date: td(), reference: '', note: '' }, b.id); },
    opsPaySave() { void send(`bills/${S.modal.id}/payments`, 'POST', S.d.ops, 'Payment recorded'); },
    opsPayDel(el: Any) { const id = el.dataset.id; confirm('Remove this payment?', 'The bill balance goes back up.', 'Remove', () => void send('payments/' + id, 'DELETE', null, 'Payment removed')); },
    async opsFileOpen(el: Any) {
      // open the tab on the click itself so the browser does not block it, then point it at the downloaded file
      const w = window.open('', '_blank'); const rec: Any = { id: el.dataset.id, hasBlob: true };
      if (ADAPTER.openUrl) await ADAPTER.openUrl(rec, () => {});
      if (rec.url && w) w.location.href = rec.url; else { if (w) w.close(); toast('Could not open the file.'); }
    },

    opsAgrNew() { open('opsAgr', { propertyId: '', tenantName: '', tenantPhone: '', ownerName: '', ownerPhone: '', startDate: '', endDate: '', rent: '', remindDays: '60, 30, 7', notes: '' }); },
    opsAgrEdit(el: Any) {
      const l = S.ops.leases.find((x: Any) => x.id === el.dataset.id && x.source === 'manual');
      if (l) open('opsAgr', { ...pick(l, ['propertyId', 'tenantName', 'tenantPhone', 'ownerName', 'ownerPhone', 'startDate', 'endDate', 'rent', 'notes']), remindDays: l.remindDays.join(', ') }, l.id);
    },
    opsAgrSave() {
      const id = S.modal.id; const d = S.d.ops;
      if (!str(d.tenantName).trim() || !d.endDate) { toast('Enter the tenant’s name and the end date.'); return; }
      void send(id ? 'agreements/' + id : 'agreements', id ? 'PATCH' : 'POST', { ...d, remindDays: str(d.remindDays).split(/[,\s]+/).map(Number).filter(Boolean) }, 'Agreement saved');
    },
    opsAgrClose(el: Any) { const id = el.dataset.id; confirm('Close this agreement?', 'It leaves the renewal list and reminders stop. Use this when it is renewed (add the new one) or the tenant has left.', 'Close agreement', () => void send('agreements/' + id, 'PATCH', { status: 'Closed' }, 'Agreement closed')); },

    opsIntNew(el: Any) { open('opsInt', { propertyId: el.dataset.id, prospectId: '', name: '', stage: 'Offered', note: '' }); },
    opsIntEdit(el: Any) { const i = S.ops.interests.find((x: Any) => x.id === el.dataset.id); if (i) open('opsInt', { stage: i.stage, note: i.note }, i.id); },
    opsIntSave() { const id = S.modal.id; const d = S.d.ops; if (!id && !d.prospectId && !str(d.name).trim()) { toast('Choose a prospect or type a name.'); return; } void send(id ? 'interests/' + id : 'interests', id ? 'PATCH' : 'POST', d, 'Saved'); },
    opsIntDel(el: Any) { void send('interests/' + el.dataset.id, 'DELETE', null, 'Removed'); },

    opsConfirmed() { const run = S.modal && S.modal.run; S.modal = null; render(); if (run) run(); },
    async opsNotif(el: Any) {
      const n = S.ops.notifications.find((x: Any) => x.id === el.dataset.id); if (!n) return;
      S.modal = null;
      if (!n.readAt) { n.readAt = new Date().toISOString(); ADAPTER.api('/ops/notifications/read', { method: 'POST', body: { ids: [n.id] } }).catch(() => {}); }
      if (n.link) go('#' + n.link); render(); void load();
    },
    opsReadAll() { c.readFollowups(); S.ops.notifications.forEach((n: Any) => { n.readAt = n.readAt || new Date().toISOString(); }); ADAPTER.api('/ops/notifications/read', { method: 'POST', body: {} }).catch(() => {}); render(); },

    async opsGoogleOn() { try { const x = await ADAPTER.api('/ops/google/connect'); window.location.href = x.url; } catch (e: Any) { toast((e && e.message) || 'Could not start.'); } },
    async opsGoogleSync() { const r = await send('google/sync', 'POST', null, '', true); if (r) toast(r.ok ? 'Google Tasks synced' : r.error || 'Sync failed'); },
    opsGoogleOff() { confirm('Disconnect Google Tasks?', 'Tasks already copied stay in your Google list but are no longer updated.', 'Disconnect', () => void send('google', 'DELETE', null, 'Disconnected')); },
  });

  /* ---------------- deal guards: stop a second commitment, refresh the owner after a sale ---------------- */
  const blocked = (d: Any) => {
    const h = findConflict(S.deals, d, td());
    if (h) toast(`${d.prop} is already ${h.stage === 'closed_won' ? 'closed' : 'committed'} under ${h.id}. Mark that deal Lost first.`);
    return !!h;
  };
  const guard = (name: string, applies: (el: Any, d: Any) => boolean) => {
    const orig = ACTS[name];
    ACTS[name] = function (el: Any, ev: Any) {
      const d = el.dataset.id ? S.deals.find((x: Any) => x.id === el.dataset.id) : S.deals[Number(el.dataset.i)];
      if (d && applies(el, d) && blocked(d)) { S.modal = null; render(); return; }
      return orig(el, ev);
    };
  };
  guard('dealTog', (el, d) => !d[el.dataset.k].on && !COMMITTED.includes(d.stage));
  guard('doAgree', () => true);
  guard('reopenDeal', (_el, d) => COMMITTED.includes(d.lostFrom));

  const sold = ACTS.doSold;
  ACTS.doSold = function (el: Any, ev: Any) {
    const d = S.deals.find((x: Any) => x.id === el.dataset.id);
    if (d && !COMMITTED.includes(d.stage) && blocked(d)) { S.modal = null; render(); return; }
    const p = d && propById(d.prop);
    if (d && p && d.kind === 'sale') d.sellerName = d.sellerName || p.owner || '';
    const r = sold(el, ev);
    // the server moves the property to the buyer; pull that copy so the screen shows the new owner
    if (d && d.stage === 'closed_won' && ADAPTER.flushNow) {
      void (async () => {
        try {
          await ADAPTER.flushNow(S);
          if (d.kind === 'sale' && ADAPTER.adopt) ADAPTER.adopt(S, 'props', await ADAPTER.api('/properties/' + encodeURIComponent(d.prop)));
          await load();
        } catch (e) { console.error(e); }
      })();
    }
    return r;
  };

  /* ---------------- bill scans ---------------- */
  c.on('change', (e: Any) => {
    const el = e.target; if (!el || el.type !== 'file' || !el.dataset || !el.dataset.opsFile) return;
    const chosen: File[] = Array.from(el.files || []);
    if (el.dataset.opsFile === 'pick') { files = chosen; const s = el.parentElement.querySelector('small'); if (s) s.textContent = chosen.map((f) => f.name).join(', '); return; }
    const id = el.dataset.id; el.value = '';
    void (async () => { await upload(id, chosen, el.dataset.opsFile); await load(); toast('Uploaded'); })();
  });

  c.on('click', (e: Any) => { if (!(e.target.closest && e.target.closest('.off'))) document.querySelectorAll('.off.open').forEach((x) => x.classList.remove('open')); });
  /* ---------------- live updates ---------------- */
  const unread = () => S.ops.notifications.filter((n: Any) => !n.readAt).length + c.followups().filter((n: Any) => !n.read).length;
  const poll = setInterval(async () => {
    if (!ADAPTER.api || document.hidden || !S.ops.loaded) return;
    try {
      const rows = await ADAPTER.api('/ops/notifications');
      const known = new Set(S.ops.notifications.map((n: Any) => n.id));
      const fresh = rows.filter((n: Any) => !known.has(n.id) && !n.readAt);
      if (!fresh.length) return;
      S.ops.notifications = rows;
      await load();
      toast(fresh.length === 1 ? fresh[0].title : fresh.length + ' new notifications');
    } catch (e) { /* offline: try again next time */ }
  }, 60000);
  c.onStop(() => clearInterval(poll));

  const g = new URLSearchParams(location.search).get('google');
  if (g) { history.replaceState({}, '', location.pathname); setTimeout(() => toast(g === 'connected' ? 'Google Tasks connected' : 'Google Tasks could not be connected. Try again.'), 300); }
  void load();

  /** Lines for the dashboard's "Needs attention" card. */
  function attention() {
    const out: Any[] = [];
    const mine = S.ops.tasks.filter((t: Any) => t.assignee === S.me && isOpenTask(t));
    const od = mine.filter(late).length;
    if (od) out.push([od + ' of your task' + (od > 1 ? 's are' : ' is') + ' overdue', 'err', '#/tasks']);
    else if (mine.length) out.push([mine.length + ' task' + (mine.length > 1 ? 's' : '') + ' assigned to you', 'blue', '#/tasks']);
    const ren = S.ops.leases.filter((l: Any) => l.daysLeft >= -30 && l.daysLeft <= 60).length;
    if (ren) out.push([ren + ' rent agreement' + (ren > 1 ? 's' : '') + ' due for renewal', 'warn', '#/renewals']);
    const bills = S.ops.bills.filter((b: Any) => b.status === 'Overdue').length;
    if (bills) out.push([bills + ' vendor bill' + (bills > 1 ? 's' : '') + ' overdue', 'err', '#/vendors']);
    return out;
  }

  return { tasksView, vendorsView, renewalsView, propCards, propFlag, propWarn, offeredTo, modal, modalWarn, attention, unread };
}
