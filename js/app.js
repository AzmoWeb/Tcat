// Point d'entrée : chargement des données, routeur, actions.
import { CONFIG } from './config.js';
import { loadNetwork } from './data.js';
import { Realtime } from './rt.js';
import { Planner } from './planner.js';
import { esc, icon, store, distance, dayKey } from './util.js';
import * as V from './views.js';
import { mapView, mountMap, mountJourneyMap, showMe } from './map.js';
import { guideView, mountGuide, mountQuaiMap } from './guide.js';
import { dateTimeSheet, confirmSheet, promptSheet, share, toast } from './ui.js';

const { S, fav } = V;
const view = document.getElementById('view');
let cleanup = null;

// ---------- Thème ----------
function applyTheme() {
  const t = store.get('theme', 'auto');
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]').setAttribute('content', dark ? '#101318' : '#E9ECEF');
}
applyTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

// ---------- Routeur ----------
const TABS = { '': 'home', horaires: 'schedules', ligne: 'schedules', arret: 'schedules', guide: 'schedules', carte: 'map', trajets: 'journey', itineraire: 'journey', favoris: 'favorites' };

function parse() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/').map(decodeURIComponent);
  return { parts, params: new URLSearchParams(query) };
}

function render({ keepScroll = false } = {}) {
  if (!S.net) return;
  const { parts, params } = parse();
  const y = window.scrollY;
  cleanup?.();
  cleanup = null;
  const [p0, p1] = parts;
  let html, mount = null;
  switch (p0) {
    case '': html = V.homeView(); break;
    case 'horaires': html = V.schedulesView(params); mount = () => V.mountSchedules(params); break;
    case 'ligne': html = V.lineView(p1, params); break;
    case 'arret': html = V.stopView(p1, params); mount = () => { V.mountStop(params); const pl = S.net.placeById.get(p1); if (pl) cleanup = mountQuaiMap(pl); }; break;
    case 'guide': html = guideView(p1, params) || V.missing(); mount = () => { cleanup = mountGuide(p1); }; if (!S.position) { store.set('geoGranted', true); locate(() => render({ keepScroll: true })); } break;
    case 'carte': html = mapView(); mount = () => { cleanup = mountMap(params); }; break;
    case 'trajets': prepareJourney(params); html = V.journeyView(); mount = mountJourney; break;
    case 'itineraire': html = V.journeyDetailView(p1); mount = () => { cleanup = mountJourneyMap(p1); }; break;
    case 'favoris': html = V.favoritesView(); break;
    case 'perturbations': html = V.disruptionsView(params); break;
    case 'perturbation': html = V.disruptionView(p1); break;
    case 'tarifs': html = V.faresView(); break;
    case 'comparateur': html = V.comparatorView(params); mount = () => V.mountComparator(params); break;
    case 'parametres': html = V.settingsView(); break;
    case 'a-propos': html = V.aboutView(); break;
    case 'confidentialite': html = V.privacyView(); break;
    default: html = V.missing();
  }
  view.innerHTML = html;
  document.body.classList.toggle('is-map', p0 === 'carte');
  const tab = TABS[p0] || null;
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
  mount?.();
  window.scrollTo(0, keepScroll ? y : 0);
}

