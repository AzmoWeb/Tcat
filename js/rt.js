// Temps réel GTFS-RT : décodeur Protocol Buffers minimal + interrogation des flux officiels.
import { CONFIG } from './config.js';

class Reader {
  constructor(bytes) { this.b = bytes; this.o = 0; this.end = bytes.length; }
  get done() { return this.o >= this.end; }
  varint() {
    let result = 0n, shift = 0n;
    for (;;) {
      if (this.o >= this.end) throw new Error('flux tronqué');
      const byte = this.b[this.o++];
      result |= BigInt(byte & 0x7f) << shift;
      if (!(byte & 0x80)) return result;
      shift += 7n;
      if (shift > 70n) throw new Error('varint invalide');
    }
  }
  int() { return Number(BigInt.asIntN(32, this.varint())); }
  uint() { return Number(this.varint()); }
  key() { const k = this.uint(); return [k >>> 3, k & 7]; }
  bytes() {
    const n = this.uint();
    if (this.o + n > this.end) throw new Error('flux tronqué');
    const s = this.b.subarray(this.o, this.o + n);
    this.o += n;
    return s;
  }
  msg() { return new Reader(this.bytes()); }
  str() { return new TextDecoder().decode(this.bytes()); }
  float() { const v = new DataView(this.b.buffer, this.b.byteOffset + this.o, 4).getFloat32(0, true); this.o += 4; return v; }
  skip(w) {
    if (w === 0) this.varint();
    else if (w === 1) this.o += 8;
    else if (w === 2) this.bytes();
    else if (w === 5) this.o += 4;
    else throw new Error('type non pris en charge');
  }
}

function each(r, handlers) {
  while (!r.done) {
    const [f, w] = r.key();
    const h = handlers[f];
    if (h && h(r, w) !== false) continue;
    r.skip(w);
  }
}

function trip(r) {
  const t = {};
  each(r, {
    1: (r) => { t.tripId = r.str(); }, 3: (r) => { t.startDate = r.str(); },
    4: (r) => { t.rel = r.int(); }, 5: (r) => { t.routeId = r.str(); }, 6: (r) => { t.dir = r.int(); },
  });
  return t;
}

function stEvent(r) { const e = {}; each(r, { 1: (r) => { e.delay = r.int(); }, 2: (r) => { e.time = r.uint(); } }); return e; }

function translated(r) {
  const list = [];
  each(r, { 1: (r) => { const t = {}; each(r.msg(), { 1: (m) => { t.text = m.str(); }, 2: (m) => { t.lang = m.str(); } }); list.push(t); } });
  const pick = list.find((t) => (t.lang || '').toLowerCase().startsWith('fr')) || list[0];
  return pick?.text?.trim() || null;
}

export function decodeFeed(buffer) {
  const r = new Reader(new Uint8Array(buffer));
  const feed = { timestamp: null, tripUpdates: [], vehicles: [], alerts: [] };
  each(r, {
    1: (r) => { each(r.msg(), { 3: (h) => { feed.timestamp = h.uint(); } }); },
    2: (r) => {
      let id = '', deleted = false, tu = null, vp = null, al = null;
      each(r.msg(), {
        1: (e) => { id = e.str(); },
        2: (e) => { deleted = e.uint() !== 0; },
        3: (e) => {
          tu = { trip: {}, updates: [], delay: null };
          each(e.msg(), {
            1: (m) => { tu.trip = trip(m.msg()); },
            2: (m) => {
              const u = { rel: 0 };
              each(m.msg(), {
                1: (s) => { u.seq = s.uint(); }, 2: (s) => { u.arrival = stEvent(s.msg()); },
                3: (s) => { u.departure = stEvent(s.msg()); }, 4: (s) => { u.stopId = s.str(); }, 5: (s) => { u.rel = s.int(); },
              });
              tu.updates.push(u);
            },
            4: (m) => { tu.timestamp = m.uint(); }, 5: (m) => { tu.delay = m.int(); },
          });
        },
        4: (e) => {
          vp = { id: '' };
          each(e.msg(), {
            1: (m) => { vp.trip = trip(m.msg()); },
            2: (m) => { each(m.msg(), { 1: (p, w) => (w === 5 ? (vp.lat = p.float(), true) : false), 2: (p, w) => (w === 5 ? (vp.lon = p.float(), true) : false), 3: (p, w) => (w === 5 ? (vp.bearing = p.float(), true) : false) }); },
            5: (m) => { vp.timestamp = m.uint(); },
            8: (m) => { each(m.msg(), { 1: (v) => { vp.id = v.str(); }, 2: (v) => { vp.label = v.str(); } }); },
          });
        },
        5: (e) => {
          al = { periods: [], entities: [], cause: 1, effect: 8, severity: 1 };
          each(e.msg(), {
            1: (m) => { const p = {}; each(m.msg(), { 1: (x) => { p.start = x.uint(); }, 2: (x) => { p.end = x.uint(); } }); al.periods.push(p); },
            5: (m) => {
              const s = {};
              each(m.msg(), { 1: (x) => { s.agency = x.str(); }, 2: (x) => { s.routeId = x.str(); }, 4: (x) => { s.trip = trip(x.msg()); }, 5: (x) => { s.stopId = x.str(); } });
              al.entities.push(s);
            },
            6: (m) => { al.cause = m.int(); }, 7: (m) => { al.effect = m.int(); },
            8: (m) => { al.url = translated(m.msg()); }, 10: (m) => { al.header = translated(m.msg()); },
            11: (m) => { al.description = translated(m.msg()); }, 14: (m) => { al.severity = m.int(); },
          });
        },
      });
      if (deleted) return;
      if (tu) feed.tripUpdates.push(tu);
      if (vp) { vp.id = vp.id || id; feed.vehicles.push(vp); }
      if (al) { al.id = id; feed.alerts.push(al); }
    },
  });
  return feed;
}

