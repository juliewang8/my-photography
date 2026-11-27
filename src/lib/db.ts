import { env } from './env';
import type { Location, Photo, PhotoLayout, PublishedLocation } from './types';
import { latestDate } from './dates';
import { destroyImage } from './cloudinary';

const now = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();

type LocationRow = {
  id: string; slug: string; title: string; description: string | null; published: number;
  published_at: string | null; published_snapshot: string | null; created_at: string; updated_at: string;
};
type PhotoRow = {
  id: string; location_id: string; cloudinary_public_id: string; original_filename: string;
  width: number; height: number; caption: string | null; date: string | null; alt_text: string | null;
  lqip: string | null; layout: string; sort_order: number; uploaded_at: string; deleted: number;
};

const toLocation = (r: LocationRow): Location => ({
  id: r.id, slug: r.slug, title: r.title, description: r.description, published: !!r.published,
  publishedAt: r.published_at, createdAt: r.created_at, updatedAt: r.updated_at,
});

const toPhoto = (r: PhotoRow): Photo => ({
  id: r.id, locationId: r.location_id, cloudinaryPublicId: r.cloudinary_public_id,
  originalFilename: r.original_filename, width: r.width, height: r.height, caption: r.caption,
  date: r.date, altText: r.alt_text, lqip: r.lqip, uploadedAt: r.uploaded_at,
  layout: JSON.parse(r.layout) as PhotoLayout, order: r.sort_order,
});

export function slugify(s: string) {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'location';
}

const RESERVED = new Set(['admin', 'api', 'local-images', 'sitemap.xml', 'robots.txt']);

async function uniqueSlug(base: string, exceptId?: string) {
  let slug = slugify(base), n = 1;
  if (RESERVED.has(slug)) slug = `${slug}-1`;
  while (await env.DB.prepare('SELECT 1 FROM locations WHERE slug = ? AND id != ?').bind(slug, exceptId ?? '').first()) {
    slug = `${slugify(base)}-${++n}`;
  }
  return slug;
}

// ── Locations ──────────────────────────────────────────────

export async function listLocations() {
  const { results } = await env.DB.prepare(
    `SELECT l.*, (SELECT COUNT(*) FROM photos p WHERE p.location_id = l.id AND p.deleted = 0) AS photo_count,
            (SELECT MAX(date) FROM photos p WHERE p.location_id = l.id AND p.deleted = 0) AS latest
     FROM locations l ORDER BY latest IS NULL, latest DESC, l.title`,
  ).all<LocationRow & { photo_count: number; latest: string | null }>();
  return results.map((r) => ({ ...toLocation(r), photoCount: r.photo_count, latestDate: r.latest, hasDraftChanges: !!r.published && r.updated_at > (r.published_at ?? '') }));
}

export async function getLocation(id: string) {
  const r = await env.DB.prepare('SELECT * FROM locations WHERE id = ?').bind(id).first<LocationRow>();
  return r ? { ...toLocation(r), hasDraftChanges: !!r.published && r.updated_at > (r.published_at ?? '') } : null;
}

export async function createLocation(title: string) {
  const id = newId(), t = now();
  const slug = await uniqueSlug(title);
  await env.DB.prepare('INSERT INTO locations (id, slug, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, slug, title.trim(), t, t).run();
  return id;
}

export async function updateLocation(id: string, data: { title?: string; slug?: string; description?: string | null }) {
  const cur = await getLocation(id);
  if (!cur) return null;
  const title = data.title?.trim() || cur.title;
  const slug = data.slug !== undefined && data.slug !== cur.slug ? await uniqueSlug(data.slug || title, id) : cur.slug;
  const description = data.description === undefined ? cur.description : (data.description?.trim() || null);
  await env.DB.prepare('UPDATE locations SET title = ?, slug = ?, description = ?, updated_at = ? WHERE id = ?')
    .bind(title, slug, description, now(), id).run();
  return getLocation(id);
}

const touch = (locationId: string) =>
  env.DB.prepare('UPDATE locations SET updated_at = ? WHERE id = ?').bind(now(), locationId);

export async function deleteLocation(id: string) {
  const { results } = await env.DB.prepare('SELECT cloudinary_public_id FROM photos WHERE location_id = ?').bind(id).all<{ cloudinary_public_id: string }>();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM photos WHERE location_id = ?').bind(id),
    env.DB.prepare('DELETE FROM locations WHERE id = ?').bind(id),
  ]);
  await Promise.all(results.map((r) => destroyImage(r.cloudinary_public_id)));
}

// ── Photos (draft) ─────────────────────────────────────────

export async function listPhotos(locationId: string) {
  const { results } = await env.DB.prepare('SELECT * FROM photos WHERE location_id = ? AND deleted = 0 ORDER BY sort_order')
    .bind(locationId).all<PhotoRow>();
  return results.map(toPhoto);
}

