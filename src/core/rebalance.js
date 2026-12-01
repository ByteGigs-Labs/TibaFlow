import { POLICY, STATUS } from './policy.js';
import { distanceKm, indexBy, sum } from './util.js';

const donorCapacity = (position, policy) => {
  const surplus = position.status === STATUS.SURPLUS ? position.onHand - Math.ceil(policy.targetCoverDays * position.adc) : 0;
  return Math.max(0, surplus, position.atRiskUnits);
};

const toDonor = (position, policy) => ({
  position,
  available: donorCapacity(position, policy),
  atRiskLeft: position.atRiskUnits,
  lots: position.lots.map((l) => ({ expiry: l.expiry, daysLeft: l.daysLeft, remaining: l.qty })),
});

/**
 * Choose donor lots, soonest-expiring first, but only units the recipient can
 * actually use before they expire. Pure: returns picks without mutating the donor.
 */
function pickLots(donor, recipientAdc, alreadyReceived, limit) {
  const picks = [];
  let taken = 0;
  for (const lot of donor.lots) {
    if (taken >= limit) break;
    const usableBeforeExpiry = Math.floor(recipientAdc * lot.daysLeft) - alreadyReceived - taken;
    const qty = Math.min(lot.remaining, limit - taken, Math.max(0, usableBeforeExpiry));
    if (qty > 0) {
      picks.push({ lot, qty });
      taken += qty;
    }
  }
  return { picks, taken };
}

function commit(donor, picks, taken) {
  for (const { lot, qty } of picks) lot.remaining -= qty;
  donor.available -= taken;
  const rescued = Math.min(taken, donor.atRiskLeft);
  donor.atRiskLeft -= rescued;
  return rescued;
}

const byPriority = (a, b) =>
  (a.urgency === STATUS.CRITICAL ? 0 : 1) - (b.urgency === STATUS.CRITICAL ? 0 : 1) || b.rescuedValue - a.rescuedValue;

/**
 * Greedy nearest-donor redistribution.
 * Recipients are served most-urgent first; each pulls from the closest donors
 * within range. Whatever cannot be covered locally is reported as unmet need
 * so the county can escalate an emergency order instead of guessing.
 */
export function planTransfers(positions, state, policy = POLICY) {
  const facilities = indexBy(state.facilities, 'id');
  const products = indexBy(state.products, 'code');
  const transfers = [];
  const unmet = [];

  for (const product of state.products) {
    const rows = positions.filter((p) => p.productCode === product.code && p.adc > 0);
    const donors = rows.map((p) => toDonor(p, policy)).filter((d) => d.available > 0);
    const recipients = rows.filter((p) => p.daysOfCover < policy.minCoverDays).sort((a, b) => a.daysOfCover - b.daysOfCover);

    for (const recipient of recipients) {
      const to = facilities[recipient.facilityId];
      let need = Math.ceil(policy.targetCoverDays * recipient.adc - recipient.onHand);
      let received = 0;

      const candidates = donors
        .map((donor) => ({ donor, km: distanceKm(facilities[donor.position.facilityId], to) }))
        .sort((a, b) => a.km - b.km);

      for (const { donor, km } of candidates) {
        if (need <= 0) break;
        if (donor.position.facilityId === recipient.facilityId || km > policy.maxTransferKm || donor.available <= 0) continue;
        const { picks, taken } = pickLots(donor, recipient.adc, received, Math.min(need, donor.available));
        if (taken < policy.minTransferUnits) continue;

        const rescuedUnits = commit(donor, picks, taken);
        received += taken;
        need -= taken;
        transfers.push({
          id: `${product.code}:${donor.position.facilityId}>${recipient.facilityId}`,
          productCode: product.code,
          fromId: donor.position.facilityId,
          toId: recipient.facilityId,
          qty: taken,
          distanceKm: Math.round(km),
          lots: picks.map(({ lot, qty }) => ({ expiry: lot.expiry, qty })),
          rescuedUnits,
          rescuedValue: rescuedUnits * product.unitCostKES,
          urgency: recipient.status,
          coverBefore: recipient.daysOfCover,
          coverAfter: (recipient.onHand + received) / recipient.adc,
        });
      }

      if (need > 0) {
        const nearestOutOfRange = candidates.find((c) => c.km > policy.maxTransferKm && c.donor.available > 0);
        unmet.push({
          productCode: product.code,
          facilityId: recipient.facilityId,
          units: need,
          urgency: recipient.status,
          daysOfCover: recipient.daysOfCover,
          nearestDonor: nearestOutOfRange
            ? { facilityId: nearestOutOfRange.donor.position.facilityId, km: Math.round(nearestOutOfRange.km) }
            : null,
        });
      }
    }
  }

  return { transfers: transfers.sort(byPriority), unmet, products };
}

export function summarize(positions, plan, policy = POLICY) {
  const active = positions.filter((p) => p.status !== STATUS.IDLE);
  const rescuedFacilities = new Set(
    plan.transfers.filter((t) => t.coverAfter >= policy.leadTimeDays && t.coverBefore < policy.leadTimeDays).map((t) => `${t.toId}|${t.productCode}`),
  );
  return {
    critical: active.filter((p) => p.status === STATUS.CRITICAL).length,
    low: active.filter((p) => p.status === STATUS.LOW).length,
    atRiskValue: sum(positions, (p) => p.atRiskValue),
    rescuableValue: sum(plan.transfers, (t) => t.rescuedValue),
    unitsMoved: sum(plan.transfers, (t) => t.qty),
    transfers: plan.transfers.length,
    stockoutsPrevented: rescuedFacilities.size,
    unmet: plan.unmet.length,
  };
}
