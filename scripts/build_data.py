#!/usr/bin/env python3
"""Convertit le GTFS officiel TCAT en un fichier JSON compact pour la web app.

Usage : python3 scripts/build_data.py gtfs.zip site/data/network.json

Le script ne fait que réorganiser les données officielles (aucune donnée ajoutée).
Il échoue (code de sortie ≠ 0) si le GTFS est incomplet : le site déjà en ligne est alors conservé.
"""
import csv
import io
import json
import math
import sys
import zipfile
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


def read(zf, name, required=True):
    match = [n for n in zf.namelist() if n.split("/")[-1] == name]
    if not match:
        if required:
            sys.exit(f"Fichier GTFS obligatoire absent : {name}")
        return []
    with zf.open(match[0]) as f:
        text = io.TextIOWrapper(f, encoding="utf-8-sig", newline="")
        rows = []
        for row in csv.DictReader(text):
            rows.append({(k or "").strip().lower(): (v or "").strip() for k, v in row.items()})
        return rows


def gtfs_time(value):
    if not value:
        return None
    parts = value.split(":")
    if len(parts) != 3:
        return None
    h, m, s = (int(p) for p in parts)
    return h * 3600 + m * 60 + s


def parse_date(v):
    return date(int(v[:4]), int(v[4:6]), int(v[6:8]))


