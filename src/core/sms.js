import { daysBetween, endOfMonth } from './util.js';

/**
 * SMS grammar (works on any feature phone, no data bundle):
 *   STK <PIN> <CODE> <QTY> <YYYY-MM>[; ...]   physical stock count per lot
 *   DSP <PIN> <CODE> <QTY>[; ...]             units dispensed today
 *   BAL <PIN> <CODE>                          ask for days of cover
 */
const MAX_LENGTH = 320; // two concatenated SMS segments
const MAX_QTY = 100_000;

const COMMANDS = Object.freeze({
  STK: { type: 'STOCK_COUNT', fields: ['code', 'qty', 'expiry'] },
  DSP: { type: 'DISPENSED', fields: ['code', 'qty'] },
  BAL: { type: 'BALANCE', fields: ['code'] },
});

const fail = (error) => ({ ok: false, error });

function parseField(field, token, ctx) {
  switch (field) {
    case 'code':
      return ctx.productCodes.has(token) ? { value: token } : { error: `Unknown product ${token ?? ''}`.trim() };
    case 'qty': {
      const qty = /^\d{1,6}$/.test(token ?? '') ? Number(token) : NaN;
      return qty >= 0 && qty <= MAX_QTY ? { value: qty } : { error: 'Quantity must be a whole number' };
    }
    case 'expiry': {
      const match = /^(\d{4})-(\d{2})$/.exec(token ?? '');
      const month = match ? Number(match[2]) : 0;
      if (month < 1 || month > 12) return { error: 'Expiry must be YYYY-MM' };
      const expiry = endOfMonth(Number(match[1]), month);
      return daysBetween(ctx.today, expiry) > 0 ? { value: expiry } : { error: `Lot ${token} already expired` };
    }
    default:
      return { error: 'Invalid field' };
  }
}

function parseItem(segment, spec, ctx, index) {
  const tokens = segment.split(' ');
  if (tokens.length !== spec.fields.length) return { error: `Item ${index + 1}: expected ${spec.fields.join(' ').toUpperCase()}` };
  const item = {};
  for (const [i, field] of spec.fields.entries()) {
    const { value, error } = parseField(field, tokens[i], ctx);
    if (error) return { error: `Item ${index + 1}: ${error}` };
    item[field] = value;
  }
  return { item };
}

/**
 * Strict, allow-list parser. Never throws on hostile input; returns {ok:false,error}.
 * @param {string} text raw SMS body
 * @param {{productCodes:Set<string>, today:Date|string}} ctx
 */
export function parseSms(text, ctx) {
  const clean = String(text ?? '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > MAX_LENGTH) return fail('Empty or too long message');

  const [keyword, pin, ...rest] = clean.split(' ');
  const spec = COMMANDS[keyword];
  if (!spec) return fail('Unknown command. Use STK, DSP or BAL');
  if (!/^\d{4,6}$/.test(pin ?? '')) return fail('Missing PIN');

  const segments = rest.join(' ').split(';').map((s) => s.trim()).filter(Boolean);
  if (!segments.length) return fail(`Nothing to record. Example: ${keyword} 1234 TLD 40`);
  if (spec.type === 'BALANCE' && segments.length > 1) return fail('BAL takes one product');

  const items = [];
  for (const [index, segment] of segments.entries()) {
    const { item, error } = parseItem(segment, spec, ctx, index);
    if (error) return fail(error);
    items.push(item);
  }
  return { ok: true, type: spec.type, pin, items };
}
