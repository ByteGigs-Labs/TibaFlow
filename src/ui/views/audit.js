import { h, mount } from '../dom.js';
import { fmtTime } from '../format.js';

const describe = (e, facilityIndex) => {
  switch (e.type) {
    case 'TRANSFER':
      return `${e.lots.reduce((n, l) => n + l.qty, 0)} ${e.productCode} ${facilityIndex[e.fromId].short} → ${facilityIndex[e.toId].short}`;
    case 'DISPENSED':
      return `${facilityIndex[e.facilityId].short} dispensed ${e.qty} ${e.productCode}`;
    case 'STOCK_COUNT':
      return `${facilityIndex[e.facilityId].short} counted ${e.qty} ${e.productCode} (exp ${e.expiry})`;
    default:
      return e.type;
  }
};

export function renderAudit(el, { log, facilityIndex }) {
  mount(
    el,
    log.length
      ? h('ol', { class: 'audit' }, [...log].reverse().map((e) =>
          h('li', {}, h('code', {}, `#${String(e.seq).padStart(3, '0')}`), h('span', { class: 'audit__type' }, e.type), h('span', {}, describe(e, facilityIndex)), h('span', { class: 'muted' }, `${e.channel} · ${e.actor} · ${fmtTime(e.at)}`)),
        ))
      : h('p', { class: 'muted' }, 'No events yet. Every SMS and approval is recorded here, append-only.'),
  );
}
