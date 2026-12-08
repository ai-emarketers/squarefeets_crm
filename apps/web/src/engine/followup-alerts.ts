// followup-alerts.ts — the real due date of a follow-up, and the follow-up reminders shown under the bell.
// A reminder appears on the day, again when its time comes, and again when it is overdue, until it is marked done or
// snoozed. Which ones were read is kept in this browser.
import { dateOf } from './list-tools';

type Any = any;
const DAY = 86400000;
const isoOf = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

/** Due date 'yyyy-mm-dd', or '' when unknown. Older follow-ups have only a text ("Tomorrow"), counted from the day they were added. */
export function fuDate(f: Any, now = new Date()): string {
  if (f.date) return f.date;
  const w = String(f.when || '').toLowerCase(); const made = /^f(\d{13})$/.exec(String(f.id)); const base = made ? new Date(Number(made[1])) : null;
  const rel = /^today/.test(w) ? 0 : /^tomorrow/.test(w) ? 1 : /^in 3 days/.test(w) ? 3 : -1;
  if (rel >= 0) return base ? isoOf(new Date(base.getFullYear(), base.getMonth(), base.getDate() + rel)) : '';
  const year = (base || now).getFullYear(); let ms = dateOf(w, year); if (ms === null) return '';
  if (base && ms < base.getTime() - 180 * DAY) ms = dateOf(w, year + 1) as number; // "4 Jan" chosen in December
  return new Date(ms).toISOString().slice(0, 10);
}
/** Which tab a follow-up belongs to today: overdue, today or upcoming. */
export function fuDue(f: Any, now = new Date()): string {
  const d = fuDate(f, now); if (!d) return f.due || 'upcoming';
  const t = isoOf(now); return d < t ? 'overdue' : d === t ? 'today' : 'upcoming';
}
/** 'yyyy-mm-dd' n days from now. */
export const fuDay = (n: number, now = new Date()) => isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));

export function installFollowupAlerts(c: Any) {
  const { S, ACTS, render, toast, go, timeOf, label } = c;
  const store = 'sfcrm-fu-read:' + S.me;
  let read: string[] = [];
  try { read = JSON.parse(localStorage.getItem(store) || '[]'); } catch { /* storage off */ }

  function alerts(): Any[] {
    if (!c.allowed() || (S.org.notif && S.org.notif.fus === false)) return [];
    const now = new Date(); const clock = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const order: Record<string, number> = { now: 0, day: 1, late: 2 };
    return S.fus.filter((f: Any) => !f.done && (!f.by || f.by === S.me)).flatMap((f: Any) => {
      const due = fuDue(f, now); if (due === 'upcoming') return [];
      const t = timeOf(f.when); const phase = due === 'overdue' ? 'late' : t && t <= clock ? 'now' : 'day';
      const key = [f.id, fuDate(f, now) || (due === 'today' ? isoOf(now) : ''), t, phase].join('|');
      return [{ key, phase, tab: due, title: (phase === 'late' ? 'Overdue follow-up' : phase === 'now' ? 'Follow-up now' : 'Follow-up today') + ' · ' + f.who, body: [f.kind, label(f), f.note].filter(Boolean).join(' · '), read: read.includes(key) }];
    }).sort((a: Any, b: Any) => order[a.phase] - order[b.phase]);
  }
  function markRead(keys: string[]) {
    const live = alerts().map((a) => a.key); read = live.filter((k) => read.includes(k) || keys.includes(k)); // forget the ones that are over
    try { localStorage.setItem(store, JSON.stringify(read)); } catch { /* storage off */ }
  }
  Object.assign(ACTS, {
    fuNotif(el: Any) { markRead([el.dataset.key]); S.modal = null; S.tab.fu = el.dataset.v; go('#/followups'); render(); },
  });
  let known = new Set(alerts().map((a) => a.key));
  const timer = setInterval(() => {
    const all = alerts(); const fresh = all.filter((a) => !a.read && !known.has(a.key)); known = new Set(all.map((a) => a.key));
    if (!fresh.length) return; render();
    const pop = fresh.filter((a) => a.phase !== 'day'); if (pop.length) toast(pop.length === 1 ? pop[0].title : pop.length + ' follow-ups need attention');
  }, 20000);
  c.onStop(() => clearInterval(timer));
  return { alerts, readAll: () => markRead(alerts().map((a) => a.key)) };
}
