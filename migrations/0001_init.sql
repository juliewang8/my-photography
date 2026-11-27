CREATE TABLE locations (
  id                 TEXT PRIMARY KEY,
  slug               TEXT NOT NULL UNIQUE,
  title              TEXT NOT NULL,
  description        TEXT,
  published          INTEGER NOT NULL DEFAULT 0,
  published_at       TEXT,
  -- Frozen copy of the location + photos as last published. The public site reads only this.
  published_snapshot TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

CREATE TABLE photos (
  id                   TEXT PRIMARY KEY,
  location_id          TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  cloudinary_public_id TEXT NOT NULL,
  original_filename    TEXT NOT NULL,
  width                INTEGER NOT NULL,
  height               INTEGER NOT NULL,
  caption              TEXT,
  date                 TEXT,           -- 'YYYY-MM' or 'YYYY-MM-DD'
  alt_text             TEXT,
  lqip                 TEXT,           -- tiny base64 placeholder
  layout               TEXT NOT NULL,  -- JSON: { desktop: { column, columnSpan } }
  sort_order           INTEGER NOT NULL,
  uploaded_at          TEXT NOT NULL,
  deleted              INTEGER NOT NULL DEFAULT 0  -- removed in draft, still live until next publish
);

CREATE INDEX photos_location ON photos(location_id, sort_order);
