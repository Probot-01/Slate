import type { TraceEvent } from '@slate/shared';

// Represents partial trace data coming from the live SSE stream
export interface StreamMetricsDelta {
  requestId: string;
  segment: string;
  ms: number;
}

// Global EventBus for Trace Events
class EventBus extends EventTarget {
  emitMetricsDelta(delta: StreamMetricsDelta) {
    this.dispatchEvent(new CustomEvent('metrics-delta', { detail: delta }));
  }

  emitTraceResolved(trace: TraceEvent) {
    this.dispatchEvent(new CustomEvent('trace-resolved', { detail: trace }));
  }

  // To let the panel know when a new request has just started (clearing the active view)
  emitTraceStarted(partialTrace: Partial<TraceEvent>) {
    this.dispatchEvent(new CustomEvent('trace-started', { detail: partialTrace }));
  }
}

export const TraceEventBus = new EventBus();
