// Écrans de l'application (rendu HTML + interactions).
import { CONFIG } from './config.js';
import {
  esc, icon, fmtTime, fmtCountdown, fmtDistance, fmtDuration, fmtDateTime, fmtKey, fmtKeyLong, fmtShort, euro,
  lineColors, dayKey, addDays, dayKind, DAY_KIND_LABEL, holidayName, normalize, walkSeconds, store, distance,
} from './util.js';
import { CATEGORIES, SEVERITY } from './rt.js';
import { labelFor } from './ui.js';
import { quaisSection, quaiLabel, quaiName } from './guide.js';

// ---------- État partagé ----------
export const S = {
  net: null, rt: null, planner: null, fares: null, position: null, geoError: null,
  journey: { from: null, to: null, mode: 'now', when: null, results: null, error: null, busy: false },
};

export const fav = {
  lines: () => store.get('favLines', []),
  stops: () => store.get('favStops', []),
  trips: () => store.get('favTrips', []),
  toggleLine(id) { const l = fav.lines(); store.set('favLines', l.includes(id) ? l.filter((x) => x !== id) : [...l, id]); },
  toggleStop(id) { const l = fav.stops(); store.set('favStops', l.includes(id) ? l.filter((x) => x !== id) : [...l, id]); },
  addTrip(t) { store.set('favTrips', [...fav.trips(), t]); },
  removeTrip(i) { const l = fav.trips(); l.splice(i, 1); store.set('favTrips', l); },
};

// ---------- Composants ----------
export const badge = (route, size = '') => {
  const { bg, fg } = lineColors(route);
  return `<span class="badge ${size}" style="background:${bg};color:${fg}" aria-label="Ligne ${esc(route.badge)}">${esc(route.badge)}</span>`;
};

const header = (title, { back = true, actions = '' } = {}) => `
  <header class="topbar">
    ${back ? `<button class="icon-btn" data-action="back" aria-label="Retour">${icon('back')}</button>` : '<span></span>'}
    <h1>${esc(title)}</h1>
    <div class="topbar-actions">${actions}</div>
  </header>`;

const notice = (text, ic = 'info') => `<div class="notice">${icon(ic, 18)}<span>${esc(text)}</span></div>`;
const live = (compact = false) => `<span class="live"><span class="dot"></span>${compact ? '' : 'Temps réel'}</span>`;
const theo = '<span class="tag">Théorique</span>';
const chevron = `<span class="chev">${icon('chevron', 18)}</span>`;

function departureRow(d, now, showStop = false) {
  const est = S.rt.estimate(d, S.net);
  const shown = est?.time || d.time;
  let status;
  if (est?.skipped) status = '<span class="sev2">Passage supprimé</span>';
  else if (est) {
    const m = Math.trunc(est.delay / 60);
    status = `${live(true)} ${Math.abs(est.delay) >= 60 ? `<span class="${m > 0 ? 'late' : 'early'}">${m > 0 ? `Retard ${m} min` : `Avance ${-m} min`}</span>` : '<span class="ontime">À l\'heure</span>'} <span class="muted">· prévu ${fmtTime(d.time)}</span>`;
  } else status = theo;
  return `
    <div class="dep">
      ${badge(d.route)}
      <div class="dep-main">
        <div class="dep-dir">${esc(d.headsign)}</div>
        ${showStop ? `<div class="muted small">${esc(d.stop.name)}</div>` : ''}
        <div class="dep-status">${status}</div>
      </div>
      <div class="dep-time ${est && !est.skipped ? 'is-live' : ''}">
        ${est?.skipped ? '' : `<strong>${fmtCountdown(shown, now)}</strong><span class="muted small">${fmtTime(shown)}</span>`}
      </div>
    </div>`;
}

/** Regroupe les passages par ligne et direction : lecture plus rapide (« Ligne 3 → Ganne : 2 min, 17 min »). */
export function groupDepartures(deps) {
  const map = new Map();
  for (const d of deps) {
    const k = `${d.route.i}|${d.headsign}`;
    if (!map.has(k)) map.set(k, { route: d.route, headsign: d.headsign, items: [] });
    map.get(k).items.push(d);
  }
  return [...map.values()];
}

function groupRow(g, now, max = 3, link = false) {
  if (link) {
    const st = g.items[0].stop;
    const multi = S.net.places[st.place].stops.length > 1;
    return `<a class="grp-link" href="#/guide/${encodeURIComponent(st.id)}?ligne=${encodeURIComponent(g.route.id)}" aria-label="Rejoindre le quai">${groupRow(g, now, max)}${multi ? `<span class="quai-hint">${icon('pin', 14)} ${esc(quaiName(st.i))} · Me guider</span>` : ''}</a>`;
  }
  const items = g.items.slice(0, max).map((d) => ({ d, est: S.rt.estimate(d, S.net) }));
  const [first, ...rest] = items;
  const shown = (x) => x.est?.time || x.d.time;
  const delay = first.est && !first.est.skipped && Math.abs(first.est.delay) >= 60 ? Math.trunc(first.est.delay / 60) : 0;
  return `
    <div class="grp">
      ${badge(g.route)}
      <div class="grp-main">
        <div class="dep-dir">${esc(g.headsign)}</div>
        <div class="dep-status">${first.est?.skipped ? '<span class="sev2">Supprimé</span>' : first.est ? `${live(true)}<span class="${delay > 0 ? 'late' : delay < 0 ? 'early' : 'ontime'}">${delay > 0 ? `+${delay} min` : delay < 0 ? `${delay} min` : "À l'heure"}</span>` : theo}
          ${rest.length ? `<span class="muted">puis ${rest.map((x) => `<b class="${x.est && !x.est.skipped ? 'is-live' : ''}">${x.est?.skipped ? '—' : fmtCountdown(shown(x), now)}</b>`).join(', ')}</span>` : ''}</div>
      </div>
      <div class="dep-time ${first.est && !first.est.skipped ? 'is-live' : ''}">
        ${first.est?.skipped ? '' : `<strong>${fmtCountdown(shown(first), now)}</strong><span class="muted small">${fmtTime(shown(first))}</span>`}
      </div>
    </div>`;
}

export function lineGroups(routes) {
  const scol = /^(2[1-9]|3[0-8])$/;
  const main = /^(\d{1,2}|D\d|N|10\d)$/;
  const extra = /^(\d[A-C]|CI|ZI|ZI TAD)$/;
  const groups = [['Lignes principales', []], ['Lignes complémentaires', []], ['Lignes scolaires', []], ['Autres services', []]];
  for (const r of routes) {
    const b = r.badge;
    if (scol.test(b)) groups[2][1].push(r);
    else if (main.test(b)) groups[0][1].push(r);
    else if (extra.test(b)) groups[1][1].push(r);
    else groups[3][1].push(r);
  }
  return groups.filter(([, l]) => l.length);
}

const sectionTitle = (t, sub = '', right = '') => `<div class="section-title"><div><h2>${esc(t)}</h2>${sub ? `<p class="muted small">${esc(sub)}</p>` : ''}</div>${right}</div>`;

function trafficCard() {
  const st = S.rt.status.alerts, a = S.rt.active;
  let ic = 'alert', tone = 'warn', title, sub;
  if (st === 'unavailable') { ic = 'wifiOff'; tone = 'muted'; title = 'Info trafic indisponible'; sub = 'Le flux officiel ne répond pas. Consultez tcat.fr.'; }
  else if (st === 'unknown') { ic = 'info'; tone = 'muted'; title = 'Info trafic…'; sub = 'Interrogation du flux officiel TCAT'; }
  else if (!a.length) { ic = 'check'; tone = 'ok'; title = 'Aucune perturbation signalée'; sub = st === 'stale' ? 'Flux officiel non mis à jour récemment' : "Selon le flux d'alertes officiel TCAT"; }
  else { tone = a.some((d) => d.severity === 2) ? 'bad' : 'warn'; title = `${a.length} perturbation${a.length > 1 ? 's' : ''} en cours`; sub = a[0].title; }
  return `<a class="card row-card" href="#/perturbations"><span class="tile-ic ${tone}">${icon(ic)}</span><span class="grow"><strong>${esc(title)}</strong><span class="muted small clamp2">${esc(sub)}</span></span>${chevron}</a>`;
}

