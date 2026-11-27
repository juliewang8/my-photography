import type { APIRoute } from 'astro';
import { cloudinaryConfigured } from '../../../lib/env';
import { uploadSignature } from '../../../lib/cloudinary';
import { json } from '../../../lib/http';

/** Tells the editor where to upload: straight to Cloudinary (signed), or the local dev store. */
export const POST: APIRoute = async () => {
  if (!cloudinaryConfigured()) return json({ mode: 'local', url: '/api/admin/local-upload' });
  return json({ mode: 'cloudinary', ...(await uploadSignature()) });
};
