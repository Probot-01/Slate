import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const benchmarksDir = path.resolve(__dirname, '../../../benchmarks');

if (!fs.existsSync(benchmarksDir)) {
  fs.mkdirSync(benchmarksDir, { recursive: true });
}

// Generate 5 dummy canvas snapshots
for (let i = 1; i <= 5; i++) {
  const dummyCanvas = {
    store: {
      [`shape:dummy-${i}`]: {
        typeName: 'shape',
        type: 'draw',
        id: `shape:dummy-${i}`,
        x: 10 * i,
        y: 10 * i,
        props: {
          segments: [],
          color: 'black',
          size: 2
        }
      }
    },
    // We also define a target representative region for the experiment runner to use
    experiment_region: {
      x: 0,
      y: 0,
      w: 800,
      h: 600
    }
  };

  fs.writeFileSync(
    path.join(benchmarksDir, `canvas-${i}.json`),
    JSON.stringify(dummyCanvas, null, 2),
    'utf8'
  );
}

console.log('Generated 5 dummy benchmark canvases in benchmarks/');
