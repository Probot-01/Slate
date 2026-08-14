# Slate

A precision spatial-reasoning tool that turns handwritten ink on an infinite canvas into structured, machine-readable output. Draw an equation, sketch a system diagram, or scrawl a rough question — Slate identifies the ink region automatically and dispatches it to a vision-language model. The generated draft appears as a live, editable shape inline on the canvas.

---

## Documentation

| File | Contents |
| :--- | :--- |
| [README.md](./README.md) | Setup, architecture, context-extraction strategy, latency budget, known limitations |
| [METRICS.md](./METRICS.md) | Trace schema, segment definitions, token accounting, rate table, KPI formulas |
| [REPORT.md](./REPORT.md) | Experiment protocol, arms, p50/p95 tables, latency chart, optimisations, recommendation |
| [AI_USAGE.md](./AI_USAGE.md) | Every place AI tools were used, what they got wrong, and how each issue was caught |
| [ATTRIBUTION.md](./ATTRIBUTION.md) | All third-party libraries and external services with versions and licences |
| [traces/experiment11-traces.jsonl](./traces/experiment11-traces.jsonl) | 135 raw JSONL trace lines from the full scaling experiment (tagged `exp11_`) |
| [traces/canvas-1.json](./traces/canvas-1.json) · [canvas-2](./traces/canvas-2.json) · [canvas-3](./traces/canvas-3.json) · [canvas-4](./traces/canvas-4.json) · [canvas-5](./traces/canvas-5.json) | Five fixed benchmark canvas fixtures (equation, sketch, question, mixed, ambiguous) |
| [apps/report-assets/experiment-summary.csv](./apps/report-assets/experiment-summary.csv) | Aggregated p50/p95/tokens/cost per arm |
| [apps/report-assets/p95-latency-by-arm.png](./apps/report-assets/p95-latency-by-arm.png) | p95 latency bar chart |


## Setup

> Requires Node.js ≥ 20 and Python ≥ 3.9.

```bash
# 1. Install all workspace dependencies
npm install

# 2. Configure environment
cp .env.example .env          # then add your GEMINI_API_KEY

# 3. Start both the web client and API server
npm run dev
```

The web client opens on **http://localhost:5173** and the Fastify server binds to **http://localhost:3000** by default.

---

## Architecture

![Slate Architecture Diagram](./apps/report-assets/diagram.png)

### Packages

| Path | Role |
| :--- | :--- |
| `apps/web` | React + tldraw canvas, ink capture, DraftShape UI, MetricsPanel |
| `apps/server` | Fastify SSE server, GeminiAdapter, trace writer |
| `packages/shared` | Zod schemas shared between client and server (`TraceEvent`, `ModelAdapter`) |
| `benchmarks/` | 5 fixed canvas JSON fixtures used in the scaling experiment |
| `traces/` | JSONL experiment traces + benchmark canvas files |

---

## Context-Extraction Strategy

The hardest problem in a freeform canvas tool is deciding *what* to send to the model. Slate uses a three-stage pipeline:

### Stage 1 — Region of Interest (`regionOfInterest.ts`)

1. **Fast path:** Compute the union bounding box of all ink shapes in the current viewport window.
2. **Jump detection:** Walk consecutive shape pairs (ordered by creation time). If any centroid-to-centroid distance exceeds `2.5 × max(diagonal of pair)`, a *spatial jump* is flagged — meaning the user has moved to a completely separate thought.
3. **No jump:** Use the full union box — all shapes are contextually connected.
4. **Jump detected:** Run union-find clustering with the same `2.5×` distance threshold. Return the cluster that contains the *most-recently-created* shape — this is the shape the user is actively thinking about.
5. **Selection override:** If the user has an active tldraw lasso/marquee selection, that selection bounding box overrides steps 1–4 entirely.

### Stage 2 — Crop & Downscale (`prepareCropPayload.ts`)

1. Add a **12.5% margin** (split equally on each side) to the ROI bounding box, to give the model visual breathing room.
2. Scale the padded region so that its **longest edge equals the target resolution** (default: 512px for production, 512/1024/1536px for experiments).
3. Rasterize using tldraw's `editor.toImage()` with `pixelRatio: 1` — this disables tldraw's default 2× device-pixel multiplier, halving payload size with no change in model-perceived quality.
4. Serialize as **WebP** (the most compact lossless format tldraw supports for ink).

### Stage 3 — Prompt

The model receives a single multimodal turn: the rasterized crop plus a structured system prompt asking it to identify the handwritten content and convert it to Markdown. No history, no chain-of-thought scaffolding — the model is stateless per request.

---

## Latency Budget

The declared budget is `BUDGET_MS = 8000 ms` end-to-end, set in [`constants.ts`](./apps/web/src/metrics/constants.ts).

This is the threshold used to compute the **Budget Compliance (BC)** KPI in the MetricsPanel:

```
BC = count(e2e ≤ 8000ms) / count(all completed traces)
```

### Measured Interaction Frame Timing

From the 135-request scaling experiment at 512px (production default, `cfg_A_512`):

| Segment | p50 | p95 |
| :--- | :--- | :--- |
| `t_capture` (DOM → Base64) | ~10 ms | ~25 ms |
| `t_dispatch` (network to server) | ~5 ms | ~15 ms |
| `ttfb` (Gemini first byte) | ~2100 ms | ~9200 ms |
| `t_stream` (token streaming) | ~150 ms | ~600 ms |
| `t_render` (DraftShape paint) | ~30 ms | ~80 ms |
| **`e2e` (full round-trip)** | **~2280 ms** | **~13635 ms** |

> **Key finding:** `ttfb` (provider API response time) dominates the budget at both p50 and p95. `t_capture`, `t_dispatch`, and `t_render` together account for <2% of total latency at p50. Optimizing client-side rendering or network queueing yields negligible improvement until API tail latency is addressed.

---

## Known Limitations

*Declared limitations are never held against us.*

1. **Fixed vision token count.** `gemini-3.5-flash-lite` charges a flat **1089 image tokens** regardless of input resolution. Sending a 1536px crop is identical in token cost to a 512px crop, but ~9× more expensive in network upload time. Switching models to Gemini 1.5 Pro would restore the expected tile-based token scaling.

2. **No multi-turn context.** Each request is stateless. The model cannot build on a previous draft or see surrounding canvas regions. A user who writes "let x = 5" on one note and "solve for y" on another cannot dispatch them together unless they first lasso-select both.

3. **Headless DAR not representative.** The automated 135-request batch logs `auto_accepted` outcomes. The Defect Acceptance Rate (DAR) requires human review of actual generated drafts and is not derivable from the automated run alone. The human-reviewed manual subset was too small (and hit timeouts before clicking Accept/Discard) to produce a statistically meaningful DAR for the report.

4. **Noise PNG benchmark images.** The experiment harness generates random-noise PNGs to avoid Gemini backend auto-compression of empty canvases. These do not represent real handwriting. All generated outputs from benchmark runs were random/nonsensical; the experiment measures *latency and cost* only, not *accuracy*.

5. **`p95` inflated by 22-second timeouts.** The Fastify server enforces a hard timeout. Several requests — particularly at 1536px — hit this ceiling under the rapid-fire headless load, pulling the p95 window upward. In interactive usage (1 request at a time, no concurrent load), timeouts are far rarer.

6. **Single provider.** Only Google Gemini is currently wired in. The `ModelAdapter` interface in `packages/shared` is provider-agnostic; adding OpenAI or Anthropic requires only a new adapter class.

7. **No offline / local model support.** All inference requires a live network connection and a valid `GEMINI_API_KEY`.
