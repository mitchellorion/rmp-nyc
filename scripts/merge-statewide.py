"""Append RMP restaurants outside NYC to src/data/restaurants.json.

Inputs: the USDA SNAP retailer locator export for NY RMP rows (JSON from the
snap_retailer_location_data FeatureServer query where State='NY' and
Store_Type='Restaurant Meals Program') and a TSV transcribed from the NY OTDA
participating-restaurants county pages (county, name, address, city, zip, phone, website).
OTDA rows that match a USDA row by street number and ZIP take the OTDA name, phone and
website and are marked source "NY OTDA". OTDA rows with no USDA match are geocoded with
the US Census geocoder. Remaining USDA rows are "USDA" + "unverified", like the NYC ones.
    python3 scripts/merge-statewide.py usda.json otda.tsv
"""
import csv, json, re, sys, urllib.parse, urllib.request

sys.path.insert(0, "scripts")
from regions import NYC_COUNTIES, REGION_OF  # noqa: E402

usda = [f["attributes"] for f in json.load(open(sys.argv[1]))["features"]]
otda = list(csv.DictReader(open(sys.argv[2]), delimiter="\t"))
path = "src/data/restaurants.json"
rows = json.load(open(path))

def title(s):
    s = re.sub(r"\s+", " ", (s or "").strip())
    small = {"of", "and", "the", "at", "in", "on"}
    words = [w.capitalize() if i == 0 or w.lower() not in small else w.lower() for i, w in enumerate(s.lower().split(" "))]
    s = " ".join(words)
    s = re.sub(r"\bMc(\w)", lambda m: "Mc" + m.group(1).upper(), s)
    s = re.sub(r"\b(Kfc|Ny|Us|Nys|Bbq)\b", lambda m: m.group(1).upper(), s)
    s = re.sub(r"'S\b", "'s", s)
    return s

def clean_name(n):
    n = re.sub(r"\s*(#\s*\d+|G\d{5,}|\d{4,})\s*$", "", n.strip())  # drop store numbers
    n = re.sub(r"\s+#\s*\d+.*$", "", n)
    return title(n) if n.isupper() or n.islower() else n

def key(addr, zip5):
    m = re.match(r"\s*([\d-]+)", addr or "")
    return (m.group(1) if m else addr.lower(), zip5[:5])

# Addresses the Census geocoder cannot match, placed from Overture Maps places (OpenStreetMap).
MANUAL = {
    ("7601", "13090"): (43.13844, -76.22713),
    ("268", "13790"): (42.11528, -75.95625),
}

def geocode(address, city, zip5):
    if key(address, zip5) in MANUAL:
        return MANUAL[key(address, zip5)]
    q = urllib.parse.urlencode({"address": f"{address}, {city}, NY {zip5}", "benchmark": "Public_AR_Current", "format": "json"})
    with urllib.request.urlopen(f"https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?{q}", timeout=30) as r:
        m = json.load(r)["result"]["addressMatches"]
    return (m[0]["coordinates"]["y"], m[0]["coordinates"]["x"]) if m else (None, None)

def region(county):
    c = title(county).replace("St. Lawrence", "Saint Lawrence").replace("St Lawrence", "Saint Lawrence")
    return REGION_OF.get(c), c

by_key = {}
for u in usda:
    c = title(u["County"])
    if c in NYC_COUNTIES:
        continue
    by_key[key(u["Store_Street_Address"], u["Zip_Code"])] = u

new = []
matched = set()
for o in otda:
    k = key(o["address"], o["zip"])
    reg, county = region(o["county"])
    u = by_key.get(k)
    if u:
        matched.add(k)
        lat, lon = u["Latitude"], u["Longitude"]
    else:
        lat, lon = geocode(o["address"], o["city"], o["zip"])
        if lat is None:
            print("NO GEOCODE", o, file=sys.stderr)
            continue
    r = {"name": o["name"], "address": o["address"], "city": o["city"], "county": county, "borough": reg, "zip": o["zip"],
         "lat": round(lat, 5), "lon": round(lon, 5)}
    if o["phone"]: r["phone"] = o["phone"]
    if o["website"]: r["website"] = o["website"]
    r["source"] = "NY OTDA"
    new.append(r)

for k, u in by_key.items():
    if k in matched:
        continue
    reg, county = region(u["County"])
    if not reg:
        print("NO REGION", u["County"], file=sys.stderr)
        continue
    addr = title(u["Store_Street_Address"]) + (f", {title(u['Additonal_Address'])}" if u.get("Additonal_Address") else "")
    new.append({"name": clean_name(u["Store_Name"]), "address": addr, "city": title(u["City"]), "county": county, "borough": reg,
                "zip": u["Zip_Code"][:5], "lat": round(u["Latitude"], 5), "lon": round(u["Longitude"], 5),
                "source": "USDA", "verification": "unverified"})

new.sort(key=lambda r: (r["borough"], r["city"], r["name"]))
base = [r for r in rows if r["borough"] in NYC_COUNTIES.values()]
for i, r in enumerate(new):
    r["id"] = len(base) + i
out = base + [{"id": r.pop("id"), **r} for r in new]
json.dump(out, open(path, "w"), ensure_ascii=False, separators=(",", ":"))
print(f"{len(base)} NYC rows kept, {len(new)} added ({sum(r['source'] == 'NY OTDA' for r in new)} from OTDA)")
