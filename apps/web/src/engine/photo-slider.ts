// photo-slider.ts — photo slider for the detail pages (property, project, visit) and previous / next in the full photo view.
// Arrows, dots, swipe on phones and the ← → keys in the full view. Pictures are loaded as they are needed.

type Any = any;

export function installPhotos(c: Any) {
  const { S, ACTS, esc, ico, render, filesOf, isImg, openUrl } = c;
  const at = new Map<string, number>(); // which photo each slider shows
  const asked = new Set<string>(); // pictures already requested
  let moved = { scope: '', dir: 0 }; // slide animation for the next render only

  const srcOf = (f: Any): string => f.url || f.thumb || '';
  const load = (f: Any) => { if (!f || srcOf(f) || !f.hasBlob || asked.has(f.id)) return; asked.add(f.id); try { openUrl(f, render); } catch { /* shown as still loading */ } };
  const arrow = (dir: number, id: string, attrs: string) => `<button type="button" class="ps-ar ${dir < 0 ? 'l' : 'r'}" id="${id}_${dir < 0 ? 'p' : 'n'}" ${attrs} aria-label="${dir < 0 ? 'Previous' : 'Next'} photo">${ico('back', 18)}</button>`;
  const idOf = (scope: string) => 'ps_' + scope.replace(/\W+/g, '_');
  /** The photos a slider can show; on a visit, every picture on file. */
  const photos = (scope: string): Any[] => filesOf(scope).filter((f: Any) => isImg(f) && (scope.startsWith('visit:') || f.cat === 'Photos') && (srcOf(f) || f.hasBlob));

  /** The slider, or '' when the record has no photos. */
  function slider(scope: string, size: string): string {
    const ps = photos(scope); const n = ps.length; if (!n) return '';
    const i = Math.min(at.get(scope) || 0, n - 1); const f = ps[i]; const id = idOf(scope);
    [f, ps[(i + 1) % n], ps[(i + n - 1) % n]].forEach(load);
    const anim = moved.scope === scope ? (moved.dir > 0 ? ' in-r' : ' in-l') : ''; moved = { scope: '', dir: 0 };
    const img = srcOf(f) ? `<img class="${anim.trim()}" src="${srcOf(f)}" alt="${esc(f.name)}" draggable="false">` : `<span class="ps-wait">${ico('img', 28)}Loading photo…</span>`;
    const go = (to: number, dir: number) => `data-act="psGo" data-scope="${esc(scope)}" data-v="${to}" data-dir="${dir}"`;
    const many = n < 2 ? '' : arrow(-1, id, go((i + n - 1) % n, -1)) + arrow(1, id, go((i + 1) % n, 1)) + `<span class="ps-n">${i + 1} / ${n}</span>` + (n > 10 ? '' : `<span class="ps-dots">${ps.map((_, k) => `<button type="button" class="${k === i ? 'on' : ''}" id="${id}_d${k}" ${go(k, k < i ? -1 : 1)} aria-label="Photo ${k + 1}"${k === i ? ' aria-current="true"' : ''}></button>`).join('')}</span>`);
    return `<div class="ps" style="${size}"><button type="button" class="ps-img" id="${id}_i" data-act="docPreviewId" data-scope="${esc(scope)}" data-fid="${esc(f.id)}" aria-label="Open photo ${i + 1} of ${n}">${img}</button>${many}</div>`;
  }

  /** Pictures next to this one in the full view; photos and document scans are kept apart. */
  const group = (scope: string, f: Any): Any[] => filesOf(scope).filter((x: Any) => isImg(x) && (x.cat === 'Photos') === (f.cat === 'Photos') && (srcOf(x) || x.hasBlob));
  /** Previous / next arrows of the full view. */
  function nav(scope: string, f: Any): string {
    const g = group(scope, f); const n = g.length; const i = g.indexOf(f); if (n < 2 || i < 0) return '';
    const go = (k: number) => `data-act="docPreviewId" data-scope="${esc(scope)}" data-fid="${esc(g[(k + n) % n].id)}"`;
    return arrow(-1, 'psv', go(i - 1)) + arrow(1, 'psv', go(i + 1)) + `<span class="ps-n">${i + 1} / ${n}</span>`;
  }

  Object.assign(ACTS, { psGo(el: Any) { at.set(el.dataset.scope, Number(el.dataset.v)); moved = { scope: el.dataset.scope, dir: Number(el.dataset.dir) }; render(); } });

  const press = (box: Element | null | undefined, dir: number) => { const b = box && (box.querySelector(dir < 0 ? '.ps-ar.l' : '.ps-ar.r') as HTMLElement | null); if (b) b.click(); return !!b; };
  c.on('keydown', (e: Any) => {
    if (!S.modal || S.modal.t !== 'preview' || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || /^(input|select|textarea)$/i.test(e.target.tagName || '')) return;
    if (press(document.querySelector('.ps-view'), e.key === 'ArrowLeft' ? -1 : 1)) e.preventDefault();
  });
  let start: { x: number; y: number; box: Element } | null = null;
  c.on('touchstart', (e: Any) => { const box = e.target.closest && e.target.closest('.ps,.ps-view'); start = box && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, box } : null; });
  c.on('touchend', (e: Any) => {
    if (!start) return; const t = e.changedTouches[0]; const dx = t.clientX - start.x; const dy = t.clientY - start.y; const box = start.box; start = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) press(box, dx > 0 ? -1 : 1);
  });
  return { slider, nav };
}
