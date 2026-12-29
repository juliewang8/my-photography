import { imageUrl, srcset } from '../lib/images';

type P = { id: string; slug: string; pid: string; w: number; h: number; caption: string; date: string; location: string; alt: string };
const data = JSON.parse(document.getElementById('journal-data')!.textContent!) as {
  cloudName: string; siteTitle: string; titles: Record<string, string>; photos: P[];
};
const env = { cloudName: data.cloudName };
const byId = new Map(data.photos.map((p) => [p.id, p]));
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const wait = (ms: number) => new Promise((r) => setTimeout(r, reduced.matches ? 0 : ms));

const site = document.querySelector<HTMLElement>('.site')!;
const main = site.querySelector('main')!;
const margin = site.querySelector<HTMLElement>('.margin')!;
const sections = [...main.querySelectorAll<HTMLElement>('section[data-slug]')];
const links = [...site.querySelectorAll<HTMLAnchorElement>('.index a[data-slug]')];
const allLink = site.querySelector<HTMLAnchorElement>('.index .all')!;
const photos = [...main.querySelectorAll<HTMLButtonElement>('.photo')];

// ── Fade images in once loaded ─────────────────────────────
for (const b of photos) {
  const img = b.querySelector('img')!;
  if (img.complete && img.naturalWidth) img.classList.add('loaded');
  else img.addEventListener('load', () => img.classList.add('loaded'), { once: true });
}

// ── Location filter ────────────────────────────────────────
let filter: string | null = site.dataset.filter || null;
const slugFromPath = () => decodeURIComponent(location.pathname.replace(/^\/|\/$/g, '')) || null;

function markActive(slug: string | null) {
  for (const a of links) a.classList.toggle('is-active', a.dataset.slug === slug);
}

async function applyFilter(slug: string | null, scroll: 'top' | number | HTMLElement) {
  if (slug && !sections.some((s) => s.dataset.slug === slug)) slug = null;
  main.classList.add('fading');
  hideCaption();
  await wait(140);
  filter = slug;
  site.dataset.filter = slug ?? '';
  for (const s of sections) s.hidden = !!slug && s.dataset.slug !== slug;
  for (const a of links) {
    if (a.dataset.slug === slug) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  allLink.hidden = !slug;
  document.title = slug ? data.titles[slug] : data.siteTitle;
  if (scroll === 'top') window.scrollTo(0, 0);
  else if (typeof scroll === 'number') window.scrollTo(0, scroll);
  else scroll.scrollIntoView();
  markActive(slug ?? currentSection());
  main.classList.remove('fading');
}

for (const a of links) {
  a.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    const slug = a.dataset.slug!;
    if (slug === filter) return;
    if (!filter) history.replaceState({ scroll: scrollY }, '');
    history.pushState({}, '', `/${slug}`);
    applyFilter(slug, 'top');
  });
}

allLink.addEventListener('click', (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  const from = sections.find((s) => s.dataset.slug === filter);
  history.pushState({}, '', '/');
  // Land on the location you were looking at, within the full page.
  applyFilter(null, from ?? 'top');
});

addEventListener('popstate', (e) => {
  const slug = slugFromPath();
  applyFilter(slug, slug ? 'top' : (e.state?.scroll ?? 'top'));
});

// Active location while scrolling the full page: the section crossing 35% of the viewport.
function currentSection() {
  const line = innerHeight * 0.35;
  let cur: string | null = null;
  for (const s of sections) if (!s.hidden && s.getBoundingClientRect().top <= line) cur = s.dataset.slug!;
  return cur ?? sections.find((s) => !s.hidden)?.dataset.slug ?? null;
}
let raf = 0;
addEventListener('scroll', () => {
  lastScroll = performance.now();
  if (filter || raf) return;
  raf = requestAnimationFrame(() => { raf = 0; markActive(currentSection()); });
}, { passive: true });
if (!filter) markActive(currentSection());

// ── Hover captions (mouse only) ────────────────────────────
const canHover = matchMedia('(hover: hover) and (pointer: fine)');
const cap = margin.querySelector<HTMLElement>('.hover-caption')!;
const [capLoc, capText, capDate] = ['.hc-location', '.hc-caption', '.hc-date'].map((s) => cap.querySelector<HTMLElement>(s)!);
let shown: string | null = null, pending: string | null = null;
let showTimer = 0, hideTimer = 0, swapTimer = 0, lastScroll = 0;

const hasCaption = (p: P) => !!(p.caption || p.date);

function setCaption(p: P) {
  capLoc.textContent = p.location;
  capText.textContent = p.caption;
  capDate.textContent = p.date;
}

function showCaption(p: P) {
  pending = null;
  if (!hasCaption(p)) return hideCaption();
  if (shown === p.id) return;
  clearTimeout(swapTimer);
  if (shown && !reduced.matches) {
    // The location line stays put unless the new photo is from another place.
    const sameLocation = capLoc.textContent === p.location;
    cap.classList.add('swap');
    cap.classList.toggle('swap-location', !sameLocation);
    swapTimer = window.setTimeout(() => { setCaption(p); cap.classList.remove('swap', 'swap-location'); }, 140);
  } else setCaption(p);
  shown = p.id;
  margin.classList.add('captioning');
}

