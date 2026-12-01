import { evaluate } from '../core/engine.js';
import { createSmsGateway } from '../core/gateway.js';
import { buildRegistry } from '../core/security.js';
import { createStore } from '../core/store.js';
import { indexBy } from '../core/util.js';
import { createSeedState, ENROLMENTS } from '../data/seed.js';
import { h, mount } from './dom.js';
import { downloadCsv, fmtDate, fmtKES } from './format.js';
import { renderAudit } from './views/audit.js';
import { renderKpis } from './views/kpis.js';
import { renderMap } from './views/map.js';
import { renderPositions } from './views/positions.js';
import { createSmsPanel } from './views/sms.js';
import { renderTransfers } from './views/transfers.js';

const $ = (id) => document.getElementById(id);
const DASHBOARD_ACTOR = 'county-pharmacist';

async function main() {
  const today = new Date();
  const store = createStore(createSeedState(today));
  const registry = await buildRegistry(ENROLMENTS);
  const receive = createSmsGateway({ store, registry, today: () => today });

  const { facilities, products, network } = store.getState();
  const facilityIndex = indexBy(facilities, 'id');
  const productIndex = indexBy(products, 'code');
  const ui = { product: 'ALL', messages: [], toast: null };
  let seq = 0;

  const actions = {
    approve(t) {
      store.dispatch({ type: 'TRANSFER', transferId: t.id, productCode: t.productCode, fromId: t.fromId, toId: t.toId, lots: t.lots, actor: DASHBOARD_ACTOR, channel: 'dashboard' });
      toast(`Dispatched ${t.qty} ${t.productCode} ${facilityIndex[t.fromId].short} → ${facilityIndex[t.toId].short}${t.rescuedValue ? ` · ${fmtKES(t.rescuedValue)} saved from expiry` : ''}`);
    },
    waybill(transfers) {
      downloadCsv(`tibaflow-waybill-${today.toISOString().slice(0, 10)}.csv`, [
        ['transfer_id', 'product', 'from', 'to', 'distance_km', 'qty', 'lot_expiry', 'lot_qty'],
        ...transfers.flatMap((t) => t.lots.map((l) => [t.id, t.productCode, facilityIndex[t.fromId].name, facilityIndex[t.toId].name, t.distanceKm, t.qty, l.expiry, l.qty])),
      ]);
    },
  };

  const updateThread = createSmsPanel($('sms'), { enrolments: ENROLMENTS, facilityIndex }, async (sender, text) => {
    const who = facilityIndex[sender.facilityId].short;
    ui.messages.push({ direction: 'out', text, who, at: new Date().toISOString() });
    const res = await receive({ from: sender.phone, text, messageId: `${sender.phone}-${++seq}` });
    ui.messages.push({ direction: 'in', text: res.reply, ok: res.ok, who: 'TibaFlow', at: new Date().toISOString() });
    updateThread(ui.messages.slice(-8));
  });

  function toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('toast--show');
    clearTimeout(ui.toast);
    ui.toast = setTimeout(() => el.classList.remove('toast--show'), 3800);
  }

  function renderTabs() {
    const tabs = [{ code: 'ALL', label: 'All products' }, ...products.map((p) => ({ code: p.code, label: `${p.code} · ${p.program}` }))];
    mount($('tabs'), tabs.map((t) =>
      h('button', { role: 'tab', class: 'tab', 'aria-selected': String(ui.product === t.code), onClick: () => { ui.product = t.code; render(); } }, t.label),
    ));
  }

  function render() {
    const state = store.getState();
    const result = evaluate(state, today);
    const model = { state, result, ui, facilityIndex, productIndex, log: store.getLog() };
    renderTabs();
    renderKpis($('kpis'), result);
    renderMap($('map'), model);
    renderTransfers($('transfers'), model, actions);
    renderPositions($('positions'), model);
    renderAudit($('audit'), model);
    $('export').onclick = () => actions.waybill(result.plan.transfers);
  }

  $('network').textContent = `${network} · ${facilities.length} facilities`;
  $('today').textContent = fmtDate(today);
  store.subscribe(render);
  updateThread([]);
  render();
}

main().catch((error) => {
  document.body.prepend(h('p', { class: 'fatal' }, `TibaFlow failed to start: ${error.message}`));
});
