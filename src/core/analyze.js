import { averageDailyConsumption, classifyCover, simulateExpiry } from './forecast.js';
import { POLICY, STATUS } from './policy.js';
import { addDays, daysBetween, indexBy, isoDate, positionKey, sum } from './util.js';

/**
 * Turns raw network state into one stock position per facility × product.
 * Pure function: same state + date → same answer, which keeps it testable and auditable.
 */
export function analyzeNetwork(state, today, policy = POLICY) {
  const products = indexBy(state.products, 'code');
  return state.facilities.flatMap((facility) =>
    state.products.map((product) => {
      const key = positionKey(facility.id, product.code);
      const usableLots = (state.lots[key] ?? []).filter((l) => l.qty > 0 && daysBetween(today, l.expiry) > 0);
      const adc = averageDailyConsumption(state.consumption[key] ?? [], policy.smoothing);
      const onHand = sum(usableLots, (l) => l.qty);
      const lots = simulateExpiry(usableLots, adc, today);
      const atRiskUnits = sum(lots, (l) => l.atRisk);
      const daysOfCover = adc > 0 ? onHand / adc : Infinity;

      return {
        key,
        facilityId: facility.id,
        productCode: product.code,
        onHand,
        adc,
        daysOfCover,
        stockoutDate: adc > 0 ? isoDate(addDays(today, Math.floor(daysOfCover))) : null,
        status: adc > 0 ? classifyCover(daysOfCover, policy) : STATUS.IDLE,
        lots,
        atRiskUnits,
        atRiskValue: atRiskUnits * products[product.code].unitCostKES,
      };
    }),
  );
}
