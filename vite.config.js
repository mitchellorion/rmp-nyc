import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { placePagesPlugin } from "./src/lib/place-pages-plugin.js";

// Relative asset URLs: the built page is served from more than one base
// path (the snapmapnyc.com domain root now, project paths if it moves).
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), placePagesPlugin()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});

