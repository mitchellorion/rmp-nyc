import { NYC_NEIGHBORHOODS } from "../data/nyc-neighborhoods.js";

// A county page exists for every county (and NYC borough) with at least one listing.
// A city, town, or neighborhood page exists at this many listings or more.
export const CITY_MIN = 3;
export const SITE = "https://snapmapnyc.com";

// NYC boroughs are the county pages. Headings use the common name; legalCounty is
// the county name (Kings for Brooklyn, New York for Manhattan, Richmond for Staten Island).
const BOROUGH_COUNTY = {
  Manhattan: { name: "Manhattan", slug: "manhattan", legalCounty: "New York County" },
  Brooklyn: { name: "Brooklyn", slug: "brooklyn", legalCounty: "Kings County" },
  Queens: { name: "Queens", slug: "queens", legalCounty: "Queens County" },
  Bronx: { name: "Bronx", slug: "bronx", legalCounty: "Bronx County" },
  "Staten Island": { name: "Staten Island", slug: "staten-island", legalCounty: "Richmond County" },
};

const REGION_ORDER = [
  "New York City",
  "Long Island",
  "Hudson Valley",
  "Capital Region",
  "Mohawk Valley",
  "North Country",
  "Central NY",
  "Southern Tier",
  "Finger Lakes",
  "Western NY",
];

