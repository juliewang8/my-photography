import { env } from './env';
import { isLocal } from './images';

async function sha1(s: string) {
  const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Cloudinary signature: sorted params joined with &, plus the API secret, SHA-1. */
export async function sign(params: Record<string, string | number>) {
  const str = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&');
  return sha1(str + env.CLOUDINARY_API_SECRET);
}

/** Parameters the browser needs to upload directly to Cloudinary. */
export async function uploadSignature() {
  const params = { timestamp: Math.floor(Date.now() / 1000), tags: 'journal', image_metadata: 'true' };
  return {
    url: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`,
    fields: { ...params, api_key: env.CLOUDINARY_API_KEY!, signature: await sign(params) },
  };
}

/** Deletes the stored file. Local dev files are deleted from the local bucket. */
export async function destroyImage(publicId: string) {
  if (isLocal(publicId)) {
    await env.LOCAL_IMAGES?.delete(publicId.slice(6));
    return;
  }
  if (!env.CLOUDINARY_API_SECRET) return;
  const params = { public_id: publicId, timestamp: Math.floor(Date.now() / 1000) };
  const body = new FormData();
  for (const [k, v] of Object.entries(params)) body.set(k, String(v));
  body.set('api_key', env.CLOUDINARY_API_KEY!);
  body.set('signature', await sign(params));
  const res = await fetch(`https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/destroy`, { method: 'POST', body });
  if (!res.ok) console.error('Cloudinary destroy failed', publicId, await res.text());
}
