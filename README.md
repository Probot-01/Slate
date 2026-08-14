# Slate

An AI-powered canvas for handwritten maths and diagrams, with streaming AI responses via Gemini.

## Getting Started

1. Copy `.env.example` to `.env` and fill in your `GEMINI_API_KEY`
2. `npm install` from the repo root
3. `npm run dev` in `apps/server` and `apps/web` in separate terminals
4. Open `http://localhost:5173`

## Architecture

- **apps/web** — Tldraw-based canvas (Vite + React)
- **apps/server** — Fastify SSE server with Gemini adapter
- **packages/shared** — Shared TypeScript types and Zod schemas

## Known Limitations

- Originally targeted gemini-2.5-flash-lite (Decision Log entry 1); switched to gemini-3.5-flash-lite during implementation after 2.5 was restricted to existing API keys only. No other architectural changes were required.
- Pricing entries in `apps/server/config/rates.json` for gemini-3.5-flash-lite are placeholders — fill in from Google's published pricing page.
