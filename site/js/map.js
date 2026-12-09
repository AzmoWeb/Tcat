// Carte interactive du réseau (Leaflet + fonds CARTO / OpenStreetMap).
/* global L */
import { CONFIG } from './config.js';
import { S, badge, groupDepartures, lineGroups, fav, accessLine } from './views.js';
import { esc, icon, lineColors, store, fmtTime, fmtCountdown, distance, normalize } from './util.js';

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
      <button class="map-search" data-action="map-search" aria-label="Chercher un arrêt">${icon('search', 18)}<span>Chercher un arrêt</span></button>
      <button class="map-tool" data-action="map-filter" aria-label="Affichage">${icon('layers', 20)}</button>
    </div>
    <div class="map-status" id="map-rt"></div>
    <div class="map-side">
      <button class="map-tool" data-action="map-locate" aria-label="Me localiser">${icon('locate', 20)}</button>
    </div>
    <div class="map-dock">
      <div class="map-lines" id="map-lines" role="toolbar" aria-label="Lignes"></div>
    </div>
    <div class="sheet hidden" id="map-sheet" role="dialog" aria-modal="false"></div>
  </div>`;
}

export function mountMap(params) {
  if (typeof L === 'undefined') {
    document.getElementById('netmap').innerHTML = '<p class="pad muted">Carte indisponible : la bibliothèque cartographique ne s\'est pas chargée.</p>';
    return () => {};
  }
  const net = S.net;
  const saved = store.get('mapView', null);
  map = L.map('netmap', { zoomControl: false, preferCanvas: true, attributionControl: true, minZoom: 10, maxZoom: 19,
    maxBounds: [[47.9, 3.6], [48.7, 4.6]], maxBoundsViscosity: 0.8 })
    .setView(saved ? saved.c : CONFIG.center, saved ? saved.z : 13);
  map.attributionControl.setPrefix(false).setPosition('topright');
  baseLayer().addTo(map);

  for (const [name, z] of [['casing', 410], ['lines', 420], ['focus', 430], ['stops', 440], ['vehicles', 620]]) {
    map.createPane(name).style.zIndex = z;
  }
  const canvas = L.canvas({ padding: 0.4, pane: 'lines' });
  const canvasCasing = L.canvas({ padding: 0.4, pane: 'casing' });
  const canvasFocus = L.canvas({ padding: 0.4, pane: 'focus' });
  const canvasStops = L.canvas({ padding: 0.4, pane: 'stops' });
  layers = {
    casing: L.layerGroup().addTo(map), lines: L.layerGroup().addTo(map), focus: L.layerGroup().addTo(map),
    stops: L.layerGroup().addTo(map), vehicles: L.layerGroup().addTo(map), me: L.layerGroup().addTo(map),
  };

  // Lignes affichées : par défaut les lignes régulières (les scolaires et services spéciaux sur demande).
  const groups = lineGroups(net.sortedRoutes);
  const regular = new Set(groups.filter(([t]) => t === 'Lignes principales' || t === 'Lignes complémentaires').flatMap(([, l]) => l.map((r) => r.id)));
  let showSchool = store.get('mapSchool', false);
  let showVehicles = store.get('mapVehicles', true);
  let selected = params.get('ligne') || null;
  const visibleRoutes = () => net.sortedRoutes.filter((r) => r.id === selected || regular.has(r.id) || showSchool);

  const weight = () => { const z = map.getZoom(); return z < 12 ? 2 : z < 14 ? 3 : z < 16 ? 4.5 : 6; };
  const caseColor = isDark() ? '#101318' : '#ffffff';
  let polylines = [];

  function drawLines() {
    layers.casing.clearLayers(); layers.lines.clearLayers(); layers.focus.clearLayers();
    polylines = [];
    const w = weight();
    for (const r of visibleRoutes()) {
      const isSel = r.id === selected;
      const dim = selected && !isSel;
      for (const coords of net.polylines(r.i)) {
        if (dim) {
          L.polyline(coords, { renderer: canvas, color: isDark() ? '#3A424D' : '#B9C0C8', weight: Math.max(1.5, w - 1.5), opacity: 0.8, interactive: false }).addTo(layers.lines);
          continue;
        }
        const target = isSel ? layers.focus : layers.lines;
        const rend = isSel ? canvasFocus : canvas;
        L.polyline(coords, { renderer: canvasCasing, color: caseColor, weight: (isSel ? w + 3 : w) + 3, opacity: 1, interactive: false }).addTo(layers.casing);
        const pl = L.polyline(coords, { renderer: rend, color: lineColors(r).bg, weight: isSel ? w + 3 : w, opacity: 1, lineCap: 'round', lineJoin: 'round' })
          .on('click', (e) => { L.DomEvent.stopPropagation(e); selectLine(r.id); })
          .addTo(target);
        polylines.push(pl);
      }
    }
  }

  function drawStops() {
    layers.stops.clearLayers();
    const z = map.getZoom();
    const sel = selected ? net.routeById.get(selected) : null;
    const b = map.getBounds().pad(0.1);
    if (sel) {
      // Arrêts de la ligne choisie, terminus nommés.
      const dirs = net.directions.get(sel.i) || [];
      const seen = new Set();
      const termini = new Set(dirs.flatMap((d) => [d.stops[0], d.stops[d.stops.length - 1]]).map((s) => net.stops[s].place));
      const color = lineColors(sel).bg;
      for (const d of dirs) for (const s of d.stops) {
        const place = net.places[net.stops[s].place];
        if (seen.has(place.i)) continue;
        seen.add(place.i);
        const term = termini.has(place.i);
        const m = L.circleMarker([place.lat, place.lon], { renderer: canvasStops, radius: term ? 7 : z >= 15 ? 5.5 : 4, color, weight: term ? 4 : 3, fillColor: '#fff', fillOpacity: 1 })
          .on('click', () => openStopSheet(place)).addTo(layers.stops);
        if (term || z >= 16) m.bindTooltip(esc(place.name), { permanent: true, direction: 'right', offset: [8, 0], className: term ? 'tip term' : 'tip' });
      }
      return;
    }
    if (z < 14) return;
    const vis = new Set(visibleRoutes().map((r) => r.i));
    for (const p of net.places) {
      if (!b.contains([p.lat, p.lon])) continue;
      if (!p.routeList.some((r) => vis.has(r.i))) continue;
      const m = L.circleMarker([p.lat, p.lon], { renderer: canvasStops, radius: z >= 16 ? 6 : 4.5, color: isDark() ? '#ECEFF3' : '#18202B', weight: 2.5, fillColor: isDark() ? '#191E25' : '#fff', fillOpacity: 1 })
        .on('click', () => openStopSheet(p)).addTo(layers.stops);
      if (z >= 17) m.bindTooltip(esc(p.name), { permanent: true, direction: 'right', offset: [8, 0], className: 'tip' });
    }
  }

  function drawVehicles() {
    layers.vehicles.clearLayers();
    const el = document.getElementById('map-rt');
    if (!el) return;
    const st = S.rt.status.vehicles;
    if (st === 'available' && showVehicles) {
      let n = 0;
      for (const v of S.rt.vehicles) {
        const info = v.trip?.tripId && net.tripById.get(v.trip.tripId);
        const route = (v.trip?.routeId && net.routeById.get(v.trip.routeId)) || (info && net.routes[net.patterns[info.pi].r]);
        if (selected && route?.id !== selected) continue;
        n++;
        const { bg, fg } = route ? lineColors(route) : { bg: '#18202B', fg: '#fff' };
        const headsign = info ? net.patterns[info.pi].h : null;
        const html = `<div class="bus" style="background:${bg};color:${fg}">${route ? esc(route.badge) : ''}${v.bearing != null ? `<i style="transform:rotate(${v.bearing}deg);color:${bg}"></i>` : ''}</div>`;
        L.marker([v.lat, v.lon], { pane: 'vehicles', icon: L.divIcon({ html, className: 'bus-wrap', iconSize: [30, 24] }), keyboard: false })
          .bindTooltip(`${route ? `Ligne ${esc(route.badge)}` : 'Bus'}${headsign ? ` vers ${esc(headsign)}` : ''}`, { direction: 'top', offset: [0, -10] })
          .addTo(layers.vehicles);
      }
      el.innerHTML = `<span class="live"><span class="dot"></span>${n} bus en circulation</span>`;
      el.classList.remove('hidden');
    } else if (st === 'available') {
      el.classList.add('hidden');
    } else if (st === 'unknown') {
      el.innerHTML = '<span class="muted">Positions des bus…</span>'; el.classList.remove('hidden');
    } else {
      el.innerHTML = '<span class="muted">Positions des bus indisponibles</span>'; el.classList.remove('hidden');
    }
  }

  function drawDock() {
    const dock = document.getElementById('map-lines');
    const routes = visibleRoutes();
    dock.innerHTML = `<button class="dock-all ${!selected ? 'on' : ''}" data-line="">Réseau</button>${routes.map((r) => `<button class="dock-line ${r.id === selected ? 'on' : ''}" data-line="${esc(r.id)}" aria-pressed="${r.id === selected}">${badge(r)}</button>`).join('')}`;
    dock.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    dock.querySelectorAll('[data-line]').forEach((b) => { b.onclick = () => selectLine(b.dataset.line || null); });
  }

  function fitRoute(id) {
    const r = net.routeById.get(id);
    if (!r) return;
    const all = net.polylines(r.i).flat();
    if (all.length) map.flyToBounds(all, { padding: [40, 40], paddingBottomRight: [20, 170], duration: 0.6, maxZoom: 15 });
  }

  function selectLine(id) {
    selected = id;
    drawLines(); drawStops(); drawVehicles(); drawDock();
    if (id) { fitRoute(id); openLineSheet(net.routeById.get(id)); } else closeSheet();
    history.replaceState(null, '', id ? `#/carte?ligne=${encodeURIComponent(id)}` : '#/carte');
  }

  // ---- Fiches ----
  const sheet = document.getElementById('map-sheet');
  function closeSheet() { sheet.classList.add('hidden'); sheet.innerHTML = ''; }

  function openLineSheet(r) {
    if (!r) return;
    const dirs = net.directions.get(r.i) || [];
    const alerts = S.rt.forRoute(r.id);
    sheet.classList.remove('hidden');
    sheet.innerHTML = `
      <div class="sheet-row">${badge(r, 'lg')}<div class="grow"><strong class="sheet-name">${esc(r.name)}</strong>${(() => { const hs = [...new Set(dirs.map((d) => d.headsign))].filter((h) => h.toLowerCase() !== r.badge.toLowerCase()); return hs.length ? `<span class="muted small">Vers ${hs.map(esc).join(' ou ')}</span>` : ''; })()}</div>
        <button class="icon-btn" data-action="close-sheet" aria-label="Fermer">${icon('close')}</button></div>
      ${alerts.length ? `<a class="alert-line" href="#/perturbation/${encodeURIComponent(alerts[0].id)}">${icon('alert', 16)} ${esc(alerts[0].title)}</a>` : ''}
      <div class="sheet-actions"><a class="btn ghost sm" href="#/ligne/${encodeURIComponent(r.id)}">Arrêts et horaires</a><button class="btn ghost sm" data-action="map-clear">Tout le réseau</button></div>`;
  }

  function openStopSheet(place) {
    const now = new Date();
    const groups = groupDepartures(net.departures(place, new Date(now - 60e3), { limit: 40 })).slice(0, 4);
    const isFav = fav.stops().includes(place.id);
    sheet.classList.remove('hidden');
    sheet.innerHTML = `
      <div class="sheet-row"><span class="pole-mini"></span><div class="grow"><strong class="sheet-name">${esc(place.name)}</strong><span class="badges">${place.routeList.map((r) => badge(r, 'sm')).join('')}</span></div>
        <button class="icon-btn" data-action="close-sheet" aria-label="Fermer">${icon('close')}</button></div>
      ${accessLine(place)}
      <div class="list">${groups.map((g) => {
        const d = g.items[0];
        const est = S.rt.estimate(d, net);
        const t = est?.time || d.time;
        return `<div class="list-row">${badge(g.route)}<span class="grow"><strong>${esc(g.headsign)}</strong><span class="muted small">${est ? '<span class="live"><span class="dot"></span>Temps réel</span>' : 'Théorique'}${g.items[1] ? `, puis ${fmtCountdown(S.rt.estimate(g.items[1], net)?.time || g.items[1].time, now)}` : ''}</span></span><span class="right"><strong class="cnt ${est && !est.skipped ? 'is-live' : ''}">${est?.skipped ? 'Supprimé' : fmtCountdown(t, now)}</strong><span class="muted small">${fmtTime(t)}</span></span></div>`;
      }).join('') || '<p class="muted small">Aucun passage prévu dans les 4 prochaines heures.</p>'}</div>
      <div class="sheet-actions three">
        <a class="btn primary sm" href="#/arret/${encodeURIComponent(place.id)}">Horaires</a>
        <a class="btn ghost sm" href="#/trajets?vers=${encodeURIComponent(place.id)}">Y aller</a>
        <button class="btn ghost sm" data-action="map-fav" data-id="${esc(place.id)}">${isFav ? 'Favori ✓' : 'Favori'}</button>
      </div>`;
    sheet.querySelector('[data-action="map-fav"]').onclick = (e) => { e.stopPropagation(); fav.toggleStop(place.id); openStopSheet(place); };
    map.panTo([place.lat, place.lon], { animate: true });
  }

  // ---- Recherche d'arrêt sur la carte ----
  window.__mapSearch = () => {
    sheet.classList.remove('hidden');
    sheet.innerHTML = `
      <div class="sheet-row"><label class="field grow">${icon('search', 18)}<input id="ms-q" type="search" placeholder="Nom de l'arrêt" autocomplete="off" enterkeyhint="search"></label>
        <button class="icon-btn" data-action="close-sheet" aria-label="Fermer">${icon('close')}</button></div>
      <div class="list" id="ms-res"></div>`;
    const input = sheet.querySelector('#ms-q'), res = sheet.querySelector('#ms-res');
    const draw = () => {
      const q = input.value.trim();
      const list = q ? net.searchPlaces(q, 8) : (S.position ? net.nearest(S.position.lat, S.position.lon, 5).map((x) => x.place) : []);
      res.innerHTML = list.map((p) => `<button class="list-row" data-pid="${esc(p.id)}"><span class="grow"><strong>${esc(p.name)}</strong><span class="badges">${p.routeList.slice(0, 8).map((r) => badge(r, 'sm')).join('')}</span></span>${S.position ? `<span class="muted small">${Math.round(distance(S.position.lat, S.position.lon, p.lat, p.lon) / 10) * 10} m</span>` : ''}</button>`).join('')
        || (q ? '<p class="muted small">Aucun arrêt trouvé.</p>' : '');
      res.querySelectorAll('[data-pid]').forEach((b) => {
        b.onclick = () => { const p = net.placeById.get(b.dataset.pid); map.setView([p.lat, p.lon], 17); openStopSheet(p); };
      });
    };
    input.addEventListener('input', draw);
    draw();
    setTimeout(() => input.focus(), 50);
  };

  // ---- Réglages d'affichage ----
  window.__mapFilter = () => {
    sheet.classList.remove('hidden');
    sheet.innerHTML = `
      <div class="sheet-row"><strong class="sheet-name grow">Affichage</strong><button class="icon-btn" data-action="close-sheet" aria-label="Fermer">${icon('close')}</button></div>
      <label class="switch-row"><span>Bus en circulation</span><input type="checkbox" class="switch" role="switch" id="veh-toggle" ${showVehicles ? 'checked' : ''}></label>
      <label class="switch-row"><span>Lignes scolaires et services spéciaux</span><input type="checkbox" class="switch" role="switch" id="school-toggle" ${showSchool ? 'checked' : ''}></label>
      <p class="muted small">Positions des bus : flux temps réel officiel TCAT. Elles ne s'affichent que si le flux répond et date de moins de 3 minutes.</p>`;
    sheet.querySelector('#veh-toggle').onchange = (e) => { showVehicles = e.target.checked; store.set('mapVehicles', showVehicles); drawVehicles(); };
    sheet.querySelector('#school-toggle').onchange = (e) => { showSchool = e.target.checked; store.set('mapSchool', showSchool); drawLines(); drawStops(); drawDock(); };
  };
  window.__mapClear = () => selectLine(null);

  // ---- Démarrage ----
  drawLines(); drawStops(); drawVehicles(); drawDock();
  if (selected) { fitRoute(selected); openLineSheet(net.routeById.get(selected)); }
  map.on('zoomend', () => {
    const w = weight();
    if (w !== map._tcatW) { map._tcatW = w; drawLines(); }
    drawStops();
  });
  map.on('moveend', () => { drawStops(); store.set('mapView', { c: [map.getCenter().lat, map.getCenter().lng], z: map.getZoom() }); });
  map.on('click', () => { if (!sheet.querySelector('#ms-q')) closeSheet(); });
  map._tcatW = weight();
  if (S.position) showMe();

  const onRt = () => drawVehicles();
  S.rt.addEventListener('update', onRt);
  return () => {
    S.rt.removeEventListener('update', onRt);
    map?.remove(); map = null;
    delete window.__mapFilter; delete window.__mapSearch; delete window.__mapClear;
  };
}

