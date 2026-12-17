import messages from "../i18n/messages.js";
import { CITY_MIN, SITE, buildCatalog } from "./places.js";

const BRAND = messages.brand.name;
const UNVERIFIED = messages.results.unverified;
const LEGAL = [
  ["terms.html", messages.footer.legal.terms],
  ["privacy.html", messages.footer.legal.privacy],
  ["sponsorship.html", messages.footer.legal.sponsorship],
  ["accessibility.html", messages.footer.legal.accessibility],
  ["partners.html", messages.footer.legal.partners],
  ["share.html", messages.footer.legal.share],
];

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function jsonScript(data) {
  const json = JSON.stringify(data).replaceAll("<", "\\u003c");
  return `<script type="application/ld+json">${json}</script>`;
}

function noun(n) {
  return n === 1 ? "restaurant" : "restaurants";
}

function placeTitleName(place) {
  return place.kind === "neighborhood" ? `${place.name}, ${place.parent.name}` : place.name;
}

function h1(place) {
  return `Restaurants that take SNAP in ${placeTitleName(place)}, NY`;
}

function title(place) {
  return `${h1(place)} (${place.count}) | ${BRAND}`;
}

function description(place) {
  const where = placeTitleName(place);
  const lead = `${where}, NY has ${place.count} ${noun(place.count)} that take SNAP (EBT) through the Restaurant Meals Program.`;
  if (place.kind === "county") {
    const top = place.children[0];
    if (top) return `${lead} ${top.count} of them are in ${top.name}.`;
    const first = place.listings[0];
    if (place.count === 1) return `${lead} The listing is ${first.name} in ${first.city ?? first.borough}.`;
    return lead;
  }
  if (place.kind === "city") return `${lead} ${place.name} is in ${place.parent.name}.`;
  const zips = place.zips.join(", ");
  return `${lead} These listings are in ZIP ${place.zips.length === 1 ? "code" : "codes"} ${zips}.`;
}

function intro(place) {
  const n = place.count;
  const lines = [];
  if (place.kind === "county" && place.legalCounty) {
    lines.push(
      `${place.name} (${place.legalCounty}) has ${n} ${noun(n)} on this list that take EBT through the Restaurant Meals Program.`,
    );
  } else if (place.kind === "county") {
    lines.push(
      `${place.name} has ${n} ${noun(n)} on this list that take EBT through the Restaurant Meals Program. On the statewide map, this county is part of ${place.region}.`,
    );
  } else if (place.kind === "city") {
    lines.push(
      `${place.name} has ${n} ${noun(n)} on this list that take EBT through the Restaurant Meals Program, in ${place.parent.name}. ${place.parent.name} has ${place.parent.count} ${noun(place.parent.count)} on the list.`,
    );
    lines.push(
      place.zips.length === 1
        ? `Every listing here is in ZIP code ${place.zips[0]}.`
        : `These listings are in ${place.zips.length} ZIP codes: ${place.zips.join(", ")}.`,
    );
  } else {
    const zipWord = place.zips.length === 1 ? "ZIP code" : "ZIP codes";
    lines.push(
      `${place.name} in ${place.parent.name} has ${n} ${noun(n)} on this list that take EBT through the Restaurant Meals Program, in ${zipWord} ${place.zips.join(", ")}. ${place.parent.name} has ${place.parent.count} ${noun(place.parent.count)} on the list.`,
    );
  }
  const unverified = place.listings.filter((r) => r.verification === "unverified").length;
  if (unverified) {
    lines.push(
      `${unverified} of these ${n} ${unverified === 1 ? "has" : "have"} not been checked by hand, so ${unverified === 1 ? "it is" : "each one is"} marked “${UNVERIFIED}”.`,
    );
  }
  return lines;
}

function crumbs(place) {
  const items = [
    { name: BRAND, path: "/" },
    { name: "Counties and cities", path: "/ny/" },
  ];
  if (place?.parent) items.push({ name: place.parent.name, path: place.parent.path });
  if (place) items.push({ name: place.kind === "neighborhood" ? place.name : place.name, path: place.path });
  return items;
}

function breadcrumbLd(items) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: `${SITE}${item.path}`,
    })),
  };
}

function restaurantItem(place, r, position) {
  const item = {
    "@type": "Restaurant",
    name: r.name,
    url: `${SITE}${place.path}#r-${r.id}`,
    address: {
      "@type": "PostalAddress",
      streetAddress: r.address,
      addressLocality: r.city ?? r.borough,
      addressRegion: "NY",
      postalCode: r.zip,
    },
  };
  if (r.phone) item.telephone = r.phone;
  return { "@type": "ListItem", position, item };
}