// ---------- Accueil ----------
export function homeView() {
  const net = S.net, now = new Date();
  const favStops = fav.stops().map((id) => net.placeById.get(id)).filter(Boolean).slice(0, 2);
  const nearestPlace = S.position ? net.nearest(S.position.lat, S.position.lon, 1)[0]?.place : null;
  const depPlaces = favStops.length ? favStops : nearestPlace ? [nearestPlace] : [];
  const favLines = fav.lines().map((id) => net.routeById.get(id)).filter(Boolean);
  const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

  let nearby;
  if (S.geoError === 'denied') nearby = notice('La localisation est refusée pour ce site. Autorisez-la dans Réglages > Safari > Localisation.', 'pin');
  else if (!S.position) nearby = `<button class="card row-card" data-action="locate"><span class="tile-ic gold">${icon('locate')}</span><span class="grow"><strong>Trouver les arrêts proches</strong><span class="muted small">Votre position reste sur votre téléphone.</span></span>${chevron}</button>`;
  else {
    const list = net.nearest(S.position.lat, S.position.lon, 4);
    nearby = list.length ? `<div class="card list">${list.map(({ place, distance: d }) => `
      <a class="list-row" href="#/arret/${encodeURIComponent(place.id)}">
        <span class="grow"><strong>${esc(place.name)}</strong><span class="badges">${place.routeList.slice(0, 6).map((r) => badge(r, 'sm')).join('')}</span>${nextLine(place, now)}</span>
        <span class="right"><strong class="num">${fmtDistance(d)}</strong><span class="muted small">${Math.ceil(walkSeconds(d) / 60)} min à pied</span></span>
      </a>`).join('')}</div>` : notice('Aucun arrêt TCAT à moins de 1,5 km.', 'pin');
  }

  const board = (p, kicker) => {
    const groups = groupDepartures(net.departures(p, new Date(now - 60e3), { limit: 40 })).slice(0, 5);
    const dist = S.position ? distance(S.position.lat, S.position.lon, p.lat, p.lon) : null;
    return `<section class="board" aria-label="Départs à ${esc(p.name)}">
      <a class="plate" href="#/arret/${encodeURIComponent(p.id)}"><span class="pole"></span>
        <span class="name"><span class="kicker">${esc(kicker)}${dist != null ? ` à ${fmtDistance(dist)}, ${Math.ceil(walkSeconds(dist) / 60)} min à pied` : ''}</span><h2>${esc(p.name)}</h2>
        <span class="badges">${p.routeList.slice(0, 9).map((r) => badge(r, 'sm')).join('')}</span></span>
        <span class="open chev">${icon('chevron', 22)}</span></a>
      ${groups.length ? groups.map((g) => groupRow(g, now, 3)).join('') : '<p class="board-empty">Aucun passage prévu dans les 4 prochaines heures.</p>'}
      ${lastBusLine(p, now)}
    </section>`;
  };
  const daily = dailyTrips(now);
  const others = S.position ? net.nearest(S.position.lat, S.position.lon, 5).filter((x) => !depPlaces.includes(x.place)).slice(0, 4) : [];
  const news = S.news?.items?.slice(0, 3) || [];

  return `
  <div class="page home">
    <div class="masthead">
      <div class="wordmark">${logo(30)}<span>TCAT</span></div>
      <a class="icon-btn" href="#/parametres" aria-label="Paramètres">${icon('gear', 22)}</a>
    </div>
    <button class="searchbar" data-action="search">${icon('search', 20)}<span>Où souhaitez-vous aller ?</span></button>
    ${!isStandalone && isIOS ? `<div class="card install">${icon('share', 20)}<span>Pour l'installer : bouton <strong>Partager</strong> de Safari, puis <strong>Sur l'écran d'accueil</strong>.</span></div>` : ''}
    ${trafficCard()}
    ${daily}
    ${depPlaces.length ? depPlaces.map((p) => board(p, favStops.includes(p) ? 'Arrêt favori' : 'Arrêt le plus proche')).join('')
      : S.geoError === 'denied' ? notice('Localisation refusée. Autorisez-la dans Réglages, Safari, Localisation, ou ajoutez un arrêt en favori.', 'pin')
      : `<button class="card row-card" data-action="locate"><span class="tile-ic gold">${icon('locate')}</span><span class="grow"><strong>Afficher les départs près de moi</strong><span class="muted small">Votre position reste sur ce téléphone.</span></span>${chevron}</button>`}
    ${others.length ? `${sectionTitle('Autres arrêts proches')}<div class="card list">${others.map(({ place, distance: d }) => `
      <a class="list-row" href="#/arret/${encodeURIComponent(place.id)}">
        <span class="grow"><strong>${esc(place.name)}</strong>${nextLine(place, now)}</span>
        <span class="right"><strong class="num">${fmtDistance(d)}</strong><span class="muted small">${Math.ceil(walkSeconds(d) / 60)} min</span></span>
      </a>`).join('')}</div>` : ''}
    ${favLines.length ? `${sectionTitle('Lignes favorites')}<div class="hscroll">${favLines.map((r) => {
      const n = S.rt.forRoute(r.id).length;
      return `<a class="fav-line" href="#/ligne/${encodeURIComponent(r.id)}">${badge(r, 'lg')}<span class="small late">${n ? `${n} info${n > 1 ? 's' : ''}` : '&nbsp;'}</span></a>`;
    }).join('')}</div>` : ''}
    ${news.length ? `${sectionTitle('Actualités TCAT', '', `<a class="link-btn" href="${CONFIG.links.news}" target="_blank" rel="noopener">tcat.fr</a>`)}
      <div class="card list">${news.map((n) => `<a class="news-row" href="${esc(n.link)}" target="_blank" rel="noopener"><time>${esc(fmtShort(new Date(n.date)))}</time><strong>${esc(n.title)}</strong></a>`).join('')}</div>` : ''}
    <div class="card list">
      <a class="list-row" href="#/tarifs"><span class="tile-ic">${icon('card', 20)}</span><span class="grow"><strong>Tarifs et titres</strong><span class="muted small">Grille officielle et comparateur</span></span>${chevron}</a>
      <a class="list-row" href="#/carte"><span class="tile-ic">${icon('map', 20)}</span><span class="grow"><strong>Plan du réseau</strong><span class="muted small">${net.sortedRoutes.length} lignes, bus en direct</span></span>${chevron}</a>
    </div>
    <p class="footnote">${net.validity.start ? `Horaires officiels valables du ${fmtKey(net.validity.start)} au ${fmtKey(net.validity.end)}. ` : ''}Données TCAT / Troyes Champagne Métropole, transport.data.gouv.fr (licence ODbL). Application indépendante.</p>
  </div>`;
}

/** Après 19 h : rappel du dernier départ de chaque ligne à cet arrêt. */
function lastBusLine(place, now) {
  const h = +fmtTime(now).slice(0, 2);
  if (h < 19 && h >= 4) return '';
  const last = S.net.lastDepartures(place, now).slice(0, 4);
  if (!last.length) return '<div class="board-foot"><span class="late">Plus aucun départ ce soir à cet arrêt</span></div>';
  return `<div class="board-foot lastbus"><span class="muted small">Derniers départs</span><span class="lb-list">${last.map((d) => `<span>${badge(d.route, 'xs')} <b class="num">${fmtTime(d.time)}</b></span>`).join('')}</span></div>`;
}

/** Trajets enregistrés : prochain départ calculé automatiquement (retour inversé l'après-midi). */
const dailyCache = new Map();
function dailyTrips(now) {
  const trips = fav.trips();
  if (!trips.length) {
    return `<a class="card row-card" href="#/trajets"><span class="tile-ic">${icon('route', 20)}</span><span class="grow"><strong>Ajoutez votre trajet du quotidien</strong><span class="muted small">Le prochain bus s'affichera ici chaque jour</span></span>${chevron}</a>`;
  }
  const evening = +fmtTime(now).slice(0, 2) >= 14;
  const rows = trips.slice(0, 2).map((t, i) => {
    const reverse = evening && t.roundTrip !== false;
    const from = reverse ? t.to : t.from, to = reverse ? t.from : t.to;
    let body;
    if (!S.planner) body = '<span class="muted small">Calcul du prochain départ…</span>';
    else {
      const key = `${i}|${reverse}|${Math.floor(now / 60000)}`;
      if (!dailyCache.has(key)) dailyCache.set(key, S.planner.plan(from, to, now, { max: 2 }).filter((j) => j.legs.some((l) => l.kind === 'ride'))[0] || null);
      const j = dailyCache.get(key);
      if (!j) body = '<span class="muted small">Pas de bus dans les 4 prochaines heures</span>';
      else {
        const ride = j.legs.find((l) => l.kind === 'ride');
        const leave = Math.round((j.dep - now) / 60000);
        body = `<span class="dt-legs">${j.legs.filter((l) => l.kind === 'ride').map((l) => badge(l.route, 'sm')).join(`<span class="muted">${icon('chevron', 12)}</span>`)}<span class="small">bus à <b class="num">${fmtTime(ride.dep)}</b> à ${esc(ride.from.name)}</span></span>
          <span class="muted small">${leave <= 0 ? 'Partez maintenant' : `Partez dans ${leave} min`}, arrivée ${fmtTime(j.arr)}</span>`;
      }
    }
    return `<a class="list-row daily" href="#/trajets?favori=${i}${reverse ? '&retour=1' : ''}"><span class="grow"><strong>${esc(reverse ? `${t.to.name} → ${t.from.name}` : t.label)}</strong>${body}</span>${chevron}</a>`;
  });
  return `${sectionTitle('Mes trajets', evening ? 'Retour affiché l\'après-midi' : '')}<div class="card list">${rows.join('')}</div>`;
}

