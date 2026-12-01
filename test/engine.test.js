import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeNetwork } from '../src/core/analyze.js';
import { evaluate } from '../src/core/engine.js';
import { averageDailyConsumption, classifyCover, simulateExpiry } from '../src/core/forecast.js';
import { POLICY } from '../src/core/policy.js';
import { planTransfers } from '../src/core/rebalance.js';
import { createStore } from '../src/core/store.js';
import { addDays, isoDate } from '../src/core/util.js';
import { createSeedState } from '../src/data/seed.js';

const TODAY = new Date('2026-12-01');
const inDays = (n) => isoDate(addDays(TODAY, n));

/** Minimal two-facility network for targeted cases. */
const twoFacilities = ({ km = 'near', donorLots, recipientLots, adc = 10 }) => ({
  facilities: [
    { id: 'A', short: 'A', lat: 0, lng: 0 },
    { id: 'B', short: 'B', lat: 0, lng: km === 'near' ? 0.5 : 3 }, // ≈55 km vs ≈333 km
  ],
  products: [{ code: 'X', unitCostKES: 100 }],
  lots: { 'A|X': donorLots, 'B|X': recipientLots },
  consumption: { 'A|X': Array(28).fill(adc), 'B|X': Array(28).fill(adc) },
});

describe('forecast', () => {
  it('returns the mean for flat demand', () => {
    assert.equal(averageDailyConsumption(Array(28).fill(5)), 5);
  });

  it('reacts to a recent demand spike', () => {
    const history = [...Array(21).fill(5), ...Array(7).fill(15)];
    assert.ok(averageDailyConsumption(history) > 12);
  });

  it('handles empty history', () => {
    assert.equal(averageDailyConsumption([]), 0);
  });

  it('classifies cover against policy thresholds', () => {
    assert.equal(classifyCover(5), 'critical');
    assert.equal(classifyCover(20), 'low');
    assert.equal(classifyCover(50), 'ok');
    assert.equal(classifyCover(100), 'surplus');
  });

  it('flags units that will expire before they can be used (FEFO)', () => {
    const lots = simulateExpiry([{ expiry: inDays(10), qty: 150 }, { expiry: inDays(100), qty: 50 }], 10, TODAY);
    assert.deepEqual(lots.map((l) => l.atRisk), [50, 0]);
  });
});

describe('analyzeNetwork', () => {
  it('excludes expired lots from stock on hand', () => {
    const state = twoFacilities({ donorLots: [{ expiry: inDays(-1), qty: 999 }, { expiry: inDays(200), qty: 100 }], recipientLots: [] });
    const [a] = analyzeNetwork(state, TODAY);
    assert.equal(a.onHand, 100);
  });
});

describe('planTransfers', () => {
  it('moves expiring surplus to a nearby facility facing stockout', () => {
    const state = twoFacilities({ donorLots: [{ expiry: inDays(40), qty: 1000 }], recipientLots: [{ expiry: inDays(300), qty: 50 }] });
    const { transfers, unmet } = planTransfers(analyzeNetwork(state, TODAY), state);
    assert.equal(transfers.length, 1);
    assert.equal(transfers[0].fromId, 'A');
    assert.equal(transfers[0].qty, 400); // tops B up to 45 days × 10/day
    assert.ok(transfers[0].rescuedUnits > 0);
    assert.equal(unmet.length, 0);
  });

  it('never sends stock the recipient cannot use before it expires', () => {
    const state = twoFacilities({ donorLots: [{ expiry: inDays(10), qty: 1000 }], recipientLots: [] });
    const { transfers } = planTransfers(analyzeNetwork(state, TODAY), state);
    assert.ok(transfers.every((t) => t.qty <= 10 * 10));
  });

  it('never plans a transfer from a facility to itself', () => {
    // Low cover overall, but a short-dated lot makes A both a recipient and a donor of expiring units.
    const state = twoFacilities({ km: 'far', donorLots: [{ expiry: inDays(5), qty: 100 }], recipientLots: [{ expiry: inDays(300), qty: 500 }] });
    const { transfers } = planTransfers(analyzeNetwork(state, TODAY), state);
    assert.ok(transfers.every((t) => t.fromId !== t.toId));
  });

  it('escalates when the only donor is out of range', () => {
    const state = twoFacilities({ km: 'far', donorLots: [{ expiry: inDays(300), qty: 2000 }], recipientLots: [] });
    const { transfers, unmet } = planTransfers(analyzeNetwork(state, TODAY), state);
    assert.equal(transfers.length, 0);
    assert.equal(unmet[0].facilityId, 'B');
    assert.ok(unmet[0].nearestDonor.km > POLICY.maxTransferKm);
  });

  it('never drains a donor below its own target cover unless stock would expire', () => {
    const state = twoFacilities({ donorLots: [{ expiry: inDays(400), qty: 800 }], recipientLots: [] });
    const { transfers } = planTransfers(analyzeNetwork(state, TODAY), state);
    assert.ok(800 - transfers[0].qty >= POLICY.targetCoverDays * 10);
  });
});

