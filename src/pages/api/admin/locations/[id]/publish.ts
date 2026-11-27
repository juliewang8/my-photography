import type { APIRoute } from 'astro';
import { publishLocation, unpublishLocation } from '../../../../../lib/db';
import { bad, body, json } from '../../../../../lib/http';

/** { publish: true } makes the current draft live; { publish: false } takes it offline. */
export const POST: APIRoute = async ({ params, request, cache }) => {
  const data = await body<{ publish?: boolean }>(request);
  const location = data?.publish === false ? await unpublishLocation(params.id!) : await publishLocation(params.id!);
  if (!location) return bad('Not found', 404);
  try { await cache.invalidate({ tags: ['public'] }); } catch (e) { console.error('Cache purge failed', e); }
  return json({ location });
};
