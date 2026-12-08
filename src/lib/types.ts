export type GridPlacement = {
  /** 1-based starting column. */
  column: number;
  /** Number of columns the photo spans. Its height follows its aspect ratio. */
  columnSpan: number;
  /** Extra empty space above the photo, in grid units (0 = sits one gap below what's above). */
  offsetY?: number;
};

export type PhotoLayout = {
  desktop: GridPlacement;
};

export type Location = {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  published: boolean;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Photo = {
  id: string;
  locationId: string;
  cloudinaryPublicId: string;
  originalFilename: string;
  width: number;
  height: number;
  caption?: string | null;
  /** 'YYYY-MM' or 'YYYY-MM-DD' */
  date?: string | null;
  altText?: string | null;
  lqip?: string | null;
  uploadedAt: string;
  layout: PhotoLayout;
  order: number;
};

/** What the public site sees: a frozen copy made at publish time. */
export type PublishedLocation = {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  publishedAt: string;
  photos: Photo[];
};
