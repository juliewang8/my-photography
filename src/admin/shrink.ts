/**
 * Makes a photo fit under the upload limit while keeping its colour exactly.
 *
 * JPEGs (the usual case): decoded and re-encoded with MozJPEG (a better JPEG
 * encoder than the browser's), without any colour conversion, and the
 * original's colour profile (ICC) and EXIF metadata are copied back in.
 * The pixels and colours are the same as the original; only the compression changes.
 * Resolution is reduced only if high-quality re-encoding alone isn't enough.
 *
 * Other formats (PNG, WebP, HEIC in Safari): drawn in the Display P3 colour
 * space and saved as a JPEG tagged P3, so wide-colour photos stay wide-colour.
 *
 * Loaded only when a file is actually too large (the encoder is ~250KB).
 */
import decodeJpeg from '@jsquash/jpeg/decode';
import encodeJpeg from '@jsquash/jpeg/encode';

const QUALITIES = [94, 90, 86];
const MAX_TRIES = 8;

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8;

/** APP1 (EXIF, XMP) and APP2 (ICC profile) segments, copied byte-for-byte. */
function metadataSegments(b: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  let o = 2;
  while (o + 4 <= b.length && b[o] === 0xff) {
    const marker = b[o + 1];
    if (marker === 0xda || marker === 0xd9) break; // image data starts
    const len = (b[o + 2] << 8) | b[o + 3];
    if (marker === 0xe1 || marker === 0xe2) out.push(b.subarray(o, o + 2 + len));
    o += 2 + len;
  }
  return out;
}

/** Replaces the encoder's header segments (JFIF) with the original's metadata. */
function withMetadata(encoded: Uint8Array, meta: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let o = 2;
  while (o + 4 <= encoded.length && encoded[o] === 0xff && encoded[o + 1] >= 0xe0 && encoded[o + 1] <= 0xef) {
    o += 2 + ((encoded[o + 2] << 8) | encoded[o + 3]);
  }
  const size = 2 + meta.reduce((n, m) => n + m.length, 0) + (encoded.length - o);
  const out = new Uint8Array(size);
  out.set([0xff, 0xd8]);
  let p = 2;
  for (const m of meta) { out.set(m, p); p += m.length; }
  out.set(encoded.subarray(o), p);
  return out;
}

/** Scales raw pixels without any colour conversion (sRGB canvas in, sRGB canvas out). */
function scaleImageData(src: ImageData, scale: number): ImageData {
  const a = document.createElement('canvas');
  a.width = src.width; a.height = src.height;
  a.getContext('2d')!.putImageData(src, 0, 0);
  const b = document.createElement('canvas');
  b.width = Math.round(src.width * scale); b.height = Math.round(src.height * scale);
  const ctx = b.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(a, 0, 0, b.width, b.height);
  a.width = a.height = 0;
  const out = ctx.getImageData(0, 0, b.width, b.height);
  b.width = b.height = 0;
  return out;
}

async function shrinkJpeg(bytes: Uint8Array, name: string, target: number): Promise<File> {
  const meta = metadataSegments(bytes);
  // preserveOrientation: false → raw pixels as stored; the copied EXIF keeps the rotation tag.
  const pixels = await decodeJpeg(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { preserveOrientation: false });
  let scale = 1;
  for (let t = 0; t < MAX_TRIES; t++) {
    const data = scale === 1 ? pixels : scaleImageData(pixels, scale);
    for (const quality of scale === 1 ? QUALITIES : [QUALITIES[1]]) {
      const encoded = new Uint8Array(await encodeJpeg(data, { quality }));
      const out = withMetadata(encoded, meta);
      if (out.length <= target) return new File([out], name, { type: 'image/jpeg' });
    }
    scale *= 0.85;
  }
  throw new Error('Couldn’t make this file small enough to upload.');
}

/** Non-JPEG fallback: browser decode into a Display P3 canvas, JPEG tagged P3. */
async function shrinkOther(file: File, target: number): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('decode'));
      i.src = url;
    }).catch(() => { throw new Error('This browser can’t read the file to shrink it (try Safari for HEIC, or export a JPEG).'); });
    let scale = 1;
    for (let t = 0; t < MAX_TRIES; t++) {
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      const ctx = c.getContext('2d', { colorSpace: 'display-p3' })!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      for (const q of scale === 1 ? [0.95, 0.92, 0.88] : [0.92]) {
        const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', q));
        if (blob && blob.size <= target) return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
      }
      c.width = c.height = 0;
      scale *= 0.85;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  throw new Error('Couldn’t make this file small enough to upload.');
}

// Shrinking a 24MP photo needs a few hundred MB of memory, so do one at a time.
let queue: Promise<unknown> = Promise.resolve();

export function shrinkToFit(file: File, limit: number, onStart?: () => void): Promise<File> {
  const run = queue.then(() => { onStart?.(); return shrink(file, limit); });
  queue = run.catch(() => {});
  return run;
}

async function shrink(file: File, limit: number): Promise<File> {
  const target = Math.floor(limit * 0.98);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isJpeg(bytes)) {
    try {
      return await shrinkJpeg(bytes, file.name, target);
    } catch (e) {
      if ((e as Error).message.startsWith('Couldn’t')) throw e;
      // Unusual JPEG the decoder can't read (e.g. CMYK): fall through to the browser path.
    }
  }
  return shrinkOther(file, target);
}
