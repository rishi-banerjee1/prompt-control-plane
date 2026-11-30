import { parentPort, workerData } from 'node:worker_threads';
const { pattern, input } = workerData;
try {
    parentPort?.postMessage(new RegExp(pattern).test(input));
}
catch {
    parentPort?.postMessage(false);
}
//# sourceMappingURL=customRegexWorker.js.map