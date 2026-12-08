// voice-note.ts — record a voice note in the browser and hand it over as an audio file.
type Any = any;
const MAX_SECONDS = 300;

export function installVoiceNotes(c: Any) {
  const { ACTS, btn, toast, render } = c;
  let rec: MediaRecorder | null = null; let scope = ''; let started = 0; let tick: ReturnType<typeof setInterval> | undefined; let asking = false;
  const passed = () => { const s = Math.floor((Date.now() - started) / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const stopLabel = () => 'Stop and save · ' + passed();
  const end = () => { clearInterval(tick); rec = null; };

  /** The record / stop button for a record's files. */
  const button = (sc: string) => btn(rec && scope === sc ? stopLabel() : 'Record voice note', { k: rec && scope === sc ? 'danger sm' : 'sec sm', i: 'mic', a: `data-act="vnRec" data-scope="${sc}"` });

  ACTS.vnRec = async (el: Any) => {
    if (rec) { rec.stop(); return; }
    if (asking) return;
    if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined') { toast('This browser cannot record. Upload an audio file instead.'); return; }
    const into = el.dataset.scope; let stream: MediaStream; asking = true;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { toast('Allow the microphone to record a voice note.'); return; } finally { asking = false; }
    const type = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const parts: Blob[] = [];
    const r = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32000 });
    rec = r; scope = into; started = Date.now();
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop()); end();
      const kind = (r.mimeType || type || 'audio/webm').split(';')[0]; const ext = kind.includes('mp4') ? 'm4a' : kind.includes('ogg') ? 'ogg' : 'webm';
      const d = new Date(); const two = (n: number) => String(n).padStart(2, '0');
      const name = `Voice note ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}.${ext}`;
      if (parts.length) c.add(into, [new File(parts, name, { type: kind })], 'Voice note'); else { toast('Nothing was recorded.'); render(); }
    };
    r.start();
    tick = setInterval(() => {
      if (Date.now() - started > MAX_SECONDS * 1000) { r.stop(); return; }
      const b = document.querySelector('[data-act="vnRec"]'); const t = b && Array.from(b.childNodes).find((n) => n.nodeType === 3); if (t) t.textContent = stopLabel();
    }, 1000);
    render();
  };
  c.onStop(() => { if (rec) { rec.onstop = null; rec.stop(); rec.stream.getTracks().forEach((t) => t.stop()); } end(); });
  return { button };
}
