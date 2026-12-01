const DAY_MS = 86_400_000;

/** Midnight UTC timestamp for any date-like value. */
export const toDay = (value) => {
  const d = new Date(value);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

export const daysBetween = (from, to) => Math.round((toDay(to) - toDay(from)) / DAY_MS);
export const addDays = (date, days) => new Date(toDay(date) + days * DAY_MS);
export const isoDate = (date) => new Date(toDay(date)).toISOString().slice(0, 10);

/** Last calendar day of a 1-based month, as ISO date (pharma expiry convention). */
export const endOfMonth = (year, month) => isoDate(Date.UTC(year, month, 0));

export const positionKey = (facilityId, productCode) => `${facilityId}|${productCode}`;

export const sum = (values, pick = (v) => v) => values.reduce((acc, v) => acc + pick(v), 0);

export const indexBy = (items, field) => Object.fromEntries(items.map((item) => [item[field], item]));

const EARTH_RADIUS_KM = 6371;
const rad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in km. */
export function distanceKm(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export class DomainError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DomainError';
  }
}
