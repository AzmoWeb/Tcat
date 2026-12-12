// Calcul d'itinéraires « Connection Scan » sur les horaires théoriques officiels.
import { dayKey, addDays, serviceRef, distance, walkSeconds } from './util.js';

const MAX_ACCESS = 900;     // marche max vers/depuis un arrêt (m)
const MAX_TRANSFER = 350;   // marche max entre deux arrêts en correspondance (m)
const BUFFER = 60;          // délai minimal de correspondance au même arrêt (s)
const HORIZON = 4 * 3600;   // fenêtre de recherche (s)

export class Planner {
  constructor(net) {
    this.net = net;
    // Correspondances à pied entre arrêts proches (grille spatiale).
    const cell = 0.005, grid = new Map();
    const key = (lat, lon) => `${Math.floor(lat / cell)}:${Math.floor(lon / cell)}`;
    for (const s of net.stops) {
      const k = key(s.lat, s.lon);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(s.i);
    }
    this.footpaths = net.stops.map((s) => {
      const out = [];
      const cy = Math.floor(s.lat / cell), cx = Math.floor(s.lon / cell);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        for (const j of grid.get(`${cy + dy}:${cx + dx}`) || []) {
          if (j === s.i) continue;
          const o = net.stops[j];
          const d = distance(s.lat, s.lon, o.lat, o.lon);
          if (d <= MAX_TRANSFER) out.push([j, Math.max(30, walkSeconds(d))]);
        }
      }
      return out;
    });
  }

  connections(key, t0, t1) {
    const net = this.net;
    const out = [];
    const ref = serviceRef(key);
    for (const off of [-1, 0]) {
      const day = addDays(key, off);
      const active = net.active(day);
      if (!active.size) continue;
      const shift = Math.round((serviceRef(day) - ref) / 1000);
      net.patterns.forEach((p, pi) => {
        p.t.forEach((trip, ti) => {
          if (!active.has(trip[0])) return;
          const start = trip[2] + shift, deps = trip[3], arrs = trip[4] || trip[3];
          if (start + deps[deps.length - 1] < t0 || start > t1) return;
          for (let k = 0; k < p.s.length - 1; k++) {
            const dep = start + deps[k];
            if (dep < t0 || dep > t1) continue;
            out.push({
              from: p.s[k], to: p.s[k + 1], dep, arr: start + arrs[k + 1], trip: `${day}|${pi}|${ti}`, pi, ti, k, day,
              board: !(p.f && p.f[k].includes('P')), alight: !(p.f && p.f[k + 1].includes('D')),
            });
          }
        });
      });
    }
    return out.sort((a, b) => a.dep - b.dep || a.arr - b.arr);
  }

  near(point) {
    const out = [];
    for (const s of this.net.stops) {
      const d = distance(point.lat, point.lon, s.lat, s.lon);
      if (d <= MAX_ACCESS) out.push([s.i, walkSeconds(d), d]);
    }
    return out;
  }

  scan(conns, key, origin, dest, start) {
    const net = this.net;
    const access = this.near(origin), egress = new Map(this.near(dest).map(([s, w]) => [s, w]));
    if (!access.length || !egress.size) return null;
    const n = net.stops.length;
    const arrival = new Float64Array(n).fill(Infinity);
    const reach = new Array(n).fill(null);
    const enter = new Map();
    let best = Infinity, bestStop = -1;
    for (const [s, w] of access) { arrival[s] = start + w; reach[s] = { type: 'access', w }; }
    const relax = (s, t) => { const e = egress.get(s); if (e != null && t + e < best) { best = t + e; bestStop = s; } };
    let lo = 0, hi = conns.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (conns[m].dep < start) lo = m + 1; else hi = m; }
    for (let i = lo; i < conns.length; i++) {
      const c = conns[i];
      if (c.dep >= best) break;
      let on = enter.has(c.trip);
      if (!on && c.board && arrival[c.from] !== Infinity) {
        const buffer = reach[c.from]?.type === 'ride' ? BUFFER : 0;
        if (arrival[c.from] + buffer <= c.dep) { enter.set(c.trip, i); on = true; }
      }
      if (on && c.alight && c.arr < arrival[c.to]) {
        arrival[c.to] = c.arr;
        reach[c.to] = { type: 'ride', enter: enter.get(c.trip), exit: i };
        relax(c.to, c.arr);
        for (const [j, w] of this.footpaths[c.to]) {
          const t = c.arr + w;
          if (t < arrival[j]) { arrival[j] = t; reach[j] = { type: 'walk', from: c.to, w }; relax(j, t); }
        }
      }
    }
    if (bestStop < 0) return null;

    const ref = serviceRef(key);
    const at = (sec) => new Date(ref.getTime() + sec * 1000);
    const legs = [];
    const ds = net.stops[bestStop];
    legs.push(walkLeg(ds, dest, at(arrival[bestStop]), egress.get(bestStop)));
    let cur = bestStop;
    for (let guard = 0; guard < 40; guard++) {
      const r = reach[cur];
      if (!r) return null;
      if (r.type === 'access') {
        const s = net.stops[cur];
        legs.push(walkLeg(origin, s, at(start), r.w));
        break;
      }
      if (r.type === 'ride') {
        const a = conns[r.enter], b = conns[r.exit];
        const p = net.patterns[a.pi];
        const stops = p.s.slice(a.k, b.k + 2);
        legs.push({
          kind: 'ride', route: net.routes[p.r], headsign: p.h,
          from: { name: net.stops[a.from].name, lat: net.stops[a.from].lat, lon: net.stops[a.from].lon },
          to: { name: net.stops[b.to].name, lat: net.stops[b.to].lat, lon: net.stops[b.to].lon },
          dep: at(a.dep), arr: at(b.arr), stops, path: ridePath(net, p, stops),
          tripId: p.t[a.ti][1],
        });
        cur = a.from;
      } else {
        const a = net.stops[r.from], b = net.stops[cur];
        legs.push(walkLeg(a, b, at(arrival[r.from]), r.w));
        cur = r.from;
      }
    }
    legs.reverse();
    // La marche initiale se termine juste à la montée.
    if (legs.length > 1 && legs[0].kind === 'walk' && legs[1].kind === 'ride') {
      const d = legs[0].arr - legs[0].dep;
      legs[0].arr = legs[1].dep;
      legs[0].dep = new Date(legs[1].dep.getTime() - d);
    }
    const kept = legs.filter((l) => l.kind === 'ride' || l.meters >= 25);
    return kept.length ? journey(kept) : null;
  }

  plan(origin, dest, when, { arriveBy = false, max = 4 } = {}) {
    if (arriveBy) {
      const list = this.plan(origin, dest, new Date(when.getTime() - 150 * 60e3), { max: 10 })
        .filter((j) => j.arr <= new Date(when.getTime() + 30e3));
      return list.sort((a, b) => b.dep - a.dep).slice(0, max).sort((a, b) => a.dep - b.dep);
    }
    const results = [];
    const d = distance(origin.lat, origin.lon, dest.lat, dest.lon);
    if (d >= 25 && d <= 1600) results.push(journey([walkLeg(origin, dest, when, walkSeconds(d))]));
    const key = dayKey(when);
    const t0 = Math.floor((when - serviceRef(key)) / 1000);
    const conns = this.connections(key, t0, t0 + HORIZON);
    let start = t0;
    for (let i = 0; i < max; i++) {
      const j = this.scan(conns, key, origin, dest, start);
      if (!j) break;
      if (!results.some((r) => r.id === j.id)) results.push(j);
      const firstRide = j.legs.find((l) => l.kind === 'ride');
      if (!firstRide) break;
      start = Math.floor((firstRide.dep - serviceRef(key)) / 1000) + 60;
    }
    // Retire les trajets dominés.
    const kept = results.filter((j) => !results.some((o) => o !== j && o.dep >= j.dep && o.arr <= j.arr && o.transfers <= j.transfers && (o.dep > j.dep || o.arr < j.arr)));
    return kept.sort((a, b) => a.arr - b.arr);
  }
}

