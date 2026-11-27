import type { APIRoute } from 'astro';
import { addPhoto, getLocation } from '../../../../../lib/db';
import { bad, body, json } from '../../../../../lib/http';
import { clampPlacement } from '../../../../../lib/layout';
import { DATE_RE } from '../../../../../lib/dates';
import type { GridPlacement } from '../../../../../lib/types';

type NewPhoto = {
  publicId: string; originalFilename: string; width: number; height: number;
  lqip?: string; date?: string; placement: GridPlacement;
};

/** Called by the browser after a file has finished uploading to storage. */
export const POST: APIRoute = async ({ params, request }) => {
  if (!(await getLocation(params.id!))) return bad('Not found', 404);
  const p = await body<NewPhoto>(request);
  if (!p?.publicId || !(p.width > 0) || !(p.height > 0)) return bad('Missing image details');
  const photo = await addPhoto({
    locationId: params.id!,
    cloudinaryPublicId: p.publicId,
    originalFilename: (p.originalFilename || 'photo').slice(0, 255),
    width: Math.round(p.width),
    height: Math.round(p.height),
    lqip: p.lqip && p.lqip.length < 4000 && p.lqip.startsWith('data:image/') ? p.lqip : null,
    date: p.date && DATE_RE.test(p.date) ? p.date : null,
    layout: { desktop: clampPlacement(p.placement ?? { column: 1, columnSpan: 6 }) },
  });
  return json({ photo }, 201);
};