// ---- Perturbations ----
export const CATEGORIES = {
  delay: 'Retards', works: 'Travaux', detour: 'Déviations', stops: 'Arrêts non desservis',
  interrupted: 'Lignes interrompues', exceptional: 'Modifications', info: 'Informations',
};
export const SEVERITY = { 0: 'Information', 1: 'Important', 2: 'Majeur' };

const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function toDisruption(a) {
  const routeIds = [...new Set(a.entities.map((e) => e.routeId || e.trip?.routeId).filter(Boolean))].sort();
  const stopIds = [...new Set(a.entities.map((e) => e.stopId).filter(Boolean))].sort();
  const now = Date.now() / 1000;
  const period = a.periods.find((p) => (p.start || 0) <= now && (p.end || Infinity) >= now)
    || a.periods.filter((p) => (p.start || 0) > now).sort((x, y) => x.start - y.start)[0] || a.periods[0];
  const text = fold(`${a.header || ''} ${a.description || ''}`);
  let category;
  switch (a.effect) {
    case 3: category = 'delay'; break;
    case 4: category = 'detour'; break;
    case 9: category = 'stops'; break;
    case 1: category = stopIds.length && !routeIds.length ? 'stops' : 'interrupted'; break;
    case 2: case 5: case 6: category = a.cause === 9 || a.cause === 10 ? 'works' : 'exceptional'; break;
    default:
      if (a.cause === 9 || a.cause === 10 || /travaux|chantier/.test(text)) category = 'works';
      else if (/deviation|devie/.test(text)) category = 'detour';
      else if (/non desservi|arret deplace|report/.test(text)) category = 'stops';
      else if (/retard/.test(text)) category = 'delay';
      else if (/interrompu|supprime|greve/.test(text)) category = 'interrupted';
      else category = 'info';
  }
  const severity = a.severity === 4 ? 2 : a.severity === 3 ? 1 : a.severity === 2 ? 0
    : a.effect === 1 ? 2 : [2, 3, 4, 9].includes(a.effect) ? 1 : 0;
  return {
    id: a.id || Math.random().toString(36).slice(2),
    title: a.header || (a.description ? a.description.slice(0, 90) : 'Information réseau'),
    details: a.header ? a.description : null,
    category, severity, routeIds, stopIds, networkWide: !routeIds.length && !stopIds.length,
    start: period?.start ? new Date(period.start * 1000) : null,
    end: period?.end ? new Date(period.end * 1000) : null,
    url: a.url,
  };
}

export const isActive = (d, now = new Date()) => !(d.start && d.start > now) && !(d.end && d.end < now);

// ---- Service temps réel ----
const MAX_FEED_AGE = 5 * 60;
const MAX_VEHICLE_AGE = 3 * 60;

export class Realtime extends EventTarget {
  constructor() {
    super();
    this.status = { alerts: 'unknown', trips: 'unknown', vehicles: 'unknown' };
    this.updatedAt = {};
    this.disruptions = [];
    this.vehicles = [];
    this.tripUpdates = new Map();
    this.timer = null;
  }

  url(u) { return CONFIG.realtimeProxy ? CONFIG.realtimeProxy + encodeURIComponent(u) : u; }

