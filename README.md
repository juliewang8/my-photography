# Journal

A personal photography journal. One continuous page of locations; a private editor to upload and compose photos.

- **Public site**: Astro, server-rendered, cached at Cloudflare's edge (purged on publish). ~6 KB of plain JS, no React.
- **Admin** (`/admin`): React grid editor.
- **Images**: Cloudinary (originals kept; served resized with `f_auto,q_auto`). Until Cloudinary is configured, local dev stores uploads in a local-only bucket.
- **Data**: Cloudflare D1 (SQLite) — locations, photo metadata, layout, captions, publish state.

## Run locally

```bash
npm install
cp .dev.vars.example .dev.vars   # set ADMIN_PASSWORD and ADMIN_AUTH_SECRET
npm run db:migrate:local
npm run dev
```

Open http://localhost:4321/admin.

## How layout works

Each photo has a **starting column and a width** on a 12-column grid. Its height always follows its own proportions (never cropped). Photos are placed in order, each dropping down until it sits one fixed gap below whatever is already in its columns, so nothing overlaps and the vertical gap is constant. The whole composition scales with the window, so editor and public page always match.

Gutter/gap size: `GRID.gutter` in `src/config.ts`.

Mobile: photos stack in a single column in reading order (top-to-bottom, left-to-right).

## Publishing model

Edits are drafts. **Save** stores the draft; **Publish** freezes a copy that the public site reads. Photos deleted from a published location stay live (and in Cloudinary) until the next publish.

Locations are ordered newest first by their latest photo date. Photo dates are read from EXIF on upload when available.

## Deploy (Cloudflare)

> Note: the current Astro Cloudflare adapter targets **Cloudflare Workers** (with static assets), which is Cloudflare's successor to Pages. Workers Builds gives the same `git push → production` flow.

1. Create the database and paste its id into `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create journal
   npm run db:migrate:remote
   ```
2. Set secrets:
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put ADMIN_AUTH_SECRET
   npx wrangler secret put CLOUDINARY_API_SECRET
   ```
   And plain variables (dashboard → Worker → Settings → Variables): `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `SITE_URL`.
3. In the Cloudflare dashboard: Workers & Pages → Create → Import a repository. Build command `npm run build`, deploy command `npx wrangler deploy`. Every push to `main` deploys.

`DATABASE_URL` isn't needed: D1 is attached to the Worker directly via the `DB` binding.

## Environment variables

| Name | Where | Purpose |
| --- | --- | --- |
| `ADMIN_PASSWORD` | secret | Admin login |
| `ADMIN_AUTH_SECRET` | secret | Signs the admin session cookie (32+ chars) |
| `CLOUDINARY_CLOUD_NAME` | var | |
| `CLOUDINARY_API_KEY` | var | |
| `CLOUDINARY_API_SECRET` | secret | Signs uploads/deletes server-side; never sent to the browser |
| `SITE_URL` | var | Canonical URLs, Open Graph, sitemap |
