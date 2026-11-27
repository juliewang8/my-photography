/**
 * Image URLs. Cloudinary in production; a local dev store until Cloudinary
 * is configured (ids prefixed with "local:").
 */
const WIDTHS = [320, 480, 640, 800, 1024, 1280, 1600, 2000, 2560];

export type ImageEnv = { cloudName?: string | null };

export function isLocal(publicId: string) {
  return publicId.startsWith('local:');
}

export function imageUrl(env: ImageEnv, publicId: string, width?: number, extra = '') {
  if (isLocal(publicId)) return `/local-images/${encodeURIComponent(publicId.slice(6))}`;
  const t = ['f_auto', 'q_auto', width ? `c_limit,w_${width}` : '', extra].filter(Boolean).join(',');
  return `https://res.cloudinary.com/${env.cloudName}/image/upload/${t}/${publicId.split('/').map(encodeURIComponent).join('/')}`;
}

/** srcset capped at the original's width, so we never upscale. */
export function srcset(env: ImageEnv, publicId: string, originalWidth: number, max = 2560) {
  if (isLocal(publicId)) return undefined;
  const ws = WIDTHS.filter((w) => w < originalWidth && w <= max);
  ws.push(Math.min(originalWidth, max));
  return [...new Set(ws)].map((w) => `${imageUrl(env, publicId, w)} ${w}w`).join(', ');
}

/** 1200×630 crop for Open Graph (the only place an image is ever cropped). */
export function ogImageUrl(env: ImageEnv, publicId: string) {
  if (isLocal(publicId)) return imageUrl(env, publicId);
  return imageUrl(env, publicId, undefined, 'c_fill,g_auto,w_1200,h_630');
}

/** Tiny blurred version, used to make the inline placeholder at upload time. */
export function lqipSourceUrl(env: ImageEnv, publicId: string) {
  if (isLocal(publicId)) return imageUrl(env, publicId);
  return `https://res.cloudinary.com/${env.cloudName}/image/upload/w_24,q_40,f_jpg/${publicId}`;
}
