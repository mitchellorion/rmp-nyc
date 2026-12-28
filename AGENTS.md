# Project Setup

Factual state of this project, for the assistant's reference: structure, installed packages, active
patterns. The current state only, never a history. Keep it under 24 KB.

**Snap Map NYC** (snapmapnyc.com): a playful illustrated map of 500 New York State restaurants (333 in
New York City) that take EBT through the Restaurant Meals Program. The left panel has
a borough drop-down, an address / ZIP box with a "Use my location" button, and a name search. The
right side is the map. Below the filters is the list of spots, nearest first when an address is set,
otherwise A to Z. Keep the bold style: thick ink outlines, hard offset shadows, taxi-yellow accent,
one colour per borough, bouncing pins, wobbling stickers.

## Stack

A **Vite + React** single-page app (JSX), styled with **Tailwind CSS v4** (utilities; tokens in
`tailwind.config.cjs`, CSS variables in `src/index.css`). No router: one page with the anchors
`#top` and `#about`, plus plain HTML pages in `public/` for the legal text, the partner
one-pager and the share/embed page, linked from the footer with relative `terms.html`-style URLs. Every `<a href="#id">` takes `onClick={jumpTo}` from `src/lib/in-page.js`
(the `<base href>` would otherwise turn the click into a load of `/#id` and lose `?borough=`).
Icons come from `lucide-react`. There is no map library: the map is drawn by hand (see below).
`package.json` is empty; do not `npm install` anything. React, react-dom, vite, lucide-react,
`@radix-ui/react-slot`, `tailwind-merge` and Tailwind come from the platform.

The app is **stateless**: no accounts, no storage, no cookies, no forms that save anything. Optional
cookieless analytics (GoatCounter) is off unless `VITE_GOATCOUNTER_CODE` is set, and is skipped for
Do Not Track and Global Privacy Control; only event names are sent, never an address. The page
address holds the search: `?borough=Brooklyn&near=11201`. The only outside call is the address
lookup, which a visitor starts by pressing "Find spots near me": one request to OpenStreetMap's
free address search (Nominatim), limited to NYC, nothing stored. A ZIP code that has restaurants is
answered from the list without any call. The footer and the Finder say so. The site cannot send
email; there is no contact or sign-up form. If asked for one, explain that email isn't available
and offer a link to a service the owner already uses.

StrictMode is on in dev. Effects clean up after themselves; renders are pure.

## Structure

```text
index.html                   # title, description, page background, the one web-font link
tailwind.config.cjs          # colour tokens, fonts, shadows, animations (bob, wobble, ring, drift, pop, rise)
public/favicon.svg           # yellow map pin
public/legal.css             # shared style for the static pages
public/terms.html            # terms of use
public/privacy.html          # privacy notice (Nominatim, GitHub Pages, GoatCounter)
public/sponsorship.html      # sponsorship + editorial independence policy
public/accessibility.html    # accessibility statement (WCAG 2.2 AA target)
public/partners.html         # printable one-pager for partners and funders
public/share.html            # copy-paste embeds for other sites: link card, badge, live map iframe (inline styles, no scripts)
public/places.css            # style for the generated county and city pages
tests/data.test.js           # node --test: required fields, NYC bounds, unique ids, source/verification
tests/places.test.js         # generated pages: unique title, h1, canonical, listing minimums
src/
  main.jsx                   # StrictMode > I18nProvider > ErrorBoundary > App
  App.jsx                    # all state (borough, address, place, query, selection), filtering, sorting, map focus
  index.css                  # palette variables, dot and wave backgrounds
  data/
    restaurants.json         # id, name, address, borough, zip, lat, lon, optional phone, website, source, verification
    nyc-neighborhoods.js     # ZIP groups for NYC neighborhood pages (names from NYC Health MODZCTA labels)
    nyc-map.js               # BOROUGH_SHAPES: simplified outline path "d", label point, bbox per borough
    ny-regions.js            # generated: outlines of the 9 regions outside NYC, county lines, state bbox
    detail/<area>.js         # generated: roads, parks, street and place labels per area, loaded on zoom
  lib/
    geo.js                   # project(lon, lat) to map units, BOROUGHS, miles(), foodEmoji(name), bbox helpers
    geocode.js               # findPlace(text): ZIP from the list, else Nominatim
    url-state.js             # readUrl / writeUrl for ?borough=, ?near=, ?area=, and ?embed=map
    places.js                # county, city, and neighborhood catalog (CITY_MIN is 3)
    place-html.js            # static HTML, sitemap, and robots.txt for that catalog
    place-pages-plugin.js    # Vite: writes those files at build time and serves them in dev
    fullscreen.js            # requestElementFullscreen; false means use the fixed-position fallback
    analytics.js             # initAnalytics / trackEvent, cookieless and opt-out aware
    in-page.js               # jumpTo for in-page links
  components/
    Header.jsx  Finder.jsx  Results.jsx  MapView.jsx  About.jsx  Footer.jsx  ui.jsx  ErrorBoundary.jsx
  i18n/index.jsx, messages.js  # every visible string
```