function itemListLd(place) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: h1(place),
    numberOfItems: place.count,
    itemListElement: place.listings.map((r, index) => restaurantItem(place, r, index + 1)),
  };
}

function rootPrefix(depth) {
  return "../".repeat(depth);
}

function layout({ depth, titleText, descriptionText, canonicalPath, body, jsonLd }) {
  const root = rootPrefix(depth);
  const ld = jsonLd.map((block) => jsonScript(block)).join("\n    ");
  return `<!doctype html>
<html lang="en-US">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#fff4d6" />
    <title>${escapeHtml(titleText)}</title>
    <meta name="description" content="${escapeHtml(descriptionText)}" />
    <link rel="canonical" href="${SITE}${canonicalPath}" />
    <link rel="icon" href="${root}favicon.svg" type="image/svg+xml" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Gabarito:wght@600;700;800&family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&display=swap" />
    <link rel="stylesheet" href="${root}places.css" />
    ${ld}
  </head>
  <body>
    <a class="skip" href="#main">Skip to the list</a>
    ${body}
  </body>
</html>
`;
}

function header(depth) {
  const root = rootPrefix(depth);
  return `<header class="site-head">
      <div class="wrap wide">
        <a class="brand" href="${root}">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path d="M16 2c-6 0-10.5 4.4-10.5 10.2C5.5 20 16 30 16 30s10.5-10 10.5-17.8C26.5 6.4 22 2 16 2Z" fill="#ffc93c" stroke="#1b1530" stroke-width="2" />
            <circle cx="16" cy="12" r="4" fill="#fff" stroke="#1b1530" stroke-width="2" />
          </svg>
          ${escapeHtml(BRAND)}
        </a>
        <a class="back" href="${root}">Back to the map</a>
      </div>
    </header>`;
}

function footer(depth) {
  const root = rootPrefix(depth);
  const links = LEGAL.map(([file, label]) => `<li><a href="${root}${file}">${escapeHtml(label)}</a></li>`).join("");
  return `<footer class="site-foot">
      <div class="wrap wide">
        <p>${escapeHtml(messages.footer.note)}</p>
        <ul class="legal-nav">${links}<li><a href="${depth === 1 ? "./" : "../"}">${escapeHtml(messages.footer.places)}</a></li></ul>
      </div>
    </footer>`;
}

function relativeHref(fromPath, toPath) {
  if (toPath === "/") return "../".repeat(fromPath.split("/").filter(Boolean).length) || "./";
  const fromParts = fromPath.split("/").filter(Boolean);
  const toParts = toPath.split("/").filter(Boolean);
  let shared = 0;
  while (shared < fromParts.length && shared < toParts.length && fromParts[shared] === toParts[shared]) shared += 1;
  const up = "../".repeat(fromParts.length - shared);
  const down = toParts.slice(shared).join("/");
  return `${up}${down}/`;
}

function crumbNav(items, fromPath) {
  const html = items
    .map((item, index) => {
      const last = index === items.length - 1;
      if (last) return `<li><span aria-current="page">${escapeHtml(item.name)}</span></li>`;
      return `<li><a href="${relativeHref(fromPath, item.path)}">${escapeHtml(item.name)}</a></li>`;
    })
    .join("");
  return `<nav class="crumbs" aria-label="Breadcrumb"><ol>${html}</ol></nav>`;
}

function chip(href, label, count) {
  return `<li><a class="chip" href="${href}">${escapeHtml(label)} <span class="count">${count}</span></a></li>`;
}

function listingHtml(r) {
  const locality = r.city ?? r.borough;
  const badge = r.verification === "unverified" ? `<p class="badge">${escapeHtml(UNVERIFIED)}</p>` : "";
  const phone = r.phone
    ? `<p class="phone"><a href="tel:${escapeHtml(r.phone.replace(/[^\d+]/g, ""))}">${escapeHtml(r.phone)}</a></p>`
    : "";
  return `<li id="r-${r.id}" data-restaurant="${r.id}">
        <h3>${escapeHtml(r.name)}</h3>
        <p class="address">${escapeHtml(r.address)}, ${escapeHtml(locality)}, NY ${escapeHtml(r.zip)}</p>
        ${badge}
        ${phone}
      </li>`;
}

