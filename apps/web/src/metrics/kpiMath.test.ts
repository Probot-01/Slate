import { describe, it, expect } from 'vitest';
import { calculateCPAD, calculateDAR, calculateWTR, calculateBC } from './kpiMath';
import type { TraceEvent } from '@slate/shared';

// Helper to create mock traces
function createMockTrace(overrides: Partial<TraceEvent>): TraceEvent {
  return {
    request_id: 'req_123',
    session_id: 'sess_123',
    ts_start: new Date().toISOString(),
    trigger: 'explicit',
    provider: 'google',
    model: 'gemini-3.5-flash-lite',
    effort: 'low',
    config_id: 'cfg_1',
    input: { crop_px: [100, 100], format: 'png', bytes: 100, zoom: 1, stroke_count: 1, prompt_chars: 10 },
    latency_ms: { t_capture: 10, t_dispatch: 10, ttfb: 100, ttft: 50, t_stream: 100, t_render: 10, e2e: 280 },
    tokens: { input_text: 50, input_image: 250, input_image_source: 'estimated', output: 100, reasoning: 0, cache_read: 0, total: 400 },
    cost_usd: 0.001,
    outcome: 'accepted',
    error: null,
    retries: 0,
    ...overrides
  } as TraceEvent;
}

describe('KPI Math', () => {
  it('calculates CPAD (Cost Per Accepted Draft) correctly', () => {
    const traces = [
      createMockTrace({ cost_usd: 0.010, outcome: 'accepted' }),
      createMockTrace({ cost_usd: 0.005, outcome: 'cancelled' }), // Included in total cost
      createMockTrace({ cost_usd: 0.015, outcome: 'accepted' }),
    ];
    // Total cost = 0.030. Accepted = 2. CPAD = 0.015
    expect(calculateCPAD(traces)).toBeCloseTo(0.015);
  });

  it('handles CPAD with 0 accepted drafts', () => {
    const traces = [createMockTrace({ cost_usd: 0.010, outcome: 'cancelled' })];
    expect(calculateCPAD(traces)).toBe(0);
  });

  it('calculates DAR (Draft Acceptance Rate) correctly', () => {
    const traces = [
      createMockTrace({ outcome: 'accepted' }),
      createMockTrace({ outcome: 'accepted' }),
      createMockTrace({ outcome: 'discarded' }),
      createMockTrace({ outcome: 'cancelled' }),
    ];
    // 2 accepted / 4 total = 0.5
    expect(calculateDAR(traces)).toBe(0.5);
  });

  it('handles DAR with empty traces', () => {
    expect(calculateDAR([])).toBe(0);
  });

  it('calculates WTR (Wasted Token Ratio) correctly', () => {
    const traces = [
      createMockTrace({ outcome: 'accepted', tokens: { total: 1000 } as any }),
      createMockTrace({ outcome: 'discarded', tokens: { total: 500 } as any }), // Wasted
      createMockTrace({ outcome: 'cancelled', tokens: { total: 300 } as any }), // Wasted
      createMockTrace({ outcome: 'error', tokens: { total: 200 } as any }), // Wasted
    ];
    // Total = 2000. Wasted = 1000. WTR = 0.5
    expect(calculateWTR(traces)).toBe(0.5);
  });

  it('calculates BC (Budget Compliance) correctly', () => {
    const traces = [
      createMockTrace({ latency_ms: { e2e: 1000 } as any }), // Under 8000
      createMockTrace({ latency_ms: { e2e: 7999 } as any }), // Under 8000
      createMockTrace({ latency_ms: { e2e: 8000 } as any }), // Under 8000 (inclusive)
      createMockTrace({ latency_ms: { e2e: 8001 } as any }), // Over 8000
      createMockTrace({ latency_ms: { e2e: 12000 } as any }), // Over 8000
    ];
    // 3 under / 5 total = 0.6
    expect(calculateBC(traces)).toBe(0.6);
  });
});
