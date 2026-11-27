import { env as cfEnv } from 'cloudflare:workers';

export type AppEnv = {
  DB: D1Database;
  LOCAL_IMAGES?: R2Bucket;
  ADMIN_PASSWORD?: string;
  ADMIN_AUTH_SECRET?: string;
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  SITE_URL?: string;
};

export const env = cfEnv as unknown as AppEnv;

export const cloudinaryConfigured = () =>
  !!(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);

export const imageEnv = () => ({ cloudName: env.CLOUDINARY_CLOUD_NAME });

export const siteUrl = (fallback: URL) => (env.SITE_URL || fallback.origin).replace(/\/$/, '');
