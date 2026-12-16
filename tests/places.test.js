import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { requestElementFullscreen } from "../src/lib/fullscreen.js";
import { CITY_MIN, buildCatalog } from "../src/lib/places.js";
import { escapeHtml, renderSite } from "../src/lib/place-html.js";

const restaurants = JSON.parse(readFileSync(new URL("../src/data/restaurants.json", import.meta.url), "utf8"));
const BOROUGHS = ["Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"];
const site = renderSite(restaurants);
const catalog = site.catalog;
const placePages = site.pages.filter((page) => page.kind !== "index");

function one(html, pattern) {
  const matches = [...html.matchAll(pattern)];
  assert.equal(matches.length, 1, pattern);
  return matches[0][1];
}

function jsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]));
}

test("fullscreen uses the API when it works and falls back when it is missing or rejects", async () => {
  assert.equal(await requestElementFullscreen(undefined), false);
  assert.equal(await requestElementFullscreen({}), false);
  assert.equal(
    await requestElementFullscreen({
      requestFullscreen() {
        return Promise.reject(new Error("not allowed"));
      },
    }),
    false,
  );
  let called = false;
  assert.equal(
    await requestElementFullscreen({
      async requestFullscreen() {
        called = true;
      },
    }),
    true,
  );
  assert.equal(called, true);
  assert.equal(await requestElementFullscreen({ webkitRequestFullscreen() {} }), true);
});

test("county pages cover every listing and city pages keep the minimum", () => {
  assert.equal(catalog.counties.reduce((sum, county) => sum + county.count, 0), restaurants.length);
  assert.equal(new Set(catalog.counties.map((county) => county.slug)).size, catalog.counties.length);
  for (const county of catalog.counties) assert.ok(county.count >= 1, county.name);
  for (const place of [...catalog.cities, ...catalog.neighborhoods]) assert.ok(place.count >= CITY_MIN, place.name);

  const outside = new Map();
  for (const r of restaurants) {
    if (BOROUGHS.includes(r.borough)) continue;
    const key = `${r.county}|${r.city}`;
    outside.set(key, (outside.get(key) ?? 0) + 1);
  }
  for (const [key, count] of outside) {
    const city = key.split("|")[1];
    const page = catalog.cities.find((place) => place.name === city);
    if (count >= CITY_MIN) assert.ok(page, `${city} should have a page`);
    else assert.equal(page, undefined, `${city} is below the minimum`);
  }
  assert.equal(catalog.skippedCities.every((place) => place.count < CITY_MIN), true);
});

test("every NYC ZIP with at least 3 listings is on a neighborhood page", () => {
  const counts = new Map();
  for (const r of restaurants) {
    if (!BOROUGHS.includes(r.borough)) continue;
    counts.set(r.zip, (counts.get(r.zip) ?? 0) + 1);
  }
  const published = new Set(catalog.neighborhoods.flatMap((place) => place.zips));
  for (const [zip, count] of counts) {
    if (count >= CITY_MIN) assert.ok(published.has(zip), zip);
  }
  for (const zip of catalog.skippedZips) assert.ok(zip.count < CITY_MIN || !published.has(zip.zip));
});

test("borough pages use the common name and the legal county name", () => {
  const expect = [
    ["brooklyn", "Brooklyn", "Kings County"],
    ["manhattan", "Manhattan", "New York County"],
    ["queens", "Queens", "Queens County"],
    ["bronx", "Bronx", "Bronx County"],
    ["staten-island", "Staten Island", "Richmond County"],
  ];
  for (const [slug, name, legal] of expect) {
    const page = placePages.find((item) => item.slug === slug);
    assert.equal(page.h1, `Restaurants that take SNAP in ${name}, NY`);
    assert.match(page.html, new RegExp(legal));
    assert.doesNotMatch(page.h1, /Kings|Richmond|New York County/);
  }
});