describe('seed scenario', () => {
  const { plan, summary } = evaluate(createSeedState(TODAY), TODAY);

  it('prevents the three reachable stockouts and escalates the unreachable one', () => {
    assert.equal(summary.stockoutsPrevented, 3);
    assert.deepEqual(plan.unmet.map((u) => u.facilityId), ['MRS']);
  });

  it('rescues all stock that would otherwise expire', () => {
    assert.equal(summary.rescuableValue, summary.atRiskValue);
  });

  it('is deterministic', () => {
    assert.deepEqual(createSeedState(TODAY), createSeedState(TODAY));
  });
});

describe('store', () => {
  const state = () => twoFacilities({ donorLots: [{ expiry: inDays(30), qty: 10 }, { expiry: inDays(90), qty: 10 }], recipientLots: [] });

  it('dispenses first-expiry-first-out and records consumption', () => {
    const store = createStore(state());
    store.dispatch({ type: 'DISPENSED', facilityId: 'A', productCode: 'X', qty: 12, asOf: isoDate(TODAY) });
    assert.deepEqual(store.getState().lots['A|X'], [{ expiry: inDays(90), qty: 8 }]);
    assert.equal(store.getState().consumption['A|X'].at(-1), 22);
  });

  it('rejects dispensing more than is on hand and leaves state untouched', () => {
    const store = createStore(state());
    const before = store.getState();
    assert.throws(() => store.dispatch({ type: 'DISPENSED', facilityId: 'A', productCode: 'X', qty: 999, asOf: isoDate(TODAY) }), /Insufficient/);
    assert.equal(store.getState(), before);
    assert.equal(store.getLog().length, 0);
  });

  it('never dispenses expired lots', () => {
    const store = createStore(twoFacilities({ donorLots: [{ expiry: inDays(-3), qty: 20 }, { expiry: inDays(60), qty: 30 }], recipientLots: [] }));
    store.dispatch({ type: 'DISPENSED', facilityId: 'A', productCode: 'X', qty: 10, asOf: isoDate(TODAY) });
    assert.deepEqual(store.getState().lots['A|X'], [{ expiry: inDays(-3), qty: 20 }, { expiry: inDays(60), qty: 20 }]);
    assert.throws(() => store.dispatch({ type: 'DISPENSED', facilityId: 'A', productCode: 'X', qty: 25, asOf: isoDate(TODAY) }), /in-date/);
  });

  it('rejects dispensing without a date', () => {
    const store = createStore(state());
    assert.throws(() => store.dispatch({ type: 'DISPENSED', facilityId: 'A', productCode: 'X', qty: 1 }), /asOf/);
  });

  it('moves exact lots on transfer and appends to the audit log', () => {
    const store = createStore(state());
    store.dispatch({ type: 'TRANSFER', productCode: 'X', fromId: 'A', toId: 'B', lots: [{ expiry: inDays(30), qty: 4 }] });
    assert.deepEqual(store.getState().lots['B|X'], [{ expiry: inDays(30), qty: 4 }]);
    assert.equal(store.getLog()[0].seq, 1);
    assert.ok(Object.isFrozen(store.getLog()[0]));
  });

  it('does not mutate the seed it was created from', () => {
    const seed = state();
    createStore(seed).dispatch({ type: 'DISPENSED', facilityId: 'A', productCode: 'X', qty: 5, asOf: isoDate(TODAY) });
    assert.equal(seed.lots['A|X'][0].qty, 10);
  });
});
