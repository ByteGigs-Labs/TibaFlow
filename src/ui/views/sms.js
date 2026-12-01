import { h, mount } from '../dom.js';
import { fmtTime } from '../format.js';

const examples = (pin) => [
  { label: 'Check balance', text: `BAL ${pin} TLD` },
  { label: 'Report dispensing', text: `DSP ${pin} AL 12; TLD 3` },
  { label: 'Stock count', text: `STK ${pin} OXY 40 2027-08` },
  { label: 'Wrong PIN', text: 'BAL 0000 TLD' },
];

/** Builds the simulator once; returns an updater for the thread so typing is never interrupted by re-renders. */
export function createSmsPanel(el, { enrolments, facilityIndex }, onSend) {
  let current = enrolments[0];
  const thread = h('ol', { class: 'thread', 'aria-live': 'polite' });
  const input = h('input', { class: 'input', maxlength: 320, autocomplete: 'off', spellcheck: 'false', 'aria-label': 'SMS text' });
  const chips = h('div', { class: 'chips' });
  const hint = h('p', { class: 'muted small' });

  const refreshChips = () => {
    hint.replaceChildren(`Sender ${current.phone} · demo PIN ${current.pin}`);
    mount(chips, examples(current.pin).map((ex) => h('button', { type: 'button', class: 'chip', onClick: () => { input.value = ex.text; input.focus(); } }, ex.label)));
  };

  const select = h(
    'select',
    { class: 'input', 'aria-label': 'Sending facility', onChange: (e) => { current = enrolments[e.target.selectedIndex]; refreshChips(); } },
    enrolments.map((e) => h('option', {}, facilityIndex[e.facilityId].name)),
  );

  const form = h(
    'form',
    { class: 'composer', onSubmit: async (e) => { e.preventDefault(); const text = input.value.trim(); if (!text) return; input.value = ''; await onSend(current, text); } },
    input,
    h('button', { class: 'btn btn--primary', type: 'submit' }, 'Send SMS'),
  );

  mount(el, h('div', { class: 'sms' }, h('label', { class: 'field' }, h('span', {}, 'Reporting facility'), select), hint, chips, thread, form));
  refreshChips();

  return (messages) => {
    mount(
      thread,
      messages.length
        ? messages.map((m) => h('li', { class: `bubble bubble--${m.direction}${m.ok === false ? ' bubble--error' : ''}` }, h('span', {}, m.text), h('time', {}, `${m.who} · ${fmtTime(m.at)}`)))
        : h('li', { class: 'thread__empty muted' }, 'Pick an example or type a command. Any feature phone works; no app or data bundle needed.'),
    );
    thread.scrollTop = thread.scrollHeight;
  };
}