export function showMe(center = false) {
  if (!map || !S.position) return;
  layers.me.clearLayers();
  L.circleMarker([S.position.lat, S.position.lon], { radius: 16, stroke: false, fillColor: '#2F6BFF', fillOpacity: 0.15, pane: 'vehicles' }).addTo(layers.me);
  L.circleMarker([S.position.lat, S.position.lon], { radius: 7, color: '#fff', weight: 3, fillColor: '#2F6BFF', fillOpacity: 1, pane: 'vehicles' }).addTo(layers.me);
  if (center) map.flyTo([S.position.lat, S.position.lon], 16, { duration: 0.6 });
}

export function mountJourneyMap(index) {
  const r = S.journey.results?.[+index];
  if (!r || typeof L === 'undefined') return () => {};
  const m = L.map('jmap', { zoomControl: false, attributionControl: true });
  m.attributionControl.setPrefix(false);
  baseLayer().addTo(m);
  const all = [];
  const caseColor = isDark() ? '#101318' : '#ffffff';
  for (const l of r.legs) {
    all.push(...l.path);
    if (l.kind === 'ride') {
      L.polyline(l.path, { color: caseColor, weight: 9 }).addTo(m);
      L.polyline(l.path, { color: lineColors(l.route).bg, weight: 6 }).addTo(m);
    } else {
      L.polyline(l.path, { color: isDark() ? '#B4BCC7' : '#4A5563', weight: 3, dashArray: '1 7', lineCap: 'round' }).addTo(m);
    }
  }
  const first = r.legs[0].from, last = r.legs[r.legs.length - 1].to;
  L.circleMarker([first.lat, first.lon], { radius: 7, color: '#fff', weight: 3, fillColor: '#18202B', fillOpacity: 1 }).addTo(m);
  L.circleMarker([last.lat, last.lon], { radius: 8, color: '#18202B', weight: 3, fillColor: '#FFC20E', fillOpacity: 1 }).addTo(m);
  m.fitBounds(all, { padding: [24, 24] });
  return () => m.remove();
}

export { normalize };
