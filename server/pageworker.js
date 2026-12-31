import { parentPort, workerData } from 'node:worker_threads';
import { extractPage } from './pageparse.js';

parentPort.postMessage(extractPage(workerData.html, workerData.url));
