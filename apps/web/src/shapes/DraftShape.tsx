import { HTMLContainer } from 'tldraw';
import type { TLBaseShape, RecordProps, TLShapeId } from 'tldraw';
import { BaseBoxShapeUtil, T } from 'tldraw';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { DraftEventLogger } from '../timeLens/EventLogger';
import { useEditor, createShapeId, toRichText } from 'tldraw';
import { useEffect, useRef } from 'react';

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

export function MarkdownRenderer({ content }: { content: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
      {content}
    </ReactMarkdown>
  );
}

/**
 * DraftContent is a proper React component so hooks (useEditor, useRef, useEffect)
 * are always called at the top level — never conditionally. The parent component()
 * method delegates here for the streaming/done render state.
 */
function DraftContent({ shape }: { shape: DraftShape }) {
  const { status, content } = shape.props;
  const editor = useEditor();
  const markdownRef = useRef<HTMLDivElement>(null);
  const buttonsRef = useRef<HTMLDivElement>(null);

  // Fixed font size proportional to shape dimensions — stable throughout streaming.
  // 16% of the shorter dimension gives a readable, proportional size without being overwhelming.
  const shorter = Math.min(shape.props.w, shape.props.h);
  const fontSize = Math.max(14, Math.min(shorter * 0.16, 64));

  useEffect(() => {
    if (status !== 'streaming') return;

    const markdownHeight = markdownRef.current?.clientHeight || 0;
    const buttonsHeight = buttonsRef.current?.clientHeight || 0;

    // 32px total vertical padding (16px top + 16px bottom) + 8px gap + 8px buttons top-border padding
    const requiredHeight = markdownHeight + buttonsHeight + 48;

    // Only grow — never set a smaller value (which would cause an infinite shrink→measure→grow loop)
    if (requiredHeight > shape.props.h) {
      editor.updateShape({ id: shape.id, type: 'draft', props: { h: requiredHeight } });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content]); // intentionally only on content change — not on h, to avoid feedback loop

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        border: '2px dashed var(--amber, #E0A458)',
        backgroundColor: 'rgba(224, 164, 88, 0.08)',
        borderRadius: '6px',
        padding: '12px',
        overflow: 'auto',
        fontFamily: 'var(--font-ui, sans-serif)',
        fontSize: `${fontSize}px`,
        lineHeight: 1.2,
        color: 'var(--ink, #1A1A1E)',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        boxSizing: 'border-box',
        pointerEvents: 'all'
      }}
    >
      <div ref={markdownRef}>
        <MarkdownRenderer content={content} />
      </div>
      <div
        ref={buttonsRef}
        style={{
          display: 'flex',
          gap: '8px',
          justifyContent: 'flex-end',
          borderTop: '1px solid rgba(224, 164, 88, 0.2)',
          paddingTop: '8px',
          marginTop: 'auto',
          flexShrink: 0
        }}
      >
        <button
          className="tl-focus-ring"
          style={{ padding: '4px 12px', cursor: 'pointer', background: 'var(--slate, #3D5A80)', color: '#fff', border: 'none', borderRadius: '4px', fontWeight: 600, fontFamily: 'var(--font-ui, sans-serif)', fontSize: '13px' }}
          onPointerDown={e => e.stopPropagation()}
          onPointerUp={e => e.stopPropagation()}
          onClick={e => {
            e.stopPropagation();
            acceptDraft(editor, shape.id);
          }}
        >
          ✓ Accept
        </button>
        <button
          className="tl-focus-ring"
          style={{ padding: '4px 12px', cursor: 'pointer', background: 'transparent', color: 'var(--coral, #D64550)', border: '1px solid var(--coral, #D64550)', borderRadius: '4px', fontFamily: 'var(--font-ui, sans-serif)', fontSize: '13px' }}
          onPointerDown={e => e.stopPropagation()}
          onPointerUp={e => e.stopPropagation()}
          onClick={e => {
            e.stopPropagation();
            discardDraft(editor, shape.id);
          }}
        >
          ✕ Discard
        </button>
      </div>
    </div>
  );
}

