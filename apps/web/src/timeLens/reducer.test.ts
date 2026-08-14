import { describe, it, expect } from 'vitest';
import { computeStateAtTime, type RegionBounds } from './reducer';
import type { CanvasEvent } from '@slate/shared';

describe('Time-Lens Reducer', () => {
  const region: RegionBounds = { x: 0, y: 0, w: 100, h: 100 };

  it('reconstructs stroke added then erased', () => {
    const events: CanvasEvent[] = [
      {
        id: 'e1',
        ts: 1000,
        type: 'stroke_add',
        targetId: 'shape1',
        payload: {
          bounds: { x: 10, y: 10, w: 10, h: 10 },
          color: 'black',
          size: 2,
          points: [{ x: 10, y: 10 }]
        }
      },
      {
        id: 'e2',
        ts: 2000,
        type: 'stroke_erase',
        targetId: 'shape1',
        payload: {
          bounds: { x: 10, y: 10, w: 10, h: 10 }
        }
      }
    ];

    // Before add
    const stateAt500 = computeStateAtTime(events, 500, region);
    expect(stateAt500.strokes.has('shape1')).toBe(false);

    // After add, before erase
    const stateAt1500 = computeStateAtTime(events, 1500, region);
    expect(stateAt1500.strokes.has('shape1')).toBe(true);

    // After erase
    const stateAt2500 = computeStateAtTime(events, 2500, region);
    expect(stateAt2500.strokes.has('shape1')).toBe(false);
  });

  it('reconstructs draft accepted', () => {
    const events: CanvasEvent[] = [
      {
        id: 'e1',
        ts: 1000,
        type: 'draft_create',
        targetId: 'draft1',
        payload: {
          bounds: { x: 10, y: 10, w: 10, h: 10 },
          requestId: 'req1'
        }
      },
      {
        id: 'e2',
        ts: 2000,
        type: 'draft_accept',
        targetId: 'draft1',
        payload: {
          bounds: { x: 10, y: 10, w: 10, h: 10 },
          content: 'Confirmed Text',
          contentType: 'markdown'
        }
      }
    ];

    // Pending state
    const stateAt1500 = computeStateAtTime(events, 1500, region);
    expect(stateAt1500.drafts.get('draft1')?.status).toBe('pending');
    expect(stateAt1500.drafts.get('draft1')?.content).toBeUndefined();

    // Accepted state
    const stateAt2500 = computeStateAtTime(events, 2500, region);
    expect(stateAt2500.drafts.get('draft1')?.status).toBe('accepted');
    expect(stateAt2500.drafts.get('draft1')?.content).toBe('Confirmed Text');
  });
  
  it('ignores events outside region bounds', () => {
    const events: CanvasEvent[] = [
      {
        id: 'e1',
        ts: 1000,
        type: 'stroke_add',
        targetId: 'shape1',
        payload: {
          bounds: { x: 500, y: 500, w: 10, h: 10 }, // OUTSIDE region [0,0,100,100]
          color: 'black',
          size: 2,
          points: [{ x: 500, y: 500 }]
        }
      }
    ];

    const state = computeStateAtTime(events, 2000, region);
    expect(state.strokes.has('shape1')).toBe(false);
  });
});