## How the map works

`MapView.jsx` draws the boroughs as SVG paths from `nyc-map.js` inside one `<g>` whose transform
comes from a view `{ cx, cy, scale }` (map units, px per unit). Pins, borough labels, water labels,
the "You are here" marker and the popup are HTML elements positioned from the same view, so pins are
real `<button>`s. `App.jsx` passes `focus = { key, bbox, maxScale }`; when `focus.key` changes the map
animates there (instantly under reduced motion). Focus order: selected spot, then address plus its 4
nearest spots, then the chosen borough, then the whole city. Drag pans (pointer capture starts after
5 px so clicks still work), the +, -, fit buttons zoom, and a Full screen button uses the Fullscreen API or, when that
is missing or rejects (iPhone Safari), a `position: fixed` overlay. Entering and leaving keeps the
current center, zoom, filters, and popup. On a place page the map iframe asks the parent page to
expand too, because a fixed overlay inside the frame cannot cover the phone. Arrow keys and +/- work when the map has
focus, clicking a borough picks it (click again for all). Pin size and emoji grow with zoom. The mouse wheel, trackpad pinch and two-finger pinch zoom around
the pointer.

Zoomed-in detail lives in `src/data/detail/<area>.js` (generated; one file for NYC and one per
region, 100-250 KB gzipped each). `MapView` finds them with `import.meta.glob` and loads only the
files whose area is on screen once the scale passes `DETAIL_FROM`, so the first page load does not
pay for them. Each holds `ROADS` (one path per class: motorway, trunk, primary, secondary), `PARKS`,
`STREETS` (name label points with angles) and `HOODS` (NYC neighborhoods, or towns and city
neighborhoods elsewhere; `big` for macrohoods and towns of 15,000+). Layers fade in by scale;
labels are HTML spans placed greedily so they never overlap. Colours are `--park` and `--road`. The
data is from Overture Maps (OpenStreetMap, ODbL), so the map shows an OpenStreetMap credit while
detail is visible. Rebuild with `scripts/build-state-map.py` then `scripts/build-map-detail.py`
(see their docstrings); do not edit generated files by hand.

## Statewide

The map covers all of New York State. The five boroughs keep their hand-drawn outlines
(`nyc-map.js`); the rest of the state is drawn as New York's nine other economic regions
(`src/data/ny-regions.js`: `REGION_SHAPES`, dashed `COUNTY_LINES`, `STATE_BBOX`, lakes cut out),
each with its own colour variable. `geo.js` exports `REGIONS`, `AREAS` (boroughs + regions),
`AREA_VAR`, `AREA_SHAPES` and `inArea(r, area)`. A restaurant's `borough` field holds its area: a
borough name in NYC, a region name elsewhere (rows outside NYC also have `city` and `county`). The
area picker and `?borough=` also accept `NYC` (all five boroughs) and `All` (the whole state, the
default view). Below `CLUSTER_BELOW` scale the map shows one count bubble per area instead of pins.
Rows outside NYC come from `scripts/merge-statewide.py` (USDA retailer locator RMP rows, matched to
the NY OTDA county pages; OTDA matches are `source: "NY OTDA"`, the rest USDA unverified). Pins
are tab stops only when 25 or fewer are showing; the list is the keyboard route otherwise.