const FULLSCREEN_SCRIPT = `<script>
    (function () {
      var card = document.getElementById("map-card");
      if (!card) return;
      var frame = card.querySelector("iframe");
      function setFull(on) {
        card.classList.toggle("is-full", on);
        document.body.classList.toggle("map-full", on);
      }
      window.addEventListener("message", function (event) {
        if (event.origin !== window.location.origin) return;
        var data = event.data;
        if (!data || data.type !== "snapmap-fullscreen") return;
        setFull(!!data.on);
      });
      window.addEventListener("keydown", function (event) {
        if (event.key !== "Escape" || !card.classList.contains("is-full")) return;
        setFull(false);
        if (frame && frame.contentWindow) frame.contentWindow.postMessage({ type: "snapmap-fullscreen", on: false }, window.location.origin);
      });
    })();
  </script>`;

function renderPlace(place) {
  const depth = 2;
  const root = rootPrefix(depth);
  const heading = h1(place);
  const paras = intro(place)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("\n          ");
  const childLabel = place.boroughName ? "Neighborhoods" : "Cities and towns";
  const children = place.children?.length
    ? `<h2>${childLabel} with their own page</h2>
          <ul class="chips">${place.children.map((child) => chip(`../${child.slug}/`, child.name, child.count)).join("")}</ul>`
    : "";
  let also = "";
  if (place.kind === "county" && place.otherPlaces.length) {
    const bits = place.otherPlaces.map((town) => `${escapeHtml(town.name)} (${town.count})`).join(", ");
    also = `<p>Also on this list, with fewer than ${CITY_MIN} restaurants, so there is no separate page: ${bits}.</p>`;
  }
  if (place.kind === "county" && place.looseZips.length) {
    const looseCount = place.looseZips.reduce((sum, zip) => sum + zip.count, 0);
    if (place.looseZips.length <= 12) {
      const bits = place.looseZips.map((zip) => `${zip.zip} (${zip.count})`).join(", ");
      also += `<p>${looseCount} ${looseCount === 1 ? "listing is" : "listings are"} in ZIP codes with fewer than ${CITY_MIN} restaurants, so ${looseCount === 1 ? "it stays" : "they stay"} on this page: ${bits}.</p>`;
    } else {
      also += `<p>${looseCount} listings are in ${place.looseZips.length} ZIP codes with fewer than ${CITY_MIN} restaurants each, so they stay on this page.</p>`;
    }
  }
  const parentLink =
    place.parent != null
      ? `<p class="parent"><a href="../${place.parent.slug}/">${escapeHtml(place.parent.name)}</a> is the county page for these listings.</p>`
      : "";
  const siblings = (place.kind === "county" ? place.siblings : place.siblings) ?? [];
  const siblingHeading = place.kind === "county" ? `Other counties in ${place.region}` : `Also in ${place.parent.name}`;
  const siblingHtml = siblings.length
    ? `<h2>${escapeHtml(siblingHeading)}</h2>
          <ul class="chips">${siblings.map((other) => chip(`../${other.slug}/`, other.name, other.count)).join("")}</ul>`
    : "";
  const cards = messages.about.cards
    .map(
      (card) => `<li class="card">
            <h3>${escapeHtml(card.title)}</h3>
            <p>${escapeHtml(card.text)}</p>
          </li>`,
    )
    .join("");
  const listLabel = place.count === 1 ? "The restaurant" : `The ${place.count} restaurants`;
  const mapTitle = `Map of restaurants that take SNAP in ${placeTitleName(place)}, NY`;
  const body = `${header(depth)}
    <main id="main" class="wrap wide" tabindex="-1" data-kind="${place.kind}" data-slug="${place.slug}" data-count="${place.count}">
      ${crumbNav(crumbs(place), place.path)}
      <div class="place-grid">
        <div class="place-copy">
          <h1>${escapeHtml(heading)}</h1>
          ${paras}
          ${parentLink}
          ${children}
          ${also}
          <p><a class="text-link" href="${root}">See the statewide map</a></p>
        </div>
        <div class="map-card" id="map-card">
          <iframe
            src="${root}?area=${place.slug}&amp;embed=map"
            title="${escapeHtml(mapTitle)}"
            allow="fullscreen"
          ></iframe>
          <p class="map-link"><a class="button" href="${root}?area=${place.slug}">Open ${escapeHtml(placeTitleName(place))} on the full map</a></p>
        </div>
        <div class="place-list">
          <h2 id="listings">${listLabel}</h2>
          <ol class="spots">
            ${place.listings.map(listingHtml).join("\n            ")}
          </ol>
          <section aria-labelledby="how">
            <h2 id="how">${escapeHtml(messages.about.title)}</h2>
            <p>${escapeHtml(messages.about.intro)}</p>
            <ul class="cards">${cards}</ul>
          </section>
          ${siblingHtml}
        </div>
      </div>
    </main>
    ${footer(depth)}
    ${FULLSCREEN_SCRIPT}`;
  return layout({
    depth,
    titleText: title(place),
    descriptionText: description(place),
    canonicalPath: place.path,
    body,
    jsonLd: [breadcrumbLd(crumbs(place)), itemListLd(place)],
  });
}