export function slugify(value) {
  return String(value)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function byName(a, b) {
  return a.name.localeCompare(b.name, "en-US") || a.id - b.id;
}

function byCountThenName(a, b) {
  return b.count - a.count || a.name.localeCompare(b.name, "en-US");
}

function sortedZips(listings) {
  return [...new Set(listings.map((r) => r.zip))].sort();
}

// One catalog drives the React filter and the static pages, so they cannot drift.
export function buildCatalog(restaurants) {
  const zipGroup = new Map();
  for (const group of NYC_NEIGHBORHOODS) {
    for (const zip of group.zips) {
      if (zipGroup.has(zip)) throw new Error(`ZIP ${zip} is in two neighborhood groups`);
      zipGroup.set(zip, group);
    }
  }

  const countyMap = new Map();
  const groupMap = new Map();

  for (const r of restaurants) {
    const boroughCounty = BOROUGH_COUNTY[r.borough];
    const countySlug = boroughCounty ? boroughCounty.slug : `${slugify(r.county)}-county`;
    const countyName = boroughCounty ? boroughCounty.name : `${r.county} County`;
    const region = boroughCounty ? "New York City" : r.borough;
    if (!countyMap.has(countySlug)) {
      countyMap.set(countySlug, {
        kind: "county",
        slug: countySlug,
        name: countyName,
        legalCounty: boroughCounty?.legalCounty ?? null,
        boroughName: boroughCounty ? r.borough : null,
        region,
        listings: [],
      });
    }
    const county = countyMap.get(countySlug);
    if (county.region !== region) throw new Error(`${countyName} spans more than one region`);
    county.listings.push(r);

    if (boroughCounty) {
      const group = zipGroup.get(r.zip);
      if (!group) continue;
      if (group.borough !== r.borough) {
        throw new Error(`ZIP ${r.zip} is grouped under ${group.borough} but ${r.name} is in ${r.borough}`);
      }
      if (!groupMap.has(group.slug)) {
        groupMap.set(group.slug, {
          kind: "neighborhood",
          slug: group.slug,
          name: group.name,
          countySlug,
          zips: [...group.zips],
          listings: [],
        });
      }
      groupMap.get(group.slug).listings.push(r);
    } else {
      const key = `${countySlug}::${slugify(r.city)}`;
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          kind: "city",
          slug: slugify(r.city),
          name: r.city,
          countySlug,
          listings: [],
        });
      }
      const entry = groupMap.get(key);
      if (entry.name !== r.city) throw new Error(`City slug collision for ${r.city}`);
      entry.listings.push(r);
    }
  }

  const used = new Set(countyMap.keys());
  const claim = (slug) => {
    if (used.has(slug)) throw new Error(`Duplicate place slug: ${slug}`);
    used.add(slug);
    return slug;
  };

  const skippedCities = [];
  const skippedNeighborhoods = [];
  const publishedGroups = [];

  for (const group of [...groupMap.values()].sort((a, b) => a.name.localeCompare(b.name, "en-US"))) {
    group.listings.sort(byName);
    if (group.listings.length < CITY_MIN) {
      const county = countyMap.get(group.countySlug);
      const skipped = {
        kind: group.kind,
        name: group.name,
        count: group.listings.length,
        county: county.name,
        countySlug: county.slug,
      };
      if (group.kind === "city") skippedCities.push(skipped);
      else skippedNeighborhoods.push(skipped);
      continue;
    }
    group.slug = claim(group.slug);
    group.count = group.listings.length;
    group.idSet = new Set(group.listings.map((r) => r.id));
    group.zips = sortedZips(group.listings);
    group.path = `/ny/${group.slug}/`;
    publishedGroups.push(group);
  }

  const counties = [...countyMap.values()].sort((a, b) => a.name.localeCompare(b.name, "en-US"));
  for (const county of counties) {
    if (county.listings.length < 1) throw new Error(`County page with no listings: ${county.name}`);
    county.listings.sort(byName);
    county.count = county.listings.length;
    county.idSet = new Set(county.listings.map((r) => r.id));
    county.zips = sortedZips(county.listings);
    county.path = `/ny/${county.slug}/`;
    county.children = publishedGroups
      .filter((g) => g.countySlug === county.slug)
      .map((g) => ({ slug: g.slug, name: g.name, count: g.count, path: g.path, kind: g.kind }))
      .sort(byCountThenName);

    const childIds = new Set(publishedGroups.filter((g) => g.countySlug === county.slug).flatMap((g) => [...g.idSet]));
    if (county.boroughName) {
      const loose = new Map();
      for (const r of county.listings) {
        if (childIds.has(r.id)) continue;
        loose.set(r.zip, (loose.get(r.zip) ?? 0) + 1);
      }
      county.looseZips = [...loose.entries()]
        .map(([zip, count]) => ({ zip, count }))
        .sort((a, b) => b.count - a.count || a.zip.localeCompare(b.zip));
      county.otherPlaces = [];
    } else {
      const loose = new Map();
      for (const r of county.listings) {
        if (childIds.has(r.id)) continue;
        loose.set(r.city, (loose.get(r.city) ?? 0) + 1);
      }
      county.otherPlaces = [...loose.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort(byCountThenName);
      county.looseZips = [];
    }
  }

  for (const county of counties) {
    county.siblings = counties
      .filter((other) => other.region === county.region && other.slug !== county.slug)
      .map((other) => ({ slug: other.slug, name: other.name, count: other.count, path: other.path }));
  }

  for (const group of publishedGroups) {
    const county = countyMap.get(group.countySlug);
    group.parent = { slug: county.slug, name: county.name, count: county.count, path: county.path };
    group.region = county.region;
    group.siblings = county.children.filter((child) => child.slug !== group.slug);
  }

  const places = [...counties, ...publishedGroups];
  const bySlug = new Map(places.map((place) => [place.slug, place]));

  const skippedZips = [];
  const zipCounts = new Map();
  for (const r of restaurants) {
    if (!BOROUGH_COUNTY[r.borough]) continue;
    const key = `${r.borough}:${r.zip}`;
    if (!zipCounts.has(key)) zipCounts.set(key, { zip: r.zip, borough: r.borough, count: 0, grouped: zipGroup.has(r.zip) });
    zipCounts.get(key).count += 1;
  }
  for (const zip of zipCounts.values()) {
    const group = zipGroup.get(zip.zip);
    const published = group && publishedGroups.some((g) => g.slug === group.slug);
    if (!published) skippedZips.push(zip);
  }
  skippedZips.sort((a, b) => b.count - a.count || a.zip.localeCompare(b.zip));

  const regions = REGION_ORDER.map((name) => ({
    name,
    counties: counties.filter((county) => county.region === name),
  })).filter((region) => region.counties.length);

  return {
    counties,
    cities: publishedGroups.filter((g) => g.kind === "city"),
    neighborhoods: publishedGroups.filter((g) => g.kind === "neighborhood"),
    places,
    bySlug,
    regions,
    skippedCities,
    skippedNeighborhoods,
    skippedZips,
    total: restaurants.length,
  };
}
