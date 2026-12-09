#!/usr/bin/env python3
"""Relève les actualités officielles publiées sur tcat.fr (titre, date, lien uniquement).
Essaie l'API WordPress du site, puis son flux RSS. Échoue proprement si rien n'est disponible.
Usage : python3 scripts/fetch_news.py site/data/news.json
"""
import html
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

UA = {"User-Agent": "TCAT-web (GitHub Actions; actualites officielles)"}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()


def clean(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s or ""))).strip()


def from_api():
    data = json.loads(get("https://tcat.fr/wp-json/wp/v2/posts?per_page=12&_fields=date_gmt,link,title"))
    return [{"title": clean(p["title"]["rendered"]), "date": p["date_gmt"] + "Z", "link": p["link"]} for p in data]


def from_rss():
    root = ET.fromstring(get("https://tcat.fr/feed/"))
    out = []
    for it in root.iter("item"):
        out.append({"title": clean(it.findtext("title")), "link": it.findtext("link"),
                    "date": parsedate_to_datetime(it.findtext("pubDate")).astimezone(timezone.utc).isoformat()})
    return out


def main(dst):
    items, source = None, None
    for fn, src in ((from_api, "https://tcat.fr/wp-json/wp/v2/posts"), (from_rss, "https://tcat.fr/feed/")):
        try:
            items, source = fn(), src
            break
        except Exception as e:  # noqa: BLE001
            print(f"{src} indisponible : {e}")
    if items is None:
        sys.exit("Aucune source d'actualités disponible")
    items = [i for i in items if i["title"] and str(i["link"]).startswith("https://tcat.fr/")][:12]
    with open(dst, "w", encoding="utf-8") as f:
        json.dump({"fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "source": source, "items": items}, f, ensure_ascii=False)
    print(f"OK : {len(items)} actualité(s) depuis {source}")


if __name__ == "__main__":
    main(sys.argv[1])