def perpendicular_distance(p, a, b):
    # Distance approximative en mètres (projection équirectangulaire locale).
    k = 111_320
    cos = math.cos(math.radians(a[0]))
    ax, ay = a[1] * k * cos, a[0] * k
    bx, by = b[1] * k * cos, b[0] * k
    px, py = p[1] * k * cos, p[0] * k
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def simplify(points, tolerance=4.0):
    """Douglas-Peucker itératif (tolérance en mètres)."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        i, j = stack.pop()
        best, index = 0.0, None
        for k in range(i + 1, j):
            d = perpendicular_distance(points[k], points[i], points[j])
            if d > best:
                best, index = d, k
        if index is not None and best > tolerance:
            keep[index] = True
            stack.append((i, index))
            stack.append((index, j))
    return [p for p, k in zip(points, keep) if k]


def main(src, dst):
    zf = zipfile.ZipFile(src)

    # Lignes
    routes_raw = read(zf, "routes.txt")
    route_index = {}
    routes = []
    for r in routes_raw:
        if not r.get("route_id") or r["route_id"] in route_index:
            continue
        route_index[r["route_id"]] = len(routes)
        sort = r.get("route_sort_order")
        routes.append([r["route_id"], r.get("route_short_name", ""), r.get("route_long_name", ""),
                       r.get("route_color") or None, r.get("route_text_color") or None,
                       int(sort) if sort and sort.lstrip("-").isdigit() else None])

    # Arrêts
    stops_raw = read(zf, "stops.txt")
    by_id = {s["stop_id"]: s for s in stops_raw if s.get("stop_id")}

    # Calendrier → services actifs par date
    services = []
    service_index = {}

    def svc(sid):
        if sid not in service_index:
            service_index[sid] = len(services)
            services.append(sid)
        return service_index[sid]

    active = defaultdict(set)
    calendar = read(zf, "calendar.txt", required=False)
    calendar_dates = read(zf, "calendar_dates.txt", required=False)
    if not calendar and not calendar_dates:
        sys.exit("calendar.txt et calendar_dates.txt absents")
    for c in calendar:
        try:
            start, end = parse_date(c["start_date"]), parse_date(c["end_date"])
        except (KeyError, ValueError):
            continue
        days = [c.get(d) == "1" for d in WEEKDAYS]
        i = svc(c["service_id"])
        d = start
        while d <= end:
            if days[d.weekday()]:
                active[d.strftime("%Y%m%d")].add(i)
            d += timedelta(days=1)
    for e in calendar_dates:
        if not e.get("date") or not e.get("service_id"):
            continue
        i = svc(e["service_id"])
        if e.get("exception_type") == "1":
            active[e["date"]].add(i)
        elif e.get("exception_type") == "2":
            active[e["date"]].discard(i)

    # Courses
    trips_raw = read(zf, "trips.txt")
    trips = {}
    for t in trips_raw:
        if t.get("trip_id") and t.get("route_id") in route_index:
            trips[t["trip_id"]] = t

    # Horaires
    times = defaultdict(list)
    for st in read(zf, "stop_times.txt"):
        tid = st.get("trip_id")
        if tid not in trips or st.get("stop_id") not in by_id:
            continue
        dep = gtfs_time(st.get("departure_time")) or gtfs_time(st.get("arrival_time"))
        arr = gtfs_time(st.get("arrival_time")) or dep
        if dep is None:
            continue  # horaire non renseigné : on n'interpole pas
        times[tid].append((int(st.get("stop_sequence") or 0), st["stop_id"], arr, dep,
                           st.get("pickup_type") == "1", st.get("drop_off_type") == "1"))
    if not times:
        sys.exit("Aucun horaire exploitable dans stop_times.txt")

    # Index des arrêts physiques réellement desservis
    used_stops = sorted({s for rows in times.values() for (_, s, *_rest) in rows})
    stop_index = {sid: i for i, sid in enumerate(used_stops)}

    # Tracés
    shapes_raw = defaultdict(list)
    for p in read(zf, "shapes.txt", required=False):
        try:
            shapes_raw[p["shape_id"]].append((int(p.get("shape_pt_sequence") or 0), float(p["shape_pt_lat"]), float(p["shape_pt_lon"])))
        except (KeyError, ValueError):
            continue
    shape_index, shapes = {}, []

    def shape(sid):
        if not sid or sid not in shapes_raw:
            return None
        if sid not in shape_index:
            pts = [(lat, lon) for _, lat, lon in sorted(shapes_raw[sid])]
            shape_index[sid] = len(shapes)
            shapes.append([[round(a, 5), round(b, 5)] for a, b in simplify(pts)])
        return shape_index[sid]

    # Regroupement des courses par « motif » (même ligne, sens, girouette, arrêts, tracé)
    patterns = {}
    for tid, rows in times.items():
        rows.sort()
        if len(rows) < 2:
            continue
        t = trips[tid]
        stops_seq = tuple(stop_index[r[1]] for r in rows)
        seqs = tuple(r[0] for r in rows)
        headsign = t.get("trip_headsign") or by_id[rows[-1][1]].get("stop_name", "")
        flags = tuple(("P" if r[4] else "") + ("D" if r[5] else "") for r in rows)
        key = (route_index[t["route_id"]], int(t.get("direction_id") or 0), headsign, stops_seq, seqs, t.get("shape_id", ""), flags)
        p = patterns.setdefault(key, [])
        start = rows[0][3]
        # Horaires : décalages de départ par rapport au premier arrêt ; arrivées seulement si différentes.
        deps = [r[3] - start for r in rows]
        arrs = [r[2] - start for r in rows]
        p.append([svc(t.get("service_id", "")), tid, start, deps, arrs if arrs != deps else None])

    out_patterns = []
    for (route, direction, headsign, stops_seq, seqs, shape_id, flags), trip_list in patterns.items():
        trip_list.sort(key=lambda x: x[2])
        out_patterns.append({
            "r": route, "d": direction, "h": headsign, "s": list(stops_seq),
            "q": list(seqs) if list(seqs) != list(range(1, len(seqs) + 1)) else None,
            "f": list(flags) if any(flags) else None,
            "sh": shape(shape_id),
            "t": [[x[0], x[1], x[2], x[3]] + ([x[4]] if x[4] else []) for x in trip_list],
        })

    # Lieux d'arrêt : zone parente si présente, sinon regroupement par nom à moins de 250 m.
    places, place_of_stop = [], {}
    buckets = {}
    for sid in used_stops:
        s = by_id[sid]
        parent = s.get("parent_station")
        if parent and parent in by_id:
            key = ("p", parent)
        else:
            key = ("n", s.get("stop_name", "").lower())
        buckets.setdefault(key, []).append(sid)
    for (kind, k), sids in buckets.items():
        clusters = []
        for sid in sids:
            s = by_id[sid]
            lat, lon = float(s["stop_lat"]), float(s["stop_lon"])
            for c in clusters if kind == "n" else []:
                f = by_id[c[0]]
                if perpendicular_distance((lat, lon), (float(f["stop_lat"]), float(f["stop_lon"])), (float(f["stop_lat"]), float(f["stop_lon"]))) < 250:
                    c.append(sid)
                    break
            else:
                if kind == "p" and clusters:
                    clusters[0].append(sid)
                else:
                    clusters.append([sid])
        for ci, c in enumerate(clusters):
            if kind == "p":
                par = by_id[k]
                pid, name, lat, lon = k, par.get("stop_name", ""), float(par["stop_lat"]), float(par["stop_lon"])
            else:
                pid = c[0] + ("" if ci == 0 else f"#{ci}")
                name = by_id[c[0]].get("stop_name", "")
                lat = sum(float(by_id[x]["stop_lat"]) for x in c) / len(c)
                lon = sum(float(by_id[x]["stop_lon"]) for x in c) / len(c)
            for x in c:
                place_of_stop[x] = len(places)
            places.append([pid, name, round(lat, 6), round(lon, 6), [stop_index[x] for x in c]])

    stops_out = []
    for sid in used_stops:
        s = by_id[sid]
        wb = s.get("wheelchair_boarding") or ""
        if not wb and s.get("parent_station") in by_id:
            wb = by_id[s["parent_station"]].get("wheelchair_boarding") or ""
        stops_out.append([sid, s.get("stop_name", ""), round(float(s["stop_lat"]), 6), round(float(s["stop_lon"]), 6), place_of_stop[sid],
                          int(wb) if wb.isdigit() else 0])

    feed_info = read(zf, "feed_info.txt", required=False)
    fi = feed_info[0] if feed_info else {}
    dates_with_service = sorted(d for d, v in active.items() if v)
    data = {
        "format": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "https://transport.data.gouv.fr/datasets/donnees-tcat-troyes-champagne-metropole-1",
        "license": "ODbL",
        "feed": {
            "publisher": fi.get("feed_publisher_name"),
            "version": fi.get("feed_version"),
            "start": fi.get("feed_start_date") or (dates_with_service[0] if dates_with_service else None),
            "end": fi.get("feed_end_date") or (dates_with_service[-1] if dates_with_service else None),
        },
        "routes": routes,
        "stops": stops_out,
        "places": places,
        "services": services,
        "days": {d: sorted(v) for d, v in sorted(active.items()) if v},
        "patterns": out_patterns,
        "shapes": shapes,
    }
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    n_trips = sum(len(p["t"]) for p in out_patterns)
    print(f"OK : {len(routes)} lignes, {len(places)} lieux d'arrêt, {n_trips} courses, {len(shapes)} tracés → {dst}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
