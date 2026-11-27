import type { APIRoute } from 'astro';
import { publishedLocations } from '../lib/db';
import { siteUrl } from '../lib/env';

export const GET: APIRoute = async ({ url, cache }) => {
  cache.set({ maxAge: 600, tags: ['public'] });
  const base = siteUrl(url);
  const locs = await publishedLocations();
  const entries = [`${base}/`, ...locs.map((l) => `${base}/${l.slug}`)];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map((loc, i) => `  <url><loc>${loc}</loc>${i > 0 ? `<lastmod>${locs[i - 1].publishedAt.slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}
</urlset>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
};
