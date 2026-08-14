import { HTMLContainer } from 'tldraw';
import type { TLBaseShape, RecordProps } from 'tldraw';
import { BaseBoxShapeUtil, T } from 'tldraw';
import { MarkdownRenderer } from './DraftShape';
import 'katex/dist/katex.min.css';

export type ConfirmedContentShape = TLBaseShape<
  'confirmedContent',
  {
    w: number;
    h: number;
    content: string;
    contentType: 'markdown' | 'latex';
  }
>

export class ConfirmedContentShapeUtil extends BaseBoxShapeUtil<any> {
  static override type = 'confirmedContent' as const

  static props: RecordProps<ConfirmedContentShape> = {
    w: T.number,
    h: T.number,
    content: T.string,
    contentType: T.setEnum(new Set(['markdown', 'latex']))
  }

  override getDefaultProps(): ConfirmedContentShape['props'] {
    return {
      w: 400,
      h: 200,
      content: '',
      contentType: 'markdown'
    }
  }

  override getIndicatorPath(_shape: ConfirmedContentShape) {
    return null;
  }

  override component(shape: ConfirmedContentShape) {
    const { content, w, h } = shape.props;

    // Scale font-size to the shape's dimensions so output visually matches input scale.
    // 3 tiers based on content density:
    //   very short (≤8 chars, e.g. "5", "x²"):  40% of shorter dimension
    //   medium (≤60 chars, e.g. "x = 42"):       25%
    //   long / multi-line (>60 chars):             15%
    const shorter = Math.min(w, h);
    const len = content.trim().length;
    const multiplier = len <= 8 ? 0.40 : len <= 60 ? 0.25 : 0.15;
    const fontSize = Math.max(14, Math.min(shorter * multiplier, 1024));

    return (
      <HTMLContainer>
        <div
          style={{
            width: '100%',
            height: '100%',
            padding: '12px',
            fontFamily: 'var(--font-ui, sans-serif)',
            fontSize: `${fontSize}px`,
            lineHeight: 1.2,
            color: 'var(--ink, #1A1A1E)',
            pointerEvents: 'all',
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            overflow: 'hidden'
          }}
        >
          <MarkdownRenderer content={content} />
        </div>
      </HTMLContainer>
    );
  }

  indicator(shape: ConfirmedContentShape) {
    return <rect width={shape.props.w} height={shape.props.h} />
  }
}
