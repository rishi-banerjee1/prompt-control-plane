import { parentPort, workerData } from 'node:worker_threads';

const { pattern, input } = workerData as { pattern: string; input: string };

try {
  parentPort?.postMessage(new RegExp(pattern).test(input));
} catch {
  parentPort?.postMessage(false);
}
