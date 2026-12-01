import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSmsGateway } from '../src/core/gateway.js';
import { buildRegistry, createLockout, createRateLimiter, hashPin, timingSafeEqual, verifyPin } from '../src/core/security.js';
import { parseSms } from '../src/core/sms.js';
import { createStore } from '../src/core/store.js';
import { createSeedState, ENROLMENTS } from '../src/data/seed.js';

const TODAY = new Date('2026-12-01');
const ctx = { productCodes: new Set(['TLD', 'AL']), today: TODAY };

describe('parseSms', () => {
  it('parses multi-item stock counts and normalises case and spacing', () => {
    const r = parseSms('  stk 4821 tld 40 2027-03 ;  AL   120 2027-06 ', ctx);
    assert.equal(r.ok, true);
    assert.equal(r.type, 'STOCK_COUNT');
    assert.deepEqual(r.items, [
      { code: 'TLD', qty: 40, expiry: '2027-03-31' },
      { code: 'AL', qty: 120, expiry: '2027-06-30' },
    ]);
  });

  for (const [text, error] of [
    ['', /Empty/],
    ['HELLO 1234 TLD 4', /Unknown command/],
    ['DSP TLD 4', /PIN/],
    ['DSP 1234 XYZ 4', /Unknown product/],
    ['DSP 1234 TLD -4', /whole number/],
    ['DSP 1234 TLD 4.5', /whole number/],
    ['STK 1234 TLD 4 2027-13', /YYYY-MM/],
    ['STK 1234 TLD 4 2025-01', /expired/],
    ['BAL 1234 TLD; AL', /one product/],
    ['DSP 1234 TLD 4 <script>', /expected/],
    ['X'.repeat(400), /too long/],
  ]) {
    it(`rejects ${JSON.stringify(text.slice(0, 24))}`, () => {
      const r = parseSms(text, ctx);
      assert.equal(r.ok, false);
      assert.match(r.error, error);
    });
  }

  it('never throws on non-string input', () => {
    for (const input of [null, undefined, 42, {}, []]) assert.equal(parseSms(input, ctx).ok, false);
  });
});

describe('security', () => {
  it('verifies the right PIN and rejects the wrong one', async () => {
    const credential = { salt: 'abc', pinHash: await hashPin('4821', 'abc') };
    assert.equal(await verifyPin('4821', credential), true);
    assert.equal(await verifyPin('4822', credential), false);
  });

  it('salts hashes so equal PINs differ across facilities', async () => {
    const registry = await buildRegistry([
      { phone: '1', facilityId: 'A', pin: '1111' },
      { phone: '2', facilityId: 'B', pin: '1111' },
    ]);
    assert.notEqual(registry.get('1').pinHash, registry.get('2').pinHash);
  });

  it('compares in constant time and handles length mismatch', () => {
    assert.equal(timingSafeEqual('abc', 'abc'), true);
    assert.equal(timingSafeEqual('abc', 'abd'), false);
    assert.equal(timingSafeEqual('abc', 'ab'), false);
  });

  it('rate limits within a sliding window', () => {
    const allow = createRateLimiter({ limit: 2, windowMs: 1000 });
    assert.deepEqual([allow('k', 0), allow('k', 1), allow('k', 2), allow('k', 1001)], [true, true, false, true]);
  });

  it('locks after repeated failures', () => {
    const lockout = createLockout({ maxAttempts: 2, lockMs: 1000 });
    lockout.fail('k', 0);
    lockout.fail('k', 0);
    assert.equal(lockout.isLocked('k', 500), true);
    assert.equal(lockout.isLocked('k', 1500), false);
  });
});

describe('SMS gateway', async () => {
  const mandera = ENROLMENTS.find((e) => e.facilityId === 'MDR');
  const registry = await buildRegistry(ENROLMENTS);
  let id = 0;
  const setup = () => {
    const store = createStore(createSeedState(TODAY));
    const receive = createSmsGateway({ store, registry, today: () => TODAY, limits: { maxPinAttempts: 3 } });
    const send = (text, from = mandera.phone) => receive({ from, text, messageId: String(++id) });
    return { store, send };
  };

  it('answers a balance query with cover, status and the proposed transfer', async () => {
    const { send } = setup();
    const r = await send(`BAL ${mandera.pin} TLD`);
    assert.equal(r.ok, true);
    assert.match(r.reply, /MANDERA: TLD \d+ 8d CRITICAL\. Transfer \d+ TLD from Rhamu proposed/);
    assert.ok(r.reply.length <= 160);
  });

  it('records dispensing and writes a masked actor to the audit log', async () => {
    const { send, store } = setup();
    const r = await send(`DSP ${mandera.pin} TLD 3`);
    assert.equal(r.ok, true);
    const [entry] = store.getLog();
    assert.equal(entry.type, 'DISPENSED');
    assert.equal(entry.channel, 'sms');
    assert.ok(!entry.actor.includes(mandera.phone));
  });

  it('rejects unknown senders without revealing enrolment details', async () => {
    const { send, store } = setup();
    const r = await send(`BAL ${mandera.pin} TLD`, '+254799999999');
    assert.equal(r.ok, false);
    assert.match(r.reply, /not registered/);
    assert.equal(store.getLog().length, 0);
  });

  it('locks a number after repeated wrong PINs, even if the right PIN follows', async () => {
    const { send } = setup();
    for (let i = 0; i < 3; i++) await send('DSP 0000 TLD 1');
    const r = await send(`DSP ${mandera.pin} TLD 1`);
    assert.match(r.reply, /Locked/);
  });

  it('ignores replayed message ids', async () => {
    const { store } = setup();
    const receive = createSmsGateway({ store, registry, today: () => TODAY });
    const msg = { from: mandera.phone, text: `DSP ${mandera.pin} TLD 1`, messageId: 'dup' };
    await receive(msg);
    const r = await receive(msg);
    assert.match(r.reply, /Duplicate/);
    assert.equal(store.getLog().length, 1);
  });
});
