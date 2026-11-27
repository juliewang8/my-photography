import type { APIRoute } from 'astro';
import { siteUrl } from '../lib/env';

export const GET: APIRoute = ({ url }) =>
  new Response(`User-agent: *\nDisallow: /admin\nDisallow: /api\n\nSitemap: ${siteUrl(url)}/sitemap.xml\n`, {
    headers: { 'Content-Type': 'text/plain' },
  });
