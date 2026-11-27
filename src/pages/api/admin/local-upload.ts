import type { APIRoute } from 'astro';
import { env } from '../../../lib/env';
import { bad, json } from '../../../lib/http';
import { newId } from '../../../lib/db';

/** Development only: stores uploads in a local bucket until Cloudinary is configured. */
export const POST: APIRoute = async ({ request }) => {
  if (!env.LOCAL_IMAGES) return bad('Local image storage is only available in development. Configure Cloudinary.', 501);
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return bad('No file');
  const key = `${newId()}-${file.name.replace(/[^\w.-]+/g, '_')}`;
  await env.LOCAL_IMAGES.put(key, file.stream(), { httpMetadata: { contentType: file.type || 'application/octet-stream' } });
  return json({ public_id: `local:${key}` });
};
