# Attribution

This file lists all third-party libraries, tools, fonts, and external resources used in Slate.

---

## Frontend — `apps/web`

| Package | Version | License | Purpose |
| :--- | :--- | :--- | :--- |
| [tldraw](https://github.com/tldraw/tldraw) | ^5.3.0 | MIT | Infinite canvas, ink shape primitives, `editor.toImage()` rasterization |
| [React](https://github.com/facebook/react) | ^19.2.8 | MIT | UI component framework |
| [react-dom](https://github.com/facebook/react) | ^19.2.8 | MIT | React DOM renderer |
| [react-markdown](https://github.com/remarkjs/react-markdown) | ^10.1.0 | MIT | Rendering AI-generated markdown as React components inside DraftShape |
| [remark-math](https://github.com/remarkjs/remark-math) | ^6.0.0 | MIT | Markdown plugin for parsing `$…$` and `$$…$$` math expressions |
| [rehype-katex](https://github.com/remarkjs/remark-math/tree/main/packages/rehype-katex) | ^7.0.1 | MIT | Renders parsed math expressions to HTML via KaTeX |
| [KaTeX](https://github.com/KaTeX/KaTeX) | ^0.18.4 | MIT | Fast math typesetting library (peer dependency of rehype-katex) |
| [Vite](https://github.com/vitejs/vite) | ^8.2.0 | MIT | Development server and production bundler |
| [TypeScript](https://github.com/microsoft/TypeScript) | ~6.0.2 | Apache-2.0 | Static typing for the web client |
| [Vitest](https://github.com/vitest-dev/vitest) | ^4.1.10 | MIT | Unit test runner (regionOfInterest.test.ts, requestManager.test.ts) |

---

## Backend — `apps/server`

| Package | Version | License | Purpose |
| :--- | :--- | :--- | :--- |
| [Fastify](https://github.com/fastify/fastify) | ^4.28.1 | MIT | HTTP server, SSE stream management, route validation |
| [@fastify/websocket](https://github.com/fastify/fastify-websocket) | ^10.0.1 | MIT | WebSocket plugin (scaffolded; currently unused in favour of SSE) |
| [Zod](https://github.com/colinhacks/zod) | ^3.23.8 | MIT | Runtime validation of trace events and request bodies |
| [pngjs](https://github.com/lukeapage/pngjs) | ^7.0.0 | MIT | Generates random-noise PNG images in the experiment harness |
| [uuid](https://github.com/uuidjs/uuid) | ^10.0.0 | MIT | RFC-4122 UUID generation for `request_id` and `session_id` |
| [tsx](https://github.com/privatenumber/tsx) | ^4.16.2 | MIT | TypeScript execution for the dev server and experiment scripts |
| [TypeScript](https://github.com/microsoft/TypeScript) | ^5.5.4 | Apache-2.0 | Static typing for the server |
| [Vitest](https://github.com/vitest-dev/vitest) | ^4.1.10 | MIT | Unit test runner |

---

## Shared Package — `packages/shared`

| Package | Version | License | Purpose |
| :--- | :--- | :--- | :--- |
| [Zod](https://github.com/colinhacks/zod) | ^3.23.8 | MIT | Shared `TraceEventSchema` and `ModelAdapter` interface definitions |

---

## Experiment & Analysis

| Tool | Purpose |
| :--- | :--- |
| Python 3 | `analyze_experiment.py` — aggregating JSONL traces into p50/p95 CSV summaries |
| [NumPy](https://numpy.org/) | Percentile calculations in the analysis script |
| [Matplotlib](https://matplotlib.org/) | Generating the p95 latency bar chart saved to `report-assets/` |

---

## External Services

| Service | Purpose |
| :--- | :--- |
| [Google Gemini API](https://ai.google.dev/) (`gemini-3.5-flash-lite`) | Vision-language model powering handwriting recognition and markdown generation |

---

## Fonts

No custom fonts are bundled. The UI inherits the browser's system font stack.

---

## AI Tools

See [AI_USAGE.md](./AI_USAGE.md) for a full account of where AI assistance was used during development.