// ---------- Transitions entre écrans (comme une app native) ----------
// Avancer : la page arrive de la droite ; revenir : elle repart vers la droite ; changer d'onglet : fondu.
const ROOTS = new Set(['', 'horaires', 'carte', 'trajets', 'favoris']);
const navStack = [location.hash || '#/'];
function navDirection(hash) {
  const base = (h) => h.replace(/^#\/?/, '').split('?')[0];
  const to = base(hash), from = base(navStack[navStack.length - 1] || '');
  if (navStack.length > 1 && navStack[navStack.length - 2] === hash) { navStack.pop(); return 'back'; }
  if (to.split('/')[0] === from.split('/')[0] && to === from) { navStack[navStack.length - 1] = hash; return 'none'; }
  if (ROOTS.has(to) && (ROOTS.has(from) || !from)) { navStack.length = 0; navStack.push(hash); return 'tab'; }
  navStack.push(hash);
  return 'forward';
}
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
function transition(dir, update) {
  if (dir === 'none' || reduceMotion.matches) { update(); return; }
  document.documentElement.dataset.nav = dir;
  if (document.startViewTransition) {
    const t = document.startViewTransition(update);
    t.finished.finally(() => { delete document.documentElement.dataset.nav; });
  } else {
    update();
    view.classList.remove('enter-forward', 'enter-back', 'enter-tab');
    void view.offsetWidth;
    view.classList.add(`enter-${dir}`);
    setTimeout(() => { view.classList.remove(`enter-${dir}`); delete document.documentElement.dataset.nav; }, 400);
  }
}
window.addEventListener('hashchange', () => transition(navDirection(location.hash || '#/'), () => render()));

// Rafraîchissement des écrans « en direct » (sans perdre la position de défilement).
function refreshLive() {
  const { parts, params } = parse();
  if (parts[0] === 'arret' && (params.get('vue') || 'passages') === 'passages') {
    const place = S.net.placeById.get(parts[1]);
    const box = document.getElementById('live-deps');
    if (place && box) box.innerHTML = V.stopDepartures(place, params.get('ligne') ? S.net.routeById.get(params.get('ligne')) : null);
  } else if (['', 'perturbations', 'favoris', 'perturbation'].includes(parts[0]) && !document.querySelector('input:focus')) {
    render({ keepScroll: true });
  }
}
setInterval(() => { if (document.visibilityState === 'visible' && S.net) refreshLive(); }, 20000);

// ---------- Géolocalisation ----------
function locate(onDone) {
  if (!navigator.geolocation) { S.geoError = 'unsupported'; return; }
  navigator.geolocation.watchPosition((pos) => {
    const first = !S.position;
    S.position = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    S.geoError = null;
    if (first) { onDone?.(); if (['', 'parametres', 'arret'].includes(parse().parts[0])) render({ keepScroll: true }); }
  }, (err) => {
    S.geoError = err.code === 1 ? 'denied' : 'error';
    render({ keepScroll: true });
  }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 });
}
if (store.get('geoGranted', false)) locate();

// ---------- Trajets ----------
function prepareJourney(params) {
  const j = S.journey;
  if (!j.from && S.position) j.from = { name: 'Ma position', ...S.position };
  if (params.get('vers')) {
    const p = S.net.placeById.get(params.get('vers'));
    if (p) { j.to = { name: p.name, lat: p.lat, lon: p.lon }; j.results = null; }
    if (!j.from && S.position) j.from = { name: 'Ma position', ...S.position };
    history.replaceState(null, '', '#/trajets');
    if (j.from && j.to) setTimeout(searchJourney, 0);
  }
  if (params.get('favori') != null) {
    const t = fav.trips()[+params.get('favori')];
    const back = params.get('retour') === '1';
    if (t) { j.from = back ? t.to : t.from; j.to = back ? t.from : t.to; j.mode = 'now'; j.results = null; setTimeout(searchJourney, 0); }
    history.replaceState(null, '', '#/trajets');
  }
  // Lien partagé : #/trajets?de=lat,lon,nom&a=lat,lon,nom
  const ep = (v) => { if (!v) return null; const [lat, lon, ...n] = v.split(','); return isFinite(+lat) && isFinite(+lon) ? { lat: +lat, lon: +lon, name: n.join(',') || 'Point' } : null; };
  if (params.get('a')) {
    const to = ep(params.get('a')), from = ep(params.get('de'));
    if (to) { j.to = to; j.from = from || j.from; j.mode = 'now'; j.results = null; if (j.from) setTimeout(searchJourney, 0); }
    history.replaceState(null, '', '#/trajets');
  }
  if (params.get('focus') === 'to') {
    history.replaceState(null, '', '#/trajets');
    if (!j.from && S.position) j.from = { name: 'Ma position', ...S.position };
    setTimeout(() => openPicker('to'), 50);
  }
}

function mountJourney() {
  const input = document.getElementById('j-when');
  input?.addEventListener('change', () => { S.journey.when = input.value ? new Date(input.value) : new Date(); });
}

