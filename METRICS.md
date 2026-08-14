# Metrics Engineering 

This document defines the telemtry schema, latency segments, token accounting, and KPIs used to evaluate the AI integration in Slate.

## 1. Trace Schema

Every request sent to the AI is logged as a single, immutable trace in JSONL format. 

```typescript
type TraceEvent = {
  request_id: string;        // Unique ID for this generation attempt
  session_id: string;        // Grouping ID for related experiments or sessions
  ts_start: string;          // ISO 8601 timestamp of request initiation
  trigger: "idle_pause" | "explicit" | "refine";
  provider: "google";
  model: string;             // e.g., "gemini-3.5-flash-lite"
  effort: "low" | "high";
  config_id: string;         // e.g., "cfg_A_512"
  
  input: {
    crop_px: [number, number]; // Final width and height of the cropped image payload
    format: "webp" | "png";
    bytes: number;             // Payload size over the wire
    zoom: number;              // Canvas zoom level at capture time
    stroke_count: number;      // Number of ink strokes included in the bounding box
    prompt_chars: number;
  };
  
  latency_ms: {
    t_capture: number;  // UI: DOM rendering and Base64 encoding time
    t_dispatch: number; // Network queue and dispatch time
    ttfb: number;       // Time to First Byte (server receives first chunk)
    ttft: number;       // Time to First Token (client parses first markdown token)
    t_stream: number;   // Duration of the streaming generation
    t_render: number;   // Time for UI to render the final markdown/shape
    e2e: number;        // Total End-to-End latency (Capture to Render)
  };
  
  tokens: {
    input_text: number;
    input_image: number;
    input_image_source: "reported" | "estimated";
    output: number;
    reasoning: number;
    cache_read: number;
    total: number;
  };
  
  cost_usd: number;
  outcome: "accepted" | "discarded" | "cancelled" | "superseded" | "timeout" | "error" | "auto_accepted";
  error: string | null;
  retries: number;
};
```

## 2. Latency Segments

We measure the entire user-perceived lifespan of a generation, segmented as follows:

| Segment | Description |
| :--- | :--- |
| **`t_capture`** | Time taken by the client to compute bounding boxes, render strokes to a hidden canvas, and serialize the image (Base64 WebP/PNG). |
| **`t_dispatch`** | Network transit time to the backend server. |
| **`ttfb`** | **Time to First Byte:** The time the backend spends waiting for the provider API to return the first chunk of the stream. |
| **`ttft`** | **Time to First Token:** The time the client waits to receive the first parsed token from the SSE stream. |
| **`t_stream`** | Time from the first received token to the `[DONE]` signal. |
| **`t_render`** | Final UI reconciliation step (updating DraftShape state, measuring text, laying out SVG). |
| **`e2e`** | **End-to-End:** The total wall-clock time from the user's triggering action to the final pixels appearing on screen. |

## 3. Token Accounting & Image Estimation

**Note on Estimation vs. Reporting:**
Initially, an estimator was planned to calculate image tokens based on pixel dimensions (as is standard for Gemini 1.5 Pro). However, during validation, we discovered that `gemini-3.5-flash-lite` **does not scale image tokens by resolution**. 

The provider's backend resizes all incoming images into a fixed processing grid, resulting in exactly **1089 tokens** for every image, regardless of whether it is a 512px crop or a 1536px crop. 

Therefore, our traces strictly log **provider-reported tokens** via `usageMetadata.promptTokensDetails`. The `input_image_source` is always set to `"reported"`, guaranteeing 100% accurate cost attribution.

## 4. Rate Table

Calculations are based on the standard pricing for Google Gemini Flash Lite models.

| Model | Input (per 1M tokens) | Output (per 1M tokens) | Source / Date |
| :--- | :--- | :--- | :--- |
| `gemini-3.5-flash-lite` | $0.075 | $0.30 | Google Cloud Pricing (Aug 2026) |

*Cost calculation:* `cost = (input_tokens * 0.075 / 1e6) + (output_tokens * 0.30 / 1e6)`

## 5. Key Performance Indicators (KPIs)

- **p95 End-to-End Latency (`e2e`):** The primary performance metric. Target: < 2.5 seconds for fluid UX.
- **Mean Cost per Request:** The average financial cost of a single generation attempt.
- **Defect Acceptance Rate (DAR):** The percentage of generated drafts that the human user explicitly accepts into their canvas.
  - *Formula:* `DAR = accepted / (accepted + discarded)`
  - *Note:* Excludes `auto_accepted` (headless runs), `timeout`, and `cancelled` traces.

## 6. Metrics Panel Screenshot

![Metrics Panel Diagram](./apps/report-assets/metrics-panel.png)

*(The Live Metrics Panel sits in the bottom corner of the Slate UI, visualizing realtime streaming latency and segment breakdowns for the active generation).*
