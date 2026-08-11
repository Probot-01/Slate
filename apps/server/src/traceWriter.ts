import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class TraceWriter {
  private queue: Array<() => Promise<void>> = [];
  private isProcessing = false;
  private tracesDir: string;

  constructor() {
    this.tracesDir = path.resolve(__dirname, '../../traces');
    if (!fs.existsSync(this.tracesDir)) {
      fs.mkdirSync(this.tracesDir, { recursive: true });
    }
  }

  async appendTrace(sessionId: string, traceEvent: any): Promise<void> {
    return new Promise((resolve, reject) => {
      const task = async () => {
        try {
          const filePath = path.join(this.tracesDir, `session-${sessionId}.jsonl`);
          const line = JSON.stringify(traceEvent) + '\n';
          await fs.promises.appendFile(filePath, line, 'utf8');
          resolve();
        } catch (err) {
          reject(err);
        }
      };

      this.queue.push(task);
      this.processQueue();
    });
  }

  private async processQueue() {
    if (this.isProcessing || this.queue.length === 0) return;
    this.isProcessing = true;

    while (this.queue.length > 0) {
      const task = this.queue.shift();
      if (task) {
        await task();
      }
    }

    this.isProcessing = false;
  }
}

export const traceWriter = new TraceWriter();
