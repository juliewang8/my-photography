import type { APIRoute } from 'astro';
import { deletePhoto } from '../../../../lib/db';
import { json } from '../../../../lib/http';

export const DELETE: APIRoute = async ({ params }) => {
  await deletePhoto(params.id!);
  return json({ ok: true });
};
