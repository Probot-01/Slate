import type { TraceEvent } from '@slate/shared';
import { BUDGET_MS } from './constants';

/**
 * CPAD = total cost / count(outcome === "accepted")
 */
export function calculateCPAD(traces: TraceEvent[]): number {
  let totalCost = 0;
  let acceptedCount = 0;

  for (const trace of traces) {
    totalCost += (trace.cost_usd || 0);
    if (trace.outcome === 'accepted') {
      acceptedCount++;
    }
  }

  return acceptedCount === 0 ? 0 : totalCost / acceptedCount;
}

/**
 * DAR = count(accepted) / count(all returned, i.e. not still pending)
 * Since this only processes completed TraceEvents, all items in the array are "returned".
 */
export function calculateDAR(traces: TraceEvent[]): number {
  if (traces.length === 0) return 0;
  
  let acceptedCount = 0;
  for (const trace of traces) {
    if (trace.outcome === 'accepted') {
      acceptedCount++;
    }
  }
  
  return acceptedCount / traces.length;
}

/**
 * WTR = sum(tokens.total where outcome in [discarded, cancelled, superseded, timeout, error]) / sum(tokens.total, all)
 */
export function calculateWTR(traces: TraceEvent[]): number {
  let wastedTokens = 0;
  let totalTokens = 0;
  
  const wastedOutcomes = ['discarded', 'cancelled', 'superseded', 'timeout', 'error'];

  for (const trace of traces) {
    const tokens = trace.tokens?.total || 0;
    totalTokens += tokens;
    
    if (wastedOutcomes.includes(trace.outcome)) {
      wastedTokens += tokens;
    }
  }

  return totalTokens === 0 ? 0 : wastedTokens / totalTokens;
}

/**
 * BC = count(latency_ms.e2e <= BUDGET_MS) / count(all)
 */
export function calculateBC(traces: TraceEvent[]): number {
  if (traces.length === 0) return 0;

  let underBudgetCount = 0;
  for (const trace of traces) {
    if ((trace.latency_ms?.e2e || 0) <= BUDGET_MS) {
      underBudgetCount++;
    }
  }

  return underBudgetCount / traces.length;
}
