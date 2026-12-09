#!/usr/bin/env python3
"""Génère un GTFS SYNTHÉTIQUE (noms « Test … ») pour tester la web app en local.
Ces données sont fictives : elles ne doivent jamais être publiées sur le site.
Usage : python3 tests/make_test_gtfs.py tests/test-gtfs.zip
"""
import sys
import zipfile
from datetime import date, timedelta

today = date.today()
start = (today - timedelta(days=3)).strftime("%Y%m%d")
end = (today + timedelta(days=60)).strftime("%Y%m%d")

# Deux lignes fictives qui se croisent à « Test Centre ».
lines = {
    "TA": ("A", "Test Nord - Test Sud", "1F6FEB", "FFFFFF",
           [("N1", "Test Nord", 48.3150, 4.0750), ("N2", "Test Parc", 48.3070, 4.0745),
            ("C", "Test Centre", 48.2975, 4.0740), ("S2", "Test Marché", 48.2890, 4.0760), ("S1", "Test Sud", 48.2800, 4.0790)]),
    "TB": ("B", "Test Ouest - Test Est", "E8452C", "FFFFFF",
           [("W1", "Test Ouest", 48.2960, 4.0450), ("W2", "Test Gymnase", 48.2968, 4.0600),
            ("C", "Test Centre", 48.2975, 4.0740), ("E2", "Test Lycée", 48.2990, 4.0900), ("E1", "Test Est", 48.3010, 4.1050)]),
}

stops = {"PC": ("Test Centre", 48.29752, 4.07405, 1, "")}
routes, trips, stop_times, shapes = [], [], [], []
for rid, (short, long_, color, text, seq) in lines.items():
    routes.append(f"{rid},{short},{long_},3,{color},{text},{1 if rid == 'TA' else 2}")
    for direction, order in ((0, seq), (1, list(reversed(seq)))):
        shape_id = f"{rid}{direction}"
        for i, (_, _, lat, lon) in enumerate(order):
            shapes.append(f"{shape_id},{lat},{lon},{i + 1}")
        for k in range(0, 72):  # une course toutes les 15 min de 05:30 à 23:15
            t0 = 5 * 3600 + 1800 + k * 900 + (0 if rid == "TA" else 300)
            tid = f"{rid}-{direction}-{k}"
            trips.append(f"{rid},WEEK,{tid},{order[-1][1]},{direction},{shape_id}")
            for i, (sid, name, lat, lon) in enumerate(order):
                stop_id = f"{rid}_{sid}_{direction}" if sid == "C" else f"{rid}_{sid}"
                parent = "PC" if sid == "C" else ""
                stops.setdefault(stop_id, (name, lat + (0.00005 if direction else 0), lon, 0, parent))
                t = t0 + i * 180
                hh = f"{t // 3600:02d}:{(t % 3600) // 60:02d}:00"
                stop_times.append(f"{tid},{hh},{hh},{stop_id},{i + 1}")

files = {
    "agency.txt": "agency_id,agency_name,agency_url,agency_timezone\nTEST,Réseau test,https://example.org,Europe/Paris\n",
    "routes.txt": "route_id,route_short_name,route_long_name,route_type,route_color,route_text_color,route_sort_order\n" + "\n".join(routes) + "\n",
    "stops.txt": "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\n" + "\n".join(
        f"{k},{v[0]},{v[1]},{v[2]},{v[3]},{v[4]}" for k, v in stops.items()) + "\n",
    "calendar.txt": f"service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWEEK,1,1,1,1,1,1,0,{start},{end}\n",
    "calendar_dates.txt": "service_id,date,exception_type\n",
    "trips.txt": "route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\n" + "\n".join(trips) + "\n",
    "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n" + "\n".join(stop_times) + "\n",
    "shapes.txt": "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n" + "\n".join(shapes) + "\n",
}
with zipfile.ZipFile(sys.argv[1], "w", zipfile.ZIP_DEFLATED) as z:
    for name, content in files.items():
        z.writestr(name, content)
print("GTFS synthétique écrit :", sys.argv[1])
