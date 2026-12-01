import { averageDailyConsumption } from '../core/forecast.js';
import { addDays, isoDate, positionKey } from '../core/util.js';

/**
 * Synthetic demo network: 12 public facilities across Kenya's arid north-east,
 * the counties hit hardest by 2025–26 commodity gaps. Coordinates are real towns;
 * stock figures are generated and labelled as synthetic in the UI.
 */
export const PRODUCTS = [
  { code: 'TLD', name: 'TLD (TDF/3TC/DTG) 30s', unit: 'pack', unitCostKES: 420, program: 'HIV' },
  { code: 'RHZE', name: 'TB 4-FDC (RHZE) 28s', unit: 'blister', unitCostKES: 610, program: 'TB' },
  { code: 'AL', name: 'Artemether-Lumefantrine 24s', unit: 'pack', unitCostKES: 180, program: 'Malaria' },
  { code: 'MRDT', name: 'Malaria rapid test', unit: 'test', unitCostKES: 85, program: 'Malaria' },
  { code: 'OXY', name: 'Oxytocin 10 IU', unit: 'ampoule', unitCostKES: 60, program: 'Maternal' },
  { code: 'ORSZ', name: 'ORS + Zinc co-pack', unit: 'pack', unitCostKES: 75, program: 'Child health' },
];

export const FACILITIES = [
  { id: 'MDR', name: 'Mandera County Referral', short: 'Mandera', county: 'Mandera', tier: 'referral', lat: 3.9373, lng: 41.8569 },
  { id: 'RHM', name: 'Rhamu Sub-County Hospital', short: 'Rhamu', county: 'Mandera', tier: 'subcounty', lat: 3.9333, lng: 41.2167, labelLeft: true },
  { id: 'ELW', name: 'Elwak Sub-County Hospital', short: 'Elwak', county: 'Mandera', tier: 'subcounty', lat: 2.8035, lng: 40.9296 },
  { id: 'WJR', name: 'Wajir County Referral', short: 'Wajir', county: 'Wajir', tier: 'referral', lat: 1.7471, lng: 40.0573 },
  { id: 'HBW', name: 'Habaswein Sub-County Hospital', short: 'Habaswein', county: 'Wajir', tier: 'subcounty', lat: 1.0106, lng: 39.4889 },
  { id: 'GRS', name: 'Garissa County Referral', short: 'Garissa', county: 'Garissa', tier: 'referral', lat: -0.4536, lng: 39.6461 },
  { id: 'DDB', name: 'Dadaab Sub-County Hospital', short: 'Dadaab', county: 'Garissa', tier: 'subcounty', lat: 0.0553, lng: 40.3086 },
  { id: 'MSL', name: 'Masalani Health Centre', short: 'Masalani', county: 'Garissa', tier: 'centre', lat: -1.6994, lng: 40.1214 },
  { id: 'ISL', name: 'Isiolo County Referral', short: 'Isiolo', county: 'Isiolo', tier: 'referral', lat: 0.3546, lng: 37.5822 },
  { id: 'MRT', name: 'Merti Health Centre', short: 'Merti', county: 'Isiolo', tier: 'centre', lat: 1.0667, lng: 38.6667 },
  { id: 'MRS', name: 'Marsabit County Referral', short: 'Marsabit', county: 'Marsabit', tier: 'referral', lat: 2.3349, lng: 37.9899 },
  { id: 'MYL', name: 'Moyale Sub-County Hospital', short: 'Moyale', county: 'Marsabit', tier: 'subcounty', lat: 3.5167, lng: 39.05 },
];

/** Demo-only enrolments: one pharmacist phone + PIN per facility. Hashed at startup, never stored in clear. */
export const ENROLMENTS = FACILITIES.map((f, i) => ({
  facilityId: f.id,
  phone: `+2547000001${String(i + 1).padStart(2, '0')}`,
  pin: String(4821 + i * 111),
}));

const BASE_DAILY_DEMAND = { TLD: 6, RHZE: 3, AL: 10, MRDT: 14, OXY: 4, ORSZ: 6 };
const TIER_FACTOR = { referral: 1, subcounty: 0.55, centre: 0.3 };
const HISTORY_DAYS = 28;

/**
 * The story the demo tells: three stockouts that a neighbour can fix today,
 * and one that no neighbour can reach, so it escalates.
 */
const SCENARIO = [
  { facilityId: 'MDR', productCode: 'TLD', cover: 8 },
  { facilityId: 'RHM', productCode: 'TLD', cover: 150, lots: [{ inDays: 55, share: 0.5 }, { inDays: 420, share: 0.5 }] },
  { facilityId: 'DDB', productCode: 'AL', cover: 9, spike: { lastDays: 10, factor: 2.6 } },
  { facilityId: 'GRS', productCode: 'AL', cover: 120, lots: [{ inDays: 40, share: 0.6 }, { inDays: 380, share: 0.4 }] },
  { facilityId: 'WJR', productCode: 'OXY', cover: 5 },
  { facilityId: 'HBW', productCode: 'OXY', cover: 130, lots: [{ inDays: 70, share: 0.55 }, { inDays: 400, share: 0.45 }] },
  { facilityId: 'MRS', productCode: 'RHZE', cover: 16 },
  { facilityId: 'MYL', productCode: 'RHZE', cover: 140 },
];

/** Deterministic PRNG so every demo run (and every test) sees the same network. */
function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const makeLots = (qty, plan, today) => {
  let allocated = 0;
  return plan.map(({ inDays, share }, i) => {
    const lotQty = i === plan.length - 1 ? qty - allocated : Math.round(qty * share);
    allocated += lotQty;
    return { expiry: isoDate(addDays(today, inDays)), qty: lotQty };
  });
};

export function createSeedState(today = new Date(), seed = 2026) {
  const random = mulberry32(seed);
  const scenario = new Map(SCENARIO.map((s) => [positionKey(s.facilityId, s.productCode), s]));
  const lots = {};
  const consumption = {};

  for (const facility of FACILITIES) {
    for (const product of PRODUCTS) {
      const key = positionKey(facility.id, product.code);
      const override = scenario.get(key);
      const base = BASE_DAILY_DEMAND[product.code] * TIER_FACTOR[facility.tier];

      const history = Array.from({ length: HISTORY_DAYS }, (_, day) => {
        const spike = override?.spike && day >= HISTORY_DAYS - override.spike.lastDays ? override.spike.factor : 1;
        return Math.max(0, Math.round(base * spike * (0.7 + 0.6 * random())));
      });

      const cover = override?.cover ?? 35 + random() * 35;
      const qty = Math.round(averageDailyConsumption(history) * cover);
      const lotPlan = override?.lots ?? [
        { inDays: 150 + Math.round(random() * 150), share: 0.6 },
        { inDays: 320 + Math.round(random() * 180), share: 0.4 },
      ];

      consumption[key] = history;
      lots[key] = makeLots(qty, lotPlan, today).sort((a, b) => a.expiry.localeCompare(b.expiry));
    }
  }

  return { network: 'North-Eastern Kenya cluster', facilities: FACILITIES, products: PRODUCTS, lots, consumption };
}
