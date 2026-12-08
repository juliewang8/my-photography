import { lqipSourceUrl } from '../lib/images';
import { UPLOAD_LIMIT_BYTES } from '../config';

export type UploadResult = { publicId: string; width: number; height: number; lqip?: string; date?: string };

type Target =
  | { mode: 'local'; url: string }
  | { mode: 'cloudinary'; url: string; fields: Record<string, string | number> };

export const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,.jpg,.jpeg,.png,.webp';

export function isImage(f: File) {
  return /^image\/(jpeg|png|webp|heic|heif)$/.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);
}

function xhrUpload(url: string, form: FormData, onProgress: (p: number) => void) {
  return new Promise<any>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let res: any = null;
      try { res = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && res) resolve(res);
      else reject(new Error(res?.error?.message ?? res?.error ?? `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Network error'));
    xhr.send(form);
  });
}

/** 16px-wide JPEG data URL used as the blurred placeholder. */
function tinyDataUrl(src: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = Math.max(1, Math.round((16 * h) / w));
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.6);
}

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

/** EXIF DateTimeOriginal ('2026:09:14 10:22:01') → '2026-09-14'. */
function exifToDate(s?: string) {
  const m = s?.match(/^(\d{4})[:-](\d{2})[:-](\d{2})/);
  return m && m[1] !== '0000' ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}

/** Reads DateTimeOriginal from a JPEG without decoding it. */
async function jpegDate(file: File): Promise<string | undefined> {
  const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return;
  let o = 2;
  while (o + 4 < v.byteLength) {
    const marker = v.getUint16(o), len = v.getUint16(o + 2);
    if (marker === 0xffe1 && v.getUint32(o + 4) === 0x45786966) {
      const t = o + 10, le = v.getUint16(t) === 0x4949;
      const u16 = (p: number) => v.getUint16(p, le), u32 = (p: number) => v.getUint32(p, le);
      const ifd = (start: number, tag: number) => {
        const n = u16(start);
        for (let i = 0; i < n; i++) { const e = start + 2 + i * 12; if (u16(e) === tag) return e; }
        return -1;
      };
      const exifPtr = ifd(t + u32(t + 4), 0x8769);
      if (exifPtr < 0) return;
      const e = ifd(t + u32(exifPtr + 8), 0x9003);
      if (e < 0) return;
      const off = t + u32(e + 8);
      let s = '';
      for (let i = 0; i < 19 && off + i < v.byteLength; i++) s += String.fromCharCode(v.getUint8(off + i));
      return exifToDate(s);
    }
    o += 2 + len;
  }
}

/** Decodes with the browser (respects EXIF rotation; Safari can also read HEIC). */
function decode(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

const toJpeg = (c: HTMLCanvasElement, q: number) =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', q));

/**
 * Re-saves a photo as a high-quality JPEG that fits under the upload limit.
 * Keeps full resolution if it can; only scales down if quality alone isn't enough.
 */
async function shrinkToFit(file: File, limit: number): Promise<File> {
  let img: HTMLImageElement;
  try { img = await decode(file); }
  catch { throw new Error(`Over ${Math.round(limit / 1048576)}MB and this browser can’t read the file to shrink it (try Safari for HEIC, or export a JPEG).`); }
  const target = limit * 0.97;
  let scale = 1;
  try {
    for (let attempt = 0; attempt < 8; attempt++) {
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      for (const q of scale === 1 ? [0.95, 0.92, 0.88] : [0.9]) {
        const blob = await toJpeg(c, q);
        if (blob.size <= target) return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
      }
      c.width = c.height = 0; // free memory before the next try
      scale *= 0.85;
    }
  } finally {
    URL.revokeObjectURL(img.src);
  }
  throw new Error('Couldn’t make this file small enough to upload.');
}

export async function uploadFile(
  original: File, cloudName: string | null, onProgress: (p: number) => void, onNote: (note: string) => void = () => {},
): Promise<UploadResult> {
  const target = (await (await fetch('/api/admin/upload-sign', { method: 'POST' })).json()) as Target;

  if (target.mode === 'cloudinary') {
    let file = original;
    if (file.size > UPLOAD_LIMIT_BYTES) {
      onNote('shrinking to fit the upload limit…');
      file = await shrinkToFit(original, UPLOAD_LIMIT_BYTES);
      onNote(`shrunk ${(original.size / 1048576).toFixed(1)}MB → ${(file.size / 1048576).toFixed(1)}MB`);
    }
    const form = new FormData();
    for (const [k, v] of Object.entries(target.fields)) form.set(k, String(v));
    form.set('file', file);
    const res = await xhrUpload(target.url, form, onProgress);
    let lqip: string | undefined;
    try {
      const img = await loadImage(lqipSourceUrl({ cloudName }, res.public_id));
      lqip = tinyDataUrl(img, img.naturalWidth, img.naturalHeight);
    } catch {}
    return {
      publicId: res.public_id, width: res.width, height: res.height, lqip,
      // The shrunk copy has no EXIF, so read the date from the original.
      date: exifToDate(res.image_metadata?.DateTimeOriginal) ?? (await jpegDate(original).catch(() => undefined)),
    };
  }

  // Local development store: the browser must be able to decode the file (no HEIC).
  const file = original;
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error('This browser can’t read this file locally (HEIC needs Cloudinary).'); }
  const lqip = tinyDataUrl(bitmap, bitmap.width, bitmap.height);
  const { width, height } = bitmap;
  bitmap.close();
  const form = new FormData();
  form.set('file', file);
  const res = await xhrUpload(target.url, form, onProgress);
  return { publicId: res.public_id, width, height, lqip, date: await jpegDate(file).catch(() => undefined) };
}