async function searchJourney() {
  const j = S.journey;
  if (!j.from || !j.to) return;
  if (!S.planner) { j.error = "Le calculateur prépare les données du réseau. Réessayez dans un instant."; render(); return; }
  const when = j.mode === 'now' ? new Date() : (j.when || new Date());
  const day = dayKey(when);
  const v = S.net.validity;
  if (v.end && (day > v.end || day < v.start)) {
    j.results = null; j.error = 'Cette date est hors de la période couverte par les horaires officiels publiés.'; render(); return;
  }
  j.busy = true; j.error = null; render();
  await new Promise((r) => setTimeout(r, 30));
  try {
    const res = S.planner.plan(j.from, j.to, when, { arriveBy: j.mode === 'arrive' });
    j.results = res.length ? res : null;
    j.error = res.length ? null : 'Aucun itinéraire trouvé avec les horaires théoriques. Essayez un autre horaire ou un point plus proche d\'un arrêt.';
  } catch (e) {
    j.error = `Calcul impossible : ${e.message}`;
  }
  j.busy = false;
  if (parse().parts[0] === 'trajets') render();
}

function recentHtml(after = false) {
  const list = store.get('recents', []);
  if (!list.length) return '';
  const rows = list.map((r, i) => `<button class="list-row" data-recent="${i}">${icon('clock', 20)}<span class="grow"><strong>${esc(r.name)}</strong></span></button>`).join('');
  return `<p class="label pad">Récents</p>${rows}`;
}

