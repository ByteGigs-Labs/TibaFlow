import { POLICY, STATUS } from './policy.js';
import { daysBetween, sum } from './util.js';

/**
 * Exponentially weighted average daily consumption.
 * Seeded with the mean of the first week so one noisy day cannot dominate,
 * then reacts to recent demand (e.g. a malaria spike) within days.
 * @param {number[]} history daily units dispensed, oldest → newest
 */
export function averageDailyConsumption(history, alpha = POLICY.smoothing) {
  if (!history?.length) return 0;
  const seedLength = Math.min(7, history.length);
  let level = sum(history.slice(0, seedLength)) / seedLength;
  for (let i = seedLength; i < history.length; i++) {
    level = alpha * history[i] + (1 - alpha) * level;
  }
  return level;
}

export function classifyCover(daysOfCover, policy = POLICY) {
  if (daysOfCover < policy.leadTimeDays) return STATUS.CRITICAL;
  if (daysOfCover < policy.minCoverDays) return STATUS.LOW;
  if (daysOfCover > policy.maxCoverDays) return STATUS.SURPLUS;
  return STATUS.OK;
}

/**
 * First-expiry-first-out simulation: how many units of each lot will expire
 * on the shelf at the current consumption rate.
 * @param {{expiry:string, qty:number}[]} lots
 */
export function simulateExpiry(lots, adc, today) {
  let consumedBefore = 0;
  return [...lots]
    .sort((a, b) => a.expiry.localeCompare(b.expiry))
    .map((lot) => {
      const daysLeft = daysBetween(today, lot.expiry);
      const capacity = Math.max(0, Math.floor(adc * daysLeft) - consumedBefore);
      const usable = Math.min(lot.qty, capacity);
      consumedBefore += usable;
      return { ...lot, daysLeft, atRisk: lot.qty - usable };
    });
}
