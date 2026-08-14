import { z } from 'zod';

// ==========================================
// 1. CanvasEvent
// ==========================================

const BoundsSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
});

const PointSchema = z.object({
  x: z.number(),
  y: z.number(),
  pressure: z.number().optional(),
});

export const CanvasEventSchema = z.discriminatedUnion("type", [
  z.object({
    id: z.string(),
    ts: z.number(),
    type: z.literal("stroke_add"),
    targetId: z.string(),
    payload: z.object({
      points: z.array(PointSchema),
      color: z.string(),
      size: z.number(),
      bounds: BoundsSchema,
    }),
  }),
  z.object({
    id: z.string(),
    ts: z.number(),
    type: z.literal("stroke_erase"),
    targetId: z.string(),
    payload: z.object({
      bounds: BoundsSchema,
    }),
  }),
  z.object({
    id: z.string(),
    ts: z.number(),
    type: z.literal("draft_create"),
    targetId: z.string(),
    payload: z.object({
      bounds: BoundsSchema,
      requestId: z.string(),
    }),
  }),
  z.object({
    id: z.string(),
    ts: z.number(),
    type: z.literal("draft_accept"),
    targetId: z.string(),
    payload: z.object({
      content: z.string(),
      contentType: z.enum(["markdown", "latex"]),
      bounds: BoundsSchema,
    }),
  }),
  z.object({
    id: z.string(),
    ts: z.number(),
    type: z.literal("draft_discard"),
    targetId: z.string(),
    payload: z.object({}).strict(),
  }),
]);

export type CanvasEvent = z.infer<typeof CanvasEventSchema>;

// ==========================================
// 2. TraceEvent
// ==========================================

export const TraceEventSchema = z.object({
  request_id: z.string(),
  session_id: z.string(),
  ts_start: z.string(),
  trigger: z.enum(["idle_pause", "explicit", "refine"]),
  provider: z.string(),
  model: z.string(),
  effort: z.string(),
  config_id: z.string(),
  input: z.object({
    crop_px: z.tuple([z.number(), z.number()]),
    format: z.string(),
    bytes: z.number(),
    zoom: z.number(),
    stroke_count: z.number(),
    prompt_chars: z.number(),
  }),
  latency_ms: z.object({
    t_capture: z.number(),
    t_dispatch: z.number(),
    ttfb: z.number(),
    ttft: z.number(),
    t_stream: z.number(),
    t_render: z.number(),
    e2e: z.number(),
  }),
  tokens: z.object({
    input_text: z.number(),
    input_image: z.number(),
    input_image_source: z.enum(["reported", "estimated"]),
    output: z.number(),
    reasoning: z.number(),
    cache_read: z.number(),
    total: z.number(),
  }),
  cost_usd: z.number(),
  outcome: z.enum(["accepted", "discarded", "cancelled", "superseded", "timeout", "error", "auto_accepted"]),
  error: z.string().nullable(),
  retries: z.number(),
});

export type TraceEvent = z.infer<typeof TraceEventSchema>;

// ==========================================
// 3. ModelEvent
// ==========================================

export const ModelEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("content-delta"),
    text: z.string(),
  }),
  z.object({
    type: z.literal("usage"),
    inputText: z.number(),
    inputImage: z.number(),
    inputImageSource: z.enum(["reported", "estimated"]),
    output: z.number(),
    reasoning: z.number(),
    cacheRead: z.number(),
  }),
  z.object({
    type: z.literal("done"),
  }),
  z.object({
    type: z.literal("error"),
    message: z.string(),
  }),
]);

export type ModelEvent = z.infer<typeof ModelEventSchema>;

// ==========================================
// 4. ModelAdapter
// ==========================================

export interface ModelAdapter {
  call(
    request: {
      imageBase64: string;
      format: string;
      prompt: string;
      context: object;
    },
    signal: AbortSignal
  ): AsyncIterator<ModelEvent>;
}
