import { h, mount } from '../dom.js';
import { fmtDate, fmtDays, fmtKES } from '../format.js';

function transferCard(t, { facilityIndex, productIndex }, actions) {
  const from = facilityIndex[t.fromId];
  const to = facilityIndex[t.toId];
  return h(
    'article',
    { class: `card card--${t.urgency}` },
    h('header', { class: 'card__head' },
      h('span', { class: `pill pill--${t.urgency}` }, t.urgency === 'critical' ? 'Urgent' : 'Low stock'),
      h('span', { class: 'card__product' }, productIndex[t.productCode].name),
    ),
    h('p', { class: 'card__route' }, h('strong', {}, from.short), ' → ', h('strong', {}, to.short), h('span', { class: 'muted' }, ` · ${t.distanceKm} km`)),
    h('dl', { class: 'card__facts' },
      h('div', {}, h('dt', {}, 'Move'), h('dd', {}, `${t.qty} ${productIndex[t.productCode].unit}s`)),
      h('div', {}, h('dt', {}, `${to.short} cover`), h('dd', {}, `${fmtDays(t.coverBefore)} → ${fmtDays(t.coverAfter)}`)),
      h('div', {}, h('dt', {}, 'Saved from expiry'), h('dd', {}, t.rescuedValue ? fmtKES(t.rescuedValue) : '—')),
    ),
    h('p', { class: 'card__lots muted' }, `Lots: ${t.lots.map((l) => `${l.qty} exp ${fmtDate(l.expiry)}`).join(', ')}`),
    h('div', { class: 'card__actions' },
      h('button', { class: 'btn btn--primary', onClick: () => actions.approve(t) }, 'Approve & dispatch'),
      h('button', { class: 'btn btn--ghost', onClick: () => actions.waybill([t]) }, 'Waybill CSV'),
    ),
  );
}

function escalationCard(u, { facilityIndex, productIndex }) {
  const nearest = u.nearestDonor ? `Nearest surplus: ${facilityIndex[u.nearestDonor.facilityId].short}, ${u.nearestDonor.km} km (beyond range).` : 'No surplus anywhere in the network.';
  return h(
    'article',
    { class: 'card card--escalate' },
    h('header', { class: 'card__head' }, h('span', { class: 'pill pill--escalate' }, 'Escalate'), h('span', { class: 'card__product' }, productIndex[u.productCode].name)),
    h('p', { class: 'card__route' }, h('strong', {}, facilityIndex[u.facilityId].short), h('span', { class: 'muted' }, ` · ${fmtDays(u.daysOfCover)} cover`)),
    h('p', { class: 'muted' }, `Short ${u.units} units. ${nearest} Emergency order to county store / KEMSA.`),
  );
}

export function renderTransfers(el, model, actions) {
  const inScope = (code) => model.ui.product === 'ALL' || model.ui.product === code;
  const transfers = model.result.plan.transfers.filter((t) => inScope(t.productCode));
  const unmet = model.result.plan.unmet.filter((u) => inScope(u.productCode));

  if (!transfers.length && !unmet.length) {
    mount(el, h('div', { class: 'empty' }, h('strong', {}, 'No action needed'), h('p', { class: 'muted' }, 'Every facility in scope has at least 30 days of cover.')));
    return;
  }
  mount(el, transfers.map((t) => transferCard(t, model, actions)), unmet.map((u) => escalationCard(u, model)));
}
