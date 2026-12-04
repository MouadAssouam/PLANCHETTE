// A worker thread of the analysis stage (spec ghost-trial): takes seeds, analyses each patient, saves the result.
import { parentPort, workerData } from 'node:worker_threads';
import { analyzePatient, saveResult } from './trial-analyze-one.mjs';

const { dir, options } = workerData;
parentPort.on('message', (seed) => {
  try {
    const result = analyzePatient(dir, seed, options);
    saveResult(dir, result);
    parentPort.postMessage({ seed, ok: true, ms: result.ms });
  } catch (error) {
    parentPort.postMessage({ seed, ok: false, error: String(error?.stack ?? error).slice(0, 800) });
  }
});