export async function addPhoto(p: Omit<Photo, 'id' | 'uploadedAt' | 'order'>) {
  const id = newId();
  const max = await env.DB.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM photos WHERE location_id = ?').bind(p.locationId).first<{ m: number }>();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO photos (id, location_id, cloudinary_public_id, original_filename, width, height, caption, date, alt_text, lqip, layout, sort_order, uploaded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, p.locationId, p.cloudinaryPublicId, p.originalFilename, p.width, p.height, p.caption ?? null, p.date ?? null,
      p.altText ?? null, p.lqip ?? null, JSON.stringify(p.layout), (max?.m ?? -1) + 1, now()),
    touch(p.locationId),
  ]);
  const r = await env.DB.prepare('SELECT * FROM photos WHERE id = ?').bind(id).first<PhotoRow>();
  return toPhoto(r!);
}

/** Saves layout, order and text for every photo of a location in one go. */
export async function savePhotos(locationId: string, photos: Pick<Photo, 'id' | 'caption' | 'date' | 'altText' | 'layout' | 'order'>[]) {
  await env.DB.batch([
    ...photos.map((p) =>
      env.DB.prepare('UPDATE photos SET caption = ?, date = ?, alt_text = ?, layout = ?, sort_order = ? WHERE id = ? AND location_id = ?')
        .bind(p.caption?.trim() || null, p.date || null, p.altText?.trim() || null, JSON.stringify(p.layout), p.order, p.id, locationId),
    ),
    touch(locationId),
  ]);
}

/** Removes a photo from the draft. If it's still live, the file stays until the next publish. */
export async function deletePhoto(id: string) {
  const r = await env.DB.prepare('SELECT p.*, l.published_snapshot FROM photos p JOIN locations l ON l.id = p.location_id WHERE p.id = ?')
    .bind(id).first<PhotoRow & { published_snapshot: string | null }>();
  if (!r) return;
  const live = r.published_snapshot ? (JSON.parse(r.published_snapshot) as PublishedLocation).photos.some((p) => p.id === id) : false;
  if (live) {
    await env.DB.batch([env.DB.prepare('UPDATE photos SET deleted = 1 WHERE id = ?').bind(id), touch(r.location_id)]);
  } else {
    await env.DB.batch([env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(id), touch(r.location_id)]);
    await destroyImage(r.cloudinary_public_id);
  }
}

// ── Publishing ─────────────────────────────────────────────

export async function publishLocation(id: string) {
  const loc = await getLocation(id);
  if (!loc) return null;
  const photos = await listPhotos(id);
  const t = now();
  const snapshot: PublishedLocation = { id, slug: loc.slug, title: loc.title, description: loc.description, publishedAt: t, photos };
  const { results: removed } = await env.DB.prepare('SELECT cloudinary_public_id FROM photos WHERE location_id = ? AND deleted = 1')
    .bind(id).all<{ cloudinary_public_id: string }>();
  await env.DB.batch([
    env.DB.prepare('UPDATE locations SET published = 1, published_at = ?, updated_at = ?, published_snapshot = ? WHERE id = ?')
      .bind(t, t, JSON.stringify(snapshot), id),
    env.DB.prepare('DELETE FROM photos WHERE location_id = ? AND deleted = 1').bind(id),
  ]);
  await Promise.all(removed.map((r) => destroyImage(r.cloudinary_public_id)));
  return getLocation(id);
}

export async function unpublishLocation(id: string) {
  await env.DB.prepare('UPDATE locations SET published = 0, published_snapshot = NULL, published_at = NULL WHERE id = ?').bind(id).run();
  // Photos deleted while live can go now.
  const { results } = await env.DB.prepare('SELECT cloudinary_public_id FROM photos WHERE location_id = ? AND deleted = 1').bind(id).all<{ cloudinary_public_id: string }>();
  await env.DB.prepare('DELETE FROM photos WHERE location_id = ? AND deleted = 1').bind(id).run();
  await Promise.all(results.map((r) => destroyImage(r.cloudinary_public_id)));
  return getLocation(id);
}

// ── Public ────────────────────────────────────────────────

/** Every published location, newest first (by the latest photo date). */
export async function publishedLocations(): Promise<PublishedLocation[]> {
  const { results } = await env.DB.prepare('SELECT published_snapshot FROM locations WHERE published = 1 AND published_snapshot IS NOT NULL')
    .all<{ published_snapshot: string }>();
  const locs = results.map((r) => JSON.parse(r.published_snapshot) as PublishedLocation).filter((l) => l.photos.length > 0);
  const key = (l: PublishedLocation) => latestDate(l.photos.map((p) => p.date));
  return locs.sort((a, b) => {
    const ka = key(a), kb = key(b);
    if (ka !== kb) return !ka ? 1 : !kb ? -1 : kb.localeCompare(ka);
    return a.title.localeCompare(b.title);
  });
}
