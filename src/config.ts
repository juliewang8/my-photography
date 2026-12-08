/** Site-wide settings. Change freely. */
export const SITE = {
  /** Used in the browser tab, Open Graph and as the fallback page title. */
  title: 'Photographs',
  description: 'A visual journal.',
};

/**
 * The photo grid. All values are in "units" where the width of the photo
 * area is 100, so the whole composition scales with the browser window and
 * the editor and public page always match exactly.
 */
export const GRID = {
  columns: 12,
  /** Horizontal gutter between columns, and the fixed vertical gap between photos. */
  gutter: 2.4,
};

/** Below this width the site switches to the mobile (single column) layout. */
export const MOBILE_MAX_WIDTH = 760;

/**
 * Largest file Cloudinary accepts on your plan (free plan: 10MB).
 * Bigger photos are recompressed in the browser to fit, keeping their colour
 * profile, metadata and (where possible) full resolution.
 * Raise this if you upgrade Cloudinary, and big files will upload untouched.
 */
export const UPLOAD_LIMIT_BYTES = 10 * 1024 * 1024;
