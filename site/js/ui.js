// Composants d'interface maison : feuille modale, calendrier, sélecteur d'heure, confirmation, saisie.
import { esc, icon, dayKey, addDays, keyParts, isoWeekday, holidayName, parisDate, parisParts, fmtTime } from './util.js';

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const WD = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const WD_SHORT = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
const M_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** Feuille glissant du bas de l'écran. Retourne { el, close }. */
export function openSheet(html, { onClose, label = '' } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal';
  wrap.innerHTML = `<div class="modal-bg" data-close></div><div class="modal-sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}"><div class="grab"></div>${html}</div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => wrap.classList.add('open'));
  const close = () => {
    wrap.classList.remove('open');
    document.body.classList.remove('no-scroll');
    setTimeout(() => wrap.remove(), 220);
    onClose?.();
  };
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  return { el: wrap.querySelector('.modal-sheet'), close };
}

/** Libellé court : « Aujourd'hui · 19:45 », « Demain · 08:00 », « sam. 13 déc. · 10:30 ». */
export function labelFor(key, time) {
  const today = dayKey(new Date());
  const { d, m } = keyParts(key);
  const raw = key === today ? "Aujourd'hui" : key === addDays(today, 1) ? 'Demain' : `${WD_SHORT[isoWeekday(key) - 1]} ${d} ${M_SHORT[m - 1]}`;
  const day = raw.charAt(0).toUpperCase() + raw.slice(1);
  return time ? `${day} · ${time}` : day;
}

/**
 * Sélecteur de date (et d'heure) aux couleurs de TCAT.
 * - net : réseau (pour griser les jours sans circulation et borner à la période publiée)
 * - value : Date initiale ; withTime : afficher le choix de l'heure
 * - onDone(Date, dayKey)
 */
export function dateTimeSheet({ net, value = new Date(), withTime = true, title = 'Date et heure', onDone }) {
  const p = parisParts(value);
  let sel = dayKey(value);
  let hour = p.h;
  let minute = Math.round(p.min / 5) * 5;
  if (minute === 60) { minute = 55; }
  let view = { y: p.y, m: p.m };
  const today = dayKey(new Date());
  const start = net?.validity.start || today;
  const end = net?.validity.end || addDays(today, 365);

  const { el, close } = openSheet(`
    <div class="sheet-title"><strong>${esc(title)}</strong><button class="icon-btn" data-close aria-label="Fermer">${icon('close')}</button></div>
    <div class="quick-days" id="qd"></div>
    <button class="cal-toggle" data-caltoggle aria-expanded="false">${icon('calendar', 18)}<span>Autre date</span></button>
    <div class="cal hidden" id="cal">
      <div class="cal-head"><button class="icon-btn" data-nav="-1" aria-label="Mois précédent">${icon('back', 20)}</button><strong id="cal-title"></strong><button class="icon-btn" data-nav="1" aria-label="Mois suivant">${icon('chevron', 20)}</button></div>
      <div class="cal-grid wd">${WD.map((w) => `<span>${w}</span>`).join('')}</div>
      <div class="cal-grid" id="cal-days"></div>
      <div class="cal-legend"><span><i class="lg-hol"></i>Jour férié</span><span><i class="lg-off"></i>Pas de bus</span></div>
    </div>
    ${withTime ? `
    <div class="time-pick">
      <div class="wheels">
        <div class="wheel-focus"></div>
        <div class="wheel" id="wh" aria-label="Heure">${Array.from({ length: 24 }, (_, i) => `<div>${String(i).padStart(2, '0')}</div>`).join('')}</div>
        <span class="colon">:</span>
        <div class="wheel" id="wm" aria-label="Minutes">${Array.from({ length: 12 }, (_, i) => `<div>${String(i * 5).padStart(2, '0')}</div>`).join('')}</div>
        <div class="wheel-fade top"></div><div class="wheel-fade bottom"></div>
      </div>
      <div class="time-quick">
        <button data-q="now">Maintenant</button><button data-q="15">+15 min</button><button data-q="60">+1 h</button>
      </div>
    </div>` : ''}
    <div class="sheet-foot"><p class="muted small" id="sum"></p><button class="btn primary" data-ok>Valider</button></div>
  `, { label: title });

  const summary = () => {
    const holi = holidayName(sel);
    const service = net ? net.hasService(sel) : true;
    el.querySelector('#sum').innerHTML = `${esc(labelFor(sel, withTime ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` : ''))}${holi ? ` · <b class="late">${esc(holi)}</b>` : ''}${!service ? ' · <b class="late">aucun bus publié</b>' : ''}`;
  };

  const drawQuick = () => {
    const days = [];
    for (let i = 0; i < 21; i++) {
      const k = addDays(today, i);
      if (k > end) break;
      days.push(k);
    }
    el.querySelector('#qd').innerHTML = days.map((k) => {
      const { d } = keyParts(k);
      const off = net && !net.hasService(k);
      return `<button class="qd ${k === sel ? 'on' : ''} ${off ? 'off' : ''}" data-day="${k}"><span>${k === today ? 'Auj.' : WD_SHORT[isoWeekday(k) - 1]}</span><b>${d}</b>${holidayName(k) ? '<i></i>' : ''}</button>`;
    }).join('');
    el.querySelector('#qd .on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  };

  const drawCal = () => {
    el.querySelector('#cal-title').textContent = `${MONTHS[view.m - 1]} ${view.y}`;
    const first = `${view.y}${String(view.m).padStart(2, '0')}01`;
    const offset = isoWeekday(first) - 1;
    const len = new Date(Date.UTC(view.y, view.m, 0)).getUTCDate();
    let html = '<span></span>'.repeat(offset);
    for (let d = 1; d <= len; d++) {
      const k = `${view.y}${String(view.m).padStart(2, '0')}${String(d).padStart(2, '0')}`;
      const out = k < start || k > end;
      const off = !out && net && !net.hasService(k);
      html += `<button class="day ${k === sel ? 'on' : ''} ${k === today ? 'today' : ''} ${off ? 'off' : ''}" data-day="${k}" ${out ? 'disabled' : ''}>${d}${holidayName(k) ? '<i></i>' : ''}</button>`;
    }
    el.querySelector('#cal-days').innerHTML = html;
    const firstKey = (y, m) => `${y}${String(m).padStart(2, '0')}01`;
    const prev = view.m === 1 ? [view.y - 1, 12] : [view.y, view.m - 1];
    const next = view.m === 12 ? [view.y + 1, 1] : [view.y, view.m + 1];
    el.querySelector('[data-nav="-1"]').disabled = addDays(firstKey(view.y, view.m), -1) < start;
    el.querySelector('[data-nav="1"]').disabled = firstKey(...next) > end;
    void prev;
  };

  el.addEventListener('click', (e) => {
    const day = e.target.closest('[data-day]');
    if (day && !day.disabled) {
      sel = day.dataset.day;
      const { y, m } = keyParts(sel);
      view = { y, m };
      drawQuick(); drawCal(); summary();
    }
    const tog = e.target.closest('[data-caltoggle]');
    if (tog) {
      const cal = el.querySelector('#cal');
      cal.classList.toggle('hidden');
      tog.setAttribute('aria-expanded', String(!cal.classList.contains('hidden')));
      tog.querySelector('span').textContent = cal.classList.contains('hidden') ? 'Autre date' : 'Masquer le calendrier';
    }
    const nav = e.target.closest('[data-nav]');
    if (nav && !nav.disabled) {
      const n = +nav.dataset.nav;
      view = { y: view.y + Math.floor((view.m - 1 + n) / 12), m: ((view.m - 1 + n + 12) % 12) + 1 };
      drawCal();
    }
    const q = e.target.closest('[data-q]');
    if (q) {
      const base = q.dataset.q === 'now' ? new Date() : parisDate(...Object.values(keyParts(sel)), hour, minute);
      const t = q.dataset.q === 'now' ? base : new Date(base.getTime() + +q.dataset.q * 60e3);
      const pp = parisParts(t);
      sel = dayKey(t); hour = pp.h; minute = Math.min(55, Math.round(pp.min / 5) * 5);
      view = { y: pp.y, m: pp.m };
      drawQuick(); drawCal(); setWheels(true); summary();
    }
    if (e.target.closest('[data-ok]')) {
      const { y, m, d } = keyParts(sel);
      close();
      onDone(withTime ? parisDate(y, m, d, hour, minute) : parisDate(y, m, d, 12), sel);
    }
  });

  // Roues d'heure et de minutes (défilement aimanté).
  const ITEM = 44;
  const wh = el.querySelector('#wh'), wm = el.querySelector('#wm');
  function setWheels(smooth = false) {
    if (!wh) return;
    wh.scrollTo({ top: hour * ITEM, behavior: smooth ? 'smooth' : 'auto' });
    wm.scrollTo({ top: (minute / 5) * ITEM, behavior: smooth ? 'smooth' : 'auto' });
  }
  const bindWheel = (w, set) => {
    let t;
    w.addEventListener('scroll', () => {
      clearTimeout(t);
      t = setTimeout(() => { set(Math.round(w.scrollTop / ITEM)); mark(); summary(); }, 90);
    }, { passive: true });
    w.addEventListener('click', (e) => {
      const items = [...w.children];
      const i = items.indexOf(e.target.closest('div'));
      if (i >= 0) w.scrollTo({ top: i * ITEM, behavior: 'smooth' });
    });
  };
  function mark() {
    if (!wh) return;
    [...wh.children].forEach((c, i) => c.classList.toggle('on', i === hour));
    [...wm.children].forEach((c, i) => c.classList.toggle('on', i * 5 === minute));
  }
  if (wh) {
    bindWheel(wh, (i) => { hour = Math.max(0, Math.min(23, i)); });
    bindWheel(wm, (i) => { minute = Math.max(0, Math.min(11, i)) * 5; });
    requestAnimationFrame(() => { setWheels(); mark(); });
  }
  if (!withTime) { el.querySelector('#cal').classList.remove('hidden'); el.querySelector('[data-caltoggle]').remove(); }
  drawQuick(); drawCal(); summary();
}

/** Confirmation (remplace window.confirm). */
export function confirmSheet({ title, text, ok = 'Confirmer', danger = false, onOk }) {
  const { el, close } = openSheet(`
    <div class="sheet-title"><strong>${esc(title)}</strong></div>
    ${text ? `<p class="muted">${esc(text)}</p>` : ''}
    <div class="sheet-actions"><button class="btn ghost" data-close>Annuler</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button></div>`, { label: title });
  el.querySelector('[data-ok]').onclick = () => { close(); onOk(); };
}

/** Saisie d'un texte (remplace window.prompt). */
export function promptSheet({ title, value = '', placeholder = '', ok = 'Enregistrer', onOk }) {
  const { el, close } = openSheet(`
    <div class="sheet-title"><strong>${esc(title)}</strong></div>
    <label class="field">${icon('star', 18)}<input id="ps" value="${esc(value)}" placeholder="${esc(placeholder)}" maxlength="60" enterkeyhint="done"></label>
    <div class="sheet-actions"><button class="btn ghost" data-close>Annuler</button><button class="btn primary" data-ok>${esc(ok)}</button></div>`, { label: title });
  const input = el.querySelector('#ps');
  const done = () => { close(); onOk(input.value.trim()); };
  el.querySelector('[data-ok]').onclick = done;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(); });
  setTimeout(() => { input.focus(); input.select(); }, 250);
}

/** Choix dans une liste (remplace <select>). */
export function choiceSheet({ title, options, value, onPick }) {
  const { el, close } = openSheet(`
    <div class="sheet-title"><strong>${esc(title)}</strong><button class="icon-btn" data-close aria-label="Fermer">${icon('close')}</button></div>
    <div class="choices">${options.map((o) => `<button class="choice ${o.value === value ? 'on' : ''}" data-v="${esc(o.value)}"><span>${esc(o.label)}</span>${o.value === value ? icon('check', 20) : ''}</button>`).join('')}</div>`, { label: title });
  el.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => { close(); onPick(b.dataset.v); }; });
}

export { fmtTime };

/** Petit message temporaire en bas de l'écran. */
export function toast(text) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = text;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2400);
}

/** Partage natif (iPhone : SMS, WhatsApp, Snapchat…) ou copie du lien. */
export async function share({ title, text, hash }) {
  const url = `${location.origin}${location.pathname}${hash}`;
  if (navigator.share) {
    try { await navigator.share({ title, text, url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Lien copié'); } catch { toast(url); }
}