export class DraftShapeUtil extends BaseBoxShapeUtil<any> {
  static override type = 'draft' as const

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

  override getDefaultProps(): DraftShape['props'] {
    return {
      w: 400,
      h: 200,
      status: 'pending',
      content: '',
      contentType: 'markdown',
      requestId: '',
      sourceRegion: { x: 0, y: 0, w: 0, h: 0 },
      errorMessage: ''
    }
  }

  override getIndicatorPath(_shape: DraftShape) {
    // Return null — the <rect> in indicator() handles the selection outline
    return null;
  }

  override component(shape: DraftShape) {
    const { status, content, sourceRegion, errorMessage } = shape.props

    if (status === 'accepted') {
      if (import.meta.env?.DEV) {
        console.warn('DraftShape rendering with status="accepted", this shape should have been removed.');
      }
      return null
    }

    if (
      status === 'discarded' ||
      status === 'cancelled' ||
      status === 'superseded' ||
      status === 'timeout'
    ) {
      return null
    }

    if (status === 'pending') {
      return (
        <HTMLContainer>
          <div
            style={{
              width: '100%',
              height: '100%',
              border: '2px dashed var(--amber, #E0A458)',
              backgroundColor: 'rgba(224, 164, 88, 0.08)',
              animation: 'tl-draft-pulse 1.5s ease-in-out infinite',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--amber, #E0A458)',
              fontFamily: 'var(--font-ui, sans-serif)',
              fontSize: '13px',
              fontWeight: 500,
              pointerEvents: 'all'
            }}
          >
            Processing…
          </div>
        </HTMLContainer>
      )
    }

    if (status === 'error') {
      return (
        <HTMLContainer>
          <div
            style={{
              width: '100%',
              height: '100%',
              border: '2px solid var(--coral, #D64550)',
              backgroundColor: 'rgba(214, 69, 80, 0.06)',
              borderRadius: '6px',
              padding: '16px',
              color: 'var(--coral, #D64550)',
              fontFamily: 'var(--font-ui, sans-serif)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              pointerEvents: 'all'
            }}
          >
            <strong>⚠ Error</strong>
            <span style={{ color: 'var(--ink, #1A1A1E)', fontSize: '13px' }}>{errorMessage}</span>
            <button
              className="tl-focus-ring"
              style={{ padding: '4px 8px', cursor: 'pointer', alignSelf: 'flex-start', background: 'transparent', border: '1px solid var(--coral, #D64550)', color: 'var(--coral, #D64550)', borderRadius: '4px', fontFamily: 'var(--font-ui, sans-serif)', fontSize: '12px' }}
              onClick={() => {
                console.log('Retry clicked for', shape.props.requestId)
              }}
            >
              Retry
            </button>
          </div>
        </HTMLContainer>
      )
    }

    // Streaming / done state — delegate to a dedicated React component
    // so hooks are always called unconditionally (Rules of Hooks)
    return (
      <HTMLContainer>
        <DraftContent shape={shape} />
      </HTMLContainer>
    )
  }

  indicator(shape: DraftShape) {
    return <rect width={shape.props.w} height={shape.props.h} />
  }
}

export function acceptDraft(editor: any, shapeId: TLShapeId) {
  const shape = editor.getShape(shapeId) as DraftShape;
  if (!shape) return;

  editor.markHistoryStoppingPoint('accept-draft');

  editor.createShape({
    id: createShapeId(),
    type: 'confirmedContent',
    x: shape.x,
    y: shape.y,
    props: {
      content: shape.props.content,
      contentType: shape.props.contentType,
      w: shape.props.w,
      h: shape.props.h
    }
  });

  // Remove draft
  editor.deleteShape(shapeId);
  DraftEventLogger.accept(shapeId, {x: shape.x, y: shape.y, w: shape.props.w, h: shape.props.h}, shape.props.content, shape.props.contentType);
}

export function discardDraft(editor: any, shapeId: TLShapeId) {
  editor.markHistoryStoppingPoint('discard-draft');
  editor.deleteShape(shapeId);
  DraftEventLogger.discard(shapeId);
}