function greeting(now) {
  const h = +fmtTime(now).slice(0, 2);
  return h < 5 ? 'Bonne nuit' : h < 18 ? 'Bonjour' : 'Bonsoir';
}
const fmtDayNow = (d) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' }).format(d);

function nextLine(place, now) {
  const d = S.net.departures(place, now, { limit: 1, windowSec: 2 * 3600 })[0];
  if (!d) return '<span class="muted small">Pas de passage dans les 2 h</span>';
  const est = S.rt.estimate(d, S.net);
  return `<span class="small next">${badge(d.route, 'xs')} ${esc(d.headsign)} · <b class="${est && !est.skipped ? 'is-live' : ''}">${fmtCountdown(est?.time || d.time, now)}</b></span>`;
}

export function logo(size = 30) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="10" fill="#FFC20E"/><path d="M14 19h36M32 19v31" stroke="#18202B" stroke-width="8"/><rect x="14" y="50" width="36" height="4" fill="#18202B"/></svg>`;
}

// ---------- Horaires ----------
/** Barre de titre pleine avec onglets soulignés (écrans principaux). */
export function appBar(title, tabs = null, active = null) {
  return `<header class="appbar"><h1>${esc(title)}</h1>${tabs ? `<nav class="appbar-tabs">${tabs.map(([k, label, href]) => `<a href="${href}" class="${k === active ? 'on' : ''}" ${k === active ? 'aria-current="page"' : ''}>${esc(label)}</a>`).join('')}</nav>` : ''}</header>`;
}

/** Carte de ligne : pastille ronde, nom, directions, signal de perturbation sur la pastille. */
function lineCard(r) {
  const net = S.net;
  const alerts = S.rt.forRoute(r.id);
  const hs = [...new Set((net.directions.get(r.i) || []).map((d) => d.headsign))].filter((h) => h.toLowerCase() !== r.badge.toLowerCase());
  const works = alerts.some((d) => d.category === 'works' || d.category === 'detour');
  return `<a class="line-card" href="#/ligne/${encodeURIComponent(r.id)}" data-testid="line-${esc(r.badge)}">
    <span class="badge-wrap">${badge(r, 'round')}${alerts.length ? `<i class="badge-flag ${works ? 'works' : ''}" aria-label="Perturbation">${works ? cone() : '!'}</i>` : ''}</span>
    <span class="grow"><strong>${esc(r.name)}</strong><span class="muted small">${hs.length ? `Vers ${hs.map(esc).join(' ou ')}` : 'TCAT'}</span></span>
  </a>`;
}
const cone = () => '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.5 3h5l1.3 5H8.2zM7.7 10h8.6l1.1 4.5H6.6zM6 16.5h12l1 3.5H5zM3 21h18v2H3z"/></svg>';

export function schedulesView(params) {
  const mode = params.get('mode') || 'lignes';
  const q = params.get('q') || '';
  const net = S.net;
  let body;
  if (mode === 'lignes') {
    const nq = normalize(q).trim();
    const routes = net.sortedRoutes.filter((r) => !nq || normalize(r.badge).startsWith(nq) || normalize(r.long).includes(nq));
    body = routes.length ? lineGroups(routes).map(([title, list]) => `
      ${nq ? '' : `<p class="group-title">${title}</p>`}
      <div class="cards">${list.map(lineCard).join('')}</div>`).join('') : notice('Aucune ligne ne correspond.', 'search');
  } else if (mode === 'favoris') {
    const lines = fav.lines().map((id) => net.routeById.get(id)).filter(Boolean);
    const stops = fav.stops().map((id) => net.placeById.get(id)).filter(Boolean);
    body = !lines.length && !stops.length ? `<div class="empty">${icon('star', 40)}<h3>Aucun favori</h3><p>Touchez l'étoile d'une ligne ou d'un arrêt pour le retrouver ici.</p></div>`
      : `${lines.length ? `<p class="group-title">Lignes</p><div class="cards">${lines.map(lineCard).join('')}</div>` : ''}
         ${stops.length ? `<p class="group-title">Arrêts</p><div class="cards">${stops.map(stopCard).join('')}</div>` : ''}`;
  } else {
    const places = q ? net.searchPlaces(q) : (S.position ? net.nearest(S.position.lat, S.position.lon, 8).map((x) => x.place) : []);
    body = places.length ? `${!q ? '<p class="group-title">À proximité</p>' : ''}<div class="cards">${places.map(stopCard).join('')}</div>`
      : notice(q ? 'Aucun arrêt trouvé.' : "Saisissez le nom d'un arrêt.", 'search');
  }
  const tabs = [['favoris', 'Favoris', '#/horaires?mode=favoris'], ['lignes', 'Lignes', '#/horaires?mode=lignes'], ['arrets', 'Arrêts', '#/horaires?mode=arrets']];
  return `
  <div class="page has-appbar">
    ${appBar('Horaires', tabs, mode)}
    ${mode === 'favoris' ? '' : `<div class="search-strip"><label class="field">${icon('search', 18)}<input type="search" id="sched-q" value="${esc(q)}" placeholder="Rechercher" aria-label="${mode === 'lignes' ? 'Rechercher une ligne' : 'Rechercher un arrêt'}" autocomplete="off"></label></div>`}
    <div id="sched-results">${body}</div>
  </div>`;
}

function stopCard(p) {
  return `<a class="line-card" href="#/arret/${encodeURIComponent(p.id)}"><span class="stop-ic">${icon('pin', 20)}</span><span class="grow"><strong>${esc(p.name)}</strong><span class="badges">${p.routeList.slice(0, 10).map((r) => badge(r, 'sm')).join('')}</span></span></a>`;
}

export function mountSchedules(params, rerender) {
  const input = document.getElementById('sched-q');
  input?.addEventListener('input', () => {
    params.set('q', input.value);
    history.replaceState(null, '', `#/horaires?${params}`);
    const html = schedulesView(params);
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    document.getElementById('sched-results').replaceWith(tmp.querySelector('#sched-results'));
  });
}

