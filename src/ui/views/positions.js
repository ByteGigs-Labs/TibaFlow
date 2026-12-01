import { POLICY, STATUS_RANK } from '../../core/policy.js';
import { h, mount } from '../dom.js';
import { fmtDate, fmtDays, fmtKES, fmtNumber, STATUS_LABEL } from '../format.js';

const SCALE_DAYS = 120;
const TIER_LABEL = { referral: 'Referral', subcounty: 'Sub-county', centre: 'Health centre' };

/** Styles set through CSSOM, not style attributes, so a strict CSP (no 'unsafe-inline') still allows them. */
const styled = (el, styles) => Object.assign(el.style, styles) && el;
const pct = (d) => `${(Math.min(d, SCALE_DAYS) / SCALE_DAYS) * 100}%`;

function coverBar(days, status) {
  const marker = (d) => styled(h('i', { class: 'bar__mark' }), { left: pct(d) });
  return h(
    'div',
    { class: 'bar' },
    styled(h('span', { class: `bar__fill bar__fill--${status}` }), { width: pct(Number.isFinite(days) ? days : SCALE_DAYS) }),
    [POLICY.leadTimeDays, POLICY.minCoverDays, POLICY.maxCoverDays].map(marker),
  );
}

export function renderPositions(el, { result, ui, facilityIndex, productIndex }) {
  const rows = result.positions
    .filter((p) => (ui.product === 'ALL' ? !['ok', 'idle'].includes(p.status) : p.productCode === ui.product))
    .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.daysOfCover - b.daysOfCover);

  mount(
    el,
    h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['Facility', 'Product', 'On hand', 'Use / day', 'Days of cover', 'Runs out', 'Will expire', 'Status'].map((c) => h('th', {}, c)))),
      h('tbody', {}, rows.map((p) =>
        h('tr', {},
          h('td', {}, h('strong', {}, facilityIndex[p.facilityId].short), h('span', { class: 'muted block' }, `${facilityIndex[p.facilityId].county} · ${TIER_LABEL[facilityIndex[p.facilityId].tier]}`)),
          h('td', {}, p.productCode),
          h('td', { class: 'num' }, fmtNumber(p.onHand)),
          h('td', { class: 'num' }, p.adc.toFixed(1)),
          h('td', {}, h('div', { class: 'cover' }, h('span', { class: 'num' }, fmtDays(p.daysOfCover)), coverBar(p.daysOfCover, p.status))),
          h('td', {}, p.status === 'critical' || p.status === 'low' ? fmtDate(p.stockoutDate) : '—'),
          h('td', { class: 'num' }, p.atRiskUnits ? h('span', { class: 'risk' }, `${p.atRiskUnits} · ${fmtKES(p.atRiskValue)}`) : '—'),
          h('td', {}, h('span', { class: `pill pill--${p.status}` }, STATUS_LABEL[p.status])),
        ),
      )),
    ),
    rows.length ? null : h('p', { class: 'empty muted' }, 'All facilities healthy for this selection.'),
    h('p', { class: 'legend muted' }, `Bar markers: ${POLICY.leadTimeDays}d resupply lead time · ${POLICY.minCoverDays}d minimum · ${POLICY.maxCoverDays}d surplus threshold. Product ${productIndex[ui.product]?.name ?? 'view: items needing attention'}.`),
  );
}
