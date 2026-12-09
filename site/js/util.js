// Outils communs : heure de Paris, formats, stockage local, icônes.

const TZ = 'Europe/Paris';
const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/** Composantes date/heure à Paris pour un instant donné. */
export function parisParts(date) {
  const p = {};
  for (const { type, value } of partsFmt.formatToParts(date)) p[type] = value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second };
}

function offsetMs(date) {
  const p = parisParts(date);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}

/** Instant correspondant à une heure locale de Paris. */
export function parisDate(y, m, d, h = 0, min = 0, s = 0) {
  const guess = Date.UTC(y, m - 1, d, h, min, s);
  let t = guess - offsetMs(new Date(guess));
  t = guess - offsetMs(new Date(t));
  return new Date(t);
}

/** Jour de service « AAAAMMJJ ». */
export function dayKey(date) {
  const p = parisParts(date);
  return `${p.y}${String(p.m).padStart(2, '0')}${String(p.d).padStart(2, '0')}`;
}

export function keyParts(key) {
  return { y: +key.slice(0, 4), m: +key.slice(4, 6), d: +key.slice(6, 8) };
}

/** Référence GTFS du jour de service : midi moins 12 h (correct lors des changements d'heure). */
export function serviceRef(key) {
  const { y, m, d } = keyParts(key);
  return new Date(parisDate(y, m, d, 12).getTime() - 12 * 3600e3);
}

export function addDays(key, n) {
  const { y, m, d } = keyParts(key);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}${String(t.getUTCMonth() + 1).padStart(2, '0')}${String(t.getUTCDate()).padStart(2, '0')}`;
}

/** 1 = lundi … 7 = dimanche */
export function isoWeekday(key) {
  const { y, m, d } = keyParts(key);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return w === 0 ? 7 : w;
}

// ---- Jours fériés français (calcul, aucune donnée inventée) ----
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;
}

export function holidayName(key) {
  const y = +key.slice(0, 4);
  const e = easter(y);
  const fixed = { '0101': "Jour de l'An", '0501': 'Fête du Travail', '0508': 'Victoire 1945', '0714': 'Fête nationale',
    '0815': 'Assomption', '1101': 'Toussaint', '1111': 'Armistice 1918', '1225': 'Noël' };
  if (fixed[key.slice(4)]) return fixed[key.slice(4)];
  if (key === addDays(e, 1)) return 'Lundi de Pâques';
  if (key === addDays(e, 39)) return 'Ascension';
  if (key === addDays(e, 50)) return 'Lundi de Pentecôte';
  return null;
}

export function dayKind(key) {
  if (holidayName(key)) return 'holiday';
  const w = isoWeekday(key);
  return w === 6 ? 'saturday' : w === 7 ? 'sunday' : 'weekday';
}

export const DAY_KIND_LABEL = { weekday: 'Semaine', saturday: 'Samedi', sunday: 'Dimanche', holiday: 'Jour férié' };

// ---- Formats ----
const timeFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
const shortFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
const dtFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const fmtTime = (d) => timeFmt.format(d);
export const fmtDay = (d) => dayFmt.format(d);
export const fmtShort = (d) => shortFmt.format(d);
export const fmtDateTime = (d) => dtFmt.format(d);
export const fmtKey = (key) => fmtShort(new Date(serviceRef(key).getTime() + 12 * 3600e3));
export const fmtKeyLong = (key) => fmtDay(new Date(serviceRef(key).getTime() + 12 * 3600e3));

export function fmtDuration(seconds) {
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

export function fmtCountdown(date, now = new Date()) {
  const s = (date - now) / 1000;
  if (s < 45) return "À l'approche";
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min` : fmtTime(date);
}

export function fmtDistance(m) {
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;
}

export const euro = (v) => v.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

