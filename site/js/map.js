// Carte interactive (Leaflet + fonds CARTO/OpenStreetMap).
/* global L */
import { CONFIG } from './config.js';
import { S, badge } from './views.js';
import { esc, icon, lineColors, store } from './util.js';

let map = null;
let layers = null;

const isDark = () => document.documentElement.dataset.theme === 'dark'
  || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);

function baseLayer() {
  return L.tileLayer(isDark() ? CONFIG.tiles.dark : CONFIG.tiles.light, {
    attribution: CONFIG.tiles.attribution, subdomains: 'abcd', maxZoom: 19, detectRetina: true,
  });
}

export function mapView() {
  return `
  <div class="map-page">
    <div id="netmap"></div>
    <div class="map-top">
      <button class="pill-btn" data-action="map-filter" id="map-filter-btn">${icon('layers', 18)} <span id="map-filter-label">Toutes les lignes</span></button>
      <span class="pill-btn" id="map-rt"></span>
    </div>
    <button class="fab" data-action="map-locate" aria-label="Me localiser">${icon('locate', 22)}</button>
    <div class="sheet hidden" id="map-sheet"></div>
  </div>`;
}

export function mountMap(params) {
  if (typeof L === 'undefined') {
    document.getElementById('netmap').innerHTML = '<p class="pad muted">Carte indisponible (bibliothèque cartographique non chargée).</p>';
    return () => {};
  }
  const net = S.net;
  map = L.map('netmap', { zoomControl: false, preferCanvas: true }).setView(CONFIG.center, 13);
  baseLayer().addTo(map);
  L.control.zoom({ position: 'bottomleft' }).addTo(map);
  const renderer = L.canvas({ padding: 0.5 });
  layers = { lines: L.layerGroup().addTo(map), stops: L.layerGroup().addTo(map), vehicles: L.layerGroup().addTo(map), me: L.layerGroup().addTo(map) };

  const focus = params.get('ligne');
  let visible = focus ? new Set([focus]) : store.get('mapLines', null) ? new Set(store.get('mapLines')) : null;
  let showVehicles = store.get('mapVehicles', true);

  const drawLines = () => {
    layers.lines.clearLayers();
    const bounds = [];
    for (const r of net.sortedRoutes) {
      if (visible && !visible.has(r.id)) continue;
      for (const coords of net.polylines(r.i)) {
        L.polyline(coords, { color: lineColors(r).bg, weight: 4, opacity: 0.9, renderer, interactive: false }).addTo(layers.lines);
        if (visible) bounds.push(...coords);
      }
    }
    document.getElementById('map-filter-label').textContent = visible ? `${visible.size} ligne${visible.size > 1 ? 's' : ''}` : 'Toutes les lignes';
    return bounds;
  };

  const drawStops = () => {
    layers.stops.clearLayers();
    if (map.getZoom() < 14) return;
    const b = map.getBounds();
    const vis = visible ? new Set([...visible].map((id) => net.routeById.get(id)?.i)) : null;
    for (const p of net.places) {
      if (!b.contains([p.lat, p.lon])) continue;
      if (vis && !p.routeList.some((r) => vis.has(r.i))) continue;
      L.circleMarker([p.lat, p.lon], { radius: map.getZoom() >= 16 ? 7 : 5, color: '#0E1A2B', weight: 2.5, fillColor: '#fff', fillOpacity: 1, renderer })
        .on('click', () => openStopSheet(p))
        .bindTooltip(esc(p.name), { direction: 'top', offset: [0, -6] })
        .addTo(layers.stops);
    }
  };

  const drawVehicles = () => {
    layers.vehicles.clearLayers();
    const el = document.getElementById('map-rt');
    if (!el) return;
    const st = S.rt.status.vehicles;
    if (st === 'available' && showVehicles) {
      for (const v of S.rt.vehicles) {
        const route = (v.trip?.routeId && net.routeById.get(v.trip.routeId))
          || (v.trip?.tripId && net.tripById.has(v.trip.tripId) && net.routes[net.patterns[net.tripById.get(v.trip.tripId).pi].r]);
        const { bg, fg } = route ? lineColors(route) : { bg: '#0E1A2B', fg: '#fff' };
        const html = `<div class="bus" style="background:${bg};color:${fg}">${route ? esc(route.badge) : icon('bus', 12)}${v.bearing != null ? `<i style="transform:rotate(${v.bearing}deg)"></i>` : ''}</div>`;
        L.marker([v.lat, v.lon], { icon: L.divIcon({ html, className: 'bus-wrap', iconSize: [28, 28] }), keyboard: false })
          .bindTooltip(route ? `Bus ligne ${esc(route.badge)}` : `Bus ${esc(v.label || v.id)}`)
          .addTo(layers.vehicles);
      }
      el.innerHTML = `<span class="live"><span class="dot"></span></span> ${S.rt.vehicles.length} bus`;
    } else if (st === 'available') el.textContent = 'Bus masqués';
    else if (st === 'unknown') el.textContent = 'Temps réel…';
    else el.textContent = 'Temps réel indisponible';
  };

  const bounds = drawLines();
  if (bounds.length) map.fitBounds(bounds, { padding: [30, 30] });
  drawStops();
  drawVehicles();
  map.on('moveend zoomend', drawStops);
  if (S.position) showMe();

  const onRt = () => drawVehicles();
  S.rt.addEventListener('update', onRt);

  // Filtre de lignes
  window.__mapFilter = () => {
    const sheet = document.getElementById('map-sheet');
    sheet.classList.remove('hidden');
    sheet.innerHTML = `
      <div class="sheet-head"><strong>Lignes affichées</strong><button class="icon-btn" data-action="close-sheet" aria-label="Fermer">${icon('close')}</button></div>
      <label class="switch-row"><span>Bus en circulation (temps réel)</span><input type="checkbox" class="switch" role="switch" id="veh-toggle" ${showVehicles ? 'checked' : ''}></label>
      <div class="row-btns"><button class="btn ghost sm" id="all-lines">Toutes</button><button class="btn ghost sm" id="no-lines">Aucune</button></div>
      <div class="list">${net.sortedRoutes.map((r) => `<label class="list-row"><input type="checkbox" class="check" data-route="${esc(r.id)}" ${!visible || visible.has(r.id) ? 'checked' : ''}>${badge(r, 'sm')}<span class="grow small">${esc(r.name)}</span></label>`).join('')}</div>`;
    const save = () => { store.set('mapLines', visible ? [...visible] : null); drawLines(); drawStops(); };
    sheet.querySelector('#veh-toggle').onchange = (e) => { showVehicles = e.target.checked; store.set('mapVehicles', showVehicles); drawVehicles(); };
    sheet.querySelector('#all-lines').onclick = () => { visible = null; sheet.querySelectorAll('[data-route]').forEach((c) => { c.checked = true; }); save(); };
    sheet.querySelector('#no-lines').onclick = () => { visible = new Set(); sheet.querySelectorAll('[data-route]').forEach((c) => { c.checked = false; }); save(); };
    sheet.querySelectorAll('[data-route]').forEach((c) => {
      c.onchange = () => {
        visible = visible || new Set(net.routes.map((r) => r.id));
        if (c.checked) visible.add(c.dataset.route); else visible.delete(c.dataset.route);
        if (visible.size === net.routes.length) visible = null;
        save();
      };
    });
  };

  return () => { S.rt.removeEventListener('update', onRt); map?.remove(); map = null; delete window.__mapFilter; };
}

