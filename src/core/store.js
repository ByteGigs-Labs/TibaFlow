import { DomainError, positionKey, sum } from './util.js';

/** Merge equal expiries, drop empty lots, keep FEFO order. */
const normalize = (lots) => {
  const byExpiry = new Map();
  for (const { expiry, qty } of lots) byExpiry.set(expiry, (byExpiry.get(expiry) ?? 0) + qty);
  return [...byExpiry]
    .filter(([, qty]) => qty > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([expiry, qty]) => ({ expiry, qty }));
};

const updateLots = (state, key, fn) => ({ ...state, lots: { ...state.lots, [key]: normalize(fn(state.lots[key] ?? [])) } });

/** Dispense first-expiry-first-out from lots still in date on `asOf`; expired lots are never dispensed. */
function removeFefo(lots, qty, asOf) {
  const usable = (lot) => lot.expiry > asOf;
  if (sum(lots.filter(usable), (l) => l.qty) < qty) throw new DomainError('Insufficient in-date stock');
  let left = qty;
  return lots.map((lot) => {
    const take = usable(lot) ? Math.min(lot.qty, left) : 0;
    left -= take;
    return { ...lot, qty: lot.qty - take };
  });
}

function removeExact(lots, picks) {
  return picks.reduce((acc, pick) => {
    const lot = acc.find((l) => l.expiry === pick.expiry);
    if (!lot || lot.qty < pick.qty) throw new DomainError(`Lot ${pick.expiry} no longer has ${pick.qty} units`);
    return acc.map((l) => (l === lot ? { ...l, qty: l.qty - pick.qty } : l));
  }, lots);
}

const reducers = {
  /** Physical count of one lot (expiry) — overwrites the recorded quantity. */
  STOCK_COUNT: (state, { facilityId, productCode, expiry, qty }) =>
    updateLots(state, positionKey(facilityId, productCode), (lots) => [...lots.filter((l) => l.expiry !== expiry), { expiry, qty }]),

  DISPENSED: (state, { facilityId, productCode, qty, asOf }) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf ?? '')) throw new DomainError('DISPENSED needs an asOf date');
    const key = positionKey(facilityId, productCode);
    const next = updateLots(state, key, (lots) => removeFefo(lots, qty, asOf));
    const history = [...(state.consumption[key] ?? [0])];
    history[history.length - 1] += qty;
    return { ...next, consumption: { ...state.consumption, [key]: history } };
  },

  TRANSFER: (state, { productCode, fromId, toId, lots }) => {
    const debited = updateLots(state, positionKey(fromId, productCode), (current) => removeExact(current, lots));
    return updateLots(debited, positionKey(toId, productCode), (current) => [...current, ...lots]);
  },
};

/**
 * Event-sourced store: every change is an append-only, timestamped event.
 * The log doubles as the audit trail donors and auditors ask for.
 */
export function createStore(initialState, { now = () => new Date() } = {}) {
  let state = structuredClone(initialState);
  const log = [];
  const listeners = new Set();

  return {
    getState: () => state,
    getLog: () => log,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch(event) {
      const reducer = reducers[event.type];
      if (!reducer) throw new DomainError(`Unknown event ${event.type}`);
      state = reducer(state, event);
      log.push(Object.freeze({ ...event, seq: log.length + 1, at: now().toISOString() }));
      listeners.forEach((listener) => listener(state));
    },
  };
}