// Sélecteur de lieu : ma position, arrêts TCAT, adresses (Géoplateforme IGN).
function openPicker(which) {
  const overlay = document.createElement('div');
  overlay.className = 'picker';
  overlay.innerHTML = `
    <div class="picker-head">
      <label class="field grow">${icon('search', 18)}<input id="pick-q" type="search" placeholder="${which === 'global' ? 'Ligne, arrêt, adresse…' : 'Arrêt, adresse, lieu'}" autocomplete="off" enterkeyhint="search"></label>
      <button class="link-btn" data-close>Annuler</button>
    </div>
    <div class="picker-body" id="pick-res"></div>`;
  document.body.appendChild(overlay);
  const input = overlay.querySelector('#pick-q');
  const res = overlay.querySelector('#pick-res');
  let timer = null, seq = 0;
  const global = which === 'global';
  const choose = (ep) => {
    if (ep.name !== 'Ma position') store.set('recents', [ep, ...store.get('recents', []).filter((r) => r.name !== ep.name)].slice(0, 6));
    overlay.remove();
    if (global) {
      // Adresse ou lieu choisi depuis l'accueil : itinéraire depuis ma position.
      S.journey.to = ep; S.journey.results = null; S.journey.error = null;
      if (!S.journey.from && S.position) S.journey.from = { name: 'Ma position', ...S.position };
      location.hash = '#/trajets';
      if (S.journey.from) setTimeout(searchJourney, 0); else setTimeout(() => openPicker('from'), 60);
      return;
    }
    S.journey[which] = ep; S.journey.results = null; S.journey.error = null;
    if (S.journey.from && S.journey.to) searchJourney(); else render();
  };
  const go = (hash) => { overlay.remove(); location.hash = hash; };
  const draw = (addresses = null, addrError = false) => {
    const q = input.value.trim();
    let html = '';
    if (!q && global) {
      const favs = fav.stops().map((id) => S.net.placeById.get(id)).filter(Boolean);
      const near = S.position ? S.net.nearest(S.position.lat, S.position.lon, 3).map((x) => x.place) : [];
      const quick = [...favs, ...near.filter((p) => !favs.includes(p))].slice(0, 6);
      html += quick.length ? `<p class="label pad">${favs.length ? 'Vos arrêts' : 'Arrêts proches'}</p>${quick.map((p) => `<button class="list-row" data-goto="#/arret/${encodeURIComponent(p.id)}">${icon(favs.includes(p) ? 'star' : 'pin', 20)}<span class="grow"><strong>${esc(p.name)}</strong><span class="badges">${p.routeList.slice(0, 6).map((r) => V.badge(r, 'sm')).join('')}</span></span></button>`).join('')}` : '';
      html += recentHtml();
      html += '<p class="kbd-hint">Tapez une ligne (ex. « 4 »), un arrêt ou une adresse.</p>';
    } else if (!q) {
      html += `<button class="list-row" data-me>${icon('locate', 20)}<span class="grow">${S.position ? 'Ma position' : S.geoError === 'denied' ? 'Localisation refusée' : 'Utiliser ma position'}</span></button>${recentHtml()}`;
    } else {
      if (global) {
        const nq = q.toLowerCase();
        const lines = S.net.sortedRoutes.filter((r) => r.badge.toLowerCase() === nq || r.badge.toLowerCase().startsWith(nq) || (nq.length > 2 && r.name.toLowerCase().includes(nq))).slice(0, 5);
        if (lines.length) html += `<p class="label pad">Lignes</p>${lines.map((r) => `<button class="list-row" data-goto="#/ligne/${encodeURIComponent(r.id)}">${V.badge(r)}<span class="grow"><strong>${esc(r.name)}</strong></span></button>`).join('')}`;
      }
      const places = S.net.searchPlaces(q, 6);
      if (places.length && global) html += `<p class="label pad">Arrêts TCAT</p>${places.map((p) => `<button class="list-row" data-goto="#/arret/${encodeURIComponent(p.id)}">${icon('bus', 20)}<span class="grow"><strong>${esc(p.name)}</strong><span class="badges">${p.routeList.slice(0, 6).map((r) => V.badge(r, 'sm')).join('')}</span></span></button>`).join('')}`;
      else if (places.length) html += `<p class="label pad">Arrêts TCAT</p>${places.map((p) => `<button class="list-row" data-place="${esc(p.id)}">${icon('bus', 20)}<span class="grow"><strong>${esc(p.name)}</strong><span class="badges">${p.routeList.slice(0, 6).map((r) => V.badge(r, 'sm')).join('')}</span></span></button>`).join('')}`;
      if (addresses?.length) html += `<p class="label pad">${global ? 'Adresses · itinéraire depuis ma position' : 'Adresses et lieux'}</p>${addresses.map((a, i) => `<button class="list-row" data-addr="${i}">${icon('pin', 20)}<span class="grow"><strong>${esc(a.name)}</strong><span class="muted small">${esc(a.city)}</span></span></button>`).join('')}`;
      if (addrError) html += '<p class="muted small pad">Recherche d\'adresse indisponible pour le moment.</p>';
      if (!places.length && addresses && !addresses.length) html += '<p class="muted pad">Aucun résultat.</p>';
    }
    res.innerHTML = html;
    res.querySelector('[data-me]')?.addEventListener('click', () => {
      if (S.position) choose({ name: 'Ma position', ...S.position });
      else { store.set('geoGranted', true); locate(() => choose({ name: 'Ma position', ...S.position })); }
    });
    res.querySelectorAll('[data-place]').forEach((b) => b.addEventListener('click', () => {
      const p = S.net.placeById.get(b.dataset.place); choose({ name: p.name, lat: p.lat, lon: p.lon });
    }));
    res.querySelectorAll('[data-recent]').forEach((b) => b.addEventListener('click', () => choose(store.get('recents', [])[+b.dataset.recent])));
    res.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => {
      const m = b.dataset.goto.match(/^#\/arret\/(.+)$/);
      const p = m && S.net.placeById.get(decodeURIComponent(m[1]));
      if (p) store.set('recents', [{ name: p.name, lat: p.lat, lon: p.lon }, ...store.get('recents', []).filter((r) => r.name !== p.name)].slice(0, 6));
      go(b.dataset.goto);
    }));
    res.querySelectorAll('[data-addr]').forEach((b) => b.addEventListener('click', () => choose(addresses[+b.dataset.addr])));
  };
  input.addEventListener('input', () => {
    draw();
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 3) return;
    timer = setTimeout(async () => {
      const my = ++seq;
      try {
        const url = `${CONFIG.geocoder}?q=${encodeURIComponent(q)}&limit=8&lat=${CONFIG.center[0]}&lon=${CONFIG.center[1]}`;
        const data = await (await fetch(url)).json();
        if (my !== seq) return;
        const list = (data.features || []).map((f) => ({
          name: f.properties.name || f.properties.label, city: f.properties.city || '',
          lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0],
        })).filter((a) => distance(a.lat, a.lon, CONFIG.center[0], CONFIG.center[1]) < 35000);
        draw(list);
      } catch { if (my === seq) draw([], true); }
    }, 300);
  });
  overlay.querySelector('[data-close]').addEventListener('click', () => overlay.remove());
  draw();
  input.focus();
}