export function lineView(id, params) {
  const net = S.net, r = net.routeById.get(id);
  if (!r) return missing();
  const dirs = net.directions.get(r.i) || [];
  const di = Math.min(+(params.get('sens') || 0), Math.max(0, dirs.length - 1));
  const isFav = fav.lines().includes(r.id);
  const alerts = S.rt.forRoute(r.id);
  const { bg } = lineColors(r);
  const dir = dirs[di];
  return `
  <div class="page">
    ${header(`Ligne ${r.badge}`, { actions: `<button class="icon-btn" data-action="share-line" data-id="${esc(r.id)}" aria-label="Partager">${icon('share')}</button><button class="icon-btn ${isFav ? 'gold' : ''}" data-action="fav-line" data-id="${esc(r.id)}" aria-label="${isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}" aria-pressed="${isFav}">${icon('star', 22, isFav ? 'filled' : '')}</button>` })}
    <div class="line-hero">${badge(r, 'xl')}<div><strong>${esc(r.name)}</strong><span class="muted small">${dir ? dir.stops.length : 0} arrêts</span></div></div>
    <a class="btn ghost" href="#/carte?ligne=${encodeURIComponent(r.id)}">${icon('map', 18)} Voir le tracé sur la carte</a>
    ${alerts.length ? `${sectionTitle('Perturbations')}<div class="card list">${alerts.map(disruptionRow).join('')}</div>` : ''}
    ${dirs.length > 1 ? `<div class="segmented">${dirs.map((d, i) => `<a href="#/ligne/${encodeURIComponent(r.id)}?sens=${i}" class="${i === di ? 'on' : ''}">→ ${esc(d.headsign)}</a>`).join('')}</div>` : ''}
    ${dir ? `<div class="card list timeline" style="--line:${bg}">${dir.stops.map((s, k) => {
      const stop = net.stops[s], place = net.places[stop.place];
      const others = place.routeList.filter((x) => x.i !== r.i).slice(0, 5);
      return `<a class="list-row tl ${k === 0 ? 'first' : ''} ${k === dir.stops.length - 1 ? 'last' : ''}" href="#/arret/${encodeURIComponent(place.id)}?ligne=${encodeURIComponent(r.id)}">
        <span class="tl-dot"></span><span class="grow"><span class="${k === 0 || k === dir.stops.length - 1 ? 'strong' : ''}">${esc(stop.name)}</span>${others.length ? `<span class="badges">${others.map((x) => badge(x, 'sm')).join('')}</span>` : ''}</span>${chevron}</a>`;
    }).join('')}</div>` : notice('Aucun parcours publié pour cette ligne.')}
  </div>`;
}

// ---------- Arrêt ----------
export function stopView(id, params) {
  const net = S.net, place = net.placeById.get(id);
  if (!place) return missing();
  const tab = params.get('vue') || 'passages';
  const routeId = params.get('ligne');
  const route = routeId ? net.routeById.get(routeId) : null;
  const isFav = fav.stops().includes(place.id);
  const base = `#/arret/${encodeURIComponent(place.id)}`;
  const q = (o) => { const p = new URLSearchParams(params); for (const [k, v] of Object.entries(o)) { if (v == null) p.delete(k); else p.set(k, v); } return `${base}?${p}`; };
  const stopAlerts = S.rt.active.filter((d) => d.stopIds.some((sid) => place.stops.some((s) => net.stops[s].id === sid)));

  const chips = `<div class="hscroll chips">
    <a class="chip ${!route ? 'on' : ''}" href="${q({ ligne: null, sens: null })}">Toutes</a>
    ${place.routeList.map((r) => `<a class="chip-badge ${route?.i === r.i ? 'on' : ''} ${route && route.i !== r.i ? 'dim' : ''}" href="${q({ ligne: route?.i === r.i ? null : r.id, sens: null })}">${badge(r)}</a>`).join('')}
  </div>`;

  let body;
  if (tab === 'passages') {
    const last = net.lastDepartures(place, new Date()).filter((d) => !route || d.route.i === route.i);
    body = `<div id="live-deps">${stopDepartures(place, route)}</div>
      ${quaisSection(place)}
      ${sectionTitle('Derniers départs du jour')}
      ${last.length ? `<div class="card list">${last.map((d) => `<div class="list-row">${badge(d.route, 'sm')}<span class="grow">${esc(d.headsign)}</span><strong class="num cond">${fmtTime(d.time)}</strong></div>`).join('')}</div>`
        : notice('Plus aucun départ aujourd\'hui à cet arrêt.', 'clock')}`;
  } else {
    const today = dayKey(new Date());
    const day = params.get('jour') || today;
    const kinds = ['weekday', 'saturday', 'sunday', 'holiday'].map((k) => {
      let d = k === 'weekday' && dayKind(today) === 'weekday' ? addDays(today, 1) : today;
      for (let i = 0; i < 400 && dayKind(d) !== k; i++) d = addDays(d, 1);
      return [k, d];
    });
    const kind = dayKind(day);
    const out = day < net.validity.start || day > net.validity.end;
    let table = notice('Choisissez une ligne ci-dessus pour afficher sa fiche horaire.', 'info');
    if (route) {
      const dirs = (net.directions.get(route.i) || []).filter((d) => d.stops.some((s) => place.stops.includes(s)));
      const dirParam = params.get('sens');
      const dir = dirs.length > 1 ? (dirParam != null ? +dirParam : dirs[0].dir) : null;
      const rows = net.timetable(place, route.i, dir, day);
      table = `${dirs.length > 1 ? `<div class="segmented small">${dirs.map((d) => `<a href="${q({ sens: d.dir })}" class="${d.dir === dir ? 'on' : ''}">→ ${esc(d.headsign)}</a>`).join('')}</div>` : ''}
        ${rows.length ? timetableGrid(route, rows) : notice(`Aucun passage de la ligne ${route.badge} à cet arrêt ce jour-là.`, 'calendar')}`;
    }
    body = `
      <div class="hscroll chips">
        <a class="chip ${day === today ? 'on' : ''}" href="${q({ jour: null })}">Aujourd'hui</a>
        ${kinds.map(([k, d]) => `<a class="chip ${day === d && day !== today ? 'on' : ''}" href="${q({ jour: d })}">${DAY_KIND_LABEL[k]}</a>`).join('')}
      </div>
      <div class="day-row"><button class="when-btn sm" data-action="pick-day" data-day="${day}">${icon('calendar', 18)}<strong>${esc(labelFor(day))}</strong><span class="chev">${icon('chevron', 16)}</span></button><span class="pill ${kind === 'holiday' ? 'warn' : 'blue'}">${holidayName(day) ? `Férié · ${esc(holidayName(day))}` : DAY_KIND_LABEL[kind]}</span></div>
      <p class="muted small">${esc(fmtKeyLong(day))}</p>
      ${out ? notice('Cette date est hors de la période couverte par les horaires officiels publiés.', 'calendar') : ''}
      ${table}
      <p class="footnote">Horaires théoriques issus des données officielles TCAT. Ils peuvent différer en cas de perturbation.</p>`;
  }

  return `
  <div class="page">
    ${header(place.name, { actions: `
      <button class="icon-btn" data-action="share-stop" data-id="${esc(place.id)}" aria-label="Partager">${icon('share')}</button>
      <a class="icon-btn" href="#/trajets?vers=${encodeURIComponent(place.id)}" aria-label="Itinéraire vers cet arrêt">${icon('route')}</a>
      <button class="icon-btn ${isFav ? 'gold' : ''}" data-action="fav-stop" data-id="${esc(place.id)}" aria-label="${isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}" aria-pressed="${isFav}">${icon('star', 22, isFav ? 'filled' : '')}</button>` })}
    <h2 class="hero-title">${esc(place.name)}</h2>
    ${accessLine(place)}
    ${stopAlerts.map((d) => `<a class="alert-line" href="#/perturbation/${encodeURIComponent(d.id)}">${icon('alert', 16)} ${esc(d.title)}</a>`).join('')}
    <div class="segmented">
      <a href="${q({ vue: 'passages' })}" class="${tab === 'passages' ? 'on' : ''}">Prochains passages</a>
      <a href="${q({ vue: 'horaires' })}" class="${tab === 'horaires' ? 'on' : ''}">Horaires</a>
    </div>
    ${chips}
    ${body}
  </div>`;
}

export function accessLine(place) {
  if (!S.net.hasAccessData || place.access === 'unknown') return '';
  const txt = { yes: 'Arrêt accessible en fauteuil roulant', partial: 'Accessible en fauteuil sur certains quais', no: 'Arrêt non accessible en fauteuil roulant' }[place.access];
  return `<p class="access ${place.access}">${wheel()} ${txt}</p>`;
}
export const wheel = () => '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="4" r="1.6"/><path d="M11 7v6h5l2 5"/><path d="M8 10.5a5.5 5.5 0 1 0 7 7.5"/></svg>';

