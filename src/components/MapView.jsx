import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Expand, Maximize2, Minus, Navigation, Plus, Shrink, X } from "lucide-react";
import { twMerge } from "tailwind-merge";
import { BOROUGH_SHAPES } from "@/data/nyc-map.js";
import { COUNTY_LINES, REGION_SHAPES } from "@/data/ny-regions.js";
import { useI18n } from "@/i18n/index.jsx";
import { AREA_VAR, BOROUGHS, BOROUGH_VAR, REGIONS, bboxOfShapes, foodEmoji, isBorough, project } from "@/lib/geo.js";
import { requestElementFullscreen } from "@/lib/fullscreen.js";
import { directionsUrl, UnverifiedBadge } from "./Results.jsx";
import { focusRing } from "./ui.jsx";

const MIN_SCALE = 0.04;
// Below this scale (the whole state on screen) pins gather into one bubble per area.
const CLUSTER_BELOW = 0.12;
const CITY_BOX = bboxOfShapes();
const CITY_CENTRE = [(CITY_BOX[0] + CITY_BOX[2]) / 2, (CITY_BOX[1] + CITY_BOX[3]) / 2];
const MAX_SCALE = 10;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// Zoomed-in detail (roads, parks, neighborhood names) is a separate file, loaded the first
// time someone zooms in, so the first page load stays small.
const DETAIL_FROM = 1.2;
// There is one file per area (NYC and each region), and only the ones in view are loaded.
const DETAIL_FILES = import.meta.glob("/src/data/detail/*.js");
const slug = (name) => name.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
const DETAIL_AREAS = [
  ["nyc", CITY_BOX],
  ...REGIONS.map((name) => [slug(name), REGION_SHAPES[name].bbox]),
].filter(([key]) => DETAIL_FILES[`/src/data/detail/${key}.js`]);
const detailLoads = {};
const loadDetail = (key) => (detailLoads[key] ??= DETAIL_FILES[`/src/data/detail/${key}.js`]());
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const fade = (scale, from, span = 0.6) => clamp((scale - from) / span, 0, 1);

// Greedy label placement: keep a label only if its box does not touch one already kept.
function placeLabels(candidates, limit) {
  const kept = [];
  for (const c of candidates) {
    if (kept.length >= limit) break;
    const box = [c.x - c.w / 2 - 4, c.y - 11, c.x + c.w / 2 + 4, c.y + 11];
    if (kept.some((k) => box[0] < k.box[2] && box[2] > k.box[0] && box[1] < k.box[3] && box[3] > k.box[1])) continue;
    kept.push({ ...c, box });
  }
  return kept;
}

// Where to look so that a box of map units fills the screen.
function fitView(bbox, size, maxScale = MAX_SCALE) {
  const [x0, y0, x1, y1] = bbox;
  const padX = Math.min(56, size.w * 0.12);
  const padY = Math.min(56, size.h * 0.12);
  const scale = clamp(Math.min((size.w - padX * 2) / Math.max(x1 - x0, 1), (size.h - padY * 2) / Math.max(y1 - y0, 1)), MIN_SCALE, maxScale);
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale };
}

const Pin = memo(function Pin({ r, x, y, visual, selected, tabbable, onSelect }) {
  const { t } = useI18n();
  const emoji = visual >= 24 ? foodEmoji(r.name) : null;
  const unverified = r.verification === "unverified" ? `. ${t("results.unverified")}` : "";
  return (
    <button
      type="button"
      onClick={() => onSelect(r.id)}
      tabIndex={tabbable ? 0 : -1}
      aria-label={`${r.name}, ${r.address}${unverified}`}
      aria-pressed={selected}
      className={twMerge("group absolute left-0 top-0 grid min-h-6 min-w-6 place-items-center rounded-full", focusRing, selected ? "z-20" : "z-10 hover:z-20")}
      style={{ transform: `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`, width: Math.max(24, visual), height: Math.max(24, visual) }}
    >
      <span
        aria-hidden="true"
        className={twMerge(
          "grid place-items-center rounded-full border-2 border-ink leading-none shadow-[2px_2px_0_0_var(--ink)] transition-transform duration-150 group-hover:scale-125 motion-reduce:transition-none",
          selected ? "bg-accent motion-safe:animate-bob" : "bg-white",
        )}
        style={{
          width: selected ? Math.max(visual + 8, 30) : visual,
          height: selected ? Math.max(visual + 8, 30) : visual,
          fontSize: Math.max(visual, 30) * (selected ? 0.55 : 0.52),
        }}
      >
        {selected ? emoji ?? foodEmoji(r.name) : emoji}
      </span>
    </button>
  );
});

