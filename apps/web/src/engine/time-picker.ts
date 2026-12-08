// time-picker.ts — the time box used everywhere a time is asked for: type a time, or pick it from a popup with scrolling
// hour / minute / AM-PM columns (Cancel, Set). fld(..., { type: 'time' }) draws the box; the value is kept as 24-hour 'HH:MM'.

type Any = any;
const ROW = 34; // height of one line in a column (same as .tp-col li in globals.css)
const two = (n: number) => String(n).padStart(2, '0');

/** "2:30 pm", "230pm", "14:30", "9" -> 'HH:MM'; '' for an empty text; null when it is not a time. */
export function parseTime(text: string): string | null {
  const t = String(text || '').trim().toLowerCase(); if (!t) return '';
  const m = t.match(/^(\d{1,2})(?:[:. ]?(\d{2}))?\s*([ap])\.?\s*m?\.?$|^(\d{1,2})(?:[:.]?(\d{2}))?$/); if (!m) return null;
  let h = Number(m[1] ?? m[4]); const min = Number(m[2] ?? m[5] ?? 0);
  if (m[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (m[3] === 'p' ? 12 : 0); }
  return h > 23 || min > 59 ? null : two(h) + ':' + two(min);
}
/** 'HH:MM' -> "2:30 PM". */
export const showTime = (v: string) => { const p = parseTime(v); if (!p) return ''; const [h, m] = p.split(':').map(Number); return (h % 12 || 12) + ':' + two(m) + (h < 12 ? ' AM' : ' PM'); };

export function installTimePicker(c: Any) {
  const { get, put, render, toast } = c;
  const COLS = [{ t: 'hour', v: Array.from({ length: 12 }, (_, i) => String(i + 1)) }, { t: 'minute', v: Array.from({ length: 60 }, (_, i) => two(i)) }, { t: 'AM/PM', v: ['AM', 'PM'] }];
  let pop: HTMLElement | null = null; let path = '';

  const cols = () => Array.from(pop!.querySelectorAll<HTMLElement>('.tp-col'));
  const at = (col: HTMLElement) => Math.max(0, Math.min(col.querySelectorAll('li').length - 1, Math.round(col.scrollTop / ROW)));
  const mark = (col: HTMLElement) => { const n = at(col); col.querySelectorAll('li').forEach((li, i) => { li.classList.toggle('on', i === n); li.setAttribute('aria-selected', String(i === n)); }); };
  const show = (v: string) => { const [h, m] = v.split(':').map(Number); [(h + 11) % 12, m, h < 12 ? 0 : 1].forEach((n, i) => { const col = cols()[i]; col.scrollTop = n * ROW; mark(col); }); };
  const now = () => { const d = new Date(); return two(d.getHours()) + ':' + two(d.getMinutes()); };
  const value = () => { const [h, m, p] = cols().map(at); return two(((h + 1) % 12) + p * 12) + ':' + two(m); };

  /** Put the popup under (or above) its time box, inside the window. */
  function place() {
    const b = pop && document.querySelector(`[data-tp-open="${path}"]`); if (!pop || !b) return;
    const anchor = b.closest('.inp') || b;
    const r = anchor.getBoundingClientRect(); const w = pop.offsetWidth; const h = pop.offsetHeight;
    const top = r.bottom + 4 + h <= window.innerHeight ? r.bottom + 4 : Math.max(8, r.top - h - 4 >= 8 ? r.top - h - 4 : window.innerHeight - h - 8);
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px'; pop.style.top = top + 'px';
  }
  function close(focus = true) { if (!pop) return; pop.remove(); pop = null; const b = focus && document.querySelector<HTMLElement>(`[data-tp-open="${path}"]`); if (b) b.focus(); }
  function set() { const v = value(); close(false); put(path, v); render(); const b = document.querySelector<HTMLElement>(`[data-tp-open="${path}"]`); if (b) b.focus(); }
  function open(p: string) {
    close(false); path = p;
    pop = document.createElement('div'); pop.className = 'tp-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Choose a time');
    pop.innerHTML = `<div class="tp-titles" aria-hidden="true">${COLS.map((x) => `<span>${x.t}</span>`).join('')}</div>
      <div class="tp-cols"><div class="tp-band" aria-hidden="true"></div>${COLS.map((x) => `<ul class="tp-col" tabindex="0" role="listbox" aria-label="${x.t}">${x.v.map((v) => `<li role="option">${v}</li>`).join('')}</ul>`).join('')}</div>
      <div class="tp-foot"><button type="button" data-tp="cancel">Cancel</button><button type="button" class="tp-set" data-tp="set">Set</button></div>`;
    document.body.appendChild(pop);
    place();
    show(parseTime(get(p)) || now());
    cols().forEach((col) => col.addEventListener('scroll', () => mark(col)));
    cols()[0].focus({ preventScroll: true });
  }

  // While the popup is open it gets every click first: one outside only closes it (and not the dialog behind it).
  const onClick = (e: MouseEvent) => {
    const el = e.target as HTMLElement; if (!el || !el.closest) return;
    if (pop) {
      if (!pop.contains(el)) { e.preventDefault(); e.stopPropagation(); close(); return; }
      e.stopPropagation();
      const a = (el.closest('[data-tp]') as HTMLElement | null)?.dataset.tp;
      if (a === 'cancel') close(); else if (a === 'set') set();
      else { const li = el.closest('li'); if (li) { const col = li.parentElement as HTMLElement; col.scrollTop = Array.from(col.children).indexOf(li) * ROW; mark(col); col.focus({ preventScroll: true }); } }
      return;
    }
    const b = el.closest('[data-tp-open]') as HTMLElement | null;
    if (b) { e.preventDefault(); e.stopPropagation(); open(b.dataset.tpOpen as string); }
  };
  const onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (!pop) { if (e.altKey && e.key === 'ArrowDown' && el.dataset && el.dataset.tpText) { e.preventDefault(); open(el.dataset.tpText); } return; }
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'Tab') { // keep the focus inside the popup
      const all = Array.from(pop.querySelectorAll<HTMLElement>('.tp-col,button')); const i = all.indexOf(document.activeElement as HTMLElement);
      e.preventDefault(); all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus(); return;
    }
    const list = cols(); const i = list.indexOf(el); if (i < 0) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) { e.preventDefault(); list[i].scrollTop = (at(list[i]) + step) * ROW; mark(list[i]); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const n = list[i + (e.key === 'ArrowRight' ? 1 : -1)]; if (n) n.focus(); }
    else if (e.key === 'Enter') { e.preventDefault(); set(); }
  };
  // A time typed into the box.
  const onChange = (e: Event) => {
    const el = e.target as HTMLInputElement; const p = el && el.dataset && el.dataset.tpText; if (!p) return;
    const v = parseTime(el.value); if (v === null) { el.value = showTime(get(p)); toast('Enter a time like 2:30 PM.'); return; }
    put(p, v); el.value = showTime(v);
  };
  const gone = () => close(false);
  document.addEventListener('click', onClick, true); document.addEventListener('keydown', onKey, true); document.addEventListener('change', onChange, true); window.addEventListener('popstate', gone); window.addEventListener('resize', place);
  c.onStop(() => { gone(); document.removeEventListener('click', onClick, true); document.removeEventListener('keydown', onKey, true); document.removeEventListener('change', onChange, true); window.removeEventListener('popstate', gone); window.removeEventListener('resize', place); });
}
