import { h, mount } from '../dom.js';
import { fmtKES, fmtNumber } from '../format.js';

const tile = ({ label, value, note, tone }) =>
  h('article', { class: `kpi kpi--${tone}` }, h('span', { class: 'kpi__label' }, label), h('strong', { class: 'kpi__value' }, value), h('span', { class: 'kpi__note' }, note));

export function renderKpis(el, { summary }) {
  mount(
    el,
    [
      { label: 'Stockouts within 14 days', value: summary.critical, note: `${summary.low} more running low`, tone: 'critical' },
      { label: 'Medicine set to expire on shelves', value: fmtKES(summary.atRiskValue), note: 'at current consumption', tone: 'surplus' },
      { label: 'Transfers ready to approve', value: summary.transfers, note: `${fmtNumber(summary.unitsMoved)} units · ${fmtKES(summary.rescuableValue)} rescued`, tone: 'accent' },
      { label: 'Stockouts preventable now', value: `${summary.stockoutsPrevented}/${summary.critical}`, note: `${summary.unmet} need escalation`, tone: 'ok' },
    ].map(tile),
  );
}
