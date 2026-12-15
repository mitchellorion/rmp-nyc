import { readFileSync, statSync } from "node:fs";
import { renderSite } from "./place-html.js";

const restaurantsPath = new URL("../data/restaurants.json", import.meta.url);

// Static county and city pages, the sitemap, and robots.txt, written at build
// time from restaurants.json so they stay in step with the list.
export function placePagesPlugin() {
  let cache = null;
  let cachedMtime = 0;

  const site = () => {
    const mtime = statSync(restaurantsPath).mtimeMs;
    if (!cache || mtime !== cachedMtime) {
      cache = renderSite(JSON.parse(readFileSync(restaurantsPath, "utf8")));
      cachedMtime = mtime;
    }
    return cache;
  };

  const send = (res, body, type) => {
    res.statusCode = 200;
    res.setHeader("Content-Type", type);
    res.end(body);
  };

  const pageFor = (urlPath) => {
    const path = decodeURIComponent(urlPath.split("?")[0]);
    const withSlash = path.endsWith("/") ? path : `${path}/`;
    return site().byPath.get(withSlash) ?? null;
  };

  return {
    name: "place-pages",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
        if (path === "/sitemap.xml") return send(res, site().sitemap, "application/xml; charset=utf-8");
        if (path === "/robots.txt") return send(res, site().robots, "text/plain; charset=utf-8");
        const page = pageFor(path);
        if (!page) return next();
        if (!path.endsWith("/")) {
          res.statusCode = 302;
          res.setHeader("Location", `${path}/${req.url.includes("?") ? `?${req.url.split("?")[1]}` : ""}`);
          res.end();
          return;
        }
        return send(res, page.html, "text/html; charset=utf-8");
      });
    },
    generateBundle() {
      const rendered = site();
      for (const page of rendered.pages) {
        const fileName = `${page.path.slice(1)}index.html`;
        this.emitFile({ type: "asset", fileName, source: page.html });
      }
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: rendered.sitemap });
      this.emitFile({ type: "asset", fileName: "robots.txt", source: rendered.robots });
    },
  };
}
