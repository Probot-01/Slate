import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createShapeId } from 'tldraw'
import { acceptDraft, discardDraft } from './DraftShape'

describe('DraftShape', () => {
  let mockEditor: any
  let shapes: Record<string, any>
  let undoStack: any[][]

  beforeEach(() => {
    shapes = {}
    undoStack = []

    mockEditor = {
      batch: (fn: () => void) => {
        // Simple mock of batching: take a snapshot before, run, then if undo is called we restore
        const snapshot = JSON.stringify(shapes)
        undoStack.push([snapshot])
        fn()
      },
      getShape: (id: string) => shapes[id],
      deleteShape: (id: string) => {
        delete shapes[id]
      },
      createShape: (shape: any) => {
        shapes[shape.id] = shape
      },
      getCurrentPageShapes: () => Object.values(shapes),
      undo: () => {
        const lastState = undoStack.pop()
        if (lastState) {
          shapes = JSON.parse(lastState[0])
        }
      }
    }
  })

  it('acceptDraft replaces the draft with a confirmed shape and undoes in one step', () => {
    const draftId = createShapeId('draft1')

    mockEditor.createShape({
      id: draftId,
      type: 'draft',
      x: 100,
      y: 100,
      props: {
        status: 'streaming',
        content: 'Hello World',
        contentType: 'markdown',
        requestId: 'req-1',
        sourceRegion: { x: 100, y: 100, w: 200, h: 50 },
        errorMessage: ''
      }
    })

    expect(mockEditor.getShape(draftId)).toBeDefined()
    
    // Accept it
    acceptDraft(mockEditor, draftId)

    // The draft shape should be deleted
    expect(mockEditor.getShape(draftId)).toBeUndefined()
    
    // A new text shape should have been created in its place
    const currentShapes = mockEditor.getCurrentPageShapes()
    expect(currentShapes.length).toBe(1)
    expect(currentShapes[0].type).toBe('text')
    expect(currentShapes[0].props.text).toBe('Hello World')
    expect(currentShapes[0].x).toBe(100)
    expect(currentShapes[0].y).toBe(100)

    // Now, undo should restore the draft and remove the text shape
    mockEditor.undo()

    const revertedShapes = mockEditor.getCurrentPageShapes()
    expect(revertedShapes.length).toBe(1)
    expect(revertedShapes[0].id).toBe(draftId)
    expect(revertedShapes[0].type).toBe('draft')
    expect(revertedShapes[0].props.status).toBe('streaming')
    expect(revertedShapes[0].props.content).toBe('Hello World')
  })

  it('discardDraft deletes the draft and undoes in one step', () => {
    const draftId = createShapeId('draft2')

    mockEditor.createShape({
      id: draftId,
      type: 'draft',
      x: 50,
      y: 50,
      props: {
        status: 'pending',
        content: '',
        contentType: 'markdown',
        requestId: 'req-2',
        sourceRegion: { x: 50, y: 50, w: 100, h: 100 },
        errorMessage: ''
      }
    })

    discardDraft(mockEditor, draftId)
    expect(mockEditor.getShape(draftId)).toBeUndefined()
    expect(mockEditor.getCurrentPageShapes().length).toBe(0)

    mockEditor.undo()

    const currentShapes = mockEditor.getCurrentPageShapes()
    expect(currentShapes.length).toBe(1)
    expect(currentShapes[0].id).toBe(draftId)
  })
})
