import type { APIRoute } from 'astro';
import { deleteLocation, getLocation, listPhotos, savePhotos, updateLocation } from '../../../../lib/db';
import { bad, body, json } from '../../../../lib/http';
import { DATE_RE } from '../../../../lib/dates';
import { clampPlacement } from '../../../../lib/layout';
import type { Photo } from '../../../../lib/types';

export const GET: APIRoute = async ({ params }) => {
  const location = await getLocation(params.id!);
  if (!location) return bad('Not found', 404);
  return json({ location, photos: await listPhotos(location.id) });
};

type SaveBody = {
  location?: { title?: string; slug?: string; description?: string | null };
  photos?: Pick<Photo, 'id' | 'caption' | 'date' | 'altText' | 'layout' | 'order'>[];
};

/** Save draft: location details + every photo's layout, order and text. */
export const PUT: APIRoute = async ({ params, request }) => {
  const id = params.id!;
  if (!(await getLocation(id))) return bad('Not found', 404);
  const data = await body<SaveBody>(request);
  if (!data) return bad('Invalid body');
  if (data.photos) {
    for (const p of data.photos) {
      if (p.date && !DATE_RE.test(p.date)) return bad(`Invalid date "${p.date}" (use YYYY-MM or YYYY-MM-DD)`);
      p.layout = { desktop: clampPlacement(p.layout.desktop) };
    }
    await savePhotos(id, data.photos);
  }
  const location = data.location ? await updateLocation(id, data.location) : await getLocation(id);
  return json({ location, photos: await listPhotos(id) });
};

export const DELETE: APIRoute = async ({ params, cache }) => {
  const loc = await getLocation(params.id!);
  if (!loc) return bad('Not found', 404);
  await deleteLocation(loc.id);
  if (loc.published) await cache.invalidate({ tags: ['public'] });
  return json({ ok: true });
};