function renderIndex(catalog) {
  const depth = 1;
  const countyCount = catalog.counties.length;
  const localCount = catalog.cities.length + catalog.neighborhoods.length;
  const titleText = `${catalog.total} restaurants that take SNAP in New York, by county and city | ${BRAND}`;
  const descriptionText = `${catalog.total} restaurants in New York State that take SNAP (EBT) through the Restaurant Meals Program, on ${countyCount} county pages and ${localCount} city and neighborhood pages.`;
  const sections = catalog.regions
    .map((region) => {
      const counties = region.counties
        .map((county) => {
          const children = county.children
            .map((child) => `<li><a href="${child.slug}/">${escapeHtml(child.name)}</a> <span class="count">${child.count}</span></li>`)
            .join("");
          return `<li>
              <a href="${county.slug}/">${escapeHtml(county.name)}</a> <span class="count">${county.count}</span>
              ${children ? `<ul>${children}</ul>` : ""}
            </li>`;
        })
        .join("");
      const regionCount = region.counties.reduce((sum, county) => sum + county.count, 0);
      return `<section>
          <h2>${escapeHtml(region.name)} <span class="count">${regionCount}</span></h2>
          <ul class="index-list">${counties}</ul>
        </section>`;
    })
    .join("");
  const indexCrumbs = [
    { name: BRAND, path: "/" },
    { name: "Counties and cities", path: "/ny/" },
  ];
  const indexList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "New York counties and cities with SNAP restaurants",
    numberOfItems: catalog.places.length,
    itemListElement: catalog.places.map((place, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: placeTitleName(place),
      url: `${SITE}${place.path}`,
    })),
  };
  const body = `${header(depth)}
    <main id="main" class="wrap wide" tabindex="-1" data-kind="index" data-count="${catalog.places.length}">
      ${crumbNav(indexCrumbs, "/ny/")}
      <h1>Restaurants that take SNAP in New York, by county and city</h1>
      <p>Snap Map NYC lists ${catalog.total} restaurants in New York State that take EBT through the Restaurant Meals Program. This page links to ${countyCount} county pages and ${localCount} city, town, and neighborhood pages.</p>
      <p>A county page is published wherever the list has at least one restaurant. New York City boroughs are the county pages, under their common names (Brooklyn for Kings County, Manhattan for New York County, Staten Island for Richmond County). A city, town, or neighborhood page is published at ${CITY_MIN} or more listings. Smaller places stay on the county page.</p>
      <p><a class="button" href="../">Open the statewide map</a></p>
      ${sections}
    </main>
    ${footer(depth)}`;
  return layout({
    depth,
    titleText,
    descriptionText,
    canonicalPath: "/ny/",
    body,
    jsonLd: [breadcrumbLd(indexCrumbs), indexList],
  });
}

function renderSitemap(pages) {
  const locs = [
    `${SITE}/`,
    ...pages.map((page) => `${SITE}${page.path}`),
    ...LEGAL.map(([file]) => `${SITE}/${file}`),
  ];
  const body = locs.map((loc) => `  <url><loc>${loc}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

function renderRobots() {
  return `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`;
}

export function renderSite(restaurants) {
  const catalog = buildCatalog(restaurants);
  const index = {
    kind: "index",
    slug: "ny",
    path: "/ny/",
    title: `${catalog.total} restaurants that take SNAP in New York, by county and city | ${BRAND}`,
    h1: "Restaurants that take SNAP in New York, by county and city",
    count: catalog.places.length,
    html: renderIndex(catalog),
  };
  const placePages = catalog.places.map((place) => ({
    kind: place.kind,
    slug: place.slug,
    name: place.kind === "neighborhood" ? place.name : place.name,
    titleName: placeTitleName(place),
    path: place.path,
    title: title(place),
    h1: h1(place),
    description: description(place),
    count: place.count,
    html: renderPlace(place),
  }));
  const pages = [index, ...placePages];
  const byPath = new Map(pages.map((page) => [page.path, page]));
  return {
    catalog,
    pages,
    byPath,
    sitemap: renderSitemap(pages),
    robots: renderRobots(),
  };
}
