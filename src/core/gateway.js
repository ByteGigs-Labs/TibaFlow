import { evaluate } from './engine.js';
import { createLockout, createRateLimiter, verifyPin } from './security.js';
import { parseSms } from './sms.js';
import { indexBy, isoDate } from './util.js';

const SMS_LIMIT = 160;
const SEEN_CAPACITY = 10_000;

/** Audit logs keep who acted without storing full phone numbers. */
const maskPhone = (phone) => `${phone.slice(0, 4)}•••${phone.slice(-3)}`;

const formatCover =(p) => (Number.isFinite(p.daysOfCover) ? `${Math.round(p.daysOfCover)}d` : 'n/a');

/**
 * Inbound SMS handler. Order of checks matters:
 * replay → rate limit → known sender → lockout → syntax → PIN → apply.
 * Unknown senders get a generic reply so the service cannot be used to probe enrolments.
 */
export function createSmsGateway({ store, registry, today, policy, limits = {} }) {
  const seen = new Set();
  const allow = createRateLimiter({ limit: limits.perMinute ?? 10, windowMs: 60_000 });
  const lockout = createLockout({ maxAttempts: limits.maxPinAttempts ?? 5, lockMs: limits.lockMs ?? 15 * 60_000 });

  const reply = (ok, text, extra = {}) => ({ ok, reply: text.slice(0, SMS_LIMIT), ...extra });

  function statusReply(facilityId, codes) {
    const state = store.getState();
    const { positions, plan } = evaluate(state, today(), policy);
    const facilities = indexBy(state.facilities, 'id');
    const lines = codes.map((code) => {
      const p = positions.find((x) => x.facilityId === facilityId && x.productCode === code);
      return `${code} ${p.onHand} ${formatCover(p)} ${p.status.toUpperCase()}`;
    });
    const incoming = plan.transfers.find((t) => t.toId === facilityId && codes.includes(t.productCode));
    if (incoming) lines.push(`Transfer ${incoming.qty} ${incoming.productCode} from ${facilities[incoming.fromId].short} proposed`);
    return `${facilities[facilityId].short.toUpperCase()}: ${lines.join('. ')}`;
  }

  return async function receive({ from, text, messageId }) {
    const nowMs = Date.now();
    if (typeof from !== 'string' || typeof messageId !== 'string') return reply(false, 'Malformed message');
    if (seen.has(messageId)) return reply(false, 'Duplicate ignored');
    seen.add(messageId);
    if (seen.size > SEEN_CAPACITY) seen.delete(seen.values().next().value);

    if (!allow(from, nowMs)) return reply(false, 'Too many messages. Try again in a minute');
    const credential = registry.get(from);
    if (!credential) return reply(false, 'Number not registered with TibaFlow');
    if (lockout.isLocked(from, nowMs)) return reply(false, 'Locked after wrong PINs. Try again in 15 minutes');

    const state = store.getState();
    const parsed = parseSms(text, { productCodes: new Set(state.products.map((p) => p.code)), today: today() });
    if (!parsed.ok) return reply(false, `Error: ${parsed.error}`);

    if (!(await verifyPin(parsed.pin, credential))) {
      const left = lockout.fail(from, nowMs);
      return reply(false, left ? `Wrong PIN. ${left} tries left` : 'Wrong PIN. Number locked for 15 minutes');
    }
    lockout.reset(from);

    const { facilityId } = credential;
    const codes = [...new Set(parsed.items.map((i) => i.code))];
    if (parsed.type === 'BALANCE') return reply(true, statusReply(facilityId, codes), { facilityId });

    const failures = [];
    for (const { code, qty, expiry } of parsed.items) {
      try {
        store.dispatch({ type: parsed.type, facilityId, productCode: code, qty, expiry, asOf: isoDate(today()), actor: maskPhone(from), channel: 'sms' });
      } catch (error) {
        failures.push(`${code} not saved: ${error.message}`);
      }
    }
    const prefix = failures.length ? `${failures.join('. ')}. ` : 'OK ';
    return reply(failures.length === 0, prefix + statusReply(facilityId, codes), { facilityId });
  };
}
