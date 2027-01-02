// Quais d'un arrêt et guidage à pied jusqu'au bon quai (boussole + carte).
/* global L */
import { CONFIG } from './config.js';
import { S, badge, groupDepartures } from './views.js';
import { esc, icon, fmtTime, fmtCountdown, fmtDistance, distance, walkSeconds, lineColors } from './util.js';

const CARD = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'];

export function bearing(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const y = Math.sin((lon2 - lon1) * r) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
export const cardinal = (deg) => CARD[Math.round(deg / 45) % 8];

/** Nom court du quai : « Quai A », « Quai B »… (ou « Arrêt » s'il n'y en a qu'un). */
export function quaiName(si) {
  const net = S.net;
  const place = net.places[net.stops[si].place];
  const quais = place.stops.filter((x) => net.stopDirections(x).length);
  const i = quais.indexOf(si);
  return quais.length > 1 && i >= 0 ? `Quai ${'ABCDEFGHIJ'[i]}` : 'Arrêt';
}

/** Libellé d'un quai à partir des directions qui y partent. */
export function quaiLabel(si) {
  const dirs = S.net.stopDirections(si);
  const heads = [...new Set(dirs.map((d) => d.headsign))];
  if (!heads.length) return 'Arrivées uniquement';
  return `Vers ${heads.slice(0, 2).join(', ')}${heads.length > 2 ? '…' : ''}`;
}

/** Section « Quais » de la fiche arrêt : mini-carte + liste des quais avec leurs directions. */
export function quaisSection(place) {
  const net = S.net;
  const quais = place.stops.filter((si) => net.stopDirections(si).length);
  if (!quais.length) return '';
  const letters = 'ABCDEFGHIJ';
  return `
    <div class="section-title"><h2>Où monter</h2></div>
    <div class="card list quais">
      <div id="quai-map" class="quai-map" aria-label="Plan des quais"></div>
      ${quais.map((si, i) => {
        const st = net.stops[si];
        const dirs = net.stopDirections(si);
        const d = S.position ? distance(S.position.lat, S.position.lon, st.lat, st.lon) : null;
        return `<a class="list-row quai" href="#/guide/${encodeURIComponent(st.id)}">
          <span class="quai-letter">${quais.length > 1 ? letters[i] : icon('pin', 18)}</span>
          <span class="grow"><strong>${quais.length > 1 ? `Quai ${letters[i]} · ` : ''}${esc(quaiLabel(si))}</strong>
            <span class="badges">${[...new Map(dirs.map((x) => [x.route.i, x.route])).values()].map((r) => badge(r, 'sm')).join('')}</span></span>
          <span class="right">${d != null ? `<strong class="num">${fmtDistance(d)}</strong>` : ''}<span class="guide-link">${icon('locate', 16)} Me guider</span></span>
        </a>`;
      }).join('')}
    </div>`;
}

export function mountQuaiMap(place) {
  const el = document.getElementById('quai-map');
  if (!el || typeof L === 'undefined') return () => {};
  const net = S.net;
  const quais = place.stops.filter((si) => net.stopDirections(si).length);
  const m = L.map(el, { zoomControl: false, attributionControl: true, dragging: true, scrollWheelZoom: false });
  m.attributionControl.setPrefix(false);
  L.tileLayer(CONFIG.tiles.url, { attribution: CONFIG.tiles.attribution, maxZoom: 19, className: 'basemap' }).addTo(m);
  const pts = [];
  const letters = 'ABCDEFGHIJ';
  quais.forEach((si, i) => {
    const st = net.stops[si];
    pts.push([st.lat, st.lon]);
    const html = `<div class="quai-pin">${quais.length > 1 ? letters[i] : ''}</div>`;
    L.marker([st.lat, st.lon], { icon: L.divIcon({ html, className: 'quai-wrap', iconSize: [26, 26] }) })
      .on('click', () => { location.hash = `#/guide/${encodeURIComponent(st.id)}`; })
      .bindTooltip(`${esc(quaiName(si))} · ${esc(quaiLabel(si))}`, { direction: 'top', offset: [0, -12], className: 'tip' })
      .addTo(m);
  });
  if (S.position) {
    L.circleMarker([S.position.lat, S.position.lon], { radius: 7, color: '#fff', weight: 3, fillColor: '#2F6BFF', fillOpacity: 1 }).addTo(m);
    if (distance(S.position.lat, S.position.lon, pts[0][0], pts[0][1]) < 150) pts.push([S.position.lat, S.position.lon]);
  }
  if (pts.length > 1) m.fitBounds(pts, { padding: [36, 36], maxZoom: 19 }); else m.setView(pts[0], 18);
  return () => m.remove();
}

// ---------- Écran « Me guider » ----------
export function guideView(stopId, params) {
  const net = S.net;
  const st = net.stopById.get(stopId);
  if (!st) return null;
  const place = net.places[st.place];
  const dirs = net.stopDirections(st.i);
  const routeFilter = params.get('ligne');
  const now = new Date();
  const deps = groupDepartures(net.departures({ stops: [st.i] }, new Date(now - 60e3), { limit: 30, windowSec: 3 * 3600 })
    .filter((d) => !routeFilter || d.route.id === routeFilter)).slice(0, 4);
  return `
  <div class="page">
    <header class="topbar"><button class="icon-btn" data-action="back" aria-label="Retour">${icon('back')}</button><h1>Rejoindre l'arrêt</h1><span></span></header>
    <div class="guide-card">
      <div class="compass" id="compass" aria-hidden="true">
        <div class="compass-ring"><span>N</span></div>
        <svg class="compass-arrow" id="g-arrow" viewBox="0 0 100 100"><path d="M50 6 L72 70 L50 58 L28 70 Z"/></svg>
      </div>
      <div class="guide-info">
        <p class="kicker">${quaiName(st.i) === 'Arrêt' ? 'Arrêt' : `Arrêt ${esc(place.name)}`}</p>
        <h2>${esc(quaiName(st.i) === 'Arrêt' ? place.name : quaiName(st.i))}</h2>
        <p class="small">${esc(quaiLabel(st.i))}</p>
        <p class="guide-dist" id="g-dist">${S.position ? '' : 'Activez la localisation pour être guidé'}</p>
        <p class="muted small" id="g-hint"></p>
      </div>
    </div>
    <div class="guide-actions">
      <button class="btn ghost sm" data-action="compass" id="g-compass">${icon('locate', 18)} Boussole</button>
      <a class="btn ghost sm" href="https://maps.apple.com/?daddr=${st.lat},${st.lon}&dirflg=w" target="_blank" rel="noopener">Itinéraire dans Plans</a>
    </div>
    <div id="guide-map" class="map-box"></div>
    <div class="section-title"><h2>Montez ici pour</h2></div>
    <div class="card list">${[...dirs.reduce((m, d) => m.set(d.route.i, [...(m.get(d.route.i) || []), d]), new Map()).values()].map((list) => `<div class="list-row">${badge(list[0].route)}<span class="grow"><strong>Vers ${list.map((d) => esc(d.headsign)).join(', ')}</strong></span></div>`).join('')}</div>
    <div class="section-title"><h2>Prochains départs de ce quai</h2></div>
    ${deps.length ? `<div class="card list deps">${deps.map((g) => {
      const d = g.items[0], est = S.rt.estimate(d, net), t = est?.time || d.time;
      return `<div class="list-row">${badge(g.route)}<span class="grow"><strong>${esc(g.headsign)}</strong><span class="muted small">${est ? 'Temps réel' : 'Théorique'}</span></span><span class="right"><strong class="cnt ${est && !est.skipped ? 'is-live' : ''}">${fmtCountdown(t, now)}</strong><span class="muted small">${fmtTime(t)}</span></span></div>`;
    }).join('')}</div>` : '<div class="notice">Aucun départ de ce quai dans les 3 prochaines heures.</div>'}
    <p class="footnote">Position des quais : données officielles TCAT. La flèche indique la direction à vol d'oiseau ; suivez les trottoirs et passages piétons.</p>
  </div>`;
}

export function mountGuide(stopId) {
  const net = S.net;
  const st = net.stopById.get(stopId);
  if (!st) return () => {};
  let heading = null;
  let map = null, me = null, line = null;

  if (typeof L !== 'undefined') {
    map = L.map('guide-map', { zoomControl: false });
    map.attributionControl.setPrefix(false);
    L.tileLayer(CONFIG.tiles.url, { attribution: CONFIG.tiles.attribution, maxZoom: 19, className: 'basemap' }).addTo(map);
    const color = net.stopDirections(st.i)[0] ? lineColors(net.stopDirections(st.i)[0].route).bg : '#18202B';
    L.marker([st.lat, st.lon], { icon: L.divIcon({ html: `<div class="quai-pin big" style="--c:${color}"></div>`, className: 'quai-wrap', iconSize: [34, 34] }) }).addTo(map);
    map.setView([st.lat, st.lon], 18);
  }

  const update = () => {
    const dist = document.getElementById('g-dist');
    if (!dist) return;
    if (!S.position) { dist.textContent = 'Activez la localisation pour être guidé'; return; }
    const d = distance(S.position.lat, S.position.lon, st.lat, st.lon);
    const b = bearing(S.position.lat, S.position.lon, st.lat, st.lon);
    const arrow = document.getElementById('g-arrow');
    const rot = heading == null ? b : b - heading;
    arrow.style.transform = `rotate(${rot}deg)`;
    document.getElementById('compass').classList.toggle('live', heading != null);
    document.querySelector('.compass-ring').style.transform = heading == null ? 'none' : `rotate(${-heading}deg)`;
    if (d < 20) {
      dist.innerHTML = '<b>Vous êtes à l\'arrêt</b>';
      document.getElementById('g-hint').textContent = 'Attendez le bus ici.';
    } else {
      dist.innerHTML = `<b class="num">${fmtDistance(d)}</b> · ${Math.ceil(walkSeconds(d) / 60)} min à pied`;
      document.getElementById('g-hint').textContent = heading == null
        ? `Direction ${cardinal(b)}. Activez la boussole pour que la flèche suive votre téléphone.`
        : 'Suivez la flèche.';
    }
    if (map) {
      if (!me) me = L.circleMarker([S.position.lat, S.position.lon], { radius: 7, color: '#fff', weight: 3, fillColor: '#2F6BFF', fillOpacity: 1 }).addTo(map);
      else me.setLatLng([S.position.lat, S.position.lon]);
      const path = [[S.position.lat, S.position.lon], [st.lat, st.lon]];
      if (!line) {
        line = L.polyline(path, { color: '#2F6BFF', weight: 4, dashArray: '2 8', lineCap: 'round' }).addTo(map);
        if (d < 2000) map.fitBounds(path, { padding: [40, 40], maxZoom: 18 });
      } else line.setLatLngs(path);
    }
  };

  const onOrient = (e) => {
    const h = e.webkitCompassHeading != null ? e.webkitCompassHeading : (e.absolute && e.alpha != null ? 360 - e.alpha : null);
    if (h != null) { heading = h; update(); }
  };
  window.__enableCompass = async () => {
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') { document.getElementById('g-hint').textContent = 'Boussole refusée : la flèche indique la direction depuis le nord.'; return; }
      }
      window.addEventListener('deviceorientationabsolute', onOrient, true);
      window.addEventListener('deviceorientation', onOrient, true);
      const b = document.getElementById('g-compass');
      if (b) { b.innerHTML = `${icon('check', 18)} Boussole active`; b.disabled = true; }
    } catch {
      document.getElementById('g-hint').textContent = 'Boussole indisponible sur cet appareil.';
    }
  };
  update();
  const timer = setInterval(update, 1500);
  return () => {
    clearInterval(timer);
    window.removeEventListener('deviceorientationabsolute', onOrient, true);
    window.removeEventListener('deviceorientation', onOrient, true);
    delete window.__enableCompass;
    map?.remove();
  };
}
