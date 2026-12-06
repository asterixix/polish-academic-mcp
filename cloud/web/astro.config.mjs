import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";

const worker = "http://127.0.0.1:8787";

export default defineConfig({
  // Self-hosted instances set PUBLIC_SITE_URL so shown addresses match their domain.
  site: process.env.PUBLIC_SITE_URL || "https://pamcp.pl",
  integrations: [react()],
  // `file` keeps /docs, /privacy etc. without a trailing slash; `assets` is what the Worker guards.
  build: { format: "file", assets: "assets" },
  trailingSlash: "never",
  // README on /projekt uses site tokens; the default Shiki theme fails contrast on comments.
  markdown: { syntaxHighlight: false },
  server: { port: 5173 },
  vite: {
    plugins: [tailwindcss()],
    server: {
      proxy: { "/api": worker, "/oauth": worker, "/mcp": worker, "/.well-known": worker },
      fs: { allow: [".", "../src"] },
    },
  },
});
