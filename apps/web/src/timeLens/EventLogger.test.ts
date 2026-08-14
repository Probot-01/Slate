import { describe, it, expect } from 'vitest';
import { extractPoints } from './EventLogger';
import { TLDrawShape } from 'tldraw';

describe('EventLogger extractPoints', () => {
  it('gracefully warns and skips invalid segment formats without throwing', () => {
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const invalidShape = {
      type: 'draw',
      props: {
        segments: [
          { type: 'free' } // Missing both path and points
        ]
      }
    } as unknown as TLDrawShape;
    
    const points = extractPoints(invalidShape);
    expect(points).toEqual([]);
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      'extractPoints: unexpected segment format (no path or points array)',
      { type: 'free' }
    );
    consoleWarnSpy.mockRestore();
  });

  it('extracts points from legacy format (Array.isArray(points))', () => {
    const legacyShape = {
      type: 'draw',
      props: {
        segments: [
          {
            type: 'free',
            points: [
              { x: 10, y: 20, z: 0.5 },
              { x: 15, y: 25, z: 0.8 }
            ]
          }
        ]
      }
    } as unknown as TLDrawShape;

    const points = extractPoints(legacyShape);
    expect(points).toEqual([
      { x: 10, y: 20, pressure: 0.5 },
      { x: 15, y: 25, pressure: 0.8 }
    ]);
  });
});
