import { useEffect, useState } from 'react';
import { TraceEventBus, type StreamMetricsDelta } from './TraceEventBus';
import type { TraceEvent } from '@slate/shared';
import { calculateCPAD, calculateDAR, calculateWTR, calculateBC } from './kpiMath';

export function MetricsPanel({ open }: { open: boolean }) {
  const [activeTrace, setActiveTrace] = useState<Partial<TraceEvent> | null>(null);
  const [sessionTraces, setSessionTraces] = useState<TraceEvent[]>([]);
  const [showLog, setShowLog] = useState(false);

  useEffect(() => {
    const handleStart = (e: Event) => {
      const customEvent = e as CustomEvent<Partial<TraceEvent>>;
      setActiveTrace(customEvent.detail);
    };

    const handleDelta = (e: Event) => {
      const delta = (e as CustomEvent<StreamMetricsDelta>).detail;
      setActiveTrace((prev) => {
        if (!prev) return prev;
        
        // Update latency_ms dynamically (unless it's 'usage', which doesn't map to latency_ms)
        if (delta.segment !== 'usage') {
          return {
            ...prev,
            latency_ms: {
              ...prev.latency_ms,
              [delta.segment]: delta.ms
            }
          };
        }
        return prev;
      });
    };

    const handleResolved = (e: Event) => {
      const trace = (e as CustomEvent<TraceEvent>).detail;
      console.log('[Metrics] trace-resolved received:', JSON.stringify({ tokens: trace.tokens, cost_usd: trace.cost_usd, outcome: trace.outcome }, null, 2));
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
      display: open ? undefined : 'none',
      width: '320px',
      height: '100%',
      borderLeft: '1px solid rgba(107,107,117,0.3)',
      background: 'rgba(250,250,248,0.92)',
      backdropFilter: 'blur(12px)',
      WebkitBackdropFilter: 'blur(12px)',
      padding: '20px',
      boxSizing: 'border-box',
      fontFamily: 'var(--font-ui)',
      color: 'var(--ink)',
      overflowY: 'auto'
    }}>
      <h2 style={{ margin: '0 0 16px 0', fontSize: '16px', fontWeight: 600, color: 'var(--ink)', letterSpacing: '-0.01em' }}>Metrics &amp; Tracing</h2>

      <div style={{ marginBottom: '20px' }}>
        <h3 style={{ fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--graphite)', borderBottom: '1px solid rgba(107,107,117,0.2)', paddingBottom: '4px', marginBottom: '8px' }}>Session Totals</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '13px' }}>
          <div><span style={{ color: 'var(--graphite)' }}>Requests</span> <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '12px' }}>{sessionTraces.length + (activeTrace ? 1 : 0)}</strong></div>
          <div><span style={{ color: 'var(--graphite)' }}>Tokens</span> <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '12px' }}>{totalTokens}</strong></div>
          <div><span style={{ color: 'var(--graphite)' }}>Cost</span> <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '12px' }}>${totalCost.toFixed(5)}</strong></div>
        </div>
      </div>

      <div style={{ marginBottom: '20px' }}>
        <h3 style={{ fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--graphite)', borderBottom: '1px solid rgba(107,107,117,0.2)', paddingBottom: '4px', marginBottom: '8px' }}>Key Performance Indicators</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '13px' }}>
          <div title="Cost Per Accepted Draft"><span style={{ color: 'var(--graphite)' }}>CPAD</span> <span style={{ fontFamily: 'var(--font-mono)', fontSize: '12px' }}>${calculateCPAD(sessionTraces).toFixed(5)}</span></div>
          <div title="Draft Acceptance Rate"><span style={{ color: 'var(--graphite)' }}>DAR</span> <span style={{ fontFamily: 'var(--font-mono)', fontSize: '12px' }}>{(calculateDAR(sessionTraces) * 100).toFixed(1)}%</span></div>
          <div title="Wasted Token Ratio"><span style={{ color: 'var(--graphite)' }}>WTR</span> <span style={{ fontFamily: 'var(--font-mono)', fontSize: '12px' }}>{(calculateWTR(sessionTraces) * 100).toFixed(1)}%</span></div>
          <div title="Budget Compliance"><span style={{ color: 'var(--graphite)' }}>BC</span> <span style={{ fontFamily: 'var(--font-mono)', fontSize: '12px' }}>{(calculateBC(sessionTraces) * 100).toFixed(1)}%</span></div>
        </div>
      </div>

      {displayTrace && displayTrace.latency_ms && (
        <div style={{ marginBottom: '20px' }}>
          <h3 style={{ fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--graphite)', borderBottom: '1px solid rgba(107,107,117,0.2)', paddingBottom: '4px', marginBottom: '8px' }}>
            Latency {activeTrace ? <span style={{ color: 'var(--amber)', fontWeight: 500, textTransform: 'none' }}>(streaming…)</span> : <span style={{ textTransform: 'none' }}>(finished)</span>}
          </h3>
          <div style={{ fontSize: '12px', fontFamily: 'var(--font-mono)', lineHeight: '1.8' }}>
            {(['t_capture', 't_dispatch', 'ttfb', 'ttft', 't_stream'] as const).map(key => (
              <div key={key} style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--graphite)' }}>{key}</span>
                <span>{Math.round((displayTrace.latency_ms as any)[key] || 0)}ms</span>
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, borderTop: '1px solid rgba(107,107,117,0.15)', paddingTop: '4px', marginTop: '4px' }}>
              <span>e2e</span>
              <span>{Math.round(displayTrace.latency_ms.t_render || 0)}ms ({Math.round(displayTrace.latency_ms.e2e || 0)}ms)</span>
            </div>
          </div>
        </div>
      )}

      <div>
        <button 
          className="tl-focus-ring"
          onClick={() => setShowLog(!showLog)}
          style={{ width: '100%', padding: '6px', background: 'rgba(107,107,117,0.12)', border: '1px solid rgba(107,107,117,0.2)', borderRadius: '4px', cursor: 'pointer', fontSize: '11px', fontFamily: 'var(--font-ui)', color: 'var(--graphite)' }}
        >
          {showLog ? 'Hide Raw Event Log' : 'Show Raw Event Log'}
        </button>
        {showLog && (
          <pre style={{ 
            marginTop: '8px', 
            background: 'rgba(107,107,117,0.08)', 
            border: '1px solid rgba(107,107,117,0.15)',
            borderRadius: '4px',
            padding: '8px', 
            fontSize: '10px', 
            fontFamily: 'var(--font-mono)',
            color: 'var(--ink)',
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