// ---------- Actions ----------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  const j = S.journey;
  switch (a) {
    case 'back': if (history.length > 1) history.back(); else location.hash = '#/'; break;
    case 'fav-line': fav.toggleLine(el.dataset.id); render({ keepScroll: true }); break;
    case 'fav-stop': fav.toggleStop(el.dataset.id); render({ keepScroll: true }); break;
    case 'del-trip': fav.removeTrip(+el.dataset.i); render({ keepScroll: true }); break;
    case 'locate': store.set('geoGranted', true); locate(); break;
    case 'theme': store.set('theme', el.dataset.theme); applyTheme(); render({ keepScroll: true }); break;
    case 'clear-favs':
      confirmSheet({ title: 'Supprimer tous les favoris ?', text: 'Lignes, arrêts et trajets enregistrés sur ce téléphone seront effacés.', ok: 'Supprimer', danger: true,
        onOk: () => { ['favLines', 'favStops', 'favTrips'].forEach((k) => store.set(k, [])); render({ keepScroll: true }); } });
      break;
    case 'pick-when':
      dateTimeSheet({ net: S.net, value: j.when || new Date(), title: j.mode === 'arrive' ? "Heure d'arrivée" : 'Heure de départ',
        onDone: (d) => { j.when = d; j.results = null; render({ keepScroll: true }); if (j.from && j.to) searchJourney(); } });
      break;
    case 'pick-day': {
      const k = el.dataset.day;
      dateTimeSheet({ net: S.net, withTime: false, title: 'Jour', value: new Date(+new Date(Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6), 11))),
        onDone: (_, key) => { const { params } = parse(); params.set('jour', key); location.hash = `${location.hash.split('?')[0]}?${params}`; } });
      break;
    }
    case 'reload': location.reload(); break;
    case 'toggle-upcoming': {
      const { params } = parse();
      if (el.checked) params.set('avenir', '1'); else params.delete('avenir');
      location.hash = `#/perturbations?${params}`;
      break;
    }
    case 'pick': openPicker(el.dataset.which); break;
    case 'search': openPicker('global'); break;
    case 'swap': [j.from, j.to] = [j.to, j.from]; j.results = null; render({ keepScroll: true }); break;
    case 'mode': j.mode = el.dataset.mode; if (j.mode !== 'now' && !j.when) j.when = new Date(); render({ keepScroll: true }); break;
    case 'search-journey': searchJourney(); break;
    case 'save-trip': {
      promptSheet({ title: 'Enregistrer ce trajet', value: `${j.from.name} → ${j.to.name}`, placeholder: 'Ex. Maison → Travail',
        onOk: (label) => { fav.addTrip({ label: label || `${j.from.name} → ${j.to.name}`, from: j.from, to: j.to, roundTrip: true }); el.textContent = 'Enregistré'; toast("Trajet ajouté à l'accueil"); } });
      break;
    }
    case 'share-stop': {
      const p = S.net.placeById.get(el.dataset.id);
      const d = S.net.departures(p, new Date(), { limit: 1 })[0];
      share({ title: `Arrêt ${p.name}`, text: `Prochains bus à l'arrêt ${p.name}${d ? ` (ligne ${d.route.badge} à ${new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(d.time)})` : ''}`, hash: `#/arret/${encodeURIComponent(p.id)}` });
      break;
    }
    case 'share-line': {
      const r = S.net.routeById.get(el.dataset.id);
      share({ title: `Ligne ${r.badge}`, text: `Ligne ${r.badge} TCAT : ${r.name}`, hash: `#/ligne/${encodeURIComponent(r.id)}` });
      break;
    }
    case 'share-journey': {
      const r = S.journey.results?.[+el.dataset.i];
      if (!r) break;
      const a = r.legs[0].from, b = r.legs[r.legs.length - 1].to;
      const fmt = (p, n) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)},${encodeURIComponent(n)}`;
      const ride = r.legs.find((l) => l.kind === 'ride');
      const t = (d) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(d);
      share({ title: 'Itinéraire TCAT', text: `${a.name === 'Ma position' ? 'Départ' : a.name} → ${b.name} : ${ride ? `ligne ${ride.route.badge} à ${t(ride.dep)} depuis ${ride.from.name}, ` : ''}arrivée ${t(r.arr)}`,
        hash: `#/trajets?a=${fmt(b, b.name)}${a.name !== 'Ma position' ? `&de=${fmt(a, a.name)}` : ''}` });
      break;
    }
    case 'compass': window.__enableCompass?.(); break;
    case 'map-filter': window.__mapFilter?.(); break;
    case 'map-search': window.__mapSearch?.(); break;
    case 'map-clear': window.__mapClear?.(); break;
    case 'map-locate':
      if (S.position) showMe(true); else { store.set('geoGranted', true); locate(() => showMe(true)); }
      break;
    case 'close-sheet': document.getElementById('map-sheet')?.classList.add('hidden'); break;
    default: break;
  }
});