function openStopSheet(place) {
  const sheet = document.getElementById('map-sheet');
  const deps = S.net.departures(place, new Date(Date.now() - 60e3), { limit: 4 });
  sheet.classList.remove('hidden');
  sheet.innerHTML = `
    <div class="sheet-head"><strong>${esc(place.name)}</strong><button class="icon-btn" data-action="close-sheet" aria-label="Fermer">${icon('close')}</button></div>
    <div class="badges">${place.routeList.map((r) => badge(r, 'sm')).join('')}</div>
    <div class="list">${deps.map((d) => {
      const est = S.rt.estimate(d, S.net);
      return `<div class="list-row">${badge(d.route, 'sm')}<span class="grow small">${esc(d.headsign)}</span><strong class="num ${est && !est.skipped ? 'is-live' : ''}">${est?.skipped ? 'Supprimé' : new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(est?.time || d.time)}</strong>${est ? '' : '<span class="tag">Théorique</span>'}</div>`;
    }).join('') || '<p class="muted small">Aucun passage prévu dans les 4 prochaines heures.</p>'}</div>
    <a class="btn primary" href="#/arret/${encodeURIComponent(place.id)}">Horaires de l'arrêt</a>`;
}

export function showMe(center = false) {
  if (!map || !S.position) return;
  layers.me.clearLayers();
  L.circleMarker([S.position.lat, S.position.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#2C5FD8', fillOpacity: 1 }).addTo(layers.me);
  if (center) map.setView([S.position.lat, S.position.lon], 16);
}

export function mountJourneyMap(index) {
  const r = S.journey.results?.[+index];
  if (!r || typeof L === 'undefined') return () => {};
  const m = L.map('jmap', { zoomControl: false, attributionControl: true });
  baseLayer().addTo(m);
  const all = [];
  for (const l of r.legs) {
    all.push(...l.path);
    L.polyline(l.path, l.kind === 'ride'
      ? { color: lineColors(l.route).bg, weight: 5 }
      : { color: '#7A8494', weight: 3, dashArray: '2 8' }).addTo(m);
  }
  const first = r.legs[0].from, last = r.legs[r.legs.length - 1].to;
  L.circleMarker([first.lat, first.lon], { radius: 7, color: '#fff', weight: 3, fillColor: '#13915A', fillOpacity: 1 }).addTo(m);
  L.circleMarker([last.lat, last.lon], { radius: 7, color: '#fff', weight: 3, fillColor: '#C8312F', fillOpacity: 1 }).addTo(m);
  m.fitBounds(all, { padding: [24, 24] });
  return () => m.remove();
}
