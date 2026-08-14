import {
  Box,
  StateNode,
  Vec,
  pointInPolygon,
} from 'tldraw';
import type {
  TLCancelEventInfo,
  TLPointerEventInfo,
  TLShapeId,
} from 'tldraw';
import { atom } from 'tldraw';
import { extractPoints } from './EventLogger';
import type { TLDrawShape } from 'tldraw';

export const lassoPointsSignal = atom<Vec[] | null>('lassoPoints', null);

export class LassoBrushing extends StateNode {
  static override id = 'brushing'
  static override trackPerformance = true
  
  info = {} as TLPointerEventInfo & { target: 'canvas' }
  initialSelectedShapeIds: TLShapeId[] = []
  
  lassoPoints: Vec[] = []

  override onEnter(info: TLPointerEventInfo & { target: 'canvas' }) {
    const { editor } = this
    this.info = info
    
    // Clear selection if shift is not pressed
    const shiftKey = editor.inputs.getShiftKey()
    this.initialSelectedShapeIds = shiftKey ? editor.getSelectedShapeIds().slice() : []
    if (!shiftKey) {
      editor.setSelectedShapes([])
    }

    // Initialize lasso with the current point
    this.lassoPoints = [editor.inputs.getCurrentPagePoint()]
    lassoPointsSignal.set([...this.lassoPoints])

    // Hide default brush by ensuring it's null
    editor.updateInstanceState({ brush: null })
  }

  override onExit() {
    this.initialSelectedShapeIds = []
    this.lassoPoints = []
    lassoPointsSignal.set(null)
    this.editor.updateInstanceState({ brush: null })
  }

  override onPointerMove() {
    const currentPoint = this.editor.inputs.getCurrentPagePoint()
    
    // Avoid pushing duplicate consecutive points to keep array lean
    const lastPoint = this.lassoPoints[this.lassoPoints.length - 1]
    if (!lastPoint || lastPoint.x !== currentPoint.x || lastPoint.y !== currentPoint.y) {
      this.lassoPoints.push(currentPoint)
      lassoPointsSignal.set([...this.lassoPoints])
      this.hitTestShapes()
    }
  }

  override onPointerUp() {
    this.complete()
  }

  override onCancel(info: TLCancelEventInfo) {
    this.editor.setSelectedShapes(this.initialSelectedShapeIds)
    this.parent.transition('idle', info)
  }

  private complete() {
    this.hitTestShapes()
    this.parent.transition('idle')
  }

  private hitTestShapes() {
    const { editor, lassoPoints } = this
    if (lassoPoints.length < 3) return // Need at least a triangle

    const bounds = Box.FromPoints(lassoPoints)
    const candidateIds = editor.getShapeIdsInsideBounds(bounds)
    
    const nextSelected = new Set(this.initialSelectedShapeIds)

    const allShapes = editor.getCurrentPageRenderingShapesSorted()
    const candidateShapes = allShapes.filter(s => candidateIds.has(s.id))

    for (const shape of candidateShapes) {
      if (nextSelected.has(shape.id)) continue;
      
      const pageTransform = editor.getShapePageTransform(shape)
      if (!pageTransform) continue;

      if (shape.type === 'draw') {
        // Extract local points and transform to page space
        const localPoints = extractPoints(shape as TLDrawShape)
        const pagePoints = localPoints.map(p => pageTransform.applyToPoint(new Vec(p.x, p.y)))
        
        // If ANY point of the stroke is inside the lasso, select it
        // .some() stops immediately on the first match
        const isInside = pagePoints.some(pt => pointInPolygon(pt, lassoPoints))
        if (isInside) {
          nextSelected.add(shape.id)
        }
      } else {
        // For non-draw shapes, check if their geometry bounds corners are inside
        const geometry = editor.getShapeGeometry(shape)
        const localCorners = geometry.bounds.corners
        const pageCorners = localCorners.map(c => pageTransform.applyToPoint(new Vec(c.x, c.y)))
        
        const isInside = pageCorners.some(c => pointInPolygon(c, lassoPoints))
        if (isInside) {
          nextSelected.add(shape.id)
        }
      }
    }

    const current = editor.getSelectedShapeIds()
    if (current.length !== nextSelected.size || current.some(id => !nextSelected.has(id))) {
      editor.setSelectedShapes(Array.from(nextSelected))
    }
  }
}
