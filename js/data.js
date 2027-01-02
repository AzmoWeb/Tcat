// Réseau TCAT en mémoire, construit à partir de data/network.json (GTFS officiel converti).
import { dayKey, addDays, serviceRef, normalize, distance, pretty } from './util.js';

export class Network {
  constructor(raw) {
    this.raw = raw;
    this.feed = raw.feed;
    this.generatedAt = raw.generatedAt;
    this.routes = raw.routes.map(([id, short, long, color, textColor, sort], i) => ({
      i, id, short, long: pretty(long), color, textColor, sort,
      badge: short || (long.length <= 6 ? long : id), name: pretty(long) || `Ligne ${short}`,
    }));
    this.routeById = new Map(this.routes.map((r) => [r.id, r]));
    this.sortedRoutesAll = [...this.routes].sort((a, b) =>
      (a.sort ?? 1e9) - (b.sort ?? 1e9) || a.badge.localeCompare(b.badge, 'fr', { numeric: true }));
    this.stops = raw.stops.map(([id, name, lat, lon, place, wb = 0], i) => ({ i, id, name: pretty(name), lat, lon, place, wb }));
    this.stopById = new Map(this.stops.map((s) => [s.id, s]));
    this.places = raw.places.map(([id, name, lat, lon, stops], i) => ({ i, id, name: pretty(name), lat, lon, stops, routes: new Set(), key: normalize(name) }));
    this.placeById = new Map(this.places.map((p) => [p.id, p]));
    this.patterns = raw.patterns;
    for (const p of this.patterns) p.h = pretty(p.h);
    // Lignes réellement exploitées (au moins une course).
    const used = new Set(raw.patterns.map((p) => p.r));
    this.shapes = raw.shapes;
    this.days = raw.days;
    this.activeCache = new Map();

    // Index : passages par arrêt, triés par heure ; courses par identifiant.
    this.events = this.stops.map(() => []);
    this.tripById = new Map();
    raw.patterns.forEach((p, pi) => {
      const last = p.s.length - 1;
      p.t.forEach((trip, ti) => {
        this.tripById.set(trip[1], { pi, ti });
        const [, , start, deps] = trip;
        for (let k = 0; k < last; k++) {
          if (p.f && p.f[k].includes('P')) continue; // montée interdite
          this.events[p.s[k]].push([start + deps[k], pi, ti, k]);
        }
      });
      for (const s of p.s) this.places[this.stops[s].place].routes.add(p.r);
    });
    for (const list of this.events) list.sort((a, b) => a[0] - b[0]);
    this.sortedRoutes = this.sortedRoutesAll.filter((r) => used.has(r.i));
    // Accessibilité (wheelchair_boarding du GTFS : 1 = accessible, 2 = non accessible, 0 = inconnu).
    this.hasAccessData = this.stops.some((s) => s.wb === 1 || s.wb === 2);
    for (const place of this.places) {
      const w = place.stops.map((s) => this.stops[s].wb);
      place.access = w.includes(1) ? (w.every((x) => x === 1) ? 'yes' : 'partial') : w.includes(2) ? 'no' : 'unknown';
      place.routeList = [...place.routes].map((r) => this.routes[r]).sort((a, b) =>
        (a.sort ?? 1e9) - (b.sort ?? 1e9) || a.badge.localeCompare(b.badge, 'fr', { numeric: true }));
    }

    // Sens de chaque ligne : motif le plus long, girouette la plus fréquente.
    this.directions = new Map();
    const groups = new Map();
    raw.patterns.forEach((p, pi) => {
      const k = `${p.r}|${p.d}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(pi);
    });
    for (const [k, list] of groups) {
      const [r, d] = k.split('|').map(Number);
      const longest = list.reduce((a, b) => (this.patterns[b].s.length > this.patterns[a].s.length ? b : a));
      const counts = new Map();
      for (const pi of list) counts.set(this.patterns[pi].h, (counts.get(this.patterns[pi].h) || 0) + this.patterns[pi].t.length);
      const headsign = [...counts].sort((a, b) => b[1] - a[1])[0][0];
      if (!this.directions.has(r)) this.directions.set(r, []);
      this.directions.get(r).push({ dir: d, headsign, stops: this.patterns[longest].s, patterns: list });
    }
    for (const list of this.directions.values()) list.sort((a, b) => a.dir - b.dir);
  }

  /** Services actifs un jour donné (selon calendar.txt et calendar_dates.txt). */
  active(key) {
    if (!this.activeCache.has(key)) this.activeCache.set(key, new Set(this.days[key] || []));
    return this.activeCache.get(key);
  }

  hasService(key) { return (this.days[key] || []).length > 0; }

  get validity() { return { start: this.feed.start, end: this.feed.end }; }

  trip(pi, ti) { return this.patterns[pi].t[ti]; }

  /** Secondes depuis le début du jour de service pour un arrêt d'une course. */
  depAt(pi, ti, k) { const t = this.patterns[pi].t[ti]; return t[2] + t[3][k]; }
  arrAt(pi, ti, k) { const t = this.patterns[pi].t[ti]; return t[2] + (t[4] ? t[4][k] : t[3][k]); }

  /** Prochains passages théoriques à un lieu d'arrêt. */
  departures(place, from, { limit = 20, routes = null, windowSec = 4 * 3600 } = {}) {
    const result = [];
    const today = dayKey(from);
    for (const key of [addDays(today, -1), today]) {
      const active = this.active(key);
      if (!active.size) continue;
      const ref = serviceRef(key);
      const t0 = Math.floor((from - ref) / 1000);
      const t1 = t0 + windowSec;
      for (const s of place.stops) {
        const ev = this.events[s];
        let lo = 0, hi = ev.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (ev[mid][0] < t0) lo = mid + 1; else hi = mid; }
        for (let i = lo; i < ev.length && ev[i][0] <= t1; i++) {
          const [dep, pi, ti, k] = ev[i];
          const p = this.patterns[pi];
          if (!active.has(p.t[ti][0])) continue;
          if (routes && !routes.has(p.r)) continue;
          result.push(this.makeDeparture(pi, ti, k, key, ref, dep));
        }
      }
    }
    result.sort((a, b) => a.time - b.time);
    return result.slice(0, limit);
  }

  makeDeparture(pi, ti, k, key, ref, dep) {
    const p = this.patterns[pi];
    return {
      id: `${p.t[ti][1]}|${k}|${key}`, pi, ti, k, day: key,
      route: this.routes[p.r], headsign: p.h, stop: this.stops[p.s[k]],
      tripId: p.t[ti][1], seq: p.q ? p.q[k] : k + 1,
      time: new Date(ref.getTime() + dep * 1000),
    };
  }

  /** Fiche horaire d'un lieu pour une ligne (et un sens) un jour donné. */
  timetable(place, routeIndex, dir, key) {
    const active = this.active(key);
    const ref = serviceRef(key);
    const out = [];
    for (const s of place.stops) {
      for (const [dep, pi, ti, k] of this.events[s]) {
        const p = this.patterns[pi];
        if (p.r !== routeIndex || (dir != null && p.d !== dir) || !active.has(p.t[ti][0])) continue;
        out.push(this.makeDeparture(pi, ti, k, key, ref, dep));
      }
    }
    return out.sort((a, b) => a.time - b.time);
  }

  /** Lignes et directions qui partent d'un quai (arrêt physique). */
  stopDirections(stopIndex) {
    this._dirCache ??= new Map();
    if (!this._dirCache.has(stopIndex)) {
      const seen = new Map();
      for (const [, pi] of this.events[stopIndex]) {
        const p = this.patterns[pi];
        const k = `${p.r}|${p.h}`;
        if (!seen.has(k)) seen.set(k, { route: this.routes[p.r], headsign: p.h });
      }
      const list = [...seen.values()].sort((a, b) => a.route.badge.localeCompare(b.route.badge, 'fr', { numeric: true }) || a.headsign.localeCompare(b.headsign, 'fr'));
      this._dirCache.set(stopIndex, list);
    }
    return this._dirCache.get(stopIndex);
  }

  /** Derniers départs du jour de service en cours, par ligne et direction (après `from`). */
  lastDepartures(place, from) {
    const key = dayKey(new Date(from.getTime() - 4 * 3600e3)); // la nuit, on reste sur la journée de service de la veille
    const active = this.active(key);
    const ref = serviceRef(key);
    const t0 = Math.floor((from - ref) / 1000);
    const best = new Map();
    for (const s of place.stops) {
      for (const [dep, pi, ti, k] of this.events[s]) {
        if (dep < t0) continue;
        const p = this.patterns[pi];
        if (!active.has(p.t[ti][0])) continue;
        const g = `${p.r}|${p.h}`;
        if (!best.has(g) || best.get(g)[0] < dep) best.set(g, [dep, pi, ti, k]);
      }
    }
    return [...best.values()].map(([dep, pi, ti, k]) => this.makeDeparture(pi, ti, k, key, ref, dep))
      .sort((a, b) => a.route.badge.localeCompare(b.route.badge, 'fr', { numeric: true }));
  }

  searchPlaces(query, limit = 30) {
    const q = normalize(query).trim();
    if (!q) return [];
    const prefix = [], contains = [];
    for (const p of this.places) {
      if (p.key.startsWith(q)) prefix.push(p);
      else if (p.key.includes(q)) contains.push(p);
    }
    const byName = (a, b) => a.name.localeCompare(b.name, 'fr');
    return [...prefix.sort(byName), ...contains.sort(byName)].slice(0, limit);
  }

  nearest(lat, lon, limit = 5, max = 1500) {
    return this.places
      .map((p) => ({ place: p, distance: distance(lat, lon, p.lat, p.lon) }))
      .filter((x) => x.distance <= max)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, limit);
  }

  /** Tracés à dessiner pour une ligne : shapes.txt, ou à défaut l'enchaînement des arrêts. */
  polylines(routeIndex) {
    const seen = new Set();
    const out = [];
    for (const p of this.patterns) {
      if (p.r !== routeIndex) continue;
      const key = p.sh != null ? `s${p.sh}` : `p${p.s.join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p.sh != null ? this.shapes[p.sh] : p.s.map((s) => [this.stops[s].lat, this.stops[s].lon]));
    }
    return out;
  }
}

export async function loadNetwork(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Données indisponibles (${res.status})`);
  return new Network(await res.json());
}
