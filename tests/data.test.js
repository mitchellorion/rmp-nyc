import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const restaurants = JSON.parse(readFileSync(new URL("../src/data/restaurants.json", import.meta.url), "utf8"));
const BOROUGHS = ["Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"];
const REGIONS = ["Long Island", "Hudson Valley", "Capital Region", "Mohawk Valley", "North Country", "Central NY", "Southern Tier", "Finger Lakes", "Western NY"];
const AREAS = [...BOROUGHS, ...REGIONS];
const inNYC = (r) => r.lat > 40.48 && r.lat < 40.93 && r.lon > -74.27 && r.lon < -73.68;
const inNY = (r) => r.lat > 40.47 && r.lat < 45.03 && r.lon > -79.8 && r.lon < -71.8;
const NYC_ROWS = 333;

test("every restaurant has a name, an address, an area and a spot on the map", () => {
  assert.ok(restaurants.length > 0);
  for (const r of restaurants) {
    assert.ok(r.name && r.address, `name and address: ${JSON.stringify(r)}`);
    assert.ok(AREAS.includes(r.borough), `area: ${r.name} ${r.borough}`);
    if (BOROUGHS.includes(r.borough)) assert.ok(inNYC(r), `inside NYC: ${r.name} ${r.address}`);
    else {
      assert.ok(inNY(r), `inside NY State: ${r.name} ${r.address}`);
      assert.ok(r.city && r.county, `city and county: ${r.name}`);
    }
  }
});

test("ids are unique and match the list position", () => {
  restaurants.forEach((r, i) => assert.equal(r.id, i));
  assert.equal(new Set(restaurants.map((r) => r.id)).size, restaurants.length);
});

const SOURCES = ["USDA", "NYC HRA", "NY OTDA"];
const VERIFICATIONS = ["unverified", "verified"];
const ZIP = /^\d{5}$/;

test("restaurant records have required fields, NYC coordinates, and allowed provenance", () => {
  assert.ok(restaurants.length > 0);
  for (const r of restaurants) {
    assert.equal(typeof r.id, "number");
    assert.equal(typeof r.name, "string");
    assert.ok(r.name.trim(), `name: ${r.id}`);
    assert.equal(typeof r.address, "string");
    assert.ok(r.address.trim(), `address: ${r.name}`);
    assert.ok(AREAS.includes(r.borough), `area: ${r.name}`);
    assert.match(r.zip, ZIP, `zip: ${r.name}`);
    assert.equal(typeof r.lat, "number");
    assert.equal(typeof r.lon, "number");
    assert.ok(Number.isFinite(r.lat) && Number.isFinite(r.lon), `coordinates: ${r.name}`);
    assert.ok(inNY(r), `inside New York State: ${r.name} ${r.address}`);
    if (r.phone != null) assert.equal(typeof r.phone, "string");
    if (r.website != null) assert.equal(typeof r.website, "string");
    if (r.source != null) assert.ok(SOURCES.includes(r.source), `source: ${r.name} ${r.source}`);
    if (r.verification != null) {
      assert.ok(r.source, `verification without source: ${r.name}`);
      assert.ok(VERIFICATIONS.includes(r.verification), `verification: ${r.name} ${r.verification}`);
    }
  }
});

test("USDA rows are unverified and earlier rows are unchanged", () => {
  assert.ok(restaurants.length > NYC_ROWS);
  assert.equal(restaurants[0].name, "109 Pizzeria");
  assert.equal(restaurants[234].name, "Yummy Thai");
  assert.equal(restaurants[124].name, "McDonald's");
  assert.equal(restaurants[124].address, "204-11 Hillside Avenue");
  assert.equal(restaurants[161].name, "McDonald's");
  assert.equal(restaurants[161].address, "204-11 Hillside Avenue");
  assert.equal(restaurants[124].lat, restaurants[161].lat);
  assert.equal(restaurants[124].lon, restaurants[161].lon);
  const added = restaurants.slice(235, NYC_ROWS);
  assert.equal(added.length, 98);
  for (const r of restaurants.slice(0, 235)) {
    assert.equal(r.source, undefined, r.name);
    assert.equal(r.verification, undefined, r.name);
  }
  for (const r of added) {
    assert.equal(r.source, "USDA", r.name);
    assert.equal(r.verification, "unverified", r.name);
  }
});

test("rows outside NYC come after the city rows, from USDA or the state's own list", () => {
  restaurants.slice(0, NYC_ROWS).forEach((r) => assert.ok(BOROUGHS.includes(r.borough), r.name));
  for (const r of restaurants.slice(NYC_ROWS)) {
    assert.ok(REGIONS.includes(r.borough), `${r.name}: ${r.borough}`);
    assert.ok(r.source === "NY OTDA" || (r.source === "USDA" && r.verification === "unverified"), r.name);
  }
});
