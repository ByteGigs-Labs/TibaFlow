/**
 * Supply policy. All thresholds are in days of cover (stock ÷ average daily consumption).
 * Tuned to Kenyan county resupply cycles; override per deployment.
 */
export const POLICY = Object.freeze({
  leadTimeDays: 14, // below this the next routine delivery arrives too late → critical
  minCoverDays: 30, // below this a facility is a transfer recipient
  targetCoverDays: 45, // transfers top recipients up to this level
  maxCoverDays: 75, // above this a facility holds surplus it can donate
  maxTransferKm: 150, // farther than this, escalate to central resupply instead
  minTransferUnits: 5, // smaller moves are not worth the trip
  expiryHorizonDays: 120, // window for "expiring soon" reporting
  smoothing: 0.25, // EWMA weight on the most recent day
});

export const STATUS = Object.freeze({
  CRITICAL: 'critical',
  LOW: 'low',
  OK: 'ok',
  SURPLUS: 'surplus',
  IDLE: 'idle',
});

export const STATUS_RANK = Object.freeze({ critical: 0, low: 1, surplus: 2, ok: 3, idle: 4 });
