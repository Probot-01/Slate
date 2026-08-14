import type { CanvasEvent } from '@slate/shared';

// Defines the boundary of the region
export type RegionBounds = {
  x: number;
  y: number;
  w: number;
  h: number;
};

// Resulting renderable state after reduction
export interface TimeLensState {
  strokes: Map<string, {
    points: {x:number, y:number, pressure?:number}[],
    color: string,
    size: number,
    bounds: RegionBounds
  }>;
  drafts: Map<string, {
    status: 'pending' | 'accepted',
    content?: string,
    contentType?: 'markdown' | 'latex',
    bounds: RegionBounds
  }>;
}

/**
 * Checks if two bounding boxes intersect.
 */
export function intersects(b1: RegionBounds, b2: RegionBounds): boolean {
  return !(
    b2.x > b1.x + b1.w || 
    b2.x + b2.w < b1.x || 
    b2.y > b1.y + b1.h ||
    b2.y + b2.h < b1.y
  );
}

/**
 * Computes the state of the canvas strictly inside the regionBounds, exactly at atTs.
 */
export function computeStateAtTime(events: CanvasEvent[], atTs: number, regionBounds: RegionBounds): TimeLensState {
  const state: TimeLensState = {
    strokes: new Map(),
    drafts: new Map()
  };

  // Sort events chronologically to be safe
  const sorted = [...events].sort((a, b) => a.ts - b.ts);

  // Group by targetId, strictly up to atTs
  const lastEventByTarget = new Map<string, CanvasEvent>();

  for (const ev of sorted) {
    if (ev.ts > atTs) continue;

    // Fast bounds check based on payload
    // If it's a discard event, it might not have bounds in the payload. We have to check if we care about it.
    let evBounds: RegionBounds | null = null;
    if ('bounds' in ev.payload) {
      evBounds = ev.payload.bounds as RegionBounds;
    } else if (ev.type === 'draft_discard') {
      // Draft discard lacks bounds in schema, inherit from previous if exists
      const prev = lastEventByTarget.get(ev.targetId);
      if (prev && 'bounds' in prev.payload) {
        evBounds = prev.payload.bounds as RegionBounds;
      }
    }

    if (evBounds && intersects(evBounds, regionBounds)) {
      lastEventByTarget.set(ev.targetId, ev);
    }
  }

  // Materialize final state based on the LAST event for each target
  for (const [targetId, ev] of lastEventByTarget.entries()) {
    switch (ev.type) {
      case 'stroke_add':
        state.strokes.set(targetId, {
          points: ev.payload.points,
          color: ev.payload.color,
          size: ev.payload.size,
          bounds: ev.payload.bounds
        });
        break;
      case 'stroke_erase':
        // Explicitly erased, so it doesn't exist at this time
        state.strokes.delete(targetId);
        break;
      case 'draft_create':
        state.drafts.set(targetId, {
          status: 'pending',
          bounds: ev.payload.bounds
        });
        break;
      case 'draft_accept':
        state.drafts.set(targetId, {
          status: 'accepted',
          bounds: ev.payload.bounds,
          content: ev.payload.content,
          contentType: ev.payload.contentType
        });
        break;
      case 'draft_discard':
        state.drafts.delete(targetId);
        break;
    }
  }

  return state;
}
