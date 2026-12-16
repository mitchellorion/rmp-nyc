import { AREAS } from "@/lib/geo.js";

// The page address holds the search, so a link reopens the same view: ?borough=Brooklyn&near=11201
// (borough is any area: a borough, a region such as "Western NY", or "NYC" for all five boroughs).
// ?area= is a county, city, or neighborhood slug from a landing page. ?embed=map is the map-only frame.
export function readUrl() {
  const params = new URLSearchParams(window.location.search);
  const borough = params.get("borough");
  return {
    borough: AREAS.includes(borough) || borough === "NYC" ? borough : "All",
    near: (params.get("near") ?? "").slice(0, 120),
    area: (params.get("area") ?? "").slice(0, 80),
    embed: params.get("embed") === "map",
  };
}

export function writeUrl({ borough, near, area }) {
  const params = new URLSearchParams(window.location.search);
  if (borough && borough !== "All") params.set("borough", borough);
  else params.delete("borough");
  if (near) params.set("near", near);
  else params.delete("near");
  if (area) params.set("area", area);
  else params.delete("area");
  const query = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
}
