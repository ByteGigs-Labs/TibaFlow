/**
 * Credential and abuse controls for the SMS channel.
 * Uses Web Crypto so the same code runs in Node 20+ and every modern browser.
 */
const encoder = new TextEncoder();
const PBKDF2_ITERATIONS = 120_000;

const toHex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

export function randomSalt(bytes = 16) {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** PBKDF2-SHA256: slow on purpose, because short numeric PINs are brute-forceable if hashes leak. */
export async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: PBKDF2_ITERATIONS },
    key,
    256,
  );
  return toHex(bits);
}

/** Constant-time comparison so response timing does not leak how much of a hash matched. */
export function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyPin(pin, credential) {
  return timingSafeEqual(await hashPin(pin, credential.salt), credential.pinHash);
}

/** Sliding-window rate limiter keyed by sender. */
export function createRateLimiter({ limit, windowMs }) {
  const hits = new Map();
  return (key, nowMs) => {
    const recent = (hits.get(key) ?? []).filter((t) => nowMs - t < windowMs);
    const allowed = recent.length < limit;
    if (allowed) recent.push(nowMs);
    hits.set(key, recent);
    return allowed;
  };
}

/** Locks a sender after repeated wrong PINs. */
export function createLockout({ maxAttempts, lockMs }) {
  const state = new Map();
  return {
    isLocked: (key, nowMs) => (state.get(key)?.until ?? 0) > nowMs,
    fail(key, nowMs) {
      const entry = state.get(key) ?? { count: 0, until: 0 };
      entry.count += 1;
      if (entry.count >= maxAttempts) Object.assign(entry, { count: 0, until: nowMs + lockMs });
      state.set(key, entry);
      return Math.max(0, maxAttempts - entry.count);
    },
    reset: (key) => state.delete(key),
  };
}

/** Builds the phone → facility credential registry from enrolment records. */
export async function buildRegistry(enrolments) {
  const entries = await Promise.all(
    enrolments.map(async ({ phone, facilityId, pin }) => {
      const salt = randomSalt();
      return [phone, { facilityId, salt, pinHash: await hashPin(pin, salt) }];
    }),
  );
  return new Map(entries);
}
