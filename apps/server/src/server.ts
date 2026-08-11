import Fastify from 'fastify';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TraceEventSchema } from '@slate/shared';
import { GeminiAdapter } from './adapters/geminiAdapter.js';
import { traceWriter } from './traceWriter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load rates
const ratesPath = path.resolve(__dirname, '../config/rates.json');
const rates = JSON.parse(fs.readFileSync(ratesPath, 'utf8'));

const fastify = Fastify({ logger: true });

// In-memory trace state for requests awaiting finalization
const pendingTraces = new Map<string, any>();

fastify.post('/request', async (request, reply) => {
  const body: any = request.body;
  const { imageBase64, format, prompt, context, t_capture, t_dispatch, configId, sessionId } = body;
  
  const request_id = 'req_' + crypto.randomUUID();
  const ts_start = new Date().toISOString();
  
  // Set up SSE headers
  reply.raw.setHeader('Content-Type', 'text/event-stream');
  reply.raw.setHeader('Cache-Control', 'no-cache');
  reply.raw.setHeader('Connection', 'keep-alive');
  reply.raw.flushHeaders();

  const model = 'gemini-2.5-flash-lite';
  const adapter = new GeminiAdapter({ model });
  
  const reqStart = performance.now();
  let firstByteTime = 0;
  let firstTokenTime = 0;
  let lastTokenTime = 0;
  
  let outcome: any = 'accepted';
  let errorMsg: string | null = null;
  let tokenUsage: any = null;

  // Track partial trace data
  const partialTrace: any = {
    request_id,
    session_id: sessionId,
    ts_start,
    trigger: "explicit", // Defaulting for now
    provider: "google",
    model,
    effort: "low", // Defaulting
    config_id: configId,
    input: {
      crop_px: [context?.cropBounds?.w || 1024, context?.cropBounds?.h || 1024],
      format: format,
      bytes: Math.floor((imageBase64?.length || 0) * 0.75),
      zoom: 1, // Defaulting
      stroke_count: context?.shapes?.length || 0,
      prompt_chars: prompt?.length || 0,
    },
    latency_ms: {
      t_capture,
      t_dispatch,
      ttfb: 0,
      ttft: 0,
      t_stream: 0,
      t_render: 0,
      e2e: 0
    },
    tokens: {
      input_text: 0,
      input_image: 0,
      input_image_source: "estimated",
      output: 0,
      reasoning: 0,
      cache_read: 0,
      total: 0
    },
    cost_usd: 0,
    error: null,
    retries: 0
  };

  pendingTraces.set(request_id, partialTrace);

  try {
    const signal = request.raw.destroyed ? AbortSignal.abort() : new AbortController().signal;
    request.raw.on('close', () => {
      // If closed prematurely and not already completed
      if (pendingTraces.has(request_id) && outcome === 'accepted') {
        outcome = 'cancelled';
        finalizeTrace(request_id, 'cancelled');
      }
    });

    reply.raw.write(`data: ${JSON.stringify({ event: 'started', request_id })}\n\n`);

    const stream = adapter.call({ imageBase64, format, prompt, context }, signal);
    
    let hasSentFirstByte = false;
    let hasSentFirstToken = false;

    for await (const event of stream) {
      if (!hasSentFirstByte) {
        hasSentFirstByte = true;
        firstByteTime = performance.now();
        partialTrace.latency_ms.ttfb = firstByteTime - reqStart;
      }

      if (event.type === 'content-delta') {
        if (!hasSentFirstToken) {
          hasSentFirstToken = true;
          firstTokenTime = performance.now();
          partialTrace.latency_ms.ttft = firstTokenTime - firstByteTime;
        }
        lastTokenTime = performance.now();
        
        reply.raw.write(`data: ${JSON.stringify({ event: 'content-delta', text: event.text })}\n\n`);
      } else if (event.type === 'usage') {
        tokenUsage = event;
        partialTrace.tokens = {
          input_text: event.inputText,
          input_image: event.inputImage,
          input_image_source: event.inputImageSource,
          output: event.output,
          reasoning: event.reasoning,
          cache_read: event.cacheRead,
          total: event.inputText + event.inputImage + event.output + event.reasoning
        };
        
        const rate = rates[model] || { rate_in: 0, rate_out: 0, rate_reasoning: 0 };
        const costIn = (partialTrace.tokens.input_text + partialTrace.tokens.input_image) * rate.rate_in / 1e6;
        const costOut = (partialTrace.tokens.output) * rate.rate_out / 1e6;
        const costReasoning = (partialTrace.tokens.reasoning) * (rate.rate_reasoning || rate.rate_out) / 1e6;
        partialTrace.cost_usd = costIn + costOut + costReasoning;

        reply.raw.write(`data: ${JSON.stringify({ event: 'metrics-delta', segment: 'usage', ms: 0 })}\n\n`);
      } else if (event.type === 'error') {
        outcome = 'error';
        errorMsg = event.message;
        partialTrace.error = errorMsg;
      }
    }
    
    if (firstTokenTime > 0 && lastTokenTime >= firstTokenTime) {
      partialTrace.latency_ms.t_stream = lastTokenTime - firstTokenTime;
    }

    reply.raw.write(`data: [DONE]\n\n`);
    reply.raw.end();
  } catch (err: any) {
    outcome = 'error';
    partialTrace.error = err.message;
    reply.raw.end();
  }

  // We DO NOT finalize here immediately if the stream succeeded.
  // We wait for the client's /metrics ping, or a timeout.
  // If it was an error, we finalize immediately.
  if (outcome !== 'accepted') {
    finalizeTrace(request_id, outcome);
  } else {
    // Timeout cleanup for orphaned traces
    setTimeout(() => {
      if (pendingTraces.has(request_id)) {
        finalizeTrace(request_id, 'timeout');
      }
    }, 30000); // 30 second timeout
  }
});

// Endpoint to receive ping
fastify.post('/request/:id/metrics', async (request, reply) => {
  const { id } = request.params as any;
  const { event, t_render, outcome } = request.body as any;

  if (pendingTraces.has(id)) {
    const trace = pendingTraces.get(id);
    if (t_render !== undefined) {
      trace.latency_ms.t_render = t_render;
      trace.latency_ms.e2e = trace.latency_ms.t_capture + trace.latency_ms.t_dispatch + trace.latency_ms.ttfb + trace.latency_ms.ttft + trace.latency_ms.t_stream + trace.latency_ms.t_render;
    }
    finalizeTrace(id, outcome || 'accepted');
  }

  return { success: true };
});

function finalizeTrace(request_id: string, finalOutcome: string) {
  const trace = pendingTraces.get(request_id);
  if (!trace) return;

  trace.outcome = finalOutcome;
  
  try {
    const validated = TraceEventSchema.parse(trace);
    traceWriter.appendTrace(trace.session_id, validated).catch(err => {
      console.error("Failed to append trace", err);
    });
  } catch (err) {
    console.error("Trace validation failed", err);
    // Write it anyway, but ideally it should match. We log error.
    traceWriter.appendTrace(trace.session_id, trace).catch(console.error);
  }
  
  pendingTraces.delete(request_id);
}

export default fastify;