// ---------- Démarrage ----------
async function boot() {
  view.innerHTML = `<div class="splash">${V.logo(64)}<div class="spinner"></div><p class="muted">Chargement du réseau TCAT…</p></div>`;
  S.rt = new Realtime();
  S.rt.addEventListener('update', () => { if (S.net) refreshLive(); });
  try {
    const [net, fares] = await Promise.all([
      loadNetwork(CONFIG.networkUrl),
      fetch(CONFIG.faresUrl).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    S.net = net;
    S.fares = fares;
    fetch(`${CONFIG.newsUrl}?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null))
      .then((n) => { if (n?.items?.length) { S.news = n; if (parse().parts[0] === '') render({ keepScroll: true }); } }).catch(() => {});
  } catch (e) {
    view.innerHTML = `<div class="splash">${V.logo(64)}<h2>Horaires indisponibles</h2><p class="muted center">Les horaires officiels n'ont pas pu être chargés (${esc(e.message)}). Vérifiez votre connexion. Aucune donnée n'est affichée tant que les horaires officiels ne sont pas chargés.</p><button class="btn primary" onclick="location.reload()">Réessayer</button></div>`;
    return;
  }
  render();
  S.rt.start();
  setTimeout(() => { S.planner = new Planner(S.net); if (['trajets', ''].includes(parse().parts[0])) render({ keepScroll: true }); }, 50);
}

// Hors-ligne
const offline = document.getElementById('offline');
const net = () => offline.classList.toggle('hidden', navigator.onLine);
window.addEventListener('online', net);
window.addEventListener('offline', net);
net();

// ---------- Mise à jour automatique ----------
// 1) Application : le service worker vérifie s'il existe une nouvelle version (au retour dans l'app et toutes les 30 min).
//    Quand elle est installée, la page se recharge d'elle-même, sans interrompre une saisie en cours.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  // Première prise de contrôle (installation initiale) : pas de rechargement ; ensuite chaque changement = nouvelle version.
  let controlled = !!navigator.serviceWorker.controller;
  let reloading = false;
  const busy = () => document.querySelector('.modal, .picker, input:focus, textarea:focus');
  const reloadWhenIdle = () => {
    if (reloading) return;
    if (busy()) { setTimeout(reloadWhenIdle, 2000); return; }
    reloading = true;
    try { sessionStorage.setItem('tcat.updated', '1'); } catch { /* ignore */ }
    location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (controlled) reloadWhenIdle(); else controlled = true; });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const check = () => reg.update().catch(() => {});
    setInterval(check, 30 * 60e3);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  }).catch(() => {});
}
try {
  if (sessionStorage.getItem('tcat.updated')) {
    sessionStorage.removeItem('tcat.updated');
    setTimeout(() => toast('TCAT a été mis à jour'), 1200);
  }
} catch { /* ignore */ }

// 2) Horaires : au retour dans l'app (et toutes les heures), on recharge les données si une nouvelle version a été publiée.
let lastDataCheck = Date.now();
async function refreshNetworkIfNew() {
  if (!S.net || Date.now() - lastDataCheck < 20 * 60e3) return;
  lastDataCheck = Date.now();
  try {
    const fresh = await loadNetwork(CONFIG.networkUrl);
    if (fresh.generatedAt !== S.net.generatedAt) {
      S.net = fresh;
      S.planner = null;
      setTimeout(() => { S.planner = new Planner(S.net); }, 50);
      if (!busy2()) render({ keepScroll: true });
    }
  } catch { /* hors-ligne : on garde la version en cache */ }
  fetch(`${CONFIG.newsUrl}?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((n) => { if (n?.items?.length) S.news = n; }).catch(() => {});
}
const busy2 = () => document.querySelector('.modal, .picker, input:focus') || parse().parts[0] === 'carte' || parse().parts[0] === 'guide';
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { refreshNetworkIfNew(); S.rt?.refresh(); }
});
setInterval(refreshNetworkIfNew, 60 * 60e3);

boot();
