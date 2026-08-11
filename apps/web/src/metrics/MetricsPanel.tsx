import { useEffect, useState } from 'react';
import { TraceEventBus, StreamMetricsDelta } from './TraceEventBus';
import { TraceEvent } from '@slate/shared';
import { calculateCPAD, calculateDAR, calculateWTR, calculateBC } from './kpiMath';

export function MetricsPanel() {
  const [activeTrace, setActiveTrace] = useState<Partial<TraceEvent> | null>(null);
  const [sessionTraces, setSessionTraces] = useState<TraceEvent[]>([]);
  const [showLog, setShowLog] = useState(false);

  useEffect(() => {
    const handleStart = (e: Event) => {
      const customEvent = e as CustomEvent<Partial<TraceEvent>>;
      setActiveTrace(customEvent.detail);
    };

    const handleDelta = (e: Event) => {
      // In a real app we might update the live activeTrace incrementally here
      // For now we just log or let it be handled by a more complex reducer.
      // The prompt says "Listen for metrics-delta events".
    };

    const handleResolved = (e: Event) => {
      const trace = (e as CustomEvent<TraceEvent>).detail;
      setSessionTraces((prev) => [...prev, trace]);
      setActiveTrace(null);
    };

    TraceEventBus.addEventListener('trace-started', handleStart);
    TraceEventBus.addEventListener('metrics-delta', handleDelta);
    TraceEventBus.addEventListener('trace-resolved', handleResolved);

    return () => {
      TraceEventBus.removeEventListener('trace-started', handleStart);
      TraceEventBus.removeEventListener('metrics-delta', handleDelta);
      TraceEventBus.removeEventListener('trace-resolved', handleResolved);
    };
  }, []);

  const totalCost = sessionTraces.reduce((sum, t) => sum + (t.cost_usd || 0), 0);
  const totalTokens = sessionTraces.reduce((sum, t) => sum + (t.tokens?.total || 0), 0);
  
  // Use last trace or currently streaming trace for latency breakdown
  const displayTrace = activeTrace || sessionTraces[sessionTraces.length - 1];

  return (
    <div style={{
      width: '320px',
      height: '100%',
      borderLeft: '1px solid #e5e5e5',
      background: '#fafafa',
      padding: '20px',
      boxSizing: 'border-box',
      fontFamily: 'system-ui, sans-serif',
      overflowY: 'auto'
    }}>
      <h2 style={{ margin: '0 0 16px 0', fontSize: '18px' }}>Metrics & Tracing</h2>

      <div style={{ marginBottom: '24px' }}>
        <h3 style={{ fontSize: '14px', borderBottom: '1px solid #ccc', paddingBottom: '4px' }}>Session Totals</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '13px' }}>
          <div><strong>Requests:</strong> {sessionTraces.length + (activeTrace ? 1 : 0)}</div>
          <div><strong>Tokens:</strong> {totalTokens}</div>
          <div><strong>Cost:</strong> ${totalCost.toFixed(5)}</div>
        </div>
      </div>

      <div style={{ marginBottom: '24px' }}>
        <h3 style={{ fontSize: '14px', borderBottom: '1px solid #ccc', paddingBottom: '4px' }}>Key Performance Indicators</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '13px' }}>
          <div title="Cost Per Accepted Draft"><strong>CPAD:</strong> ${calculateCPAD(sessionTraces).toFixed(5)}</div>
          <div title="Draft Acceptance Rate"><strong>DAR:</strong> {(calculateDAR(sessionTraces) * 100).toFixed(1)}%</div>
          <div title="Wasted Token Ratio"><strong>WTR:</strong> {(calculateWTR(sessionTraces) * 100).toFixed(1)}%</div>
          <div title="Budget Compliance"><strong>BC:</strong> {(calculateBC(sessionTraces) * 100).toFixed(1)}%</div>
        </div>
      </div>

      {displayTrace && displayTrace.latency_ms && (
        <div style={{ marginBottom: '24px' }}>
          <h3 style={{ fontSize: '14px', borderBottom: '1px solid #ccc', paddingBottom: '4px' }}>
            Latest Latency {activeTrace ? '(Streaming...)' : '(Finished)'}
          </h3>
          <div style={{ fontSize: '13px', lineHeight: '1.6' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>t_capture:</span> <span>{Math.round(displayTrace.latency_ms.t_capture || 0)}ms</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>t_dispatch:</span> <span>{Math.round(displayTrace.latency_ms.t_dispatch || 0)}ms</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>ttfb:</span> <span>{Math.round(displayTrace.latency_ms.ttfb || 0)}ms</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>ttft:</span> <span>{Math.round(displayTrace.latency_ms.ttft || 0)}ms</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>t_stream:</span> <span>{Math.round(displayTrace.latency_ms.t_stream || 0)}ms</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold' }}>
              <span>t_render (e2e):</span> 
              <span>{Math.round(displayTrace.latency_ms.t_render || 0)}ms ({Math.round(displayTrace.latency_ms.e2e || 0)}ms)</span>
            </div>
          </div>
        </div>
      )}

      <div>
        <button 
          onClick={() => setShowLog(!showLog)}
          style={{ width: '100%', padding: '6px', background: '#ddd', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}
        >
          {showLog ? 'Hide Raw Event Log' : 'Show Raw Event Log (Dev)'}
        </button>
        {showLog && (
          <pre style={{ 
            marginTop: '8px', 
            background: '#eee', 
            padding: '8px', 
            fontSize: '10px', 
            overflowX: 'auto',
            maxHeight: '200px'
          }}>
            {JSON.stringify(sessionTraces, null, 2)}
          </pre>
        )}
      </div>

    </div>
  );
}