test("every generated page has a unique title, h1, and canonical, and the list meets the minimum", () => {
  const titles = [];
  const h1s = [];
  const canonicals = [];
  for (const page of site.pages) {
    const html = page.html;
    assert.match(html, /^<!doctype html>/);
    assert.doesNotMatch(html, /http-equiv="refresh"/);
    const pageTitle = one(html, /<title>([^<]*)<\/title>/g);
    const pageH1 = one(html, /<h1>([^<]*)<\/h1>/g);
    const canonical = one(html, /<link rel="canonical" href="([^"]+)"/g);
    assert.equal(pageTitle, escapeHtml(page.title));
    assert.equal(pageH1, escapeHtml(page.h1));
    assert.equal(canonical, `https://snapmapnyc.com${page.path}`);
    if (page.kind === "index") assert.match(pageTitle, new RegExp(String(restaurants.length)));
    else assert.match(pageTitle, new RegExp(`\\(${page.count}\\)`));
    titles.push(pageTitle);
    h1s.push(pageH1);
    canonicals.push(canonical);
    if (page.kind === "index") continue;
    assert.match(pageTitle, /SNAP/);
    assert.match(pageH1, /^Restaurants that take SNAP in .+ NY$/);
    assert.match(pageH1, new RegExp(escapeHtml(page.titleName).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    const listed = html.match(/data-restaurant="/g) ?? [];
    assert.equal(listed.length, page.count);
    assert.ok(page.count >= (page.kind === "county" ? 1 : CITY_MIN));
    const blocks = jsonLd(html);
    assert.ok(blocks.some((block) => block["@type"] === "BreadcrumbList"));
    const list = blocks.find((block) => block["@type"] === "ItemList");
    assert.equal(list.numberOfItems, page.count);
    assert.equal(list.itemListElement.length, page.count);
    assert.match(html, /allow="fullscreen"/);
    assert.doesNotMatch(html, /allowfullscreen/);
    assert.match(html, /snapmap-fullscreen/);
    assert.match(html, new RegExp(`area=${page.slug}`));
  }
  assert.equal(new Set(titles).size, titles.length);
  assert.equal(new Set(h1s).size, h1s.length);
  assert.equal(new Set(canonicals).size, canonicals.length);
});

test("listings stay on their own pages and special characters are escaped", () => {
  const buffalo = placePages.find((page) => page.slug === "buffalo");
  const erie = placePages.find((page) => page.slug === "erie-county");
  assert.equal(buffalo.kind, "city");
  assert.equal(buffalo.count, restaurants.filter((r) => r.city === "Buffalo").length);
  assert.ok(erie.count >= buffalo.count);
  const sample = restaurants.find((r) => r.city === "Buffalo");
  assert.match(buffalo.html, new RegExp(`data-restaurant="${sample.id}"`));
  assert.match(erie.html, new RegExp(`data-restaurant="${sample.id}"`));
  assert.doesNotMatch(placePages.find((page) => page.slug === "monroe-county").html, new RegExp(`data-restaurant="${sample.id}"`));

  const ampersand = restaurants.find((r) => r.name.includes("&"));
  const county = catalog.counties.find((place) => place.idSet.has(ampersand.id));
  const html = placePages.find((page) => page.slug === county.slug).html;
  assert.match(html, new RegExp(escapeHtml(ampersand.name)));
  assert.doesNotMatch(html, new RegExp(`>${ampersand.name}<`));

  assert.equal(site.pages.some((page) => page.slug === "granville"), false);
  assert.ok(catalog.skippedCities.some((place) => place.name === "Granville" && place.count < CITY_MIN));
});

test("sitemap lists every page and robots.txt points at it", () => {
  for (const page of site.pages) assert.match(site.sitemap, new RegExp(`<loc>https://snapmapnyc.com${page.path}</loc>`));
  assert.match(site.sitemap, /<loc>https:\/\/snapmapnyc.com\/terms.html<\/loc>/);
  assert.match(site.robots, /Sitemap: https:\/\/snapmapnyc.com\/sitemap.xml/);
  const index = site.pages.find((page) => page.kind === "index");
  assert.match(index.html, /href="buffalo\/"/);
  assert.match(index.html, /href="erie-county\/"/);
  assert.doesNotMatch(index.html, /snapmap-fullscreen/);
});

test("breadcrumbs use relative links that stay inside the site", () => {
  const buffalo = placePages.find((page) => page.slug === "buffalo").html;
  assert.match(buffalo, /<nav class="crumbs"[\s\S]*href="\.\.\/\.\.\/"/);
  assert.match(buffalo, /href="\.\.\/"/);
  assert.match(buffalo, /href="\.\.\/erie-county\/"/);
});