function hideCaption() {
  clearTimeout(showTimer);
  pending = shown = null;
  margin.classList.remove('captioning');
}

// Reaching for the index always brings it back.
margin.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hideCaption(); });
let suppressFocus = false;

for (const b of photos) {
  const p = byId.get(b.dataset.id!)!;
  // pointermove rather than pointerenter, so photos sliding under a still
  // pointer while scrolling don't trigger captions.
  b.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !canHover.matches) return;
    if (performance.now() - lastScroll < 120) return;
    clearTimeout(hideTimer);
    if (shown === p.id || pending === p.id) return;
    clearTimeout(showTimer);
    pending = p.id;
    showTimer = window.setTimeout(() => showCaption(p), shown ? 220 : 420);
  });
  b.addEventListener('pointerleave', () => {
    clearTimeout(showTimer);
    pending = null;
    hideTimer = window.setTimeout(hideCaption, 320);
  });
  // Keyboard users get the caption straight away.
  b.addEventListener('focus', () => { if (!suppressFocus && b.matches(':focus-visible') && canHover.matches) { clearTimeout(hideTimer); showCaption(p); } });
  b.addEventListener('blur', () => { hideTimer = window.setTimeout(hideCaption, 320); });
  b.addEventListener('click', () => openViewer(p.id, b));
}

// ── Viewer ─────────────────────────────────────────────────
const dlg = document.querySelector<HTMLDialogElement>('dialog.viewer')!;
const vImg = dlg.querySelector<HTMLImageElement>('.v-frame img')!;
const [vCap, vLoc, vDate, vStatus] = ['.v-caption', '.v-location', '.v-date', '.v-status'].map((s) => dlg.querySelector<HTMLElement>(s)!);
const prevBtn = dlg.querySelector<HTMLButtonElement>('.v-prev')!;
const nextBtn = dlg.querySelector<HTMLButtonElement>('.v-next')!;
let list: P[] = [];
let index = 0;
let opener: HTMLElement | null = null;

function viewerSizes(p: P) {
  const cs = getComputedStyle(dlg);
  const pad = parseFloat(cs.paddingLeft) || 0;
  const maxW = innerWidth - 2 * pad;
  const maxH = innerHeight - 2 * pad - 7 * 13;
  return `${Math.ceil(Math.min(maxW, (maxH * p.w) / p.h))}px`;
}

function loadInto(img: HTMLImageElement, p: P) {
  img.sizes = viewerSizes(p);
  const set = srcset(env, p.pid, p.w);
  if (set) img.srcset = set; else img.removeAttribute('srcset');
  img.src = imageUrl(env, p.pid, 1600);
}

function show(i: number) {
  index = i;
  const p = list[i];
  vImg.classList.add('loading');
  vImg.width = p.w;
  vImg.height = p.h;
  vImg.alt = p.alt || p.caption;
  vImg.onload = () => vImg.classList.remove('loading');
  loadInto(vImg, p);
  if (vImg.complete) vImg.classList.remove('loading');
  vCap.textContent = p.caption;
  vLoc.textContent = p.location;
  vDate.textContent = p.date;
  prevBtn.disabled = i === 0;
  nextBtn.disabled = i === list.length - 1;
  vStatus.textContent = `Photo ${i + 1} of ${list.length}`;
  // Warm up the neighbours.
  for (const j of [i + 1, i - 1]) if (list[j]) loadInto(new Image(), list[j]);
}

function openViewer(id: string, from: HTMLElement) {
  // Only photos in the current context: one location when filtered, everything otherwise.
  list = photos.filter((b) => !b.closest('section')!.hidden).map((b) => byId.get(b.dataset.id!)!);
  opener = from;
  suppressFocus = true; // focus returning from the viewer shouldn't pop a caption
  hideCaption();
  show(Math.max(0, list.findIndex((p) => p.id === id)));
  dlg.showModal();
}

const step = (d: number) => { const j = index + d; if (j >= 0 && j < list.length) show(j); };
prevBtn.addEventListener('click', () => step(-1));
nextBtn.addEventListener('click', () => step(1));
dlg.querySelector('.v-close')!.addEventListener('click', () => dlg.close());
dlg.addEventListener('close', () => { vImg.removeAttribute('src'); vImg.removeAttribute('srcset'); opener?.focus({ preventScroll: true }); setTimeout(() => (suppressFocus = false), 50); });
dlg.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
});

// Swipe on touch screens.
let sx = 0, sy = 0;
dlg.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') { sx = e.clientX; sy = e.clientY; } });
dlg.addEventListener('pointerup', (e) => {
  if (e.pointerType === 'mouse') return;
  const dx = e.clientX - sx, dy = e.clientY - sy;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
});