function walkLeg(a, b, dep, seconds) {
  const meters = distance(a.lat, a.lon, b.lat, b.lon);
  return {
    kind: 'walk', from: { name: a.name, lat: a.lat, lon: a.lon }, to: { name: b.name, lat: b.lat, lon: b.lon },
    dep, arr: new Date(dep.getTime() + seconds * 1000), meters, path: [[a.lat, a.lon], [b.lat, b.lon]],
  };
}

function journey(legs) {
  const rides = legs.filter((l) => l.kind === 'ride');
  return {
    id: legs.map((l) => (l.kind === 'ride' ? `${l.tripId}@${+l.dep}` : `w${+l.dep}`)).join('|'),
    legs, dep: legs[0].dep, arr: legs[legs.length - 1].arr,
    transfers: Math.max(0, rides.length - 1),
    walking: legs.filter((l) => l.kind === 'walk').reduce((s, l) => s + (l.arr - l.dep) / 1000, 0),
  };
}

function ridePath(net, p, stops) {
  const coords = stops.map((s) => [net.stops[s].lat, net.stops[s].lon]);
  if (p.sh == null) return coords;
  const shape = net.shapes[p.sh];
  const closest = (c, from) => {
    let bi = from, bd = Infinity;
    for (let i = from; i < shape.length; i++) { const d = distance(c[0], c[1], shape[i][0], shape[i][1]); if (d < bd) { bd = d; bi = i; } }
    return bi;
  };
  const i = closest(coords[0], 0), j = closest(coords[coords.length - 1], i);
  return j > i ? shape.slice(i, j + 1) : coords;
}
