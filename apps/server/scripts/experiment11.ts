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
const REPS = parseInt(process.env.REPS || '9', 10);
const DELAY_MS = 4000; // 15 RPM = 4 seconds/request

const FIXED_REGIONS: Record<string, {x:number,y:number,w:number,h:number}> = {
  "canvas-1.json": { x: 0, y: 0, w: 800, h: 600 },
  "canvas-2.json": { x: 0, y: 0, w: 800, h: 600 },
  "canvas-3.json": { x: 0, y: 0, w: 800, h: 600 },
  "canvas-4.json": { x: 0, y: 0, w: 800, h: 600 },
  "canvas-5.json": { x: 0, y: 0, w: 800, h: 600 }
};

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

// Generate noise PNG buffer so Gemini vision encoder doesn't auto-crop transparent pixels
function generateBlankPngBase64(size: number): string {
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const idx = (png.width * y + x) << 2;
      png.data[idx] = Math.floor(Math.random() * 255);
      png.data[idx+1] = Math.floor(Math.random() * 255);
      png.data[idx+2] = Math.floor(Math.random() * 255);
      png.data[idx+3] = 255;
    }
  }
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
    const imageBytes = Math.floor(imageBase64.length * 0.75);
    const region = FIXED_REGIONS[task.canvasFile];
    
    console.log(`  -> Sending payload: configId=${configId}, resolution=${armConfig.resolution}px, region=${region.w}x${region.h}, bytes=${imageBytes}`);

    try {
      const response = await fastify.inject({
        method: 'POST',
        url: '/request',
        body: {
          imageBase64,
          format: 'png',
          prompt: 'Identify the handwritten text and convert it to markdown.',
          context: { cropBounds: FIXED_REGIONS[task.canvasFile] },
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
          body: { event: 'rendered', t_render: 100, outcome: 'auto_accepted' }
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

  console.log('\n--- Experiment Queue Completed ---');
  console.log(`To analyze traces, run the separate analyze-experiment.ts script.`);
}

runExperiment().catch(console.error);
