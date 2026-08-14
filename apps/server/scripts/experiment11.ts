import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import crypto from 'node:crypto';
import fastify from '../src/server.ts';
import { MODEL_CONFIG } from '../config/models.js';

// Re-use TraceEvent schema definitions from shared if possible, 
// but we just parse JSON directly here.
interface TraceEvent {
  request_id: string;
  config_id: string;
  latency_ms: { e2e: number };
  tokens: { total: number };
  cost_usd: number;
  outcome: string;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const benchmarksDir = path.resolve(__dirname, '../../../benchmarks');
const tracesDir = path.resolve(__dirname, '../../traces');

// Experiment constraints
const REPS = 9;
const DELAY_MS = 4000; // 15 RPM = 4 seconds/request

const delay = (ms: number) => new Promise(r => setTimeout(r, ms));

// Fisher-Yates shuffle
function shuffle<T>(array: T[]): T[] {
  let currentIndex = array.length, randomIndex;
  while (currentIndex !== 0) {
    randomIndex = Math.floor(Math.random() * currentIndex);
    currentIndex--;
    [array[currentIndex], array[randomIndex]] = [array[randomIndex], array[currentIndex]];
  }
  return array;
}

// Generate blank PNG buffer for dummy rasterization
function generateBlankPngBase64(size: number): string {
  const png = new PNG({ width: size, height: size });
  return PNG.sync.write(png).toString('base64');
}

async function runExperiment() {
  console.log(`Starting Decision Log 11 Runner...`);
  
  if (!fs.existsSync(benchmarksDir)) {
    console.error('Benchmarks directory not found!');
    process.exit(1);
  }

  const canvasFiles = fs.readdirSync(benchmarksDir).filter(f => f.endsWith('.json'));
  if (canvasFiles.length === 0) {
    console.error('No canvas JSON files found in benchmarks/. Run generateBenchmarks.ts first.');
    process.exit(1);
  }

  // Generate queue
  type RunTask = { configId: keyof typeof MODEL_CONFIG.experimentArms; canvasFile: string; rep: number };
  let queue: RunTask[] = [];

  const arms = Object.keys(MODEL_CONFIG.experimentArms) as Array<keyof typeof MODEL_CONFIG.experimentArms>;

  for (const configId of arms) {
    for (const canvasFile of canvasFiles) {
      for (let rep = 1; rep <= REPS; rep++) {
        queue.push({ configId, canvasFile, rep });
      }
    }
  }

  // Shuffle queue to prevent batching identical requests (which might skew latency from caching)
  queue = shuffle(queue);
  console.log(`Queue populated with ${queue.length} randomized runs.`);

  const sessionId = `exp11_${crypto.randomUUID()}`;

  // Execute queue
  for (let i = 0; i < queue.length; i++) {
    const task = queue[i];
    const configId = task.configId;
    const armConfig = MODEL_CONFIG.experimentArms[configId];
    console.log(`[${i + 1}/${queue.length}] Running ${configId} - ${task.canvasFile} (Rep ${task.rep})`);

    const imageBase64 = generateBlankPngBase64(armConfig.resolution);

    try {
      const response = await fastify.inject({
        method: 'POST',
        url: '/request',
        body: {
          imageBase64,
          format: 'png',
          prompt: 'Identify the handwritten text and convert it to markdown.',
          context: {}, // Dummy context
          t_capture: 10,
          t_dispatch: 5,
          configId: configId,
          sessionId: sessionId
        }
      });

      if (response.statusCode !== 200) {
        throw new Error(`Server returned ${response.statusCode}`);
      }

      // Extract request_id from SSE stream
      let requestId = '';
      const match = response.payload.match(/"request_id":"([^"]+)"/);
      if (match) requestId = match[1];

      // Wait 500ms and send the pseudo render ping to complete the trace gracefully
      if (requestId) {
        await delay(500);
        await fastify.inject({
          method: 'POST',
          url: `/request/${requestId}/metrics`,
          body: { event: 'rendered', t_render: 100, outcome: 'accepted' }
        });
      }

    } catch (e: any) {
      console.warn(`\nFailed to run request! Err: ${e.message}`);
    }

    // Rate limit
    if (i < queue.length - 1) {
      await delay(DELAY_MS);
    }
  }

  console.log('\n--- Experiment Queue Completed. Aggregating Traces ---');
  await delay(1000); // Give server a second to flush file writers
  aggregateTraces(sessionId);
}

function aggregateTraces(sessionId: string) {
  const traceFile = path.join(tracesDir, `session-${sessionId}.jsonl`);
  if (!fs.existsSync(traceFile)) {
    console.error('Trace file not found! Server may not have written logs.');
    return;
  }

  const rawTraces = fs.readFileSync(traceFile, 'utf8').trim().split('\n');
  const traces: TraceEvent[] = rawTraces.map(l => JSON.parse(l));

  const arms = Object.keys(MODEL_CONFIG.experimentArms);

  arms.forEach(arm => {
    const armTraces = traces.filter(t => t.config_id === arm);
    if (armTraces.length === 0) {
      console.log(`\nArm ${arm}: No traces recorded.`);
      return;
    }

    // Metrics
    const acceptedTraces = armTraces.filter(t => t.outcome === 'accepted');
    const totalRequests = armTraces.length;
    
    // Sort latency
    const latencies = armTraces.map(t => t.latency_ms.e2e).sort((a, b) => a - b);
    const p50 = latencies[Math.floor(latencies.length * 0.5)] || 0;
    const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
    
    // Means
    const meanTokens = armTraces.reduce((sum, t) => sum + t.tokens.total, 0) / totalRequests;
    const meanCost = armTraces.reduce((sum, t) => sum + t.cost_usd, 0) / totalRequests;
    
    // DAR (Defect Acceptance Rate) = accepted / total returns. 
    // Here all successful requests are accepted, so DAR is technically 1.0, 
    // unless there were explicit discards.
    const dar = acceptedTraces.length / totalRequests;

    console.log(`\n===== RESULTS FOR ${arm} =====`);
    console.log(`Total Traces : ${totalRequests}`);
    console.log(`P50 e2e      : ${p50.toFixed(2)} ms`);
    console.log(`P95 e2e      : ${p95.toFixed(2)} ms`);
    console.log(`Mean Tokens  : ${meanTokens.toFixed(2)} tokens`);
    console.log(`Mean Cost    : $${meanCost.toFixed(6)}`);
    console.log(`DAR          : ${(dar * 100).toFixed(1)}%`);
  });
}

runExperiment().catch(console.error);
