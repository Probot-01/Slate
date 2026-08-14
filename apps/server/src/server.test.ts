import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fastify from './server.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const tracesDir = path.resolve(__dirname, '../../traces');

// Mock geminiAdapter fetch to prevent real network calls
vi.stubGlobal('fetch', vi.fn());

describe('Trace Server Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.GEMINI_API_KEY = 'mock';
    
    // Clean up traces
    if (fs.existsSync(tracesDir)) {
      const files = fs.readdirSync(tracesDir);
      for (const file of files) {
        fs.unlinkSync(path.join(tracesDir, file));
      }
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const mockGeminiResponse = async (abortSimulation = false) => {
    const sseResponse = `data: ${JSON.stringify({
      candidates: [{ content: { parts: [{ text: "Hello" }] } }]
    })}\n\n` + 
    `data: ${JSON.stringify({
      candidates: [{ content: { parts: [{ text: " World" }] } }],
      usageMetadata: {
        promptTokenCount: 300,
        candidatesTokenCount: 10,
        promptTokensDetails: [
          { modality: "TEXT", tokenCount: 50 },
          { modality: "IMAGE", tokenCount: 250 }
        ]
      }
    })}\n\n`;

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(sseResponse));
        if (abortSimulation) {
          // Never close naturally
        } else {
          controller.close();
        }
      }
    });

    vi.mocked(global.fetch).mockResolvedValue({
      ok: true,
      body: stream,
      text: async () => ""
    } as any);
  };

  it('handles accepted outcome and writes valid trace line', async () => {
    await mockGeminiResponse();
    
    const sessionId = 'sess_accept';

    const response = await fastify.inject({
      method: 'POST',
      url: '/request',
      body: {
        imageBase64: "base64",
        format: "png",
        prompt: "test",
        context: { cropBounds: { w: 100, h: 100 }, shapes: ['1'] },
        t_capture: 10,
        t_dispatch: 5,
        configId: "cfg_1",
        sessionId
      }
    });

    expect(response.statusCode).toBe(200);
    
    // Parse the SSE response to find the request_id
    const startMatch = response.payload.match(/"event":"started","request_id":"([^"]+)"/);
    expect(startMatch).toBeDefined();
    const requestId = startMatch![1];

    // After the stream ends, it waits for the ping. Send ping:
    const pingResponse = await fastify.inject({
      method: 'POST',
      url: `/request/${requestId}/metrics`,
      body: {
        event: 'rendered',
        t_render: 42,
        outcome: 'accepted'
      }
    });
    
    expect(pingResponse.statusCode).toBe(200);

    // Give the async writer a tiny tick
    await new Promise(r => setTimeout(r, 50));

    // Verify trace file was written and matches Zod schema structure
    const traceFile = path.join(tracesDir, `session-${sessionId}.jsonl`);
    expect(fs.existsSync(traceFile)).toBe(true);

    const traceContent = fs.readFileSync(traceFile, 'utf8').trim();
    const traceObj = JSON.parse(traceContent);

    expect(traceObj.request_id).toBe(requestId);
    expect(traceObj.outcome).toBe('accepted');
    expect(traceObj.latency_ms.t_render).toBe(42);
    expect(traceObj.tokens.input_text).toBe(50);
  });

  it('handles cancelled outcome and writes valid trace line', async () => {
    await mockGeminiResponse();
    
    const sessionId = 'sess_cancel';

    const response = await fastify.inject({
      method: 'POST',
      url: '/request',
      body: {
        imageBase64: "base64",
        format: "png",
        prompt: "test",
        context: { cropBounds: { w: 100, h: 100 }, shapes: ['1'] },
        t_capture: 10,
        t_dispatch: 5,
        configId: "cfg_1",
        sessionId
      }
    });

    expect(response.statusCode).toBe(200);
    
    // Parse the SSE response to find the request_id
    const startMatch = response.payload.match(/"event":"started","request_id":"([^"]+)"/);
    const requestId = startMatch![1];

    // Instead of rendering ping, client cancels it
    const pingResponse = await fastify.inject({
      method: 'POST',
      url: `/request/${requestId}/metrics`,
      body: {
        outcome: 'cancelled'
      }
    });

    expect(pingResponse.statusCode).toBe(200);

    // Give the async writer a tiny tick
    await new Promise(r => setTimeout(r, 50));

    // Verify trace file was written
    const traceFile = path.join(tracesDir, `session-${sessionId}.jsonl`);
    expect(fs.existsSync(traceFile)).toBe(true);

    const traceContent = fs.readFileSync(traceFile, 'utf8').trim();
    const traceObj = JSON.parse(traceContent);

    expect(traceObj.request_id).toBe(requestId);
    expect(traceObj.outcome).toBe('cancelled');
    // For a cancelled request, t_render is 0
    expect(traceObj.latency_ms.t_render).toBe(0);
  });

  it('handles timeout for hanging stream', async () => {
    // Simulate a stream that never closes
    await mockGeminiResponse(true); // abortSimulation = true (never closes)

    const sessionId = 'sess_timeout';
    const response = await fastify.inject({
      method: 'POST',
      url: '/request',
      body: {
        imageBase64: "base64",
        format: "png",
        prompt: "test",
        context: { cropBounds: { w: 100, h: 100 }, shapes: [] },
        t_capture: 10,
        t_dispatch: 5,
        configId: "cfg_1",
        sessionId
      }
    });
    
    // We can't easily assert the file contents here if fastify.inject hangs for 22s.
    await new Promise(r => setTimeout(r, 500));
    
    const traceObj = JSON.parse(fs.readFileSync(path.join(tracesDir, `session-${sessionId}.jsonl`), 'utf8').trim());
    expect(traceObj.outcome).toBe('timeout');
  }, 30000);
});
