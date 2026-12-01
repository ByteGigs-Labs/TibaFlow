import { POLICY, STATUS_RANK } from '../../core/policy.js';
import { mount, svg } from '../dom.js';
import { fmtDays } from '../format.js';

const WIDTH = 560;
const HEIGHT = 600;
const PAD = 84;
const KM_PER_DEGREE = 111.32;

function projection(facilities) {
  const lats = facilities.map((f) => f.lat);
  const lngs = facilities.map((f) => f.lng);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const scale = Math.min((WIDTH - 2 * PAD) / (maxLng - minLng), (HEIGHT - 2 * PAD) / (maxLat - minLat));
  const offsetX = (WIDTH - (maxLng - minLng) * scale) / 2;
  const offsetY = (HEIGHT - (maxLat - minLat) * scale) / 2;
  return {
    scale,
    bounds: { minLat, maxLat, minLng, maxLng },
    point: (f) => ({ x: offsetX + (f.lng - minLng) * scale, y: offsetY + (maxLat - f.lat) * scale }),
  };
}

/**
 * Quadratic arc between two points. The arc bulges, and its label sits, on the side
 * away from node labels (which are drawn to the right): left of mostly-vertical hops,
 * above mostly-horizontal ones. Short hops bend more so the label clears both nodes.
 */
const curve = (a, b, bend = 0.18) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const normal = { x: -dy / len, y: dx / len };
  const vertical = Math.abs(dy) > Math.abs(dx);
  const side = (vertical ? normal.x : normal.y) < 0 ? 1 : -1;
  const k = side * (len < 90 ? 0.45 : Math.abs(bend));
  const mx = (a.x + b.x) / 2 + normal.x * len * k;
  const my = (a.y + b.y) / 2 + normal.y * len * k;
  const mid = { x: (a.x + 2 * mx + b.x) / 4, y: (a.y + 2 * my + b.y) / 4 };
  const off = Math.sign(k) * 12;
  return {
    d: `M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`,
    label: { x: mid.x + normal.x * off, y: mid.y + normal.y * off + 4, anchor: vertical ? 'end' : 'middle' },
  };
};

/** Trim a line so the arrowhead stops at the node edge instead of under it. */
const shorten = (a, b, by) => {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: b.x - ((b.x - a.x) / len) * by, y: b.y - ((b.y - a.y) / len) * by };
};

function graticule(proj) {
  const lines = [];
  const { minLat, maxLat, minLng, maxLng } = proj.bounds;
  for (let lat = Math.ceil(minLat - 1); lat <= Math.floor(maxLat + 1); lat++) {
    const { y } = proj.point({ lat, lng: minLng });
    lines.push(svg('line', { x1: 0, x2: WIDTH, y1: y, y2: y, class: 'grid' }), svg('text', { x: 6, y: y - 4, class: 'grid-label' }, `${Math.abs(lat)}°${lat >= 0 ? 'N' : 'S'}`));
  }
  for (let lng = Math.ceil(minLng - 1); lng <= Math.floor(maxLng + 1); lng++) {
    const { x } = proj.point({ lat: maxLat, lng });
    lines.push(svg('line', { x1: x, x2: x, y1: 0, y2: HEIGHT, class: 'grid' }), svg('text', { x: x + 4, y: HEIGHT - 6, class: 'grid-label' }, `${lng}°E`));
  }
  return lines;
}

export function renderMap(el, { state, result, ui, facilityIndex }) {
  const proj = projection(state.facilities);
  const inScope = (code) => ui.product === 'ALL' || ui.product === code;
  const positions = result.positions.filter((p) => inScope(p.productCode));
  const worst = (id) =>
    positions.filter((p) => p.facilityId === id).sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status])[0]?.status ?? 'idle';

  const transfers = result.plan.transfers.filter((t) => inScope(t.productCode));
  const unmet = result.plan.unmet.filter((u) => inScope(u.productCode));
  const reachRadius = POLICY.maxTransferKm / KM_PER_DEGREE * proj.scale;
  const nodeRadius = 9;

  const rings = state.facilities
    .filter((f) => worst(f.id) === 'critical' || worst(f.id) === 'low')
    .map((f) => {
      const p = proj.point(f);
      return svg('circle', { cx: p.x, cy: p.y, r: reachRadius, class: `reach reach--${worst(f.id)}` });
    });

  const flows = transfers.map((t) => {
    const a = proj.point(facilityIndex[t.fromId]);
    const b = proj.point(facilityIndex[t.toId]);
    const { d, label } = curve(a, shorten(a, b, nodeRadius + 4));
    return svg(
      'g',
      { class: 'flow' },
      svg('path', { d, class: 'flow__line', 'marker-end': 'url(#arrow)' }),
      svg('text', { x: label.x, y: label.y, 'text-anchor': label.anchor, class: 'flow__label' }, `${t.qty} ${t.productCode}`),
      svg('title', {}, `${t.qty} ${t.productCode}: ${facilityIndex[t.fromId].short} → ${facilityIndex[t.toId].short} (${t.distanceKm} km)`),
    );
  });

  const escalations = unmet
    .filter((u) => u.nearestDonor)
    .map((u) => {
      const a = proj.point(facilityIndex[u.nearestDonor.facilityId]);
      const b = proj.point(facilityIndex[u.facilityId]);
      const end = shorten(a, b, nodeRadius + 4);
      const { d } = curve(a, end, -0.12);
      const labelAt = { x: a.x + (end.x - a.x) * 0.22, y: a.y + (end.y - a.y) * 0.22 };
      return svg(
        'g',
        { class: 'escalation' },
        svg('path', { d, class: 'escalation__line' }),
        svg('text', { x: labelAt.x, y: labelAt.y + 16, class: 'escalation__label' }, `${u.nearestDonor.km} km · out of range`),
      );
    });

  const nodes = state.facilities.map((f) => {
    const p = proj.point(f);
    const status = worst(f.id);
    const cover = positions.filter((x) => x.facilityId === f.id).map((x) => `${x.productCode} ${fmtDays(x.daysOfCover)}`).join(' · ');
    return svg(
      'g',
      { class: `node node--${status}`, transform: `translate(${p.x},${p.y})` },
      svg('circle', { r: f.tier === 'referral' ? nodeRadius + 2 : nodeRadius }),
      f.labelLeft
        ? svg('text', { x: -15, y: 4, class: 'node__label node__label--left' }, f.short)
        : svg('text', { x: 15, y: 4, class: 'node__label' }, f.short),
      svg('title', {}, `${f.name} — ${cover}`),
    );
  });

  mount(
    el,
    svg(
      'svg',
      { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img', 'aria-label': 'Facility network map with proposed transfers' },
      svg('defs', {}, svg('marker', { id: 'arrow', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, svg('path', { d: 'M0,0 L10,5 L0,10 z', class: 'arrowhead' }))),
      graticule(proj),
      rings,
      escalations,
      flows,
      nodes,
    ),
  );
}