  async fetchFeed(u) {
    const res = await fetch(this.url(u), { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return decodeFeed(await res.arrayBuffer());
  }

  freshness(feed) {
    if (!feed.timestamp) return 'available';
    return Date.now() / 1000 - feed.timestamp > MAX_FEED_AGE ? 'stale' : 'available';
  }

  async refresh() {
    const jobs = [
      this.fetchFeed(CONFIG.realtime.alerts).then((f) => {
        this.setAlerts(f.alerts, f.timestamp ? new Date(f.timestamp * 1000) : new Date(), this.freshness(f), 'direct');
      }).catch(() => this.loadRelayedAlerts()),
      this.fetchFeed(CONFIG.realtime.tripUpdates).then((f) => this.applyTripUpdates(f))
        .catch(() => { this.status.trips = 'unavailable'; this.tripUpdates = new Map(); }),
      this.fetchFeed(CONFIG.realtime.vehicles).then((f) => {
        const now = Date.now() / 1000;
        this.vehicles = f.vehicles.filter((v) => v.lat && v.lon && (v.timestamp || f.timestamp) && now - (v.timestamp || f.timestamp) <= MAX_VEHICLE_AGE);
        this.status.vehicles = this.freshness(f);
      }).catch(() => { this.status.vehicles = 'unavailable'; this.vehicles = []; }),
    ];
    await Promise.all(jobs);
    this.dispatchEvent(new Event('update'));
  }

  setAlerts(alerts, updatedAt, status, source) {
    this.disruptions = alerts.map(toDisruption).sort((a, b) => b.severity - a.severity || (b.start || 0) - (a.start || 0));
    this.status.alerts = status;
    this.updatedAt.alerts = updatedAt;
    this.alertsSource = source;
  }

  /** Repli : copie du flux officiel d'alertes, relevée toutes les ~10 min par GitHub Actions (data/alerts.json). */
  async loadRelayedAlerts() {
    try {
      const res = await fetch(`${CONFIG.alertsRelayUrl}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      const fetched = new Date(data.fetchedAt);
      const age = (Date.now() - fetched) / 1000;
      this.setAlerts(data.alerts || [], data.feedTimestamp ? new Date(data.feedTimestamp * 1000) : fetched,
        age <= 40 * 60 ? 'available' : 'stale', 'relay');
    } catch {
      this.status.alerts = 'unavailable';
    }
  }

  applyTripUpdates(feed) {
    this.tripUpdates = new Map(feed.tripUpdates.filter((u) => u.trip.tripId).map((u) => [u.trip.tripId, u]));
    this.status.trips = this.freshness(feed);
    this.updatedAt.trips = feed.timestamp ? new Date(feed.timestamp * 1000) : new Date();
  }

  start() {
    if (this.timer) return;
    this.refresh();
    this.timer = setInterval(() => { if (document.visibilityState === 'visible') this.refresh(); }, CONFIG.refreshSeconds * 1000);
  }

  get active() { return this.disruptions.filter((d) => isActive(d)); }
  forRoute(routeId) { return this.active.filter((d) => d.routeIds.includes(routeId)); }

  /** Estimation temps réel d'un passage théorique ; null si aucune donnée fiable. */
  estimate(dep, net) {
    if (this.status.trips !== 'available') return null;
    const u = this.tripUpdates.get(dep.tripId);
    if (!u) return null;
    if (u.trip.rel === 3) return { time: dep.time, delay: 0, skipped: true };
    if (u.trip.startDate && u.trip.startDate !== dep.day) return null;
    const p = net.patterns[dep.pi];
    const seqOf = (stopId) => { const s = net.stopById.get(stopId); if (!s) return null; const k = p.s.indexOf(s.i); return k < 0 ? null : (p.q ? p.q[k] : k + 1); };
    let best = null, bestSeq = -1;
    for (const x of u.updates) {
      const seq = x.seq ?? seqOf(x.stopId);
      if (seq == null) continue;
      if (seq === dep.seq) { best = x; bestSeq = seq; break; }
      if (seq < dep.seq && seq > bestSeq) { best = x; bestSeq = seq; }
    }
    const exact = bestSeq === dep.seq;
    if (best) {
      if (exact && best.rel === 1) return { time: dep.time, delay: 0, skipped: true };
      if (best.rel === 2) return null;
      const ev = best.departure || best.arrival || {};
      if (exact && ev.time) { const t = new Date(ev.time * 1000); return { time: t, delay: Math.round((t - dep.time) / 1000), skipped: false }; }
      if (ev.delay != null) return { time: new Date(dep.time.getTime() + ev.delay * 1000), delay: ev.delay, skipped: false };
    }
    if (u.delay != null) return { time: new Date(dep.time.getTime() + u.delay * 1000), delay: u.delay, skipped: false };
    return null;
  }
}
