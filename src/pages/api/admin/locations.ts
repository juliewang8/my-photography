import type { APIRoute } from 'astro';
import { createLocation } from '../../../lib/db';
import { bad, body, json } from '../../../lib/http';

export const POST: APIRoute = async ({ request }) => {
  const data = await body<{ title?: string }>(request);
  if (!data?.title?.trim()) return bad('Title is required');
  return json({ id: await createLocation(data.title) }, 201);
};
