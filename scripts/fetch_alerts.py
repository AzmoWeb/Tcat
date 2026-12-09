#!/usr/bin/env python3
"""Relève le flux officiel d'alertes GTFS-RT TCAT et l'écrit en JSON (site/data/alerts.json).
Sert de repli quand un navigateur ne peut pas lire le flux directement (CORS).
Aucune alerte n'est ajoutée ni modifiée : c'est une simple copie horodatée du flux officiel.
Usage : python3 scripts/fetch_alerts.py site/data/alerts.json
"""
import json
import sys
import urllib.request
from datetime import datetime, timezone

from google.transit import gtfs_realtime_pb2

URL = "https://proxy.transport.data.gouv.fr/resource/tcat-troyes-gtfs-rt-alerts"


def text(ts):
    if not ts.translation:
        return None
    pick = next((t for t in ts.translation if (t.language or "").lower().startswith("fr")), ts.translation[0])
    return pick.text.strip() or None


def main(dst):
    req = urllib.request.Request(URL, headers={"User-Agent": "TCAT-web (GitHub Actions)"})
    raw = urllib.request.urlopen(req, timeout=30).read()
    feed = gtfs_realtime_pb2.FeedMessage()
    feed.ParseFromString(raw)
    alerts = []
    for e in feed.entity:
        if e.is_deleted or not e.HasField("alert"):
            continue
        a = e.alert
        alerts.append({
            "id": e.id,
            "periods": [{k: v for k, v in (("start", p.start), ("end", p.end)) if v} for p in a.active_period],
            "entities": [{k: v for k, v in (
                ("agency", s.agency_id), ("routeId", s.route_id or (s.trip.route_id if s.HasField("trip") else "")),
                ("stopId", s.stop_id)) if v} for s in a.informed_entity],
            "cause": a.cause or 1, "effect": a.effect or 8, "severity": a.severity_level or 1,
            "url": text(a.url), "header": text(a.header_text), "description": text(a.description_text),
        })
    out = {
        "fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "feedTimestamp": feed.header.timestamp or None,
        "source": URL,
        "alerts": alerts,
    }
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)
    print(f"OK : {len(alerts)} alerte(s) → {dst}")


if __name__ == "__main__":
    main(sys.argv[1])