// An illustrated map of New York State: the five boroughs in detail, the other regions around them. `focus` says which area to show ({ bbox, key, maxScale }).
export function MapView({ items, selectedId, onSelect, user, focus, borough, onBorough }) {
  const { t, formatNumber } = useI18n();
  const wrapRef = useRef(null);
  const raf = useRef(0);
  const viewRef = useRef(null);
  const drag = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setViewState] = useState(null);
  const [details, setDetails] = useState({});
  const [nativeFull, setNativeFull] = useState(false);
  const [cssFull, setCssFull] = useState(false);
  const preserveZoomUntil = useRef(0);
  const lastFittedKey = useRef(null);
  const full = nativeFull || cssFull;
  const pointers = useRef(new Map());
  const pinch = useRef(null);

  const setView = useCallback((next) => {
    viewRef.current = next;
    setViewState(next);
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const animateTo = useCallback(
    (target) => {
      cancelAnimationFrame(raf.current);
      const from = viewRef.current;
      if (!from || reducedMotion()) {
        setView(target);
        return;
      }
      const start = performance.now();
      const duration = 700;
      const step = (now) => {
        const p = Math.min(1, (now - start) / duration);
        const e = 1 - (1 - p) ** 3;
        setView({
          cx: from.cx + (target.cx - from.cx) * e,
          cy: from.cy + (target.cy - from.cy) * e,
          scale: from.scale * (target.scale / from.scale) ** e,
        });
        if (p < 1) raf.current = requestAnimationFrame(step);
      };
      raf.current = requestAnimationFrame(step);
    },
    [setView],
  );

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const zoomedIn = (view?.scale ?? 0) >= DETAIL_FROM;
  // The part of the map on screen, in map units.
  const viewBox = view && size.w ? [view.cx - size.w / 2 / view.scale, view.cy - size.h / 2 / view.scale, view.cx + size.w / 2 / view.scale, view.cy + size.h / 2 / view.scale] : null;
  const wanted = zoomedIn && viewBox ? DETAIL_AREAS.filter(([, box]) => overlaps(box, viewBox)).map(([key]) => key) : [];
  const wantedKey = wanted.join();
  useEffect(() => {
    let live = true;
    for (const key of wantedKey ? wantedKey.split(",") : []) {
      loadDetail(key)
        .then((mod) => live && setDetails((d) => (d[key] ? d : { ...d, [key]: mod })))
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [wantedKey]);
  const shown = wanted.map((key) => details[key]).filter(Boolean);

  // Zoom around a point on screen (wheel, trackpad pinch, two-finger pinch).
  const zoomAt = useCallback(
    (factor, sx, sy) => {
      const v = viewRef.current;
      const el = wrapRef.current;
      if (!v || !el) return;
      const scale = clamp(v.scale * factor, MIN_SCALE, MAX_SCALE);
      const ox = sx - el.clientWidth / 2;
      const oy = sy - el.clientHeight / 2;
      setView({ cx: v.cx + ox / v.scale - ox / scale, cy: v.cy + oy / v.scale - oy / scale, scale });
    },
    [setView],
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      cancelAnimationFrame(raf.current);
      const rect = el.getBoundingClientRect();
      const step = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      zoomAt(Math.exp(-step * (event.ctrlKey ? 0.01 : 0.002)), event.clientX - rect.left, event.clientY - rect.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const preserveZoom = () => {
    preserveZoomUntil.current = performance.now() + 1000;
  };

  useEffect(() => {
    if (!size.w || !size.h) return;
    const keyChanged = lastFittedKey.current !== focus.key;
    // Fullscreen changes the box. Keep the center and zoom; a new focus still re-aims.
    if (!keyChanged && performance.now() < preserveZoomUntil.current) return;
    lastFittedKey.current = focus.key;
    animateTo(fitView(focus.bbox, size, focus.maxScale));
  }, [focus.key, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  const notifyParent = (on) => {
    if (window.parent === window) return;
    if (new URLSearchParams(window.location.search).get("embed") !== "map") return;
    window.parent.postMessage({ type: "snapmap-fullscreen", on }, window.location.origin);
  };

  useEffect(() => {
    const onChange = () => {
      preserveZoomUntil.current = performance.now() + 1000;
      const current = document.fullscreenElement || document.webkitFullscreenElement || null;
      setNativeFull(current === wrapRef.current);
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, []);

  useEffect(() => {
    if (!cssFull) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      preserveZoomUntil.current = performance.now() + 1000;
      setCssFull(false);
      notifyParent(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [cssFull]);

  useEffect(() => {
    const onMessage = (event) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type !== "snapmap-fullscreen" || event.data.on) return;
      preserveZoomUntil.current = performance.now() + 1000;
      setCssFull(false);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    const id = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(id);
  }, [cssFull, nativeFull]);

  const toggleFullscreen = async () => {
    preserveZoom();
    if (nativeFull) {
      const exit = document.exitFullscreen?.bind(document) || document.webkitExitFullscreen?.bind(document);
      try {
        await exit?.();
      } catch {
        setNativeFull(false);
      }
      return;
    }
    if (cssFull) {
      setCssFull(false);
      notifyParent(false);
      return;
    }
    const ok = await requestElementFullscreen(wrapRef.current);
    if (!ok) {
      setCssFull(true);
      notifyParent(true);
    }
  };

  const zoomBy = (factor) => {
    const v = viewRef.current;
    if (v) animateTo({ ...v, scale: clamp(v.scale * factor, MIN_SCALE, MAX_SCALE) });
  };
  const panBy = (dx, dy) => {
    const v = viewRef.current;
    if (v) setView({ ...v, cx: v.cx - dx / v.scale, cy: v.cy - dy / v.scale });
  };

  const pinchState = () => {
    const [a, b] = [...pointers.current.values()];
    const rect = wrapRef.current.getBoundingClientRect();
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
  };
  const onPointerDown = (event) => {
    if (event.button !== 0 || event.target.closest("button, a")) return;
    cancelAnimationFrame(raf.current);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      drag.current = null;
      pinch.current = pinchState();
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    drag.current = { x: event.clientX, y: event.clientY, moved: 0, captured: false };
  };
  const onPointerMove = (event) => {
    if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const next = pinchState();
      zoomAt(next.dist / Math.max(pinch.current.dist, 1), next.x, next.y);
      panBy(next.x - pinch.current.x, next.y - pinch.current.y);
      pinch.current = next;
      return;
    }
    const d = drag.current;
    if (!d) return;
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    d.x = event.clientX;
    d.y = event.clientY;
    d.moved += Math.abs(dx) + Math.abs(dy);
    if (d.moved < 5 && !d.captured) return;
    if (!d.captured) {
      d.captured = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    panBy(dx, dy);
  };
  const endDrag = (event) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    drag.current = null;
  };
  const onKeyDown = (event) => {
    if (event.target !== event.currentTarget) return;
    const moves = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] };
    if (moves[event.key]) {
      event.preventDefault();
      panBy(...moves[event.key]);
    } else if (event.key === "+" || event.key === "=") zoomBy(1.5);
    else if (event.key === "-") zoomBy(1 / 1.5);
  };

  const toScreen = useCallback(
    (x, y) => (view ? [(x - view.cx) * view.scale + size.w / 2, (y - view.cy) * view.scale + size.h / 2] : [0, 0]),
    [view, size.w, size.h],
  );

  const placed = useMemo(() => items.map((r) => ({ r, p: project(r.lon, r.lat) })), [items]);
  const ready = view && size.w > 0;
  const visual = ready ? clamp(13 + (view.scale - 0.8) * 3.4, 13, 36) : 13;
  const selected = placed.find(({ r }) => r.id === selectedId);
  const tabbable = items.length <= 25;
  const groupTransform = ready ? `translate(${size.w / 2 - view.cx * view.scale} ${size.h / 2 - view.cy * view.scale}) scale(${view.scale})` : undefined;

  const visiblePins = ready
    ? placed
        .map((item) => ({ ...item, s: toScreen(item.p[0], item.p[1]) }))
        .filter(({ s }) => s[0] > -30 && s[0] < size.w + 30 && s[1] > -30 && s[1] < size.h + 30)
    : [];

  const labelAt = (name) => toScreen(...(BOROUGH_SHAPES[name] ?? REGION_SHAPES[name]).label);
  const isDim = (name) => borough !== "All" && borough !== name && !(borough === "NYC" && isBorough(name));
  const pickArea = (name) => onBorough(borough === name ? "All" : name);
  const showBoroughs = ready && view.scale >= 0.3;

  // Whole-state view: one bubble per area (NYC counts as one) instead of hundreds of tiny pins.
  const clusters =
    ready && view.scale < CLUSTER_BELOW && !selected
      ? Object.values(
          placed.reduce((acc, { r }) => {
            const key = isBorough(r.borough) ? "NYC" : r.borough;
            (acc[key] ??= { key, n: 0 }).n += 1;
            return acc;
          }, {}),
        ).map((c) => {
          const at = c.key === "NYC" ? CITY_CENTRE : REGION_SHAPES[c.key].label;
          const [x, y] = toScreen(...at);
          return { ...c, x, y };
        })
      : null;

  const onScreen = ([x, y]) => x > 0 && x < size.w && y > 0 && y < size.h;
  const detailLabels =
    ready && shown.length && view.scale >= 2.2
      ? placeLabels(
          [
            // Big parks first, then neighborhoods (larger areas before smaller ones).
            ...shown.flatMap((d) => (view.scale >= 2.8 ? d.PARKS.filter((p) => p.name && p.area >= 120 / view.scale) : [])).map((p) => ({ key: `p-${p.name}-${p.label}`, text: p.name, park: true, at: p.label })),
            ...shown.flatMap((d) => d.HOODS.filter((h) => h.big)).map((h) => ({ key: `h-${h.name}-${h.at}`, text: h.name, big: true, at: h.at })),
            ...shown.flatMap((d) => (view.scale >= 4 ? d.STREETS : [])).map((st) => ({ key: `s-${st.name}-${st.at}`, text: st.name, street: true, angle: st.angle, at: st.at })),
            ...shown.flatMap((d) => d.HOODS.filter((h) => !h.big && view.scale >= 3.4)).map((h) => ({ key: `h-${h.name}-${h.at}`, text: h.name, at: h.at })),
          ]
            .map((c) => {
              const [x, y] = toScreen(...c.at);
              return { ...c, x, y, w: c.text.length * 6.6 + 10 };
            })
            .filter((c) => onScreen([c.x, c.y])),
          50,
        )
      : [];
  const waterLabels = !ready
    ? []
    : view.scale >= 0.3
      ? [
          ["map.water.atlantic", project(-73.9, 40.52)],
          ["map.water.sound", project(-73.78, 40.865)],
          ["map.water.harbor", project(-74.05, 40.64)],
        ]
      : [
          ["map.water.atlantic", project(-72.9, 40.35)],
          ["map.water.ontario", project(-77.6, 43.6)],
          ["map.water.erie", project(-79.4, 42.6)],
        ];

  let popup = null;
  if (ready && selected) {
    const [sx, sy] = toScreen(selected.p[0], selected.p[1]);
    const left = clamp(sx, 140, Math.max(140, size.w - 140));
    const below = sy < 190;
    popup = (
      <div
        className="absolute z-30 w-64 max-w-[calc(100%-1rem)] motion-safe:animate-pop"
        style={{ left, top: sy, transform: `translate(-50%, ${below ? "28px" : "calc(-100% - 28px)"})` }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="relative rounded-2xl border-2 border-ink bg-white p-3.5 pr-11 shadow-block-sm">
          <button
            type="button"
            onClick={() => onSelect(null)}
            className={twMerge("absolute right-1 top-1 grid size-10 place-items-center rounded-lg text-ink hover:bg-accent", focusRing)}
          >
            <X className="size-5" aria-hidden="true" />
            <span className="sr-only">{t("map.close")}</span>
          </button>
          <p className="font-display text-base font-extrabold leading-tight text-ink">{selected.r.name}</p>
          <p className="mt-0.5 text-sm leading-snug text-ink">
            {selected.r.address}, {selected.r.city ?? selected.r.borough}
          </p>
          {selected.r.verification === "unverified" && (
            <p className="mt-1.5">
              <UnverifiedBadge />
            </p>
          )}
          <a
            href={directionsUrl(selected.r)}
            target="_blank"
            rel="noreferrer noopener"
            className={twMerge("mt-2.5 inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 border-ink bg-accent px-2.5 font-display text-sm font-bold text-on-accent", focusRing)}
          >
            <Navigation className="size-4" aria-hidden="true" />
            {t("map.openDirections")}
          </a>
        </div>
        <span
          aria-hidden="true"
          className={twMerge("absolute left-1/2 size-4 -translate-x-1/2 rotate-45 border-ink bg-white", below ? "-top-2 border-l-2 border-t-2" : "-bottom-2 border-b-2 border-r-2")}
          style={{ left: `calc(50% + ${clamp(sx - left, -100, 100)}px)` }}
        />
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      role="group"
      aria-label={t("map.label")}
      aria-describedby="map-hint"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
      className={twMerge(
        "waves-bg relative h-full w-full cursor-grab touch-pan-y select-none overflow-hidden active:cursor-grabbing motion-safe:animate-drift",
        "focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-4 focus-visible:ring-pop",
        cssFull && "fixed inset-0 z-[100] h-[100dvh] w-full touch-none overscroll-none rounded-none",
      )}
    >
      <p id="map-hint" className="sr-only">
        {t("map.hint")}
      </p>
      {ready && (
        <>
          <svg width={size.w} height={size.h} className="absolute inset-0" aria-hidden="true">
            <defs>
              <pattern id="blocks" width="10" height="10" patternUnits="userSpaceOnUse">
                <path d="M10 0H0V10" fill="none" stroke="var(--ink)" strokeWidth="0.35" />
              </pattern>
            </defs>
            <g transform={groupTransform}>
              {REGIONS.map((name) => (
                <path
                  key={name}
                  d={REGION_SHAPES[name].d}
                  fill={AREA_VAR[name]}
                  fillOpacity={isDim(name) ? 0.45 : 1}
                  stroke="var(--ink)"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  className="cursor-pointer"
                  onClick={() => pickArea(name)}
                />
              ))}
              <path d={COUNTY_LINES} fill="none" stroke="var(--ink)" strokeOpacity="0.3" strokeWidth="1" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />
              {BOROUGHS.map((name) => {
                const dim = isDim(name);
                const shape = BOROUGH_SHAPES[name];
                return (
                  <g
                    key={name}
                    className="cursor-pointer"
                    onClick={() => pickArea(name)}
                  >
                    <path d={shape.d} fill={BOROUGH_VAR[name]} fillOpacity={dim ? 0.4 : 1} stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                    <path d={shape.d} fill="url(#blocks)" opacity={view.scale < 0.3 ? 0 : clamp(0.5 / view.scale + 0.08, 0.08, 0.35)} pointerEvents="none" />
                  </g>
                );
              })}
              {shown.map((detail, i) => (
                <g key={i} pointerEvents="none" aria-hidden="true">
                  <g opacity={fade(view.scale, DETAIL_FROM)}>
                    {detail.PARKS.map((p) => (
                      <path key={p.label.join()} d={p.d} fill="var(--park)" stroke="var(--ink)" strokeWidth="1" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                    ))}
                  </g>
                  {[
                    ["secondary", 3.6, 2],
                    ["primary", 2.2, 3],
                    ["trunk", 1.6, 4],
                    ["motorway", DETAIL_FROM, 5],
                  ].map(([cls, from, width]) => (
                    <g key={cls} opacity={fade(view.scale, from)} fill="none" strokeLinecap="round" strokeLinejoin="round">
                      <path d={detail.ROADS[cls]} stroke="var(--ink)" strokeWidth={width + 2} vectorEffect="non-scaling-stroke" />
                      <path d={detail.ROADS[cls]} stroke={cls === "motorway" ? "var(--accent)" : "var(--road)"} strokeWidth={width} vectorEffect="non-scaling-stroke" />
                    </g>
                  ))}
                </g>
              ))}
            </g>
          </svg>

          {detailLabels.map((c) => (
            <span
              key={c.key}
              aria-hidden="true"
              className={twMerge(
                "pointer-events-none absolute left-0 top-0 whitespace-nowrap font-display text-[0.7rem] leading-none text-ink [text-shadow:0_0_3px_var(--paper),0_0_3px_var(--paper),0_0_2px_var(--paper)]",
                c.big ? "font-extrabold uppercase tracking-wide" : "font-bold",
                c.park && "italic",
                c.street && "text-[0.65rem] font-semibold",
              )}
              style={{ transform: `translate(${c.x}px, ${c.y}px) translate(-50%, -50%)${c.street ? ` rotate(${c.angle}deg)` : ""}` }}
            >
              {c.text}
            </span>
          ))}

          {waterLabels.map(([key, point]) => {
            const [x, y] = toScreen(...point);
            return (
              <span
                key={key}
                aria-hidden="true"
                className="pointer-events-none absolute left-0 top-0 font-display text-xs font-bold italic tracking-widest text-ink/80 uppercase"
                style={{ transform: `translate(${x}px, ${y}px) translate(-50%, -50%)` }}
              >
                {t(key)}
              </span>
            );
          })}

          {(showBoroughs ? BOROUGHS : []).concat(ready && view.scale < 1 && !clusters ? REGIONS : []).map((name) => {
            const [x, y] = labelAt(name);
            if (x < -60 || y < -20 || x > size.w + 60 || y > size.h + 20) return null;
            const dim = isDim(name);
            return (
              <span
                key={name}
                aria-hidden="true"
                className={twMerge("pointer-events-none absolute left-0 top-0 rounded-full border-2 border-ink bg-paper px-2.5 py-0.5 font-display text-xs font-extrabold text-ink shadow-[2px_2px_0_0_var(--ink)] sm:text-sm", dim && "opacity-60")}
                style={{ transform: `translate(${x}px, ${y}px) translate(-50%, -50%)` }}
              >
                {name}
              </span>
            );
          })}

          {clusters
            ? clusters.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => onBorough(c.key)}
                  onPointerDown={(event) => event.stopPropagation()}
                  className={twMerge(
                    "absolute left-0 top-0 z-10 flex items-center gap-1.5 rounded-full border-2 border-ink bg-paper py-1 pl-1 pr-2.5 font-display text-xs font-extrabold text-ink shadow-[2px_2px_0_0_var(--ink)] transition-transform hover:scale-110 sm:text-sm",
                    focusRing,
                  )}
                  style={{ transform: `translate(${c.x}px, ${c.y}px) translate(-50%, -50%)` }}
                >
                  <span className="grid min-w-7 place-items-center rounded-full border-2 border-ink bg-pop px-1 text-on-pop">{formatNumber(c.n)}</span>
                  {c.key === "NYC" ? t("map.nyc") : c.key}
                </button>
              ))
            : visiblePins.map(({ r, s }) => (
                <Pin key={r.id} r={r} x={s[0]} y={s[1]} visual={visual} selected={r.id === selectedId} tabbable={tabbable} onSelect={onSelect} />
              ))}

          {user &&
            (() => {
              const [ux, uy] = toScreen(...project(user.lon, user.lat));
              return (
                <div
                  className="pointer-events-none absolute left-0 top-0 z-20"
                  style={{ transform: `translate(${ux}px, ${uy}px) translate(-50%, -50%)` }}
                >
                  <span aria-hidden="true" className="absolute left-1/2 top-1/2 -ml-4 -mt-4 size-8 rounded-full bg-pop motion-safe:animate-ring" />
                  <span className="relative grid size-6 place-items-center rounded-full border-2 border-ink bg-pop shadow-[2px_2px_0_0_var(--ink)]">
                    <span className="size-2 rounded-full bg-white" />
                  </span>
                  <span className="absolute left-1/2 top-full mt-1.5 -translate-x-1/2 whitespace-nowrap rounded-full border-2 border-ink bg-white px-2 py-0.5 font-display text-xs font-extrabold text-ink">
                    {t("map.you")}
                  </span>
                </div>
              );
            })()}

          {popup}
        </>
      )}

      <div
        className={twMerge(
          "absolute left-3 top-3 z-40 max-w-[calc(100%-4.5rem)]",
          full && "left-[max(0.75rem,env(safe-area-inset-left))] top-[max(0.75rem,env(safe-area-inset-top))]",
        )}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={toggleFullscreen}
          aria-pressed={full}
          className={twMerge(
            "inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-ink bg-accent px-3 py-2 text-left font-display text-sm font-extrabold leading-tight text-ink shadow-block-sm transition-transform hover:bg-white active:translate-x-[3px] active:translate-y-[3px] active:shadow-none motion-reduce:transition-none",
            focusRing,
          )}
        >
          {full ? <Shrink className="size-5 shrink-0" aria-hidden="true" /> : <Expand className="size-5 shrink-0" aria-hidden="true" />}
          {full ? t("map.exitFull") : t("map.full")}
        </button>
      </div>

      <div
        className={twMerge("absolute right-3 top-3 z-30 flex flex-col gap-2", full && "top-[max(0.75rem,env(safe-area-inset-top))]")}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {[
          [Plus, "map.zoomIn", () => zoomBy(1.6)],
          [Minus, "map.zoomOut", () => zoomBy(1 / 1.6)],
          [Maximize2, "map.fit", () => animateTo(fitView(focus.bbox, size, focus.maxScale))],
        ].map(([Icon, key, action]) => (
          <button
            key={key}
            type="button"
            onClick={action}
            className={twMerge(
              "grid size-11 place-items-center rounded-xl border-2 border-ink bg-white text-ink shadow-block-sm transition-transform hover:bg-accent active:translate-x-[3px] active:translate-y-[3px] active:shadow-none motion-reduce:transition-none",
              focusRing,
            )}
          >
            <Icon className="size-5" aria-hidden="true" />
            <span className="sr-only">{t(key)}</span>
          </button>
        ))}
      </div>

      <p
        className="pointer-events-none absolute bottom-3 left-3 z-30 -rotate-3 rounded-full border-2 border-ink bg-pop px-3.5 py-1.5 font-display text-sm font-extrabold text-on-pop shadow-block-sm"
        aria-hidden="true"
      >
        {t("map.sticker", { count: formatNumber(items.length) })}
      </p>
      {shown.length > 0 && (
        <p className="pointer-events-none absolute bottom-1 right-2 z-30 rounded bg-paper/85 px-1.5 text-[0.65rem] text-ink">{t("map.attribution")}</p>
      )}
    </div>
  );
}