export function stopDepartures(place, route) {
  const net = S.net, now = new Date();
  const routes = route ? new Set([route.i]) : null;
  const deps = net.departures(place, new Date(now - 120e3), { limit: 30, routes, windowSec: 6 * 3600 })
    .filter((d) => (S.rt.estimate(d, net)?.time || d.time) >= new Date(now - 30e3));
  const st = S.rt.status.trips;
  const status = st === 'available' ? `<p class="small muted">${live()} mis à jour à ${fmtTime(S.rt.updatedAt.trips)}</p>`
    : st === 'unknown' ? '' : notice('Temps réel indisponible : horaires théoriques affichés.', 'clock');
  return `${status}${deps.length ? `<div class="card list deps">${groupDepartures(deps).map((g) => groupRow(g, now, 4, true)).join('')}</div>`
    : notice(net.hasService(dayKey(now)) ? 'Aucun passage prévu dans les 6 prochaines heures.' : "Aucune circulation prévue aujourd'hui selon les horaires officiels.", 'clock')}`;
}

function timetableGrid(route, rows) {
  const groups = new Map();
  for (const d of rows) {
    const [h, m] = fmtTime(d.time).split(':');
    if (!groups.has(h)) groups.set(h, []);
    groups.get(h).push(m);
  }
  return `<div class="card timetable"><div class="tt-head">${badge(route, 'sm')}<span class="muted small">${rows.length} passages</span></div>
    ${[...groups].map(([h, ms]) => `<div class="tt-row"><strong>${h} h</strong><span>${ms.join('<i></i>')}</span></div>`).join('')}</div>`;
}

export function mountStop(params) {
  const input = document.getElementById('tt-date');
  input?.addEventListener('change', () => {
    if (!input.value) return;
    params.set('jour', input.value.replaceAll('-', ''));
    location.hash = `${location.hash.split('?')[0]}?${params}`;
  });
}

// ---------- Perturbations ----------
function disruptionRow(d) {
  const routes = d.routeIds.map((id) => S.net.routeById.get(id)).filter(Boolean);
  return `<a class="list-row disruption" href="#/perturbation/${encodeURIComponent(d.id)}">
    <span class="tile-ic sev-${d.severity}">${icon('alert', 18)}</span>
    <span class="grow"><span class="pills"><span class="pill sev-${d.severity}">${SEVERITY[d.severity]}</span><span class="muted small">${CATEGORIES[d.category]}</span></span>
      <strong class="clamp3">${esc(d.title)}</strong>
      ${d.networkWide ? '<span class="small strong">Tout le réseau</span>' : routes.length ? `<span class="badges">${routes.slice(0, 8).map((r) => badge(r, 'sm')).join('')}</span>` : ''}
      ${d.start ? `<span class="muted small">${d.end ? `Du ${fmtDateTime(d.start)} au ${fmtDateTime(d.end)}` : `Depuis le ${fmtDateTime(d.start)} — fin non communiquée`}</span>` : ''}
    </span></a>`;
}

export function disruptionsView(params) {
  const cat = params.get('cat');
  const upcoming = params.get('avenir') === '1';
  const all = upcoming ? S.rt.disruptions : S.rt.active;
  const list = all.filter((d) => !cat || d.category === cat);
  const st = S.rt.status.alerts;
  const status = st === 'available' ? `<p class="small muted">${live()} mis à jour à ${fmtTime(S.rt.updatedAt.alerts)}${S.rt.alertsSource === 'relay' ? ' · relevé du flux officiel toutes les 10 min' : ''}</p>`
    : st === 'stale' ? notice("Le flux officiel n'a pas été mis à jour récemment.", 'clock')
    : st === 'unavailable' ? notice('Informations trafic indisponibles pour le moment. Consultez tcat.fr.', 'wifiOff') : '<p class="muted small">Chargement…</p>';
  const counts = {};
  for (const d of all) counts[d.category] = (counts[d.category] || 0) + 1;
  const link = (o) => { const p = new URLSearchParams(params); for (const [k, v] of Object.entries(o)) { if (v == null) p.delete(k); else p.set(k, v); } return `#/perturbations?${p}`; };
  return `
  <div class="page">
    ${header('Perturbations')}
    ${status}
    <div class="hscroll chips">
      <a class="chip ${!cat ? 'on' : ''}" href="${link({ cat: null })}">Toutes <b>${all.length}</b></a>
      ${Object.entries(CATEGORIES).filter(([k]) => counts[k]).map(([k, v]) => `<a class="chip ${cat === k ? 'on' : ''}" href="${link({ cat: k })}">${v} <b>${counts[k]}</b></a>`).join('')}
    </div>
    <label class="switch-row"><span>Inclure les perturbations à venir</span><input type="checkbox" class="switch" role="switch" data-action="toggle-upcoming" ${upcoming ? 'checked' : ''}></label>
    ${st === 'available' && !list.length ? `<div class="card ok-card">${icon('check')} Aucune perturbation signalée par TCAT.</div>` : list.length ? `<div class="card list">${list.map(disruptionRow).join('')}</div>` : ''}
    <div class="card list">
      <a class="list-row" href="${CONFIG.links.perturbations}" target="_blank" rel="noopener"><span class="grow"><strong>Courses perturbées</strong><span class="muted small">Détail officiel sur services.tcat.fr</span></span>${chevron}</a>
      <a class="list-row" href="${CONFIG.links.traffic}" target="_blank" rel="noopener"><span class="grow"><strong>Info trafic</strong><span class="muted small">tcat.fr</span></span>${chevron}</a>
    </div>
    ${S.news?.items?.length ? `${sectionTitle('Actualités TCAT')}<div class="card list">${S.news.items.slice(0, 6).map((n) => `<a class="news-row" href="${esc(n.link)}" target="_blank" rel="noopener"><time>${esc(fmtShort(new Date(n.date)))}</time><strong>${esc(n.title)}</strong></a>`).join('')}</div>` : ''}
    <p class="footnote">Source : flux officiel d'alertes GTFS-RT du réseau TCAT (transport.data.gouv.fr).</p>
  </div>`;
}

export function disruptionView(id) {
  const d = S.rt.disruptions.find((x) => x.id === id);
  if (!d) return `<div class="page">${header('Perturbation')}<div class="empty">${icon('check', 40)}<h3>Perturbation terminée</h3><p class="muted">Cette information n'est plus diffusée par TCAT.</p></div></div>`;
  const net = S.net;
  const routes = d.routeIds.map((x) => net.routeById.get(x)).filter(Boolean);
  const stops = [...new Set(d.stopIds.map((x) => net.stopById.get(x)?.name).filter(Boolean))].sort();
  const box = (t, c) => `<div class="card"><p class="label">${t}</p>${c}</div>`;
  return `
  <div class="page">
    ${header('Perturbation')}
    <div class="pills"><span class="pill sev-${d.severity}">${SEVERITY[d.severity]}</span><span class="muted small">${CATEGORIES[d.category]}</span></div>
    <h2 class="hero-title">${esc(d.title)}</h2>
    ${box('Lignes concernées', d.networkWide ? 'Tout le réseau' : routes.length ? `<span class="badges">${routes.map((r) => badge(r)).join('')}</span>` : 'Non précisé')}
    ${box('Secteur / arrêts', esc(stops.length ? stops.join(', ') : d.networkWide ? 'Ensemble du réseau' : 'Non précisé'))}
    ${box('Période', `Début : ${d.start ? fmtDateTime(d.start) : 'non communiqué'}<br>Fin : ${d.end ? fmtDateTime(d.end) : 'non communiquée'}`)}
    ${d.details ? box('Description', `<p class="pre">${esc(d.details)}</p>`) : ''}
    ${d.url && /^https?:/.test(d.url) ? `<a class="btn ghost" href="${esc(d.url)}" target="_blank" rel="noopener">En savoir plus</a>` : ''}
  </div>`;
}

