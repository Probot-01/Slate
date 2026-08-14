import type { Editor, TLDrawShape, TLShapeId } from 'tldraw';
import type { CanvasEvent } from '@slate/shared';
import { globalEventDB } from './EventDB';

/**
 * Extracts points from a Tldraw draw shape.
 * Tldraw draw shapes contain segments, which contain points.
 */
import { getPointsFromDrawSegment } from 'tldraw';

export function extractPoints(shape: TLDrawShape) {
  const points: { x: number; y: number; pressure?: number }[] = [];
  
  if (shape.props && Array.isArray(shape.props.segments)) {
    for (const segment of shape.props.segments) {
      if ((segment as any).path != null) {
        // Tldraw v5.3.0 format: points are base64 encoded in 'path'
        // scale defaults to 1 if not present on shape
        const scale = shape.props.scale ?? 1;
        const decoded = getPointsFromDrawSegment(segment as any, scale, scale);
        for (const pt of decoded) {
          points.push({ x: pt.x, y: pt.y, pressure: pt.z });
        }
      } else if (Array.isArray((segment as any).points)) {
        // Legacy format: points is an array
        for (const point of (segment as any).points) {
          points.push({
            x: point.x,
            y: point.y,
            pressure: point.z
          });
        }
      } else {
        console.warn('extractPoints: unexpected segment format (no path or points array)', segment);
      }
    }
  }
  return points;
}

/**
 * Attaches a listener to the Tldraw store to automatically capture stroke additions and erasures.
 */
export function attachEventLogger(editor: Editor) {
  return editor.store.listen((history) => {
    const ts = Date.now();
    const eventsToLog: CanvasEvent[] = [];

    // Check for added shapes (stroke_add)
    for (const record of Object.values(history.changes.added)) {
      if (record.typeName === 'shape' && (record as any).type === 'draw') {
        const shape = record as TLDrawShape;
        const bounds = editor.getShapePageBounds(shape.id);
        
        if (bounds) {
          eventsToLog.push({
            id: crypto.randomUUID(),
            ts,
            type: 'stroke_add',
            targetId: shape.id,
            payload: {
              points: extractPoints(shape).map(p => ({ ...p, x: p.x + shape.x, y: p.y + shape.y })),
              color: shape.props.color || 'black',
              size: typeof shape.props.size === 'number' ? shape.props.size : 2,
              bounds: { x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h }
            }
          });
        }
      }
    }

    // Check for updated shapes (stroke_add) - we need these to capture the stroke as it's drawn!
    for (const record of Object.values(history.changes.updated)) {
      const toShape = record[1];
      if (toShape.typeName === 'shape' && (toShape as any).type === 'draw') {
        const shape = toShape as TLDrawShape;
        const bounds = editor.getShapePageBounds(shape.id);
        
        if (bounds) {
          eventsToLog.push({
            id: crypto.randomUUID(),
            ts,
            type: 'stroke_add',
            targetId: shape.id,
            payload: {
              points: extractPoints(shape).map(p => ({ ...p, x: p.x + shape.x, y: p.y + shape.y })),
              color: shape.props.color || 'black',
              size: typeof shape.props.size === 'number' ? shape.props.size : 2,
              bounds: { x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h }
            }
          });
        }
      }
    }

    // Check for removed shapes (stroke_erase)
    for (const record of Object.values(history.changes.removed)) {
      if (record.typeName === 'shape' && (record as any).type === 'draw') {
        const shape = record as TLDrawShape;
        // Since it's removed, getShapePageBounds won't work in the editor context if it relies on live store
        // But we can approximate it from x/y/w/h if available, or we just rely on last known bounds.
        // Actually, Tldraw's shape records have x/y but width/height is complicated for draw shapes.
        // As a fallback, we can use a huge bounding box or calculate from segments.
        const points = extractPoints(shape);
        let minX = 0, minY = 0, maxX = 0, maxY = 0;
        if (points.length > 0) {
          minX = points[0].x; maxX = points[0].x;
          minY = points[0].y; maxY = points[0].y;
          for (const p of points) {
            minX = Math.min(minX, p.x);
            maxX = Math.max(maxX, p.x);
            minY = Math.min(minY, p.y);
            maxY = Math.max(maxY, p.y);
          }
        }
        
        const w = Math.max(1, maxX - minX);
        const h = Math.max(1, maxY - minY);
        const bounds = { x: shape.x + minX, y: shape.y + minY, w, h };

        eventsToLog.push({
          id: crypto.randomUUID(),
          ts,
          type: 'stroke_erase',
          targetId: shape.id,
          payload: { bounds }
        });
      }
    }

    // Fire all to DB
    for (const ev of eventsToLog) {
      globalEventDB.append(ev).catch(console.error);
    }
  });
}

/**
 * Manually log draft events since they are controlled by our custom DraftShape/RequestManager logic
 */
export const DraftEventLogger = {
  create: (targetId: string, bounds: {x:number,y:number,w:number,h:number}, requestId: string) => {
    globalEventDB.append({
      id: crypto.randomUUID(),
      ts: Date.now(),
      type: 'draft_create',
      targetId,
      payload: { bounds, requestId }
    });
  },
  accept: (targetId: string, bounds: {x:number,y:number,w:number,h:number}, content: string, contentType: 'markdown' | 'latex') => {
    globalEventDB.append({
      id: crypto.randomUUID(),
      ts: Date.now(),
      type: 'draft_accept',
      targetId,
      payload: { bounds, content, contentType }
    });
  },
  discard: (targetId: string) => {
    globalEventDB.append({
      id: crypto.randomUUID(),
      ts: Date.now(),
      type: 'draft_discard',
      targetId,
      payload: {}
    });
  }
};
