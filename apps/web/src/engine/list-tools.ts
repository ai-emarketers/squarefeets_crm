// list-tools.ts — sorting and pagination for every list in the CRM. The screens draw all their rows; after each render
// enhanceLists() puts the rows in the chosen order, keeps only the current page and adds the sort / page controls.
// A table or list with data-plain is left alone (permission grids, previews).

type Any = any;
interface View { page: number; col: number; dir: number; count: number; sig: string; sort: string }

const SIZES = [25, 50, 100]; // rows per page; the first one is the default
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const UNIT: Record<string, number> = { cr: 1e7, l: 1e5, lakh: 1e5, k: 1e3 };
const EMPTY = /^(|—|-|–|n\/a)$/i;

/** Number at the start of a text: "₹1.35 Cr", "1.2–1.5 Cr", "₹32,000/mo", "1450 sq ft", "92%". */
export function numOf(t: string): number | null {
  const m = t.match(/^(?:[+−-]\s*)?₹?\s*(\d[\d,]*(?:\.\d+)?)\s*(cr|lakh|l|k)?\b(?:\s*[–-]\s*₹?\s*\d[\d,.]*\s*(cr|lakh|l|k)?\b)?/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, '')) * (UNIT[(m[2] || m[3] || '').toLowerCase()] || 1);
  return /^[−-]/.test(t) ? -n : n;
}
/** First date in a text: "Tue 8 Dec 2026", "8 Dec · 14:30", "Dec 2027", "2026-12-08". */
export function dateOf(t: string, year = new Date().getFullYear()): number | null {
  const s = t.toLowerCase(); const tm = s.match(/(\d{1,2}):(\d{2})\s*([ap]m)?/);
  const mins = tm ? ((Number(tm[1]) % (tm[3] ? 12 : 24)) + (tm[3] === 'pm' ? 12 : 0)) * 60 + Number(tm[2]) : 0;
  const at = (y: number, m: number, d: number) => Date.UTC(y, m, d) + mins * 60000;
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return at(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/(\d{1,2}) (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:,? (\d{4}))?/); if (m) return at(m[3] ? +m[3] : year, MON.indexOf(m[2]), +m[1]);
  m = s.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{4})/); return m ? at(+m[2], MON.indexOf(m[1]), 1) : null;
}
/** Order of the row numbers when sorted by these texts; empty ones always come last. */
export function sortOrder(texts: string[], dir: number): number[] {
  const t = texts.map((x) => x.replace(/\s+/g, ' ').trim()); const full = t.filter((x) => !EMPTY.test(x));
  const most = (f: (x: string) => number | null) => full.length > 0 && full.filter((x) => f(x) !== null).length >= full.length * 0.8;
  const isDate = (x: string) => dateOf(x); // dates before numbers: "8 Dec" also starts with a number
  const f = most(isDate) ? isDate : most(numOf) ? numOf : null;
  const none = (i: number) => EMPTY.test(t[i]) || (f !== null && f(t[i]) === null);
  return t.map((_, i) => i).sort((a, b) => {
    if (none(a) || none(b)) return Number(none(a)) - Number(none(b)) || a - b;
    const c = f ? (f(t[a]) as number) - (f(t[b]) as number) : t[a].localeCompare(t[b], 'en', { numeric: true, sensitivity: 'base' });
    return c * dir || a - b;
  });
}
/** Page numbers to show, 0 = a gap: 1 … 4 5 6 … 12. */
export function pageNumbers(page: number, pages: number): number[] {
  const keep = Array.from({ length: pages }, (_, i) => i + 1).filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1);
  return keep.flatMap((n, i) => (i && n - keep[i - 1] > 1 ? [0, n] : [n]));
}

