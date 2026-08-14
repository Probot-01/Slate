import Fastify from 'fastify';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TraceEventSchema } from '@slate/shared';
import { GeminiAdapter } from './adapters/geminiAdapter.js';
import { traceWriter } from './traceWriter.js';
import { MODEL_CONFIG } from '../config/models.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load rates
const ratesPath = path.resolve(__dirname, '../config/rates.json');
const rates = JSON.parse(fs.readFileSync(ratesPath, 'utf8'));

const fastify = Fastify({ logger: true, bodyLimit: 50 * 1024 * 1024 });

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

  const armConfig = configId && configId in MODEL_CONFIG.experimentArms 
    ? MODEL_CONFIG.experimentArms[configId as keyof typeof MODEL_CONFIG.experimentArms] 
    : { model: MODEL_CONFIG.default };
  const model = armConfig.model;
  const adapter = new GeminiAdapter(armConfig);
  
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
    session_id: sessionId ?? ('session_' + crypto.randomUUID()),  // default until client sends it
    ts_start,
    trigger: "explicit", // Defaulting for now
    provider: "google",
    model,
    effort: "low", // Defaulting
    config_id: configId ?? 'cfg_default',
    input: {
      crop_px: context?.cropPx ? [context.cropPx.w, context.cropPx.h] : [1024, 1024],
      format: format,
      bytes: Math.floor((imageBase64?.length || 0) * 0.75),
      zoom: context?.zoom || 1,
      stroke_count: context?.strokeCount || 0,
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
    const abortController = new AbortController();
    const signal = abortController.signal;
    let closeTimeout: ReturnType<typeof setTimeout> | null = null;

    // Listen on the TCP socket, not on request.raw.
    // request.raw 'close' fires when the POST body is consumed (immediately after
    // reply.raw.flushHeaders()), which is NOT client disconnect.
    // socket 'close' fires only when the TCP connection is actually torn down.
    request.raw.socket?.on('close', () => {
      // Ignore if the server already ended the response normally
      if (reply.raw.writableEnded) return;
      if (pendingTraces.has(request_id) && outcome === 'accepted') {
        // Debounce to allow an in-flight /metrics ping to arrive first
        closeTimeout = setTimeout(() => {
          if (pendingTraces.has(request_id) && outcome === 'accepted') {
            outcome = 'cancelled';
            abortController.abort(new Error("Client disconnected"));
            finalizeTrace(request_id, 'cancelled');
          }
        }, 500);
      }
    });

    const timeoutTimer = setTimeout(() => {
      if (pendingTraces.has(request_id) && outcome === 'accepted') {
        outcome = 'timeout';
        errorMsg = 'Timeout limit exceeded';
        partialTrace.error = errorMsg;
        abortController.abort(new Error("Timeout limit exceeded"));
        reply.raw.end();
        finalizeTrace(request_id, 'timeout');
      }
    }, 22000);

    reply.raw.write(`data: ${JSON.stringify({ event: 'started', request_id })}\n\n`);

    const stream = adapter.call({ imageBase64, format, prompt, context }, signal);
    
    let hasSentFirstByte = false;
    let hasSentFirstToken = false;

    for await (const event of stream) {
      if (!hasSentFirstByte) {
        hasSentFirstByte = true;
        firstByteTime = performance.now();
        partialTrace.latency_ms.ttfb = firstByteTime - reqStart;
        reply.raw.write(`data: ${JSON.stringify({ event: 'metrics-delta', segment: 'ttfb', ms: partialTrace.latency_ms.ttfb })}\n\n`);
      }

      if (event.type === 'content-delta') {
        if (!hasSentFirstToken) {
          hasSentFirstToken = true;
          firstTokenTime = performance.now();
          partialTrace.latency_ms.ttft = firstTokenTime - firstByteTime;
          reply.raw.write(`data: ${JSON.stringify({ event: 'metrics-delta', segment: 'ttft', ms: partialTrace.latency_ms.ttft })}\n\n`);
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
        // Forward the error to the client so the draft shape transitions to error state
        reply.raw.write(`data: ${JSON.stringify({ event: 'error', message: errorMsg })}\n\n`);
      }
    }
    
    if (firstTokenTime > 0 && lastTokenTime >= firstTokenTime) {
      partialTrace.latency_ms.t_stream = lastTokenTime - firstTokenTime;
      reply.raw.write(`data: ${JSON.stringify({ event: 'metrics-delta', segment: 't_stream', ms: partialTrace.latency_ms.t_stream })}\n\n`);
    }

    // Tell the client the stream finished cleanly
    if (outcome === 'accepted') {
      reply.raw.write(`data: ${JSON.stringify({ event: 'done', trace: partialTrace })}\n\n`);
    }
    reply.raw.write(`data: [DONE]\n\n`);
    reply.raw.end();
    clearTimeout(timeoutTimer);
  } catch (err: any) {
    if (outcome === 'accepted') outcome = 'error';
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
  const { event, t_render, outcome: updatedOutcome } = request.body as any;

  if (pendingTraces.has(id)) {
    const trace = pendingTraces.get(id);
    if (t_render !== undefined) {
      trace.latency_ms.t_render = t_render;
      trace.latency_ms.e2e = trace.latency_ms.t_capture + trace.latency_ms.t_dispatch + trace.latency_ms.ttfb + trace.latency_ms.ttft + trace.latency_ms.t_stream + trace.latency_ms.t_render;
    }
    // If client explicitly superseded or cancelled, we finalize here.
    // If it's just 'rendered' and we are already accepted, we finalize as accepted.
    const finalOutcome = updatedOutcome || 'accepted';
    
    // We update the local variable in the request handler closure if possible?
    // Not directly, but it doesn't matter because finalizeTrace deletes the trace from pendingTraces.
    // The debounce will fail `pendingTraces.has(request_id)`.
    finalizeTrace(id, finalOutcome);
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

// Add permissive CORS for local dev (web on :5173 -> server on :3000)
fastify.addHook('onSend', async (request, reply) => {
  reply.header('Access-Control-Allow-Origin', '*');
  reply.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  reply.header('Access-Control-Allow-Headers', 'Content-Type');
});
fastify.options('*', async (_req, reply) => { reply.code(204).send(); });

// Content-type parser needed for JSON body on POST /request
fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
  try { done(null, JSON.parse(body as string)); } catch (e: any) { done(e, null); }
});

const PORT = Number(process.env.PORT ?? 3000);

// Only bind to port if this file is run directly (not imported by a script)
const isScript = process.argv[1] && process.argv[1].includes('scripts');
if (!isScript) {
  fastify.listen({ port: PORT, host: '0.0.0.0' }, (err) => {
    if (err) {
      fastify.log.error(err);
      process.exit(1);
    }
    console.log(`[slate-server] listening on http://0.0.0.0:${PORT}`);
  });
}

export default fastify;