// ---- Géographie ----
export function distance(lat1, lon1, lat2, lon2) {
  const r = 6371000, toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad, dLon = (lon2 - lon1) * toRad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
/** Marche à 4,5 km/h sur la distance à vol d'oiseau majorée de 30 %. */
export const walkSeconds = (m) => Math.ceil((m * 1.3) / 1.25);

// ---- Texte ----
export const normalize = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[-']/g, ' ');
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- Couleurs de ligne ----
export function lineColors(route) {
  const bg = route.color ? `#${route.color}` : '#8E8E93';
  let fg = route.textColor && route.textColor !== route.color ? `#${route.textColor}` : null;
  if (!fg) {
    const hex = route.color || '8E8E93';
    const v = parseInt(hex, 16);
    const ch = (c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    const lum = 0.2126 * ch((v >> 16) & 255) + 0.7152 * ch((v >> 8) & 255) + 0.0722 * ch(v & 255);
    fg = lum > 0.45 ? '#000' : '#fff';
  }
  return { bg, fg };
}

// ---- Stockage local ----
export const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(`tcat.${key}`); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`tcat.${key}`, JSON.stringify(value)); } catch { /* stockage indisponible */ }
  },
};

// ---- Icônes (traits 2 px, style « line ») ----
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  map: '<path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  route: '<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H16a3.5 3.5 0 0 0 0-7H8a3.5 3.5 0 0 1 0-7h7.5"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
  locate: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  walk: '<circle cx="13" cy="4" r="2"/><path d="m9 20 3-6 3 3v4M7 11l3-3 4 1 3 3M10 8l-2 6"/>',
  bus: '<rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M8 21v-3M16 21v-3"/><circle cx="8" cy="14.5" r=".6"/><circle cx="16" cy="14.5" r=".6"/>',
  swap: '<path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  share: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  wifiOff: '<path d="M2 8.8a15 15 0 0 1 4.2-2.7M10.7 5a15 15 0 0 1 11.3 3.8M5 12.9a10 10 0 0 1 5.2-2.7M16.8 11.1a10 10 0 0 1 2.2 1.7M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M2 2l20 20"/>',
};
export const icon = (name, size = 22, extra = '') =>
  `<svg class="ic ${extra}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

// ---- Mise en forme des noms officiels (souvent en MAJUSCULES dans le GTFS) ----
const SMALL = new Set(['de', 'du', 'des', 'et', 'au', 'aux', 'à', 'a', 'en', 'sur', 'sous', 'le', 'la', 'les', 'l', 'd', 'vers']);
const KEEP = new Set(['SNCF', 'ZI', 'ZA', 'ZAC', 'TAD', 'RDC', 'CHU', 'IUT', 'UTT', 'RAM', 'PEGAZ', 'GASEO', 'RESER', 'RE/SP', 'TCAT', 'EPF', 'CFA', 'IUFM', 'ESC', 'Y', 'II', 'III', 'IV']);

function word(w, first) {
  if (!w) return w;
  if (KEEP.has(w.toUpperCase()) && w === w.toUpperCase() && !/^(A|AU|DE|LA|LE)$/.test(w)) return w;
  if (/^\d/.test(w)) return w.toLowerCase();              // 1ER → 1er, 14 → 14
  const lower = w.toLocaleLowerCase('fr');
  if (!first && SMALL.has(lower)) return lower;
  const out = lower.replace(/(^|[-'’/.])(\p{L})/gu, (m, sep, c) => sep + c.toLocaleUpperCase('fr'));
  return first ? out : out.replace(/^([DL])(['’])/, (m, c, q) => c.toLowerCase() + q);
}

/** « ST JULIEN MOLINE - RDC C.ADMINISTRATIF » → « St Julien Moline – RDC C.Administratif ». */
export function pretty(s) {
  if (!s || /\p{Ll}/u.test(s)) return s || '';            // déjà en casse normale : inchangé
  return s
    .replace(/\s*>\s*/g, ' → ')
    .replace(/\s+VERS\s+/g, ' → ')
    .split(/(\s+-\s+|\s+→\s+|\s*\/\s*|\s+)/)
    .reduce((acc, part, i, all) => {
      if (/^\s+$/.test(part)) return acc + part;
      if (/^\s*(-|→|\/)\s*$/.test(part)) return acc + part.replace('-', '–');
      const prev = all.slice(0, i).reverse().find((x) => !/^\s+$/.test(x));
      const first = !prev || /^\s*(-|→|\/)\s*$/.test(prev);
      return acc + word(part, first);
    }, '');
}
