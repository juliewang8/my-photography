const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/;

/** '2026-09' → 'September 2026', '2026-09-14' → '14 September 2026' */
export function formatDate(d?: string | null) {
  if (!d || !DATE_RE.test(d)) return '';
  const [y, m, day] = d.split('-');
  const month = MONTHS[Number(m) - 1];
  return day ? `${Number(day)} ${month} ${y}` : `${month} ${y}`;
}

/** Section date from its photos: 'September 2026' or 'August – October 2026'. */
export function dateRange(dates: (string | null | undefined)[]) {
  const ds = dates.filter((d): d is string => !!d && DATE_RE.test(d)).map((d) => d.slice(0, 7)).sort();
  if (!ds.length) return '';
  const a = ds[0], b = ds[ds.length - 1];
  if (a === b) return formatDate(a);
  const [ya, ma] = a.split('-'), [yb] = b.split('-');
  return ya === yb ? `${MONTHS[Number(ma) - 1]} – ${formatDate(b)}` : `${formatDate(a)} – ${formatDate(b)}`;
}

export const latestDate = (dates: (string | null | undefined)[]) =>
  dates.filter((d): d is string => !!d && DATE_RE.test(d)).sort().at(-1) ?? '';
