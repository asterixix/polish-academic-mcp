# pamcp.pl website

Static [Astro](https://astro.build) site with [shadcn/ui](https://ui.shadcn.com) components and Tailwind 4. The Cloudflare Worker in `../` serves `dist/` as assets. Design decisions are in [DESIGN.md](DESIGN.md).

Needs Node 22.23.4 or newer (the repository pins 24 in `.node-version`).

## Layout

- `src/pages/` routes. One `.astro` file per URL, plus `sitemap.xml` and `robots.txt`.
- `src/views/` React views rendered to HTML at build time.
- `src/islands/` the only code hydrated in the browser: login, account, admin.
- `src/scripts/` small scripts for theme, copy buttons, session state and filters.
- `src/components/ui/` shadcn components. Add more with `npx shadcn@latest add <name>`.
- `src/generated/` data written by `scripts/`. Do not edit by hand.

## Commands

Build the repository root first, because the docs catalogue is read from the compiled server.

```sh
npm ci
npm run build --prefix ../..
npm run dev
```

`npm run dev` serves the site on port 5173 and proxies `/api`, `/oauth`, `/mcp` and `/.well-known` to a Worker on port 8787 (`npm run dev --prefix ..`).

```sh
npm run build
npm run lint
```

Set `PUBLIC_SITE_URL` at build time for a self-hosted instance, so shown addresses, canonical links and the sitemap match its domain.
