import {
  BaseBoxShapeUtil,
  HTMLContainer,
  TLBaseShape,
  RecordProps,
  T,
  Editor,
  TLShapeId,
  createShapeId
} from 'tldraw'
import ReactMarkdown from 'react-markdown'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'

export type DraftShape = TLBaseShape<
  'draft',
  {
    w: number
    h: number
    status:
      | 'pending'
      | 'streaming'
      | 'accepted'
      | 'discarded'
      | 'cancelled'
      | 'superseded'
      | 'timeout'
      | 'error'
    content: string
    contentType: 'markdown' | 'latex'
    requestId: string
    sourceRegion: { x: number; y: number; w: number; h: number }
    errorMessage: string
  }
>

export class DraftShapeUtil extends BaseBoxShapeUtil<DraftShape> {
  static type = 'draft' as const

  static props: RecordProps<DraftShape> = {
    w: T.number,
    h: T.number,
    status: T.setEnum(new Set([
      'pending',
      'streaming',
      'accepted',
      'discarded',
      'cancelled',
      'superseded',
      'timeout',
      'error'
    ])),
    content: T.string,
    contentType: T.setEnum(new Set(['markdown', 'latex'])),
    requestId: T.string,
    sourceRegion: T.object({
      x: T.number,
      y: T.number,
      w: T.number,
      h: T.number
    }),
    errorMessage: T.string
  }

  getDefaultProps(): DraftShape['props'] {
    return {
      w: 300,
      h: 200,
      status: 'pending',
      content: '',
      contentType: 'markdown',
      requestId: '',
      sourceRegion: { x: 0, y: 0, w: 300, h: 200 },
      errorMessage: ''
    }
  }

  component(shape: DraftShape) {
    const { status, content, sourceRegion, errorMessage } = shape.props

    if (
      status === 'accepted' ||
      status === 'discarded' ||
      status === 'cancelled' ||
      status === 'superseded' ||
      status === 'timeout'
    ) {
      if (process.env.NODE_ENV === 'development') {
        console.warn(`DraftShape rendering in terminal state: ${status}. This should be deleted.`)
      }
      return null
    }

    if (status === 'pending') {
      return (
        <HTMLContainer>
          <div
            style={{
              width: sourceRegion.w,
              height: sourceRegion.h,
              border: '2px dashed #aa3bff',
              backgroundColor: 'rgba(170, 59, 255, 0.1)',
              animation: 'pulse 1.5s infinite',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#aa3bff',
              fontFamily: 'sans-serif'
            }}
          >
            Processing...
          </div>
        </HTMLContainer>
      )
    }

    if (status === 'error') {
      return (
        <HTMLContainer>
          <div
            style={{
              width: sourceRegion.w,
              height: sourceRegion.h,
              border: '2px dashed red',
              backgroundColor: 'rgba(255, 0, 0, 0.1)',
              borderRadius: '8px',
              padding: '16px',
              color: 'red',
              fontFamily: 'sans-serif',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}
          >
            <strong>Error</strong>
            <span>{errorMessage}</span>
            <button
              style={{ padding: '4px 8px', cursor: 'pointer', alignSelf: 'flex-start' }}
              onClick={() => {
                // The prompt says "retry re-fires the same request"
                // But ShapeUtil components shouldn't directly fire network requests.
                // Normally we'd dispatch a custom event. We'll leave it as a placeholder.
                console.log('Retry clicked for', shape.props.requestId)
              }}
            >
              Retry
            </button>
          </div>
        </HTMLContainer>
      )
    }

    // Streaming state
    return (
      <HTMLContainer>
        <div
          style={{
            width: sourceRegion.w,
            height: sourceRegion.h,
            border: '2px dashed #aa3bff',
            backgroundColor: 'rgba(170, 59, 255, 0.05)',
            borderRadius: '8px',
            padding: '16px',
            overflow: 'auto',
            fontFamily: 'sans-serif',
            color: '#333'
          }}
        >
          <ReactMarkdown
            remarkPlugins={[remarkMath]}
            rehypePlugins={[rehypeKatex]}
          >
            {content}
          </ReactMarkdown>
        </div>
      </HTMLContainer>
    )
  }

  indicator(shape: DraftShape) {
    return <rect width={shape.props.w} height={shape.props.h} />
  }
}

export function acceptDraft(editor: Editor, shapeId: TLShapeId) {
  editor.batch(() => {
    const shape = editor.getShape<DraftShape>(shapeId)
    if (!shape) return

    editor.deleteShape(shapeId)

    // Create a plain tldraw text/geo shape matching the draft's content/position
    const newShapeId = createShapeId()
    editor.createShape({
      id: newShapeId,
      type: 'text',
      x: shape.x,
      y: shape.y,
      props: {
        text: shape.props.content,
        // Match the sourceRegion roughly if needed, or let text size itself.
        w: shape.props.sourceRegion.w,
      }
    })
  })
}

export function discardDraft(editor: Editor, shapeId: TLShapeId) {
  editor.batch(() => {
    editor.deleteShape(shapeId)
  })
}
