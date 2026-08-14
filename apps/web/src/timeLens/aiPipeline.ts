/**
 * runAiPipeline — the full end-to-end AI request pipeline.
 *
 * Plain async function (no React hooks) so it can be imported by
 * both the AiRequestTrigger component (idle timer) and TopToolbar
 * (Ask AI button) without breaking React Fast Refresh.
 *
 * Keyboard shortcut: Cmd/Ctrl + Enter (bound in AiRequestTrigger.tsx)
 */
import type { Editor } from 'tldraw';
import { createShapeId } from 'tldraw';
import { computeRegionOfInterest } from '../extraction/regionOfInterest';
import { prepareCropPayload } from '../extraction/prepareCropPayload';
import { globalRequestManager } from '../requestManager';
import { TraceEventBus } from '../metrics/TraceEventBus';

// Track shapes modified since the last trigger
export const recentShapeIds = new Set<string>();

// Prevent concurrent pipeline runs (e.g. idle timer + button click racing)
let pipelineRunning = false;

export async function runAiPipeline(editor: Editor) {
  if (pipelineRunning) {
    console.log('[AI] Pipeline already in flight — ignoring duplicate trigger.');
    return;
  }
  pipelineRunning = true;

  // Cancel + remove any existing pending/streaming draft shapes so
  // re-triggering replaces rather than accumulates boxes.
  const existingDrafts = editor.getCurrentPageShapes().filter(s => s.type === 'draft');
  for (const draft of existingDrafts) {
    const props = (draft as any).props;
    if (props?.requestId) {
      globalRequestManager.cancelRequest(props.requestId);
    }
  }
  if (existingDrafts.length > 0) {
    editor.deleteShapes(existingDrafts.map(s => s.id));
  }

    console.log('[AI] 1. Triggered');

    const selectionBoundsTL = editor.getSelectionPageBounds();
    const selectionBounds = selectionBoundsTL
      ? { x: selectionBoundsTL.x, y: selectionBoundsTL.y, w: selectionBoundsTL.w, h: selectionBoundsTL.h }
      : null;

    try {
      // Exclude pending draft shapes so they don't skew region computation.
      // If there's an active lasso selection, include all shapes to let regionOfInterest intersect them.
      // Otherwise, only include shapes that were created/modified since the last trigger.
      const renderingShapes = editor.getCurrentPageRenderingShapesSorted()
        .filter(s => s.type !== 'draft' && (selectionBounds || recentShapeIds.has(s.id)));
  
      if (renderingShapes.length === 0) {
        console.log('[AI] No recent ink shapes (and no selection) on canvas — nothing to send.');
        return;
      }

    const shapes = renderingShapes.map(s => {
      const bounds = editor.getShapePageBounds(s);
      return {
        id: s.id,
        bounds: bounds
          ? { x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h }
          : { x: 0, y: 0, w: 0, h: 0 }
      };
    });

    const region = computeRegionOfInterest(shapes, selectionBounds);
    console.log('[AI] 2. Region computed', region);

    if (region.shapeIds.length === 0) {
      console.log('[AI] Empty region — skipping.');
      return;
    }

    const t_capture = Date.now();
    const payload = await prepareCropPayload({ editor, region, resolution: 512 });
    const t_dispatch = Date.now() - t_capture;
    console.log('[AI] 3. Payload prepared (~' + Math.round(payload.imageBase64.length * 0.75 / 1024) + 'kB)');

    // Debug logging for verification
    console.log('[AI-Debug] Region shape IDs included in crop:', region.shapeIds);

    // Clear the recent window so the next trigger starts fresh
    recentShapeIds.clear();

    console.log('[AI] 4. Sending POST /request…');
    const response = await fetch('/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: payload.imageBase64,
        format: payload.format,
        // The default Gemini prompt was too verbose, leading to high output token usage
        // and low Draft Acceptance Rate (DAR) as users want concise annotations, not essays.
        // Shorter, direct answers improve both CPAD (Cost Per Accepted Draft) by reducing token cost,
        // and DAR by matching the user's expected "handwritten note" UX.
        prompt: `You are an AI assistant integrated into a digital whiteboard.
- Default to the shortest correct answer possible.
- For direct factual or lookup questions, respond with ONLY the answer. Do not restate the question, do not use numbered steps, and do not include any preamble (e.g. "Step 1: Read the text").
- For genuinely multi-step problems (e.g. math equations, proofs), you may use steps, but keep each step to one line without verbose narration of what you are about to do.
- NEVER describe your own reasoning process out loud.
Produce the output exactly as a human would write it next to their own note.`,
        t_capture,
        t_dispatch,
        context: {
          cropBounds: payload.cropBounds,
          cropPx: payload.cropPx,
          zoom: payload.zoom,
          strokeCount: payload.strokeCount
        }
      })
    });

    if (!response.ok) {
      throw new Error(`Server returned HTTP ${response.status}: ${await response.text()}`);
    }

    if (!response.body) {
      throw new Error('Response has no readable body stream');
    }

    // --- SSE stream parsing ---
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let draftShapeId: string | null = null;
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // SSE blocks are double-newline separated
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';

      for (const block of blocks) {
        const line = block.trim();
        if (!line.startsWith('data: ')) continue;

        const raw = line.slice(6).trim();
        if (raw === '[DONE]') break;

        let data: any;
        try {
          data = JSON.parse(raw);
        } catch {
          console.warn('[AI] Failed to parse SSE block:', raw);
          continue;
        }

        // Server uses `event` as discriminant key
        const eventName: string = data.event ?? data.type ?? '';

        if (eventName === 'started') {
          const requestId: string = data.request_id;
          globalRequestManager.registerRequest(requestId, region);

          TraceEventBus.emitTraceStarted({
            request_id: requestId,
            ts_start: new Date(t_capture).toISOString(),
            trigger: 'explicit',
            model: 'gemini-3.5-flash-lite',
            latency_ms: { t_capture, t_dispatch }
          });

          // Create placeholder IMMEDIATELY before any token arrives
          const shapeId = createShapeId(); // standalone function, not editor method
          editor.createShape({
            id: shapeId,
            type: 'draft',
            // Place output just outside the bottom-right of the selection
            x: region.x + region.w + 16,
            y: region.y + region.h + 16,
            props: {
              w: region.w,
              h: region.h,
              status: 'pending',
              content: '',
              contentType: 'markdown',
              requestId,
              // sourceRegion schema only allows {x,y,w,h} — strip shapeIds
              sourceRegion: { x: region.x, y: region.y, w: region.w, h: region.h },
              errorMessage: ''
            }
          });

          draftShapeId = shapeId;
          console.log('[AI] 5. Draft shape created:', draftShapeId);

        } else if (eventName === 'content-delta') {
          if (draftShapeId) {
            const shape = editor.getShape(draftShapeId) as any;
            if (shape?.type === 'draft') {
              editor.updateShape({
                id: draftShapeId,
                type: 'draft',
                props: {
                  ...shape.props,
                  status: 'streaming',
                  content: shape.props.content + (data.text ?? '')
                }
              });
            }
          }
        } else if (eventName === 'metrics-delta') {
          TraceEventBus.emitMetricsDelta({
            requestId: draftShapeId || 'unknown',
            segment: data.segment,
            ms: data.ms
          });
        } else if (eventName === 'done') {
          console.log('[AI] Stream done for', draftShapeId);
          console.log('[AI] Trace payload received:', JSON.stringify(data.trace, null, 2));
          if (data.trace) {
            TraceEventBus.emitTraceResolved(data.trace);
          }
        } else if (eventName === 'error') {
          console.error('[AI] Server error:', data.message);
          if (draftShapeId) {
            const shape = editor.getShape(draftShapeId) as any;
            if (shape?.type === 'draft') {
              editor.updateShape({
                id: draftShapeId,
                type: 'draft',
                props: {
                  ...shape.props,
                  status: 'error',
                  errorMessage: data.message ?? 'Unknown error'
                }
              });
            }
          }
        }
      }
    }

  } catch (error: any) {
    console.error('[AI] Pipeline failed:', error.message ?? error);
  } finally {
    pipelineRunning = false;
  }
}

