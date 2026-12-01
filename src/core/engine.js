import { analyzeNetwork } from './analyze.js';
import { POLICY } from './policy.js';
import { planTransfers, summarize } from './rebalance.js';

/** One call from raw state to everything a dashboard, SMS reply or API needs. */
export function evaluate(state, today, policy = POLICY) {
  const positions = analyzeNetwork(state, today, policy);
  const plan = planTransfers(positions, state, policy);
  return { positions, plan, summary: summarize(positions, plan, policy) };
}

export { POLICY };
