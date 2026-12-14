"""Build the zoomed-in map detail: roads, parks, street and place labels, one file per area.

Writes src/data/detail/<area>.js for New York City (land = the five borough outlines in
src/data/nyc-map.js) and for each region of the state (land = its outline in
src/data/ny-regions.js, so run scripts/build-state-map.py first). MapView loads a file only
when the visitor zooms in over that area.

Source: Overture Maps (OpenStreetMap-derived, ODbL), fetched with pyarrow (anonymous S3,
s3://overturemaps-us-west-2/release/<release>/) for the New York State bounding box
(-79.8, 40.47, -71.8, 45.03) into parquet files with columns name, class or subtype, geometry (WKB):
  roads.parquet   transportation/segment, subtype road, class motorway|trunk|primary|secondary
  parks.parquet   base/land_use, subtype park
  places.parquet  divisions/division, region US-NY, subtype locality|neighborhood|macrohood (+ population)
Needs shapely and pyarrow. Run from the repo root:
    python3 scripts/build-map-detail.py <dir-with-parquet-files>
"""
import json, math, os, re, sys
import pyarrow.parquet as pq
import shapely
from shapely import STRtree, wkb
from shapely.geometry import Polygon
from shapely.ops import unary_union

SRC = sys.argv[1]
LAT0, LON0, K = 40.92, -74.27, 2000
COS = math.cos(40.7 * math.pi / 180)
proj = lambda g: shapely.transform(g, lambda c: [[(x - LON0) * COS * K, (LAT0 - y) * K] for x, y in c])

def shapes_from_js(path, const):
    js = open(path).read()
    m = re.search(rf"export const {const} = (\{{.*?\}});\n", js, re.S) if const else None
    text = m.group(1) if m else js[js.index("{"): js.rindex("}") + 1]
    return json.loads(text)

def polys_of(d):
    out = []
    for ring in re.findall(r"M([^Z]+)Z", d):
        pts = [tuple(map(float, p.split())) for p in ring.split("L") if p.strip()]
        if len(pts) >= 3:
            out.append(Polygon(pts).buffer(0))
    return unary_union(out)

AREAS = {"nyc": unary_union([polys_of(s["d"]) for s in shapes_from_js("src/data/nyc-map.js", None).values()])}
for name, s in shapes_from_js("src/data/ny-regions.js", "REGION_SHAPES").items():
    AREAS[re.sub(r"[^a-z]+", "-", name.lower()).strip("-")] = polys_of(s["d"])

def fmt(n):
    return f"{n:.1f}".rstrip("0").rstrip(".")

def path_of(geom, closed=False):
    out = []
    for g in getattr(geom, "geoms", [geom]):
        if g.is_empty:
            continue
        rings = [g.exterior, *g.interiors] if g.geom_type == "Polygon" else [g]
        for r in rings:
            cs = list(r.coords)
            if len(cs) >= 2:
                out.append("M" + "L".join(f"{fmt(x)} {fmt(y)}" for x, y in cs) + ("Z" if closed else ""))
    return "".join(out)

def load(name):
    rows = pq.read_table(f"{SRC}/{name}.parquet").to_pylist()
    for r in rows:
        r["g"] = proj(wkb.loads(r["geometry"]))
    return rows

roads, parks, places = load("roads"), load("parks"), load("places")
road_tree = STRtree([r["g"] for r in roads])
park_tree = STRtree([r["g"] for r in parks])
SKIP = re.compile(r"Community Board|Historic District")

os.makedirs("src/data/detail", exist_ok=True)
for slug, land in AREAS.items():
    pad = land.buffer(1.5)
    by_class, named = {"motorway": [], "trunk": [], "primary": [], "secondary": []}, {}
    for i in road_tree.query(pad, predicate="intersects"):
        r = roads[i]
        g = r["g"].intersection(pad)
        if g.is_empty:
            continue
        by_class[r["class"]].append(g)
        if r["name"] and r["class"] != "motorway":
            named.setdefault(r["name"], []).append(g)
    ROADS = {cls: path_of(unary_union(gs).simplify(0.4)) if gs else "" for cls, gs in by_class.items()}

    STREETS = []
    for name, gs in named.items():
        line = unary_union(gs)
        if line.length < 25:
            continue
        for part in sorted(getattr(line, "geoms", [line]), key=lambda g: -g.length)[:3]:
            n = max(1, int(part.length // 40))
            for i in range(n):
                d = part.length * (i + 0.5) / n
                a, b = part.interpolate(max(0, d - 2)), part.interpolate(min(part.length, d + 2))
                ang = math.degrees(math.atan2(b.y - a.y, b.x - a.x))
                ang = ang - 180 if ang > 90 else ang + 180 if ang < -90 else ang
                p = part.interpolate(d)
                STREETS.append({"name": name, "at": [round(p.x, 1), round(p.y, 1)], "angle": round(ang)})

    PARKS = []
    for i in park_tree.query(land, predicate="intersects"):
        r = parks[i]
        if r["g"].geom_type not in ("Polygon", "MultiPolygon"):
            continue
        g = r["g"].intersection(land)
        if g.is_empty or g.area < 3:
            continue
        g = g.simplify(0.3)
        p = g.representative_point()
        PARKS.append({"d": path_of(g, closed=True), "name": r["name"] or "", "label": [round(p.x, 1), round(p.y, 1)], "area": round(g.area, 1)})
    PARKS.sort(key=lambda p: -p["area"])

    # Place names: NYC uses neighborhoods (macrohoods are "big"); elsewhere towns and cities,
    # with the larger ones "big", plus neighborhoods inside cities.
    HOODS, seen = [], set()
    for r in places:
        if not r["name"] or r["name"] in seen or SKIP.search(r["name"]):
            continue
        p = r["g"] if r["g"].geom_type == "Point" else r["g"].representative_point()
        if not land.contains(p):
            continue
        if slug == "nyc":
            if r["subtype"] == "locality":
                continue
            big = r["subtype"] == "macrohood"
        else:
            big = r["subtype"] == "locality" and (r["pop"] or 0) >= 15000
        seen.add(r["name"])
        HOODS.append({"name": r["name"], "at": [round(p.x, 1), round(p.y, 1)], "big": big})
    HOODS.sort(key=lambda h: (not h["big"], h["name"]))

    with open(f"src/data/detail/{slug}.js", "w") as f:
        f.write("// Generated by scripts/build-map-detail.py from Overture Maps data (OpenStreetMap, ODbL). Do not edit by hand.\n")
        for const, val in (("ROADS", ROADS), ("PARKS", PARKS), ("STREETS", STREETS), ("HOODS", HOODS)):
            f.write(f"export const {const} = " + json.dumps(val, separators=(",", ":"), ensure_ascii=False) + ";\n")
    print(slug, os.path.getsize(f"src/data/detail/{slug}.js") // 1024, "KB", len(PARKS), "parks", len(HOODS), "places", flush=True)
