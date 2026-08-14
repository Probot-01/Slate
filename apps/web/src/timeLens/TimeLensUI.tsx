import { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { useEditor } from 'tldraw';
import type { CanvasEvent } from '@slate/shared';
import { globalEventDB } from './EventDB';
import { computeStateAtTime, type RegionBounds, type TimeLensState } from './reducer';

interface TimeLensUIProps {
  region: RegionBounds;
  onExit: () => void;
}

/** Color for each event type on the timeline tick marks */
const EVENT_TICK_COLOR: Record<string, string> = {
  stroke_add: 'var(--slate, #3D5A80)',
  stroke_erase: 'var(--coral, #D64550)',
  draft_create: 'var(--amber, #E0A458)',
  draft_accept: 'var(--amber, #E0A458)',
  draft_discard: 'var(--coral, #D64550)',
};

interface Ghost {
  id: string;
  bounds: RegionBounds;
  expiresAt: number;
}

export function TimeLensUI({ region, onExit }: TimeLensUIProps) {
  const editor = useEditor();
  const [events, setEvents] = useState<CanvasEvent[]>([]);
  const [ts, setTs] = useState<number>(0);
  const [minTs, setMinTs] = useState<number>(0);
  const [maxTs, setMaxTs] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);

  // Diff tracking
  const prevStateRef = useRef<TimeLensState | null>(null);
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const ghostTimerRef = useRef<number | null>(null);

  useEffect(() => {
    // Pure visual overlay — no store mutations.
  }, []);

  // Keyboard navigation: ArrowLeft/Right scrub ±5s, Escape exits
  useEffect(() => {
    const STEP_MS = 5_000;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onExit();
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setTs(prev => Math.max(minTs, prev - STEP_MS));
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setTs(prev => Math.min(maxTs, prev + STEP_MS));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [minTs, maxTs, onExit]);

  useEffect(() => {
    let active = true;
    globalEventDB.getAll().then(allEvents => {
      // Filter events that intersect the selected region
      const intersecting = allEvents.filter(ev => {
        let b = null;
        if ('bounds' in ev.payload) b = ev.payload.bounds;
        if (!b && ev.type === 'draft_discard') {
          return true;
        }
        if (b) {
          return !(b.x > region.x + region.w || b.x + b.w < region.x || b.y > region.y + region.h || b.y + b.h < region.y);
        }
        return false;
      });

      if (!active) return;
      setEvents(intersecting);

      if (intersecting.length === 0) {
        setError("No events found in this region.");
        return;
      } else {
        setError(null);
      }

      const allTs = intersecting.map(e => e.ts);
      const max = Math.max(...allTs);
      // Limit the scrubber axis to a maximum of 1 hour
      const min = Math.max(Math.min(...allTs), max - 60 * 60 * 1000);
      setMinTs(min);
      setMaxTs(max);
      setTs(max);
    });
    return () => { active = false; };
  }, [region]);

  // Compute state and diff
  const state = computeStateAtTime(events, ts, region);

  useEffect(() => {
    const prev = prevStateRef.current;
    if (!prev) {
      prevStateRef.current = state;
      return;
    }

    const currentStrokeIds = new Set(state.strokes.keys());
    const prevStrokeIds = new Set(prev.strokes.keys());
    const currentDraftIds = new Set(state.drafts.keys());
    const prevDraftIds = new Set(prev.drafts.keys());

    // Newly appeared
    const newAdded = new Set<string>();
    for (const id of currentStrokeIds) {
      if (!prevStrokeIds.has(id)) newAdded.add(id);
    }
    for (const id of currentDraftIds) {
      if (!prevDraftIds.has(id)) newAdded.add(id);
    }

    // Just disappeared — create ghosts
    const newGhosts: Ghost[] = [];
    const now = Date.now();
    for (const id of prevStrokeIds) {
      if (!currentStrokeIds.has(id)) {
        const stroke = prev.strokes.get(id);
        if (stroke?.bounds) {
          newGhosts.push({ id, bounds: stroke.bounds, expiresAt: now + 300 });
        }
      }
    }
    for (const id of prevDraftIds) {
      if (!currentDraftIds.has(id)) {
        const draft = prev.drafts.get(id);
        if (draft?.bounds) {
          newGhosts.push({ id, bounds: draft.bounds, expiresAt: now + 300 });
        }
      }
    }

    if (newAdded.size > 0) setAddedIds(newAdded);
    if (newGhosts.length > 0) {
      setGhosts(prev => [...prev, ...newGhosts]);
    }

    prevStateRef.current = state;

    // Clear addedIds after animation duration
    if (newAdded.size > 0) {
      setTimeout(() => setAddedIds(new Set()), 250);
    }
  }, [ts, state]);

  // Clean up expired ghosts
  useEffect(() => {
    if (ghosts.length === 0) return;
    if (ghostTimerRef.current) clearTimeout(ghostTimerRef.current);
    ghostTimerRef.current = window.setTimeout(() => {
      const now = Date.now();
      setGhosts(prev => prev.filter(g => g.expiresAt > now));
    }, 350);
    return () => {
      if (ghostTimerRef.current) clearTimeout(ghostTimerRef.current);
    };
  }, [ghosts]);

  // Deduplicated event timestamps for tick marks
  const eventTicks = useMemo(() => {
    const seen = new Map<number, string>(); // ts -> type
    for (const ev of events) {
      if (ev.ts >= minTs && ev.ts <= maxTs) {
        seen.set(ev.ts, ev.type);
      }
    }
    return Array.from(seen.entries()).map(([t, type]) => ({ ts: t, type }));
  }, [events, minTs, maxTs]);

  const zoom = editor.getZoomLevel();
  const screenPos = editor.pageToScreen({ x: region.x, y: region.y });

  // Scrub position as fraction [0, 1]
  const range = maxTs - minTs || 1;
  const scrubFraction = (ts - minTs) / range;

  const visibleStrokeCount = state.strokes.size;
  const visibleDraftCount = state.drafts.size;

  return (
    <>
      {/* Banner */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        pointerEvents: 'none', border: '3px solid var(--slate, #3D5A80)', zIndex: 9999
      }}>
        <div style={{
          position: 'absolute', top: 12, right: 12,
          background: 'var(--slate, #3D5A80)', color: '#fff',
          padding: '6px 14px', borderRadius: 6,
          fontWeight: 600, fontSize: '12px',
          fontFamily: 'var(--font-ui, sans-serif)',
          display: 'flex', alignItems: 'center', gap: '10px',
          pointerEvents: 'auto',
          letterSpacing: '0.04em',
          textTransform: 'uppercase'
        }}>
          ◷ Time-Lens
          <button
            className="tl-focus-ring"
            onClick={onExit}
            style={{
              background: 'rgba(250,250,248,0.15)',
              border: '1px solid rgba(255,255,255,0.3)',
              color: '#fff',
              padding: '2px 10px',
              borderRadius: 4,
              cursor: 'pointer',
              fontFamily: 'var(--font-ui, sans-serif)',
              fontSize: '11px',
              fontWeight: 500
            }}
          >
            Exit
          </button>
        </div>
      </div>

      {/* Scrubber Panel */}
      <div style={{
        position: 'absolute', bottom: 24, left: '50%', transform: 'translateX(-50%)',
        background: 'rgba(250,250,248,0.95)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
        padding: '14px 20px 10px',
        borderRadius: 10,
        border: '1px solid rgba(107,107,117,0.2)',
        boxShadow: '0 2px 12px rgba(0,0,0,0.08)',
        zIndex: 10000, pointerEvents: 'auto', width: 440
      }}>
        {error ? (
          <div style={{ color: 'var(--graphite, #6B6B75)', textAlign: 'center', fontFamily: 'var(--font-ui, sans-serif)', fontSize: '13px' }}>{error}</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <label style={{ fontFamily: 'var(--font-ui, sans-serif)', fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--graphite, #6B6B75)' }}>
                Scrub History
              </label>
              <span style={{ fontFamily: 'var(--font-mono, monospace)', fontSize: '11px', color: 'var(--graphite, #6B6B75)' }}>
                {new Date(ts).toLocaleTimeString()}
              </span>
            </div>

            {/* Custom timeline strip */}
            <div style={{ position: 'relative', height: 24, marginTop: 2 }}>
              {/* Baseline — the "ledger line" */}
              <div style={{
                position: 'absolute', top: 11, left: 0, right: 0,
                height: 2, background: 'var(--graphite, #6B6B75)', borderRadius: 1, opacity: 0.35
              }} />

              {/* Event tick marks */}
              {eventTicks.map((tick, i) => {
                const frac = (tick.ts - minTs) / range;
                return (
                  <div
                    key={i}
                    title={`${tick.type} at ${new Date(tick.ts).toLocaleTimeString()}`}
                    onClick={() => setTs(tick.ts)}
                    style={{
                      position: 'absolute',
                      left: `${frac * 100}%`,
                      top: 6,
                      width: 6, height: 6,
                      borderRadius: '50%',
                      background: EVENT_TICK_COLOR[tick.type] || 'var(--graphite)',
                      transform: 'translateX(-3px)',
                      cursor: 'pointer',
                      zIndex: 1,
                      boxShadow: '0 0 0 2px rgba(250,250,248,0.9)'
                    }}
                  />
                );
              })}

              {/* Ink-drop scrub marker */}
              <svg
                style={{
                  position: 'absolute',
                  left: `${scrubFraction * 100}%`,
                  top: 0,
                  transform: 'translateX(-8px)',
                  zIndex: 3,
                  pointerEvents: 'none',
                  filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.15))'
                }}
                width="16" height="24" viewBox="0 0 16 24"
              >
                {/* Ink-drop shape: circle bottom + point top */}
                <path
                  d="M8 2 C8 2, 2 10, 2 14 C2 17.3 4.7 20 8 20 C11.3 20 14 17.3 14 14 C14 10, 8 2, 8 2Z"
                  fill="var(--ink, #1A1A1E)"
                />
                <circle cx="8" cy="14" r="2.5" fill="var(--paper, #FAFAF8)" />
              </svg>

              {/* Transparent range input overlay for drag interaction */}
              <input
                className="tl-timeline-range"
                type="range"
                min={minTs}
                max={maxTs}
                value={ts}
                onChange={(e) => setTs(Number(e.target.value))}
              />
            </div>

            {/* Live readout */}
            <div style={{
              fontFamily: 'var(--font-mono, monospace)',
              fontSize: '11px',
              color: 'var(--graphite, #6B6B75)',
              display: 'flex',
              justifyContent: 'space-between',
              marginTop: 2
            }}>
              <span>{visibleStrokeCount} stroke{visibleStrokeCount !== 1 ? 's' : ''}, {visibleDraftCount} draft{visibleDraftCount !== 1 ? 's' : ''} visible</span>
              <span>{eventTicks.length} event{eventTicks.length !== 1 ? 's' : ''}</span>
            </div>
          </div>
        )}
      </div>

      {/* Canvas Overlay for Region */}
      <div style={{
        position: 'absolute',
        top: 0, left: 0, width: '100%', height: '100%',
        pointerEvents: 'none',
        zIndex: 500
      }}>
        <div style={{
          position: 'absolute',
          top: screenPos.y,
          left: screenPos.x,
          width: region.w * zoom,
          height: region.h * zoom,
          background: 'var(--paper, #FAFAF8)',
          boxShadow: '0 0 0 2px var(--slate, #3D5A80)',
          overflow: 'hidden'
        }}>
          {/* Render Strokes */}
          {Array.from(state.strokes.entries()).map(([id, stroke]) => {
            const isNew = addedIds.has(id);
            return (
              <svg
                key={id}
                style={{
                  position: 'absolute', top: 0, left: 0, width: '100%', height: '100%',
                  overflow: 'visible',
                  animation: isNew ? 'tl-diff-fade-in 200ms ease-out' : undefined,
                }}
              >
                <polyline
                  points={stroke.points.map(p => {
                    const rx = (p.x - region.x) * zoom;
                    const ry = (p.y - region.y) * zoom;
                    return `${rx},${ry}`;
                  }).join(' ')}
                  fill="none"
                  stroke={stroke.color}
                  strokeWidth={stroke.size * zoom}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            );
          })}

          {/* Ghost outlines for removed shapes */}
          {ghosts.map(ghost => {
            const rx = (ghost.bounds.x - region.x) * zoom;
            const ry = (ghost.bounds.y - region.y) * zoom;
            const rw = ghost.bounds.w * zoom;
            const rh = ghost.bounds.h * zoom;
            return (
              <div
                key={`ghost-${ghost.id}`}
                style={{
                  position: 'absolute', left: rx, top: ry, width: rw, height: rh,
                  border: '2px solid var(--coral, #D64550)',
                  borderRadius: 4,
                  animation: 'tl-diff-ghost-out 300ms ease-out forwards',
                  pointerEvents: 'none'
                }}
              />
            );
          })}

          {/* Render Drafts */}
          {Array.from(state.drafts.entries()).map(([id, draft]) => {
            const rx = (draft.bounds.x - region.x) * zoom;
            const ry = (draft.bounds.y - region.y) * zoom;
            const rw = draft.bounds.w * zoom;
            const rh = draft.bounds.h * zoom;
            const isNew = addedIds.has(id);

            return (
              <div key={id} style={{
                position: 'absolute', left: rx, top: ry, width: rw, height: rh,
                border: draft.status === 'pending'
                  ? '2px dashed var(--amber, #E0A458)'
                  : '1px solid rgba(107,107,117,0.2)',
                background: draft.status === 'pending'
                  ? 'rgba(224, 164, 88, 0.08)'
                  : 'var(--paper, #FAFAF8)',
                padding: 8,
                fontFamily: 'var(--font-ui, sans-serif)',
                fontSize: 14 * zoom,
                color: 'var(--ink, #1A1A1E)',
                borderRadius: 4,
                animation: isNew ? 'tl-diff-fade-in 200ms ease-out' : undefined,
              }}>
                {draft.status === 'pending' ? (
                  <span style={{ color: 'var(--amber, #E0A458)', fontWeight: 500 }}>Streaming…</span>
                ) : draft.content}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
