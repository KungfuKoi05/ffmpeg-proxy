// @ts-check
import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import swPrecache from "./integrations/sw-precache.mjs";

// Static output only: no server, no database, no accounts.
export default defineConfig({
  output: "static",
  trailingSlash: "ignore",
  build: { format: "directory" },
  integrations: [swPrecache()],
  vite: {
    plugins: [tailwindcss()],
    // The site imports ../shared/design-tokens.css, which sits outside site/.
    server: { fs: { allow: [".."] } },
  },
});