export function installLists(c: Any) {
  const { S, ACTS, esc, ico, render } = c;
  const views = new Map<string, View>();
  let size = SIZES[0];
  try { const n = Number(localStorage.getItem('sfcrm-rows')); if (SIZES.includes(n)) size = n; } catch { /* storage off: use the default */ }

  const view = (key: string, count: number): View => {
    let v = views.get(key); const sig = JSON.stringify([S.q, S.f]); const sort = String(S.tab.propSort || '');
    if (!v) { v = { page: 1, col: -1, dir: 1, count, sig, sort }; views.set(key, v); }
    // a new search or filter starts again at page 1; adding or deleting one row does not
    if (v.sig !== sig || Math.abs(v.count - count) > 1) v.page = 1;
    if (v.sort !== sort) { v.col = -1; v.dir = 1; v.page = 1; } // the page's own "sort by" dropdown was used: it wins
    v.sig = sig; v.sort = sort; v.count = count;
    v.page = Math.min(v.page, Math.max(1, Math.ceil(count / size)));
    return v;
  };

  /** What a row or cell is sorted by: an input's value, the bold name, else its text. */
  const textOf = (el: Element, name: boolean): string => {
    const inp = el.querySelector('input:not([type=checkbox]),select') as HTMLInputElement | null; if (inp && name) return inp.value;
    const b = name && el.querySelector('b,.fu-name,a[style*="font-weight"]'); if (b) return b.textContent || '';
    return Array.from(el.childNodes).map((n) => (n.nodeType === 1 && ((n as Element).classList.contains('av') || (n as Element).tagName === 'svg') ? '' : n.textContent || '')).join(' ');
  };

  /** The up / down buttons: sort this column (-1 = the list's own order) ascending or descending. */
  function arrows(key: string, v: View, col: number, label: string) {
    const id = 'lt_' + key.replace(/\W+/g, '_') + '_' + col;
    const b = (dir: number) => { const on = v.col === col && v.dir === dir && (col >= 0 || dir < 0); return `<button type="button" id="${id}${dir > 0 ? 'u' : 'd'}" class="${on ? 'on' : ''}" data-act="ltDir" data-key="${esc(key)}" data-col="${col}" data-v="${dir}" aria-pressed="${on}" aria-label="${esc(label)}: ${dir > 0 ? 'ascending' : 'descending'}" title="${dir > 0 ? 'Ascending' : 'Descending'}"><svg width="9" height="13" viewBox="0 0 7 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${dir > 0 ? 'M3.5 9V1M1 3.5L3.5 1L6 3.5' : 'M3.5 1v8M1 6.5L3.5 9L6 6.5'}"></path></svg></button>`; };
    return `<span class="lt-ud">${b(1)}${b(-1)}</span>`;
  }
  /** What to sort by, with the up / down buttons; shown above a list. */
  function sortBox(key: string, v: View, sorts: [number, string][], cls = '') {
    if (!sorts.length) return '';
    const pick = sorts.length > 1 ? `<select id="lt_${key.replace(/\W+/g, '_')}_s" data-lt="sort" data-key="${esc(key)}" aria-label="Sort by">${sorts.map(([col, l]) => `<option value="${col}" ${col === v.col ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>` : '';
    return `<div class="lt-bar lt-top ${cls}"><label class="lt-sort"><span>Sort by</span>${pick || esc(sorts[0][1])}</label>${arrows(key, v, v.col, 'Sort')}</div>`;
  }
  /** Row count, rows per page and page numbers, shown below a list. */
  function pager(key: string, v: View, count: number, always: boolean) {
    const pages = Math.max(1, Math.ceil(count / size)); const id = 'lt_' + key.replace(/\W+/g, '_');
    if (!always && count <= SIZES[0]) return '';
    const b = (n: number, l: string, o: Any = {}) => `<button type="button" id="${id}_${o.id || n}" class="lt-pg${o.on ? ' on' : ''}" data-act="ltPage" data-key="${esc(key)}" data-v="${n}"${o.off ? ' disabled' : ''}${o.on ? ' aria-current="page"' : ''} aria-label="${o.aria || 'Page ' + n}">${l}</button>`;
    return `<div class="lt-bar"><span class="lt-n">${count ? (v.page - 1) * size + 1 : 0}–${Math.min(count, v.page * size)} of ${count}</span><label class="lt-sort"><span>Rows</span><select id="${id}_r" data-lt="size" aria-label="Rows per page">${SIZES.map((n) => `<option${n === size ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <nav class="lt-pages" aria-label="Pages">${b(v.page - 1, ico('back', 16), { id: 'p', off: v.page <= 1, aria: 'Previous page' })}${pageNumbers(v.page, pages).map((n) => (n ? b(n, String(n), { on: n === v.page }) : '<span class="lt-gap">…</span>')).join('')}${b(v.page + 1, `<span class="lt-next">${ico('back', 16)}</span>`, { id: 'n', off: v.page >= pages, aria: 'Next page' })}</nav></div>`;
  }
  /** Put the rows in order and take the ones that are not on this page out of the DOM. */
  function lay(box: Element, rows: Element[], order: number[], v: View) {
    order.forEach((i, n) => { if (n >= (v.page - 1) * size && n < v.page * size) box.appendChild(rows[i]); else rows[i].remove(); });
  }

  const inOrder = (n: number, dir: number) => { const a = Array.from({ length: n }, (_, i) => i); return dir < 0 ? a.reverse() : a; };

  function table(t: HTMLTableElement, key: string, main: boolean) {
    const body = t.tBodies[0]; const heads = t.tHead ? Array.from(t.tHead.rows[0].cells) : []; if (!body || !heads.length) return;
    const rows = Array.from(body.rows); if (!rows.length || rows.some((r) => r.querySelector(':scope > td[colspan]'))) return;
    const v = view(key, rows.length); const sortable = heads.map((h) => { const l = (h.textContent || '').trim(); return rows.length > 1 && l && !/^actions?$/i.test(l) ? l : ''; });
    if (v.col >= 0 && !sortable[v.col]) { v.col = -1; v.dir = 1; }
    const order = v.col < 0 ? inOrder(rows.length, v.dir) : sortOrder(rows.map((r) => (r.cells[v.col] ? textOf(r.cells[v.col], v.col === 0) : '')), v.dir);
    heads.forEach((h, i) => {
      if (!sortable[i]) return; const on = v.col === i;
      h.setAttribute('aria-sort', on ? (v.dir > 0 ? 'ascending' : 'descending') : 'none');
      h.innerHTML = `<span class="lt-hd"><button type="button" class="lt-th${on ? ' on' : ''}" id="lt_${esc(key.replace(/\W+/g, '_'))}_h${i}" data-act="ltSort" data-key="${esc(key)}" data-v="${i}">${esc(sortable[i])}</button>${arrows(key, v, i, sortable[i])}</span>`;
    });
    lay(body, rows, order, v);
    const sorts = sortable.flatMap((l, i): [number, string][] => (l ? [[i, l]] : []));
    if (sorts.length) sorts.unshift([-1, 'Default']);
    // on phones the header row is hidden, so the same choices are offered as a dropdown
    const box = t.closest('.scroll-x') || t;
    box.insertAdjacentHTML('beforebegin', sortBox(key, v, sorts, 'lt-phone')); box.insertAdjacentHTML('afterend', pager(key, v, rows.length, main));
  }

  function list(box: Element, key: string, main: boolean, sort: boolean) {
    const rows = Array.from(box.children).filter((x) => x.tagName !== 'STYLE'); if (rows.length < 2) return;
    const v = view(key, rows.length); const withSort = sort && (main || rows.length > 5);
    if (v.col > 0) v.col = -1;
    const order = !withSort ? inOrder(rows.length, 1) : v.col === 0 ? sortOrder(rows.map((r) => textOf(r, true)), v.dir) : inOrder(rows.length, v.dir);
    lay(box, rows, order, v);
    box.insertAdjacentHTML('beforebegin', sortBox(key, v, !withSort ? [] : box.matches('.lt-list') ? [[-1, 'Date']] : [[-1, 'Default'], [0, 'Name']]));
    box.insertAdjacentHTML('afterend', pager(key, v, rows.length, main));
  }

  /** Called after every render. */
  function enhance(host: Element) {
    const root = host.querySelector('main.content'); if (!root) return;
    const path = location.pathname; const parts = path.split('/').filter(Boolean); const listPage = parts.length === 1 && !['dashboard', 'settings', 'account'].includes(parts[0]);
    const tab = parts[0] === 'masters' ? String(S.tab.masters || '') : '';
    const live = (el: Element) => !el.closest('[data-plain],.pop');
    root.querySelectorAll('table.tbl').forEach((t, i) => { if (live(t)) table(t as HTMLTableElement, path + ':t' + i + ':' + ((t as HTMLTableElement).tHead?.textContent || '').length, listPage); });
    root.querySelectorAll('.fu-list,.list,.lt-list').forEach((l, i) => { if (live(l)) list(l, path + ':l' + i + ':' + tab, listPage && (l.matches('.fu-list,.lt-list') || parts[0] === 'masters' || parts[0] === 'matches'), parts[0] !== 'followups' && parts[0] !== 'matches'); }); // follow-ups and matches keep their own order
    const cols = new Set(Array.from(root.querySelectorAll('.kcard')).map((k) => k.parentElement as Element)); let n = 0;
    cols.forEach((col) => {
      // deal board: page the cards of a column, leaving its heading in place
      const cards = Array.from(col.children).filter((x) => x.classList.contains('kcard')); const key = path + ':k' + n++; if (cards.length <= SIZES[0]) return;
      const v = view(key, cards.length); cards.forEach((x, i) => { if (i < (v.page - 1) * size || i >= v.page * size) x.remove(); });
      col.insertAdjacentHTML('beforeend', pager(key, v, cards.length, false));
    });
  }

  Object.assign(ACTS, {
    ltPage(el: Any) { const v = views.get(el.dataset.key); if (v) { v.page = Math.max(1, Number(el.dataset.v)); render(); } },
    // up / down button; pressing the active one again goes back to the default order
    ltDir(el: Any) { const v = views.get(el.dataset.key); if (!v) return; const col = Number(el.dataset.col); const dir = Number(el.dataset.v); if (v.col === col && v.dir === dir && (col >= 0 || dir < 0)) { v.col = -1; v.dir = 1; } else { v.col = col; v.dir = dir; } v.page = 1; render(); },
    // header click: ascending, descending, back to the default order
    ltSort(el: Any) { const v = views.get(el.dataset.key); const i = Number(el.dataset.v); if (!v) return; if (v.col !== i) { v.col = i; v.dir = 1; } else if (v.dir > 0) v.dir = -1; else { v.col = -1; v.dir = 1; } v.page = 1; render(); },
  });
  c.on('change', (e: Any) => {
    const el = e.target; const kind = el && el.dataset && el.dataset.lt; if (!kind) return;
    if (kind === 'size') { size = Number(el.value); views.forEach((v) => { v.page = 1; }); try { localStorage.setItem('sfcrm-rows', String(size)); } catch { /* storage off */ } }
    else { const v = views.get(el.dataset.key); if (!v) return; v.col = Number(el.value); v.dir = 1; v.page = 1; }
    render();
  });
  return { enhance };
}