## Place pages

County, city, and neighborhood pages are generated from `restaurants.json` when Vite builds
(and served the same way in dev). They are real HTML files, not redirects: `/ny/` is the index,
`/ny/brooklyn/` (and the other boroughs) is the county page under the common name, other counties
are `/ny/erie-county/`, and a city or neighborhood with at least 3 listings is `/ny/buffalo/` or
`/ny/jamaica/`. The list, title, description, canonical, and JSON-LD are in the file. The map on
each place page is the app in an iframe at `?area={slug}&embed=map`. `public/embed.html` gives partners iframe code for the whole state, NYC, a borough or a region (`?embed=map`, `?borough={area}&embed=map`); it is linked from the footer, the About section and `partners.html`. `sitemap.xml` and `robots.txt`
are generated with the pages. Do not hand-edit the HTML; change the data or `place-html.js`.

## Data

`restaurants.json` was geocoded once (US Census batch geocoder, three addresses by hand) and the
borough of each point was set from NYC borough outlines, so it can differ from the old list for a
few addresses. Later USDA-only rows are appended after that block. To add a restaurant: append an
object with `name`, `address`, `borough`, `zip`, `lat`, `lon` (and `phone`, `website` if known) and
set `id` to the new list index so existing ids stay put (the test checks `id` equals the index).
Optional `source` is `USDA` or `NYC HRA`. Optional `verification` is `unverified` or `verified`. A
row that has not been checked by hand uses `source` `USDA` and `verification` `unverified`; the list
and the map popup badge it "Unverified, call ahead". The original rows have no source field, because
the repo only describes them as compiled from publicly published lists. Then run `npm test`. Find
coordinates for a new address with OpenStreetMap search or the Census geocoder. `foodEmoji()` in
`geo.js` picks each spot's emoji from keywords in its name; extend its list for new kinds of places.

## Language

American English (`en-US`). All copy is in `src/i18n/messages.js`; components read it with
`const { t, messages } = useI18n()` (`t("finder.title")`). `useI18n()` also gives `formatNumber`,
`formatPrice`, `formatDate`, `formatTime`. A new string goes into `messages.js` first. When the user
writes in another language, keep the site copy in American English unless they ask to change it; the
site is set up for one language, so offer to rewrite `messages.js` in the new one.

## Design rules

- Colours: `paper`, `ink`, `accent` (taxi yellow), `on-accent`, `pop` (tomato: focus rings, dots,
  stickers), `on-pop`, `water`, and `manhattan`, `brooklyn`, `queens`, `bronx`, `staten`. Defaults are
  in `src/index.css`; Tailwind names come from `tailwind.config.cjs`. Text is always `ink` (or `paper`
  on the dark footer); keep strong contrast.
- Type: Gabarito (`font-display`) for headings, buttons and labels; Atkinson Hyperlegible
  (`font-body`) for text. The single `vite-ignore` link in `index.html` (Google Fonts) and
  `fontFamily` in the config must name the same families. Never add another font source.
- Look: `border-2 border-ink`, `rounded-xl` to `rounded-[1.75rem]`, `shadow-block` and
  `shadow-block-sm`, buttons press in on click. Every animation is `motion-safe`.
- Layout: one column on phones (filters, map, list), at `lg` the filters and list sit on the left
  and the map is sticky on the right. Tap targets are at least 24 px (buttons mostly 44 px).
- Accessibility: real labels on every field, status messages in `role="status"` regions, emoji and
  decorative shapes `aria-hidden`, visible focus rings.

## Commands

```bash
npm run dev        # development server
npm run build      # preview output
npm run build:prod # production output
npm test           # data tests (node --test)
```

## Routing & asset paths

The built page is served from more than one base path, so never hardcode root-absolute URLs for
in-app links or assets (`/static/<file>` is the one allowed exception). Vite is configured with
`base: "./"` so relative asset URLs work everywhere. This site has no router and no images of its
own. If a router is added, set its basename from `document.baseURI`.
