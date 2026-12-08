// template-screens.ts — follow-up templates (email subject, email body, WhatsApp text) and "Send" on the Follow-ups page.
// Installed by crm-engine.ts, which passes in its helpers. Templates come from /api/templates and are kept in S.tpl
// (never part of the /sync diff); every change goes straight to the server.

type Any = any;

export function installTemplates(c: Any) {
  const { S, ADAPTER, ACTS, esc, ico, btn, fld, chipSet, empty, maskNum, waDigits, copyText, canA, canW, fail, toast, render } = c;
  S.tpl = { loaded: false, error: '', list: [] };
  S.d.tpl = {}; S.d.fuSend = {};
  let busy = false;

  async function load() {
    if (!ADAPTER.api) return;
    try { S.tpl = { loaded: true, error: '', list: await ADAPTER.api('/templates') }; } catch (e: Any) { S.tpl = { loaded: true, error: (e && e.message) || 'Could not load the templates.', list: [] }; }
    render();
  }
  async function save(path: string, method: string, body: Any, done: string) {
    if (!ADAPTER.api || busy) return;
    busy = true;
    try { await ADAPTER.api('/templates' + path, { method, ...(body ? { body } : {}) }); S.modal = null; await load(); toast(done); }
    catch (e: Any) { toast((e && e.message) || 'Could not save.'); } finally { busy = false; }
  }
  const byId = (id: string) => S.tpl.list.find((t: Any) => t.id === id);
  /** Templates that have text for this way of sending. */
  const options = (kind: string) => [['', 'Choose a template…'], ...S.tpl.list.filter((t: Any) => (kind === 'Email' ? t.emailBody : t.whatsapp)).map((t: Any) => [t.id, t.name])];
  const warn = (t: string) => `<div class="note" style="background:var(--warn-soft);border-color:var(--warn-line);color:var(--warn)">${ico('info', 18)}<div>${t}</div></div>`;

  /** Open a ready-to-send Gmail message (in `w`, a tab opened on the click itself, when the text had to be fetched first). */
  function openMail(to: string, subject: string, text: string, w?: Any) {
    const url = 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(to || '') + '&su=' + encodeURIComponent(subject || '') + '&body=' + encodeURIComponent(text || '');
    copyText(text); if (w) w.location.href = url; else window.open(url, '_blank', 'noopener');
  }

  /* ---------------- Masters → Template master ---------------- */
  function master() {
    const one = (t: Any) => `<div class="li"><div class="grow"><b>${esc(t.name)}</b><div class="sub" style="font-size:12px">${[t.emailBody ? 'Email: ' + esc(t.emailSubject) : '', t.whatsapp ? 'WhatsApp: ' + esc(t.whatsapp.slice(0, 80)) : ''].filter(Boolean).join('<br>')}</div></div>${btn('Edit', { k: 'ghost', c: 'sm', a: `data-act="tplEdit" data-id="${esc(t.id)}"` })}${btn('Delete', { k: 'danger', c: 'sm', a: `data-act="tplDel" data-id="${esc(t.id)}"` })}</div>`;
    const body = !S.tpl.loaded ? '<div class="sub">Loading…</div>' : S.tpl.error ? `<div class="sub">${esc(S.tpl.error)}</div>` : S.tpl.list.length ? `<div class="list" style="margin:0 calc(var(--pad)*-1) calc(var(--pad)*-1)">${S.tpl.list.map(one).join('')}</div>` : empty('No templates yet', 'Add a template, then pick it when you send a follow-up.');
    return `<div class="head"><div class="sub grow">Email and WhatsApp messages you can pick in Follow-ups and when sending properties.</div>${btn('Add template', { i: 'plus', a: 'data-act="tplNew"' })}</div>${body}`;
  }

  /* ---------------- Add / edit follow-up ---------------- */
  /** Template dropdown; choosing one fills the subject and message boxes of the form. */
  function picker(f: Any) {
    if (f.kind !== 'WhatsApp' && f.kind !== 'Email') return '';
    const key = f.kind + ':' + (f.tpl || ''); const t = byId(f.tpl);
    if (S.tpl.loaded && f.tpl && !(t && (f.kind === 'Email' ? t.emailBody : t.whatsapp))) f.tpl = '';
    else if (t && f.tplKey !== key) { f.tplKey = key; f.note = f.kind === 'Email' ? t.emailBody : t.whatsapp; if (f.kind === 'Email') f.subject = t.emailSubject; }
    return fld('Template', 'd.fu.tpl', { opts: options(f.kind), rer: 1 });
  }

  /* ---------------- Send to client (Matches) and Share properties ---------------- */
  /** Template dropdown of 'Send to client' (D = S.d.send) with the chosen text ready to edit. */
  function sendFields(D: Any, em: boolean) {
    const t = byId(D.tpl); const key = (em ? 'Email:' : 'WhatsApp:') + (D.tpl || '');
    if (D.tpl && !(t && (em ? t.emailBody : t.whatsapp))) D.tpl = '';
    if (!D.tpl) { if (D.tplKey) { D.tplKey = ''; D.subject = ''; D.text = ''; } }
    else if (D.tplKey !== key) { D.tplKey = key; D.text = em ? t.emailBody : t.whatsapp; D.subject = em ? t.emailSubject : ''; }
    return fld('Template', 'd.send.tpl', { opts: options(em ? 'Email' : 'WhatsApp'), rer: 1 })
      + (D.tpl ? (em ? fld('Email subject', 'd.send.subject') : '') + fld(em ? 'Email body' : 'WhatsApp text', 'd.send.text', { rows: 6, hint: em && S.mailOk !== false ? 'The PDF and documents are attached.' : 'The PDF and document links are added below this text.' }) : '');
  }
  /** Same for 'Share properties', which offers both ways of sending in one dialog. */
  function shareFields(m: Any) {
    if (!S.d.share || S.d.share.m !== m) S.d.share = { m, tpl: '', tplKey: '', subject: '', mailText: '', waText: '' };
    const D = S.d.share; const t = byId(D.tpl);
    if (D.tplKey !== D.tpl) { D.tplKey = D.tpl; D.subject = t ? t.emailSubject : ''; D.mailText = t ? t.emailBody : ''; D.waText = t ? t.whatsapp : ''; }
    return fld('Template', 'd.share.tpl', { opts: [['', 'Choose a template…'], ...S.tpl.list.map((x: Any) => [x.id, x.name])], rer: 1 })
      + (t && t.whatsapp ? fld('WhatsApp text', 'd.share.waText', { rows: 4 }) : '') + (t && t.emailBody ? fld('Email subject', 'd.share.subject') + fld('Email body', 'd.share.mailText', { rows: 5 }) : '');
  }
  /** What 'Share properties' sends along for one channel (nothing = the standard message). */
  function shareText(em: boolean) {
    const D = S.d.share || {}; const s = (v: Any) => String(v || '').trim() || undefined;
    return !D.tpl ? {} : em ? { message: s(D.mailText), subject: s(D.subject) } : { message: s(D.waText) };
  }

  /* ---------------- Send ---------------- */
  /** Follow-ups store only a name, so several clients can share it: every one of them is returned and the user picks. */
  function people(name: string): Any[] {
    const last10 = (p: Any) => String(p.phone || '').replace(/\D/g, '').slice(-10);
    const pros = S.prospects.filter((p: Any) => p.name === name);
    const leads = S.leads.filter((l: Any) => l.name === name && l.stage !== 'Converted' && !l.prospectId && !pros.some((p: Any) => last10(p) && last10(p) === last10(l)));
    const shape = (p: Any, kind: string) => ({ key: kind + ':' + p.id, kind, p, num: String((p.waSame === false && p.wa ? p.wa : p.phone) || ''), email: String(p.email || '') });
    return pros.map((p: Any) => shape(p, 'prospect')).concat(leads.map((l: Any) => shape(l, 'lead')));
  }
  function target(): Any {
    const f = S.fus.find((x: Any) => x.id === S.modal.id); const all = f ? people(f.who) : [];
    return { f, all, who: all.length === 1 ? all[0] : all.find((x: Any) => x.key === S.d.fuSend.to) };
  }

  function sendModal(wrap: Any, cancel: string) {
    const D = S.d.fuSend; const { f, all, who } = target(); const em = D.kind === 'Email';
    if (!f) return wrap('Send message', '<div class="sub">This follow-up is no longer there.</div>', cancel);
    if (!all.length) return wrap('Send message', warn(`No lead or prospect is called <b>${esc(f.who)}</b>. Edit the follow-up and choose the person again.`), cancel);
    const key = D.kind + ':' + D.tpl; const t = byId(D.tpl);
    if (t && D.key !== key) { D.key = key; if (em && t.emailBody) { D.subject = t.emailSubject; D.msg = t.emailBody; } else if (!em && t.whatsapp) D.msg = t.whatsapp; else D.tpl = ''; S.err = {}; }
    const why = !who ? '' : em ? (S.mailOk !== false && !who.email ? who.p.name + ' has no email address saved.' : '') : who.p.waOk === false ? 'This number is flagged as not on WhatsApp.' : !waDigits(who.num) ? 'The phone number is hidden or incomplete.' : '';
    return wrap('Send message', `<div><b>${esc(f.who)}</b> <span class="sub">${who ? esc(em ? who.email : maskNum(who.num)) : ''}</span></div>
      ${all.length > 1 ? fld('More than one client has this name. Send to', 'd.fuSend.to', { req: 1, rer: 1, opts: [['', 'Choose the right person…'], ...all.map((x: Any) => [x.key, (x.kind === 'lead' ? 'Lead' : 'Prospect') + ' · ' + maskNum(x.num) + (x.email ? ' · ' + x.email : '')])] }) : ''}
      <div class="fld"><span class="l">Send by</span>${chipSet('d.fuSend.kind', ['WhatsApp', 'Email'], D.kind)}</div>${why ? warn(esc(why)) : ''}
      ${fld('Template', 'd.fuSend.tpl', { rer: 1, opts: options(D.kind) })}
      ${em ? fld('Email subject', 'd.fuSend.subject', { req: 1 }) : ''}${fld(em ? 'Email body' : 'WhatsApp text', 'd.fuSend.msg', { req: 1, rows: 8 })}`,
    cancel + btn(busy ? 'Sending…' : em ? (S.mailOk === false ? 'Open in Gmail' : 'Send email') : 'Send on WhatsApp', { i: em ? 'mail' : 'chat', a: 'data-act="fuMsgGo"' + (!who || why || busy ? ' disabled' : '') }), 560);
  }

  Object.assign(ACTS, {
    tplNew() { S.err = {}; S.d.tpl = { name: '', emailSubject: '', emailBody: '', whatsapp: '' }; S.modal = { t: 'tplEdit' }; render(); },
    tplEdit(el: Any) { const t = byId(el.dataset.id); if (!t) return; S.err = {}; S.d.tpl = { ...t }; S.modal = { t: 'tplEdit', id: t.id }; render(); },
    tplDel(el: Any) { S.modal = { t: 'tplDel', id: el.dataset.id }; render(); },
    tplDelGo() { void save('/' + S.modal.id, 'DELETE', null, 'Template deleted'); },
    tplStore() {
      const { name, emailSubject, emailBody, whatsapp } = S.d.tpl; const id = S.modal.id; const e: Any = {}; const has = (s: string) => !!String(s || '').trim();
      if (!has(name)) e['d.tpl.name'] = 'Enter a template name.';
      if (has(emailBody) && !has(emailSubject)) e['d.tpl.emailSubject'] = 'Enter the email subject.';
      if (has(emailSubject) && !has(emailBody)) e['d.tpl.emailBody'] = 'Enter the email body.';
      if (!has(emailSubject) && !has(emailBody) && !has(whatsapp)) e['d.tpl.whatsapp'] = 'Enter the email or the WhatsApp text.';
      if (Object.keys(e).length) { fail(e); return; }
      void save(id ? '/' + id : '', id ? 'PATCH' : 'POST', { name, emailSubject, emailBody, whatsapp }, 'Template saved');
    },
    // 'Send' on a follow-up.
    fuMsg(el: Any) {
      const f = S.fus.find((x: Any) => x.id === el.dataset.id); if (!f) return;
      const kind = f.kind === 'Email' ? 'Email' : 'WhatsApp';
      // a message already chosen on the follow-up (f.msg) is kept as it was typed there
      S.err = {}; S.d.fuSend = { to: '', kind, tpl: f.tpl || '', key: f.msg ? kind + ':' + f.tpl : '', subject: f.subject || '', msg: f.msg || '' };
      S.modal = { t: 'fuMsg', id: f.id }; render();
    },
    async fuMsgGo() {
      const D = S.d.fuSend; const { f, who } = target(); if (!f || !who || busy || !ADAPTER.api) return;
      const em = D.kind === 'Email'; const e: Any = {};
      if (em && !String(D.subject).trim()) e['d.fuSend.subject'] = 'Enter the email subject.';
      if (!String(D.msg).trim()) e['d.fuSend.msg'] = 'Enter the message or choose a template.';
      if (Object.keys(e).length) { fail(e); return; }
      if (!em) {
        const to = waDigits(who.num); if (!to) return;
        copyText(D.msg); window.open('https://wa.me/' + to + '?text=' + encodeURIComponent(D.msg), '_blank', 'noopener');
        S.modal = null; render(); toast('WhatsApp opened for ' + f.who + '. Press Send there.'); return;
      }
      if (S.mailOk === false) { openMail(who.email, D.subject, D.msg); S.modal = null; render(); toast('Gmail opened for ' + f.who + '. Press Send there.'); return; }
      busy = true; render();
      try {
        // the server reads the address from the saved record, so make sure recent edits have reached it
        if (ADAPTER.flushNow) await ADAPTER.flushNow(S);
        await ADAPTER.api('/mail/message', { method: 'POST', body: { [who.kind === 'lead' ? 'leadId' : 'prospectId']: who.p.id, subject: D.subject, body: D.msg } });
        busy = false; S.modal = null; render(); toast('Email sent to ' + f.who);
      } catch (x: Any) { busy = false; render(); toast((x && x.message) || 'The email could not be sent.'); }
    },
  });

  function modal(m: Any, wrap: Any, cancel: string): string | null {
    if (m.t === 'tplEdit') return wrap(m.id ? 'Edit template' : 'Add template', `${fld('Template name', 'd.tpl.name', { req: 1 })}${fld('Email subject', 'd.tpl.emailSubject')}${fld('Email body', 'd.tpl.emailBody', { rows: 6 })}${fld('WhatsApp text', 'd.tpl.whatsapp', { rows: 5 })}`, cancel + btn('Save template', { a: 'data-act="tplStore"' }), 560);
    if (m.t === 'tplDel') { const t = byId(m.id); return wrap('Delete this template?', `<div class="sub"><b>${esc(t ? t.name : '')}</b> will be deleted.</div>`, cancel + btn('Delete', { k: 'danger', a: 'data-act="tplDelGo"' })); }
    if (m.t === 'fuMsg') return sendModal(wrap, cancel);
    return null;
  }
  /** 'Send' button of one follow-up row. */
  const sendBtn = (f: Any) => (canW('visits') && canA('seeNumbers') ? btn('Send', { k: 'sm', i: 'chat', a: `data-act="fuMsg" data-id="${esc(f.id)}"` }) : '');

  // No email service connected (mailOk false): email opens in the member's own Gmail instead of being blocked.
  if (ADAPTER.api) ADAPTER.api('/mail/status').then((x: Any) => { S.mailOk = !!(x && x.configured); render(); }).catch(() => { S.mailOk = false; });
  void load();
  return { master, modal, picker, sendBtn, sendFields, shareFields, shareText, openMail };
}
