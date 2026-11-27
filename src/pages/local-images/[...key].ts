import type { APIRoute } from 'astro';
import { env } from '../../lib/env';

/** Development only: serves files from the local bucket. */
export const GET: APIRoute = async ({ params }) => {
  const obj = await env.LOCAL_IMAGES?.get(params.key!);
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, {
    headers: { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable' },
  });
};
