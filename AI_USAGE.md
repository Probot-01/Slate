# AI Usage

This document is an honest account of every place AI assistance was used during the development of Slate, what specific outputs those tools produced, what was wrong with those outputs, and how I verified or corrected them.

---

## Summary

AI tools (primarily Antigravity / Claude) were used extensively throughout this project for code generation, architecture discussion, debugging, and experiment analysis. I treated all generated code as untrusted until tested. The two most significant cases where AI output was silently wrong are documented in detail below.

---

## 1. Project Scaffolding

**What AI generated:**
- The initial monorepo structure (`apps/web`, `apps/server`, `packages/shared`)
- The Vite + React project configuration
- The Fastify server skeleton with SSE support
- The `@slate/shared` package with Zod schemas

**Verification:** All scaffolding was manually reviewed and the SSE streaming loop was tested end-to-end before building on top of it.

---

## 2. Region-of-Interest Algorithm (`regionOfInterest.ts`)

**What AI generated:**
The union-find clustering algorithm and the spatial jump detection logic were initially drafted by AI.

**What was wrong:**
The jump detection threshold was written as:
```
distance > 2.5 × diagonal(unionBoundingBox)
```
This is mathematically broken. The centroid distance between any two shapes *inside* a bounding box cannot physically exceed the diagonal of that box. So the condition `distance > 2.5 × diagonal` could never be true for any realistic input — jump detection was effectively dead code.

**How I caught it:**
I wrote a unit test in `regionOfInterest.test.ts` that placed two shapes in opposite corners of the canvas, far apart from each other, and expected the jump to fire and trigger clustering. The test failed — the algorithm returned the union box of both shapes instead of just the active cluster.

I traced through the math manually and identified the bug. The fix was to apply the `2.5×` multiplier to the per-pair shape diagonal, not the global union box diagonal:
```
distance > 2.5 × max(diagonal(shapeA), diagonal(shapeB))
```
This makes the threshold relative to the scale of the shapes being compared, which is geometrically meaningful.

**Lesson:** AI-generated geometric/mathematical code requires explicit test cases with known expected outputs. Plausible-looking code is not the same as correct code.

---

## 3. Fastify SSE Streaming

**What AI generated:**
The core `POST /request` handler, the SSE chunking loop, and the two-phase trace finalization via `POST /request/:id/metrics`.

**What was wrong:**
The initial body limit on the Fastify instance was the default (1MB), which caused all requests from `cfg_C_1536` (8MB PNG payloads) to fail silently with a `413 Request Entity Too Large` error that was swallowed by the SSE handler.

**How I caught it:**
During the scaling experiment, `cfg_C_1536` requests were returning `statusCode !== 200` from `fastify.inject()`. I added explicit status code logging, saw the 413, and traced it to the body limit.

**Fix:** Set `bodyLimit: 50 * 1024 * 1024` (50MB) in the Fastify constructor.

---

## 4. Token Accounting & Image Estimation

**What AI suggested:**
AI initially recommended estimating image tokens locally using the standard Gemini 1.5 Pro formula (768×768 tile grid, 258 tokens per tile). This would have been wrong for `gemini-3.5-flash-lite`.

**What was actually true:**
`gemini-3.5-flash-lite` uses a fixed internal vision grid and charges exactly **1089 image tokens** for every image, regardless of input dimensions. This was discovered empirically by logging `usageMetadata.promptTokensDetails` from the actual API responses across 135 requests at three different resolutions.

**Decision:** We discarded the local estimator entirely and use only provider-reported token counts. `input_image_source` is always set to `"reported"` in the trace schema.

---

## 5. Zod Schema — `outcome` Enum

**What AI generated:**
The `outcome` field in the `TraceEventSchema` was initially defined as:
```typescript
z.enum(["accepted", "discarded", "cancelled", "superseded", "timeout", "error"])
```

**What was wrong:**
When the experiment harness was updated to log `"auto_accepted"` (to distinguish headless automated runs from real human accept/discard decisions), the Fastify Zod validation rejected the value at runtime with a `ZodError`, causing the metrics endpoint to silently fail and not finalize traces.

**How I caught it:**
The task log showed `"Trace validation failed ZodError: invalid_enum_value"` for every metrics ping.

**Fix:** Added `"auto_accepted"` to the enum, rebuilt the shared package (`npm run build` in `packages/shared`), and restarted the experiment.

---

## 6. Experiment Harness & Analysis Script

**What AI generated:**
- `experiment11.ts`: The full headless experiment runner (queue generation, shuffling, `fastify.inject()` dispatch, timing)
- `analyze_experiment.py`: The aggregation script computing p50/p95/mean tokens/cost/DAR per arm and writing the CSV + chart

**What required correction:**
- The analysis script initially included `"auto_accepted"` traces in the DAR calculation, producing a fake 100% DAR. Fixed to filter only `"accepted"` and `"discarded"` outcomes, displaying `N/A` for arms with no manual review.
- The trace scan logic initially included all JSONL files in `traces/`, mixing old broken sanity runs with the final 135-request batch. Fixed by deleting all trace files before each run and using a unique `session_id` prefixed with `exp11_` to identify the clean batch.

---

## 7. `prepareCropPayload.ts` — `pixelRatio` Fix

**What AI initially generated:**
The `editor.toImage()` call did not set `pixelRatio`. tldraw defaults to `2` (device pixel ratio on HiDPI screens), which silently doubled the output image dimensions and quadrupled the payload size.

**How I caught it:**
The logged `bytes` for a nominal 512px crop were consistently ~3.5MB instead of the expected ~900KB. I compared the actual rendered image dimensions against the expected export dimensions and found they were 2× in each axis.

**Fix:** Explicitly set `pixelRatio: 1` in the `editor.toImage()` call to disable the HiDPI multiplier.

---

## Where AI Was Not Used

- All unit tests in `regionOfInterest.test.ts` and `requestManager.test.ts` were written manually, specifically to verify AI-generated logic
- The experiment protocol (fixed regions, shuffle strategy, 135-request design) was designed manually
- The final analysis and interpretation of results (flat tokens, latency scaling finding, 512px recommendation) was done manually by reading the raw data
