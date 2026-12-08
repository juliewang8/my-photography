import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GridPlacement, Location, Photo } from '../lib/types';
import { COL, clampPlacement, leftOf, pack, settle, u, widthOf } from '../lib/layout';
import { GRID } from '../config';
import { imageUrl, srcset } from '../lib/images';
import { DATE_RE } from '../lib/dates';
import { ACCEPT, isImage, uploadFile } from './upload';

type Loc = Location & { hasDraftChanges?: boolean };
type Props = { initialLocation: Loc; initialPhotos: Photo[]; cloudName: string | null; cloudinary: boolean };
type Upload = { key: string; name: string; progress: number; error?: string; note?: string };
type Drag = {
  id: string;
  mode: 'move' | 'left' | 'right';
  pointerId: number;
  startX: number; startY: number;
  /** Pointer offset inside the photo, in units. */
  offX: number; offY: number;
  /** Current pointer position in units, relative to the canvas. */
  x: number; y: number;
  moved: boolean;
};

const STEP = COL + GRID.gutter;
/** Distance (in units) within which a dragged photo snaps to the top or to another photo's top edge. */
const SNAP = 1.5;
const CONCURRENCY = 3;

async function api(url: string, method: string, data?: unknown): Promise<any> {
  const res = await fetch(url, {
    method,
    headers: data ? { 'Content-Type': 'application/json' } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  const json: any = await res.json().catch(() => ({}));
  if (res.status === 401) location.href = '/admin/login';
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json;
}

export default function Editor({ initialLocation, initialPhotos, cloudName, cloudinary }: Props) {
  const [loc, setLoc] = useState<Loc>(initialLocation);
  const [meta, setMeta] = useState({ title: loc.title, slug: loc.slug, description: loc.description ?? '' });
  const [photos, setPhotos] = useState<Photo[]>(initialPhotos);
  const [selected, setSelected] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dropping, setDropping] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const env = { cloudName };

  const change = useCallback((fn: (ps: Photo[]) => Photo[]) => { setPhotos(fn); setDirty(true); }, []);
  const sel = photos.find((p) => p.id === selected) ?? null;

  // ── Layout (with the drag applied live) ─────────────────
  // Where every photo currently sits; other photos try to stay put while one is edited.
  const current = useMemo(() => new Map(pack(photos.map(packable)).boxes.map((b) => [b.id, b.y])), [photos]);

  const arranged = useMemo(() => {
    if (!drag || !drag.moved) return photos;
    const i = photos.findIndex((p) => p.id === drag.id);
    const p = photos[i];
    const cur = p.layout.desktop;
    if (drag.mode === 'right') {
      const span = Math.round((drag.x - leftOf(cur.column) + GRID.gutter) / STEP);
      return keepInPlace(photos.map((q) => (q.id === p.id ? withPlacement(q, { ...cur, columnSpan: Math.max(1, Math.min(GRID.columns - cur.column + 1, span)) }) : q)), current);
    }
    if (drag.mode === 'left') {
      const right = cur.column + cur.columnSpan - 1;
      const col = Math.max(1, Math.min(right, Math.round(drag.x / STEP) + 1));
      return keepInPlace(photos.map((q) => (q.id === p.id ? withPlacement(q, { ...cur, column: col, columnSpan: right - col + 1 }) : q)), current);
    }
    // Move: column from the ghost's left edge, order and height from its top edge.
    const gx = drag.x - drag.offX, gy = drag.y - drag.offY;
    const placement = clampPlacement({ column: Math.round(gx / STEP) + 1, columnSpan: cur.columnSpan });
    const others = photos.filter((q) => q.id !== p.id);
    let at = others.findIndex((q) => current.get(q.id)! >= gy);
    if (at < 0) at = others.length;
    const order = [...others.slice(0, at), withPlacement(p, placement), ...others.slice(at)];
    // The lowest it can go without overlapping what's above it.
    const targets = new Map(current);
    targets.set(p.id, gy);
    const base = settle(order.map(packable), targets).find((r) => r.id === p.id)!.base;
    // It stays where you drop it, snapping to that top position or level with another photo's top.
    let y = Math.max(base, gy);
    const near = [base, ...others.map((q) => current.get(q.id)!).filter((t) => t >= base)].find((t) => Math.abs(t - y) < SNAP);
    if (near !== undefined) y = near;
    targets.set(p.id, y);
    return keepInPlace(order, targets);
  }, [photos, drag]);

  const { boxes, height } = useMemo(() => pack(arranged.map(packable)), [arranged]);
  const boxById = useMemo(() => new Map(boxes.map((b) => [b.id, b])), [boxes]);

  // ── Pointer interactions ────────────────────────────────
  const unitsAt = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const k = 100 / r.width;
    return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
  };

  const onPointerDown = (e: React.PointerEvent, id: string, mode: Drag['mode']) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = unitsAt(e);
    const b = boxById.get(id)!;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setSelected(id);
    setDrag({ id, mode, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, offX: pt.x - b.x, offY: pt.y - b.y, x: pt.x, y: pt.y, moved: false });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const moved = drag.moved || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4;
    setDrag({ ...drag, ...unitsAt(e), moved });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (drag.moved) change(() => arranged);
    setDrag(null);
  };

  // ── Uploads ─────────────────────────────────────────────
  const queue = useRef<{ file: File; key: string }[]>([]);
  const running = useRef(0);
  const count = useRef(photos.length);
  useEffect(() => { count.current = photos.length; }, [photos.length]);

  const pump = useCallback(() => {
    while (running.current < CONCURRENCY && queue.current.length) {
      const { file, key } = queue.current.shift()!;
      running.current++;
      const set = (patch: Partial<Upload>) => setUploads((us) => us.map((x) => (x.key === key ? { ...x, ...patch } : x)));
      (async () => {
        try {
          const r = await uploadFile(file, cloudName, (progress) => set({ progress }), (note) => set({ note }));
          // New photos land two-up at the bottom; arrange from there.
          const placement: GridPlacement = count.current++ % 2 === 0 ? { column: 1, columnSpan: 6 } : { column: 7, columnSpan: 6 };
          const { photo } = await api(`/api/admin/locations/${loc.id}/photos`, 'POST', {
            publicId: r.publicId, originalFilename: file.name, width: r.width, height: r.height, lqip: r.lqip, date: r.date, placement,
          });
          setPhotos((ps) => [...ps, photo]);
          setUploads((us) => us.filter((x) => x.key !== key));
        } catch (err) {
          set({ error: (err as Error).message });
        } finally {
          running.current--;
          pump();
        }
      })();
    }
  }, [cloudName, loc.id]);

  const addFiles = useCallback((files: FileList | File[]) => {
    const list = [...files];
    const ok = list.filter(isImage);
    const items = ok.map((file) => ({ file, key: crypto.randomUUID() }));
    setUploads((us) => [
      ...us,
      ...items.map(({ file, key }) => ({ key, name: file.name, progress: 0 })),
      ...list.filter((f) => !isImage(f)).map((f) => ({ key: crypto.randomUUID(), name: f.name, progress: 0, error: 'Not a supported image (JPEG, PNG, WebP, HEIC).' })),
    ]);
    queue.current.push(...items);
    pump();
  }, [pump]);

  // Drop files anywhere on the page.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setDropping(true); } };
    const leave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setDropping(false); } };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDropping(false);
      if (e.dataTransfer?.files.length) addFiles(e.dataTransfer.files);
    };
    addEventListener('dragenter', enter);
    addEventListener('dragleave', leave);
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    return () => { removeEventListener('dragenter', enter); removeEventListener('dragleave', leave); removeEventListener('dragover', over); removeEventListener('drop', drop); };
  }, [addFiles]);

  // ── Save / publish ──────────────────────────────────────
  const invalidDate = photos.find((p) => p.date && !DATE_RE.test(p.date));

  const save = useCallback(async () => {
    if (invalidDate) { setSelected(invalidDate.id); setStatus('Fix the date first (YYYY-MM or YYYY-MM-DD).'); return false; }
    setBusy(true);
    setStatus('Saving…');
    try {
      const res = await api(`/api/admin/locations/${loc.id}`, 'PUT', {
        location: meta,
        photos: photos.map((p, order) => ({ id: p.id, caption: p.caption, date: p.date, altText: p.altText, layout: p.layout, order })),
      });
      setLoc(res.location);
      setMeta({ title: res.location.title, slug: res.location.slug, description: res.location.description ?? '' });
      setDirty(false);
      setStatus('Saved.');
      return true;
    } catch (err) {
      setStatus((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, [loc.id, meta, photos, invalidDate]);

  const publish = async (on: boolean) => {
    if (on && !(await save())) return;
    setBusy(true);
    try {
      const { location } = await api(`/api/admin/locations/${loc.id}/publish`, 'POST', { publish: on });
      setLoc(location);
      setStatus(on ? 'Published.' : 'Unpublished.');
    } catch (err) {
      setStatus((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const removePhoto = async (id: string) => {
    if (!confirm('Delete this photo?')) return;
    try {
      await api(`/api/admin/photos/${id}`, 'DELETE');
      change((ps) => keepInPlace(ps.filter((p) => p.id !== id), current));
      setLoc((l) => ({ ...l, hasDraftChanges: l.published }));
      setSelected(null);
    } catch (err) {
      setStatus((err as Error).message);
    }
  };

  const removeLocation = async () => {
    if (!confirm(`Delete “${loc.title}” and all ${photos.length} photos? This can’t be undone.`)) return;
    await api(`/api/admin/locations/${loc.id}`, 'DELETE');
    location.href = '/admin';
  };

  // ── Keyboard ────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); return; }
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if (!selected) return;
      const p = photos.find((q) => q.id === selected);
      if (!p) return;
      const { column, columnSpan, offsetY = 0 } = p.layout.desktop;
      const set = (pl: GridPlacement) => place(p.id, pl);
      const move = (d: number) => change((ps) => {
        const i = ps.indexOf(p), j = i + d;
        if (j < 0 || j >= ps.length) return ps;
        const next = [...ps];
        [next[i], next[j]] = [next[j], next[i]];
        return next;
      });
      const k = e.key;
      if (k === 'Escape') setSelected(null);
      else if (k === 'Delete' || k === 'Backspace') removePhoto(p.id);
      else if (k === 'ArrowLeft' && e.shiftKey) set({ column, columnSpan: columnSpan - 1, offsetY });
      else if (k === 'ArrowRight' && e.shiftKey) set({ column, columnSpan: Math.min(columnSpan + 1, GRID.columns - column + 1), offsetY });
      else if (k === 'ArrowLeft') set({ column: column - 1, columnSpan, offsetY });
      else if (k === 'ArrowRight') set({ column: column + 1, columnSpan, offsetY });
      else if (k === 'ArrowUp' && e.altKey) set({ column, columnSpan, offsetY: Math.max(0, offsetY - GRID.gutter) });
      else if (k === 'ArrowDown' && e.altKey) set({ column, columnSpan, offsetY: offsetY + GRID.gutter });
      else if (k === 'ArrowUp') move(-1);
      else if (k === 'ArrowDown') move(1);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty || uploads.some((u) => !u.error)) e.preventDefault(); };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty, uploads]);

  /** Changes one photo's placement; every other photo stays where it is unless it would overlap. */
  const place = (id: string, pl: GridPlacement) => change((ps) => {
    const next = ps.map((q) => (q.id === id ? withPlacement(q, clampPlacement(pl)) : q));
    const targets = new Map(current);
    targets.delete(id);
    return keepInPlace(next, targets);
  });

  const editPhoto = (id: string, patch: Partial<Photo>) => change((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const editMeta = (patch: Partial<typeof meta>) => { setMeta((m) => ({ ...m, ...patch })); setDirty(true); };

  const state = !loc.published ? 'Draft — not published' : dirty || loc.hasDraftChanges ? 'Published — draft has changes' : 'Published';
  const dragBox = drag?.moved && drag.mode === 'move' ? boxById.get(drag.id) : null;

  return (
    <div className="editor">
      <header className="bar">
        <span><a href="/admin">← Locations</a></span>
        <span className="muted">{state}{dirty ? ' · unsaved' : ''}{status ? ` · ${status}` : ''}</span>
        <span className="actions">
          {loc.published && <a href={`/${loc.slug}`} target="_blank">View ↗</a>}
          <button onClick={save} disabled={busy || !dirty}>Save</button>
          <button onClick={() => publish(true)} disabled={busy || photos.length === 0}>{loc.published ? 'Publish changes' : 'Publish'}</button>
          {loc.published && <button className="link" onClick={() => publish(false)} disabled={busy}>Unpublish</button>}
        </span>
      </header>

      <div className="editor-body">
        <aside className="panel">
          <section>
            <label>Title<input value={meta.title} onChange={(e) => editMeta({ title: e.target.value })} /></label>
            <label>URL<span className="slug">/<input value={meta.slug} onChange={(e) => editMeta({ slug: e.target.value })} /></span></label>
            <label>Description <span className="muted">(optional)</span><textarea rows={3} value={meta.description} onChange={(e) => editMeta({ description: e.target.value })} /></label>
          </section>

          {sel ? (
            <section className="photo-fields">
              <p className="muted">{sel.originalFilename} · {sel.width}×{sel.height}</p>
              <label>Caption<textarea rows={3} value={sel.caption ?? ''} onChange={(e) => editPhoto(sel.id, { caption: e.target.value })} placeholder="Shown on hover and in the viewer" /></label>
              <label>
                Date <span className="muted">(YYYY-MM, day optional)</span>
                <input value={sel.date ?? ''} onChange={(e) => editPhoto(sel.id, { date: e.target.value.trim() })} placeholder="2026-09 or 2026-09-14" aria-invalid={!!sel.date && !DATE_RE.test(sel.date)} />
                {sel.date && !DATE_RE.test(sel.date) && <span className="error">Use YYYY-MM or YYYY-MM-DD</span>}
              </label>
              <label>Alt text<textarea rows={2} value={sel.altText ?? ''} onChange={(e) => editPhoto(sel.id, { altText: e.target.value })} placeholder="Describe the photo for screen readers" /></label>
              <p className="muted">
                Columns {sel.layout.desktop.column}–{sel.layout.desktop.column + sel.layout.desktop.columnSpan - 1} of {GRID.columns}
                {sel.layout.desktop.offsetY ? <> · lowered <button className="link" onClick={() => place(sel.id, { column: sel.layout.desktop.column, columnSpan: sel.layout.desktop.columnSpan })}>move up</button></> : null}
              </p>
              <p><button className="link danger" onClick={() => removePhoto(sel.id)}>Delete photo</button></p>
              <p className="muted small">Drag to move — photos stay where you drop them, and snap to the top or to other photos’ top edges. Drag the edges to resize.<br />Keys: ←/→ move · shift+←/→ resize · alt+↑/↓ raise/lower · ↑/↓ reorder · delete · esc</p>
            </section>
          ) : (
            <section><p className="muted">Select a photo to edit its caption, date and alt text.</p></section>
          )}

          <section><button className="link danger" onClick={removeLocation}>Delete location</button></section>
        </aside>

        <main>
          <div className="dropzone" onClick={() => fileRef.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileRef.current?.click()}>
            Drop photos anywhere on this page, or click to choose files
            {!cloudinary && <span className="muted"> · local storage (Cloudinary not configured)</span>}
            <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }} />
          </div>

          {uploads.length > 0 && (
            <ul className="uploads">
              {uploads.map((up) => (
                <li key={up.key}>
                  <span className="name">{up.name}</span>
                  {up.error ? (
                    <><span className="error">{up.error}</span> <button className="link" onClick={() => setUploads((us) => us.filter((x) => x.key !== up.key))}>dismiss</button></>
                  ) : (
                    <><progress value={up.progress} max={1} />{up.note && <span className="muted">{up.note}</span>}</>
                  )}
                </li>
              ))}
            </ul>
          )}

          <div className="photos">
            <div
              ref={canvasRef}
              className={`canvas editing${drag?.moved ? ' dragging' : ''}`}
              style={{ ['--h' as string]: u(height + 60) }}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => setDrag(null)}
              onPointerDown={(e) => { if (e.target === e.currentTarget) setSelected(null); }}
            >
              {Array.from({ length: GRID.columns }, (_, c) => (
                <div key={c} className="guide" style={{ ['--x' as string]: u(leftOf(c + 1)), ['--w' as string]: u(COL) }} />
              ))}
              {arranged.map((p) => {
                const b = boxById.get(p.id)!;
                const isDragged = dragBox && drag!.id === p.id;
                return (
                  <div
                    key={p.id}
                    className={`photo${selected === p.id ? ' selected' : ''}${isDragged ? ' placeholder' : ''}`}
                    style={{ ['--x' as string]: u(b.x), ['--y' as string]: u(b.y), ['--w' as string]: u(b.w), aspectRatio: `${p.width}/${p.height}` }}
                    onPointerDown={(e) => onPointerDown(e, p.id, 'move')}
                  >
                    <Thumb p={p} env={env} w={b.w} />
                    {!p.caption && <span className="flag" title="No caption">·</span>}
                    <span className="handle left" onPointerDown={(e) => onPointerDown(e, p.id, 'left')} />
                    <span className="handle right" onPointerDown={(e) => onPointerDown(e, p.id, 'right')} />
                  </div>
                );
              })}
              {dragBox && (() => {
                const p = photos.find((q) => q.id === drag!.id)!;
                return (
                  <div
                    className="photo ghost"
                    style={{ ['--x' as string]: u(drag!.x - drag!.offX), ['--y' as string]: u(drag!.y - drag!.offY), ['--w' as string]: u(widthOf(p.layout.desktop.columnSpan)), aspectRatio: `${p.width}/${p.height}` }}
                  >
                    <Thumb p={p} env={env} w={widthOf(p.layout.desktop.columnSpan)} />
                  </div>
                );
              })()}
            </div>
          </div>
          {photos.length === 0 && uploads.length === 0 && <p className="muted empty">No photos yet.</p>}
        </main>
      </div>

      {dropping && <div className="drop-overlay">Drop to upload to {loc.title}</div>}
    </div>
  );
}

function Thumb({ p, env, w }: { p: Photo; env: { cloudName: string | null }; w: number }) {
  return (
    <img
      src={imageUrl(env, p.cloudinaryPublicId, 800)}
      srcSet={srcset(env, p.cloudinaryPublicId, p.width, 1600)}
      sizes={`${Math.ceil(w * 0.75)}vw`}
      width={p.width}
      height={p.height}
      alt={p.altText ?? ''}
      draggable={false}
      loading="lazy"
      style={p.lqip ? { backgroundImage: `url(${p.lqip})`, backgroundSize: 'cover' } : undefined}
    />
  );
}

/** Re-derives everyone's extra space so each photo stays at its target height where possible. */
function keepInPlace(photos: Photo[], targets: Map<string, number>): Photo[] {
  const placed = new Map(settle(photos.map(packable), targets).map((r) => [r.id, r.placement]));
  return photos.map((p) => withPlacement(p, placed.get(p.id)!));
}

const packable = (p: Photo) => ({ id: p.id, width: p.width, height: p.height, placement: p.layout.desktop });
const withPlacement = (p: Photo, desktop: GridPlacement): Photo => ({ ...p, layout: { ...p.layout, desktop } });