// ---------- Tarifs ----------
export function faresView() {
  const c = S.fares;
  if (!c) return `<div class="page">${header('Tarifs')}${notice('Tarifs indisponibles. Consultez la grille officielle sur tcat.fr.')}</div>`;
  const price = (it) => (it.price === 0 ? 'Gratuit' : `${it.priceIsMinimum ? 'dès ' : ''}${euro(it.price)}`);
  const sit = new URLSearchParams(location.hash.split('?')[1] || '').get('situation') || 'taxable';
  return `
  <div class="page">
    ${header('Tarifs')}
    <a class="card row-card" href="#/comparateur"><span class="tile-ic gold">${icon('card')}</span><span class="grow"><strong>Quel titre choisir ?</strong><span class="muted small">Comparez selon vos trajets et votre situation</span></span>${chevron}</a>
    ${c.sections.map((s) => `
      ${sectionTitle(s.title)}
      ${s.subtitle ? `<p class="muted small pad">${esc(s.subtitle)}</p>` : ''}
      <div class="card list">
        ${(s.items || []).map((it) => `<div class="list-row fare"><span class="grow"><strong>${esc(it.name)}</strong><span class="muted small">${esc(it.validity)}</span>${it.conditions ? `<span class="muted small">${esc(it.conditions)}</span>` : ''}</span><strong class="num">${price(it)}</strong></div>`).join('')}
        ${s.matrix ? `<div class="matrix">
          <div class="segmented small">${s.matrix.situations.map((x) => `<a href="#/tarifs?situation=${x.id}" class="${sit === x.id ? 'on' : ''}">${esc(x.label)}</a>`).join('')}</div>
          <table><thead><tr><th></th>${s.matrix.ageGroups.map((a) => `<th>${esc(a)}</th>`).join('')}</tr></thead>
          <tbody>${s.matrix.durations.map((d) => `<tr><th>${esc(d.label)}</th>${(d.prices[sit] || []).map((v) => `<td class="num">${euro(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
        </div>` : ''}
        ${(s.notes || []).map((n) => `<p class="muted small pad">${esc(n)}</p>`).join('')}
      </div>`).join('')}
    <a class="btn ghost" href="${CONFIG.links.fares}" target="_blank" rel="noopener">Grille officielle sur tcat.fr</a>
    <p class="footnote">${esc(c.notice)} Relevé du ${esc(c.retrievedOn.split('-').reverse().join('/'))}. Achat au Point de vente TCAT, 16 rue de la République à Troyes, ou via les canaux officiels.</p>
  </div>`;
}

export function compareOptions(c, trips, age, sit) {
  const item = (id) => c.sections.flatMap((s) => s.items || []).find((x) => x.id === id);
  const out = [];
  const one = item('1v'), ten = item('10v');
  if (one) out.push({ id: '1v', title: 'Tickets 1 voyage', detail: `${trips} × ${euro(one.price)}`, cost: trips * one.price });
  if (one && ten) {
    const packs = Math.floor(trips / 10), rest = trips % 10;
    const restCost = Math.min(rest * one.price, rest ? ten.price : 0);
    const extra = rest > 0 && restCost === ten.price;
    if (packs > 0 || extra) out.push({ id: '10v', title: 'Carnets 10 voyages', detail: extra ? `${packs + 1} carnet(s) de 10` : rest ? `${packs} carnet(s) + ${rest} ticket(s)` : `${packs} carnet(s) de 10`, cost: packs * ten.price + restCost });
  }
  const m = c.sections.find((s) => s.matrix)?.matrix;
  for (const d of m?.durations || []) {
    const p = d.prices[sit]?.[age];
    if (p == null) continue;
    out.push({ id: d.id, title: `Abonnement ${d.label.toLowerCase()}`, detail: d.months === 1 ? `${euro(p)} / 30 jours` : `${euro(p)} / an, soit ${euro(p / d.months)} / mois`, cost: p / d.months, proof: sit !== 'taxable' });
  }
  return out.sort((a, b) => a.cost - b.cost);
}

export function comparatorView(params) {
  const c = S.fares, m = c?.sections.find((s) => s.matrix)?.matrix;
  if (!m) return `<div class="page">${header('Comparateur')}${notice('Comparateur indisponible.')}</div>`;
  const trips = +(params.get('n') ?? 40), age = +(params.get('age') ?? 1), sit = params.get('sit') || 'taxable';
  return `
  <div class="page">
    ${header('Comparateur')}
    <div class="card form">
      <div class="range"><span>Déplacements par mois</span>
        <div class="stepper"><button data-step="-1" aria-label="Moins">−</button><strong id="cmp-n" class="num">${trips}</strong><button data-step="1" aria-label="Plus">+</button></div>
        <input type="range" id="cmp-trips" min="0" max="120" step="1" value="${trips}" style="--p:${(trips / 120) * 100}%" aria-label="Déplacements par mois"></div>
      <div class="presets">${[[10, 'Occasionnel'], [22, '1 trajet / jour'], [44, 'Aller-retour quotidien'], [60, 'Plus de 2 / jour']].map(([n, l]) => `<button data-preset="${n}" class="${n === trips ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="muted small">Un déplacement = une validation (1 heure de voyage, correspondances comprises).</p>
      <p class="label">Âge</p>
      <div class="segmented" id="cmp-age">${m.ageGroups.map((a, i) => `<button data-age="${i}" class="${i === age ? 'on' : ''}">${esc(a)}</button>`).join('')}</div>
      <p class="label">Situation du foyer</p>
      <div class="choices compact" id="cmp-sit">${m.situations.map((x) => `<button class="choice ${x.id === sit ? 'on' : ''}" data-sit="${x.id}"><span>${esc(x.label)}</span>${x.id === sit ? icon('check', 18) : ''}</button>`).join('')}</div>
    </div>
    ${sectionTitle('Coût mensuel estimé')}
    <div class="card list" id="cmp-results">${comparatorResults(trips, age, sit)}</div>
    <p class="footnote">Estimation indicative calculée à partir de la grille officielle TCAT (relevé du ${esc(c.retrievedOn.split('-').reverse().join('/'))}). Les abonnements 12 mois sont ramenés à un coût mensuel. Titres scolaires et invalidité non comparés.</p>
  </div>`;
}

function comparatorResults(trips, age, sit) {
  return compareOptions(S.fares, trips, age, sit).map((o, i) => `
    <div class="list-row"><span class="grow"><strong>${esc(o.title)} ${i === 0 ? '<span class="pill ok">Conseillé</span>' : ''}</strong><span class="muted small">${esc(o.detail)}</span>${o.proof ? '<span class="small late">Sur justificatif au Point de vente TCAT</span>' : ''}</span>
    <span class="right"><strong class="num">${euro(o.cost)}</strong><span class="muted small">/ mois</span></span></div>`).join('');
}

export function mountComparator(params) {
  const n = document.getElementById('cmp-trips');
  let age = +(params.get('age') ?? 1), sit = params.get('sit') || 'taxable';
  const update = () => {
    document.getElementById('cmp-n').textContent = n.value;
    n.style.setProperty('--p', `${(n.value / 120) * 100}%`);
    document.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('on', +b.dataset.preset === +n.value));
    document.querySelectorAll('[data-age]').forEach((b) => b.classList.toggle('on', +b.dataset.age === age));
    document.querySelectorAll('[data-sit]').forEach((b) => {
      const on = b.dataset.sit === sit;
      b.classList.toggle('on', on);
      b.innerHTML = `<span>${b.querySelector('span').textContent}</span>${on ? icon('check', 18) : ''}`;
    });
    document.getElementById('cmp-results').innerHTML = comparatorResults(+n.value, age, sit);
    history.replaceState(null, '', `#/comparateur?n=${n.value}&age=${age}&sit=${sit}`);
  };
  n?.addEventListener('input', update);
  document.querySelector('.page')?.addEventListener('click', (e) => {
    const st = e.target.closest('[data-step]'), pr = e.target.closest('[data-preset]');
    const a = e.target.closest('[data-age]'), si = e.target.closest('[data-sit]');
    if (st) n.value = Math.max(0, Math.min(120, +n.value + +st.dataset.step));
    else if (pr) n.value = pr.dataset.preset;
    else if (a) age = +a.dataset.age;
    else if (si) sit = si.dataset.sit;
    else return;
    update();
  });
}

// ---------- Favoris ----------
export function favoritesView() {
  const net = S.net;
  const lines = fav.lines(), stops = fav.stops(), trips = fav.trips();
  if (!lines.length && !stops.length && !trips.length) {
    return `<div class="page has-appbar">${appBar('Favoris')}<div class="empty">${icon('star', 44)}<h3>Aucun favori</h3><p class="muted">Touchez l'étoile sur une ligne ou un arrêt, ou enregistrez un trajet depuis l'onglet Trajets.</p><a class="btn" href="#/horaires">Parcourir les lignes</a></div></div>`;
  }
  return `
  <div class="page has-appbar">
    ${appBar('Favoris')}
    ${trips.length ? `${sectionTitle('Trajets habituels')}<div class="card list">${trips.map((t, i) => `
      <div class="list-row"><a class="grow row-link" href="#/trajets?favori=${i}"><span class="tile-ic gold sm">${icon('route', 18)}</span><span class="grow"><strong>${esc(t.label)}</strong><span class="muted small">${esc(t.from.name)} → ${esc(t.to.name)}</span></span></a>
      <button class="icon-btn" data-action="del-trip" data-i="${i}" aria-label="Supprimer">${icon('trash', 18)}</button></div>`).join('')}</div>` : ''}
    ${stops.length ? `${sectionTitle('Arrêts')}<div class="card list">${stops.map((id) => {
      const p = net.placeById.get(id);
      return p ? `<div class="list-row"><a class="grow row-link" href="#/arret/${encodeURIComponent(id)}"><span class="grow"><strong>${esc(p.name)}</strong><span class="badges">${p.routeList.slice(0, 8).map((r) => badge(r, 'sm')).join('')}</span></span></a><button class="icon-btn" data-action="fav-stop" data-id="${esc(id)}" aria-label="Retirer">${icon('trash', 18)}</button></div>`
        : `<div class="list-row muted small">Arrêt « ${esc(id)} » absent des données officielles actuelles <button class="icon-btn" data-action="fav-stop" data-id="${esc(id)}" aria-label="Retirer">${icon('trash', 18)}</button></div>`;
    }).join('')}</div>` : ''}
    ${lines.length ? `${sectionTitle('Lignes')}<div class="card list">${lines.map((id) => {
      const r = net.routeById.get(id);
      if (!r) return `<div class="list-row muted small">Ligne absente des données officielles actuelles <button class="icon-btn" data-action="fav-line" data-id="${esc(id)}" aria-label="Retirer">${icon('trash', 18)}</button></div>`;
      const n = S.rt.forRoute(id).length;
      return `<div class="list-row"><a class="grow row-link" href="#/ligne/${encodeURIComponent(id)}">${badge(r)}<span class="grow"><strong>${esc(r.name)}</strong><span class="small ${n ? 'late' : 'muted'}">${n ? `${n} perturbation${n > 1 ? 's' : ''} en cours` : 'Aucune perturbation signalée'}</span></span></a><button class="icon-btn" data-action="fav-line" data-id="${esc(id)}" aria-label="Retirer">${icon('trash', 18)}</button></div>`;
    }).join('')}</div>` : ''}
  </div>`;
}

// ---------- Trajets ----------
export function journeyView() {
  const j = S.journey;
  const ep = (which, label, ic) => `
    <button class="endpoint" data-action="pick" data-which="${which}">
      <span class="ep-ic ${which}">${icon(ic, 18)}</span>
      <span class="grow"><span class="muted small">${label}</span><strong class="${j[which] ? '' : 'muted'}">${esc(j[which]?.name || 'Choisir…')}</strong></span>
    </button>`;
  let results = '';
  if (j.busy) results = '<p class="muted center">Recherche…</p>';
  else if (j.error) results = notice(j.error, 'search');
  else if (j.results) {
    results = `${sectionTitle('Itinéraires', 'Horaires théoriques officiels', `<button class="link-btn" data-action="save-trip">${icon('star', 16)} Enregistrer</button>`)}
      ${j.results.map((r, i) => `<a class="card journey" href="#/itineraire/${i}">
        <div class="j-head"><strong class="num big">${fmtTime(r.dep)} → ${fmtTime(r.arr)}</strong><strong>${fmtDuration((r.arr - r.dep) / 1000)}</strong></div>
        <div class="j-legs">${r.legs.map((l, k) => `${k ? `<span class="muted">${icon('chevron', 14)}</span>` : ''}${l.kind === 'ride' ? badge(l.route, 'sm') : `<span class="walk muted small">${icon('walk', 16)}${Math.ceil((l.arr - l.dep) / 60000)}</span>`}`).join('')}</div>
        <div class="muted small">${r.legs.every((l) => l.kind === 'walk') ? 'À pied' : r.transfers ? `${r.transfers} correspondance${r.transfers > 1 ? 's' : ''}` : 'Direct'} · ${Math.round(r.walking / 60)} min de marche</div>
      </a>`).join('')}`;
  } else if (!S.planner) results = notice("Préparation du calculateur d'itinéraires…", 'clock');
  const pad = (n) => String(n).padStart(2, '0');
  const w = j.when || new Date();
  const local = `${w.getFullYear()}-${pad(w.getMonth() + 1)}-${pad(w.getDate())}T${pad(w.getHours())}:${pad(w.getMinutes())}`;
  return `
  <div class="page has-appbar">
    ${appBar('Trajets')}
    <div class="card endpoints">
      <div class="grow">${ep('from', 'Départ', 'locate')}<hr>${ep('to', 'Arrivée', 'pin')}</div>
      <button class="icon-btn round" data-action="swap" aria-label="Inverser départ et arrivée">${icon('swap', 20)}</button>
    </div>
    <div class="segmented">
      ${[['now', 'Maintenant'], ['depart', 'Partir à'], ['arrive', 'Arriver à']].map(([k, v]) => `<button data-action="mode" data-mode="${k}" class="${j.mode === k ? 'on' : ''}">${v}</button>`).join('')}
    </div>
    ${j.mode !== 'now' ? `<button class="when-btn" data-action="pick-when">${icon('calendar', 20)}<span class="grow"><span class="muted small">${j.mode === 'arrive' ? 'Arriver au plus tard' : 'Partir à partir de'}</span><strong>${esc(labelFor(dayKey(w), fmtTime(w)))}</strong></span><span class="chev">${icon('chevron', 18)}</span></button>` : ''}
    <button class="btn primary" data-action="search-journey" ${j.from && j.to && !j.busy ? '' : 'disabled'}>Rechercher un itinéraire</button>
    ${results}
  </div>`;
}

export function journeyDetailView(index) {
  const r = S.journey.results?.[+index];
  if (!r) return missing();
  return `
  <div class="page">
    ${header('Itinéraire', { actions: `<button class="icon-btn" data-action="share-journey" data-i="${index}" aria-label="Partager">${icon('share')}</button>` })}
    <div id="jmap" class="map-box"></div>
    <div class="j-summary"><div><strong class="num huge">${fmtTime(r.dep)} → ${fmtTime(r.arr)}</strong><span class="muted">Durée totale ${fmtDuration((r.arr - r.dep) / 1000)}</span></div>${theo}</div>
    <div class="card steps">
      ${r.legs.map((l) => l.kind === 'ride' ? `
        <div class="step" style="--line:${lineColors(l.route).bg}">
          <div class="step-rail">${badge(l.route, 'sm')}<span class="rail"></span></div>
          <div class="grow">
            <p><strong class="num">${fmtTime(l.dep)}</strong> ${esc(l.from.name)}</p>
            <p>Ligne ${esc(l.route.badge)} → ${esc(l.headsign)}</p>
            <a class="board-hint" href="#/guide/${encodeURIComponent(S.net.stops[l.stops[0]].id)}?ligne=${encodeURIComponent(l.route.id)}">${icon('pin', 16)}<span>Montez ${quaiName(l.stops[0]) === 'Arrêt' ? `à l'arrêt <b>${esc(l.from.name)}</b>` : `au <b>${esc(quaiName(l.stops[0]))}</b> de ${esc(l.from.name)}`}, direction ${esc(l.headsign)}</span><span class="guide-link">Me guider</span></a>
            <details><summary class="muted small">${l.stops.length - 1} arrêt${l.stops.length > 2 ? 's' : ''} · ${fmtDuration((l.arr - l.dep) / 1000)}</summary>
              ${l.stops.slice(1, -1).map((s) => `<p class="muted small">${esc(S.net.stops[s].name)}</p>`).join('')}</details>
            <p><strong class="num">${fmtTime(l.arr)}</strong> Descendre à ${esc(l.to.name)}</p>
          </div>
        </div>` : `
        <div class="step walk">
          <div class="step-rail"><span class="muted">${icon('walk', 18)}</span><span class="rail dotted"></span></div>
          <div class="grow"><p><strong>Marcher ${fmtDuration((l.arr - l.dep) / 1000)}</strong> · ${fmtDistance(l.meters)}</p><p class="muted small">Jusqu'à ${esc(l.to.name)}</p></div>
        </div>`).join('')}
      <div class="step"><div class="step-rail">${icon('check', 18)}</div><p class="grow"><strong>Arrivée à ${fmtTime(r.arr)}</strong> — ${esc(r.legs[r.legs.length - 1].to.name)}</p></div>
    </div>
    <p class="footnote">Temps de marche estimés d'après la distance (4,5 km/h). Horaires théoriques : vérifiez les prochains passages en temps réel à l'arrêt.</p>
  </div>`;
}

// ---------- Paramètres ----------
export function settingsView() {
  const theme = store.get('theme', 'auto');
  const net = S.net;
  return `
  <div class="page">
    ${header('Paramètres')}
    ${sectionTitle('Apparence')}
    <div class="segmented">${[['auto', 'Automatique'], ['light', 'Clair'], ['dark', 'Sombre']].map(([k, v]) => `<button data-action="theme" data-theme="${k}" class="${theme === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    ${sectionTitle('Géolocalisation')}
    <div class="card list">
      <div class="list-row"><span class="grow">Localisation</span><span class="muted">${S.geoError === 'denied' ? 'Refusée' : S.position ? 'Autorisée' : 'Non demandée'}</span></div>
      ${S.position ? '' : `<button class="list-row link" data-action="locate">Autoriser la localisation</button>`}
      <p class="muted small pad">Utilisée uniquement sur votre téléphone pour les arrêts proches et les itinéraires. Pour la retirer : Réglages > Safari > Localisation (ou réglages du site).</p>
    </div>
    ${sectionTitle('Notifications')}
    <div class="card">${notice("Les alertes push nécessitent un serveur payant et ne sont pas proposées dans cette version gratuite. Consultez l'onglet Perturbations et vos lignes favorites, mis à jour en direct.", 'info')}</div>
    ${sectionTitle('Favoris')}
    <div class="card list">
      <div class="list-row"><span class="grow">Lignes</span><span class="num">${fav.lines().length}</span></div>
      <div class="list-row"><span class="grow">Arrêts</span><span class="num">${fav.stops().length}</span></div>
      <div class="list-row"><span class="grow">Trajets</span><span class="num">${fav.trips().length}</span></div>
      <button class="list-row danger" data-action="clear-favs">Supprimer tous les favoris</button>
    </div>
    ${sectionTitle('Données du réseau')}
    <div class="card list">
      ${net.validity.start ? `<div class="list-row"><span class="grow">Validité des horaires</span><span class="muted">${fmtKey(net.validity.start)} – ${fmtKey(net.validity.end)}</span></div>` : ''}
      <div class="list-row"><span class="grow">Données préparées le</span><span class="muted">${fmtDateTime(new Date(net.generatedAt))}</span></div>
      ${net.feed.version ? `<div class="list-row"><span class="grow">Version du jeu de données</span><span class="muted">${esc(net.feed.version)}</span></div>` : ''}
      <button class="list-row link" data-action="reload">Recharger les données</button>
      <p class="muted small pad">Horaires, arrêts et tracés : GTFS officiel TCAT, actualisé chaque nuit. Temps réel et perturbations : flux GTFS-RT officiels. Source : transport.data.gouv.fr — licence ODbL.</p>
    </div>
    ${sectionTitle('Informations')}
    <div class="card list">
      <a class="list-row" href="#/a-propos"><span class="grow">À propos de TCAT</span>${chevron}</a>
      <a class="list-row" href="#/confidentialite"><span class="grow">Politique de confidentialité</span>${chevron}</a>
      <div class="list-row"><span class="grow">Version</span><span class="muted">${CONFIG.version}</span></div>
    </div>
    ${sectionTitle('Contact et assistance')}
    <div class="card list">
      <a class="list-row" href="${CONFIG.links.contact}" target="_blank" rel="noopener"><span class="grow">Contacter TCAT (réseau)</span>${chevron}</a>
      <a class="list-row" href="tel:0325704900"><span class="grow">Allô TCAT : 03 25 70 49 00</span>${chevron}</a>
    </div>
  </div>`;
}

export function aboutView() {
  return `
  <div class="page">
    ${header('À propos')}
    <div class="about-head">${logo(64)}<div><h2>TCAT</h2><p class="muted small">Version ${CONFIG.version}</p></div></div>
    <p>Horaires, prochains passages, carte, itinéraires, perturbations et tarifs du réseau de bus TCAT de Troyes Champagne Métropole.</p>
    ${sectionTitle('Sources des données')}
    <div class="card">
      <p>• Horaires théoriques, arrêts, lignes et tracés : jeu de données GTFS « Réseau urbain TCAT » publié sur transport.data.gouv.fr.</p>
      <p>• Temps réel (positions, retards) et alertes : flux GTFS-RT officiels du même jeu de données.</p>
      <p>• Tarifs : grille officielle publiée sur tcat.fr.</p>
      <p>• Fond de carte : Plan IGN (Géoplateforme). Recherche d'adresses : Géoplateforme IGN.</p>
      <p class="muted small">Données sous licence Open Database License (ODbL) — © TCAT / Troyes Champagne Métropole et contributeurs.</p>
    </div>
    <div class="card list">
      <a class="list-row" href="${CONFIG.links.dataset}" target="_blank" rel="noopener"><span class="grow">Jeu de données</span>${chevron}</a>
      <a class="list-row" href="${CONFIG.links.odbl}" target="_blank" rel="noopener"><span class="grow">Licence ODbL</span>${chevron}</a>
      <a class="list-row" href="${CONFIG.links.official}" target="_blank" rel="noopener"><span class="grow">Site officiel tcat.fr</span>${chevron}</a>
    </div>
    <p class="footnote">Application indépendante, non éditée par TCAT. Les horaires affichés sans la mention « Temps réel » sont théoriques. Aucune position, aucun horaire ni aucun prix n'est inventé : en l'absence de donnée officielle, l'application l'indique.</p>
  </div>`;
}

export function privacyView() {
  const g = (t, x) => `<h3>${t}</h3><p>${x}</p>`;
  return `
  <div class="page prose">
    ${header('Confidentialité')}
    ${g('Données collectées', "Aucune. Pas de compte, pas de publicité, pas de mesure d'audience, pas de traceur.")}
    ${g('Localisation', "Votre position est utilisée uniquement dans votre navigateur pour afficher les arrêts proches et calculer des itinéraires. Elle n'est jamais envoyée à un serveur.")}
    ${g('Recherche d\'adresse', "Le texte saisi est transmis au service public de géocodage de l'IGN (Géoplateforme) pour trouver l'adresse.")}
    ${g('Favoris', 'Vos favoris sont enregistrés uniquement dans le stockage local de votre navigateur.')}
    ${g('Connexions', "L'application télécharge des données publiques (horaires, flux temps réel, fond de carte Plan IGN). Ces services peuvent journaliser techniquement les requêtes (adresse IP) selon leurs propres politiques.")}
  </div>`;
}

export function missing() {
  return `<div class="page">${header('Introuvable')}<div class="empty">${icon('info', 40)}<h3>Élément introuvable</h3><p class="muted">Il n'existe plus dans la dernière version des données officielles.</p><a class="btn" href="#/">Accueil</a></div></div>`;
}

export { distance };
