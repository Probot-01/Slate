import { describe, it, expect } from 'vitest';
import { computeRegionOfInterest, type ShapeRecord } from './regionOfInterest';

describe('computeRegionOfInterest', () => {
  it('handles a single cluster correctly (no jump)', () => {
    const shapes: ShapeRecord[] = [
      { id: '1', bounds: { x: 0, y: 0, w: 10, h: 10 } },
      { id: '2', bounds: { x: 5, y: 5, w: 10, h: 10 } },
      { id: '3', bounds: { x: 15, y: 15, w: 10, h: 10 } }
    ];

    const result = computeRegionOfInterest(shapes);

    // Bounding box containing all shapes: x:0, y:0, w:25, h:25
    expect(result.x).toBe(0);
    expect(result.y).toBe(0);
    expect(result.w).toBe(25);
    expect(result.h).toBe(25);
    expect(result.shapeIds).toEqual(['1', '2', '3']);
  });

  it('detects a jump and resolves to the newest cluster', () => {
    const fastDiag = Math.sqrt(100**2 + 10**2); // approx 100
    // If distance > 2.5 * 100 = 250, jump should flag.

    const shapes: ShapeRecord[] = [
      // Cluster 1 (oldest)
      { id: '1', bounds: { x: 0, y: 0, w: 10, h: 10 } },
      { id: '2', bounds: { x: 5, y: 0, w: 10, h: 10 } },
      // Cluster 2 (newest) jumped far away
      { id: '3', bounds: { x: 1000, y: 0, w: 10, h: 10 } },
      { id: '4', bounds: { x: 1010, y: 0, w: 10, h: 10 } }
    ];

    const result = computeRegionOfInterest(shapes);

    // Jump should be flagged. Should return Cluster 2.
    // Cluster 2 bbox: x:1000, y:0, w:20, h:10
    expect(result.x).toBe(1000);
    expect(result.y).toBe(0);
    expect(result.w).toBe(20);
    expect(result.h).toBe(10);
    expect(result.shapeIds).toEqual(['3', '4']);
  });

  it('overrides logic entirely if an active selection is provided', () => {
    const shapes: ShapeRecord[] = [
      { id: '1', bounds: { x: 0, y: 0, w: 10, h: 10 } },
      { id: '2', bounds: { x: 100, y: 100, w: 10, h: 10 } },
      { id: '3', bounds: { x: 105, y: 105, w: 10, h: 10 } }
    ];

    const selectionBounds = { x: 90, y: 90, w: 50, h: 50 };

    const result = computeRegionOfInterest(shapes, selectionBounds);

    // Result should precisely match the selection bounds
    expect(result.x).toBe(90);
    expect(result.y).toBe(90);
    expect(result.w).toBe(50);
    expect(result.h).toBe(50);

    // Shape 1 is completely outside selection bounds (0-10 vs 90-140)
    // Shapes 2 and 3 are inside/intersect.
    expect(result.shapeIds).toEqual(['2', '3']);
  });

  it('returns empty region if shapes array is empty', () => {
    const result = computeRegionOfInterest([]);
    expect(result.x).toBe(0);
    expect(result.shapeIds).toEqual([]);
  });
});
