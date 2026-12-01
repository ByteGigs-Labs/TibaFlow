const number = new Intl.NumberFormat('en-KE');

export const fmtNumber = (n) => number.format(Math.round(n));
export const fmtKES = (n) => `KES ${number.format(Math.round(n))}`;
export const fmtDays = (d) => (Number.isFinite(d) ? `${Math.round(d)}d` : '—');
export const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtTime = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const STATUS_LABEL = {
  critical: 'Stockout < 14d',
  low: 'Low',
  ok: 'Healthy',
  surplus: 'Surplus',
  idle: 'No demand',
};

/** Spreadsheet apps execute cells that start with these characters; neutralise them on export. */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const csvCell = (value) => {
  const text = String(value ?? '');
  const safe = FORMULA_PREFIX.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

export const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\n');

export function downloadCsv(filename, rows) {
  const blob = new Blob([toCsv(rows)], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}
