import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { loadPqsbWasm } from '../../src/pqsb-wasm.js';

const wasmPath = new URL('../../wasm/pqsb_core.wasm', import.meta.url);
const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  const key = process.argv[i];
  const value = Number(process.argv[i + 1]);
  if (!['--batches', '--attempts'].includes(key) || !Number.isSafeInteger(value) || value < 1
    || (key === '--attempts' && value > 2_000_000)) {
    throw new Error('usage: node benchmarks/pqsb-search/benchmark.mjs [--batches N] [--attempts N (max 2000000)]');
  }
  args.set(key, value);
}
const batches = args.get('--batches') ?? 8;
const attemptsPerBatch = args.get('--attempts') ?? 500_000;
const lastStartSequence = 1 + (batches - 1) * attemptsPerBatch;
const lastRequestedSequence = lastStartSequence + attemptsPerBatch - 1;
if (lastRequestedSequence > 0x7fff_ffff) {
  throw new Error('--batches and --attempts put the requested search past the engine sequence limit (0x7fffffff).');
}

const wasmBytes = await readFile(wasmPath);
globalThis.fetch = async () => new Response(wasmBytes, { status: 200 });
const core = await loadPqsbWasm({ getURL: () => 'local/pqsb_core.wasm' });
const lockData = core.run({
  action: 'create-lock', level: 72, networkId: 'testnet4',
  entropy: '42'.repeat(32), signatureVersion: 2,
});

const request = {
  action: 'sign-spend', lockData, networkId: 'testnet4', inputIndex: 0,
  fundingOutputs: [{ txid: '11'.repeat(32), vout: 0, amountSats: 100_000 }],
  amountSats: 100_000, recipientSats: 99_000, feeSats: 1_000,
  destination: 'tb1qd0qrkwwvtjtuumn9rjktcpzvcnwkgey8rc4rku',
  txHex: '020000000111111111111111111111111111111111111111111111111111111111111111110000000000ffffffff01b8820100000000001600146bc03b39cc5c97ce6e651cacbc044cc4dd6464870065cd1d',
  startSequence: 1, startLocktime: 500_000_000,
  maxTries: attemptsPerBatch, maxFeeSats: 20_000,
};

let totalTries = 0;
let elapsedMs = 0;
let completed = false;
for (let batch = 0; batch < batches; batch += 1) {
  const started = performance.now();
  const result = core.run({ ...request, startSequence: 1 + batch * attemptsPerBatch });
  const duration = performance.now() - started;
  totalTries += result.tries;
  elapsedMs += duration;
  completed ||= result.complete;
  if (result.complete) break;
}

console.log(JSON.stringify({
  level: 72,
  batchesRequested: batches,
  attemptsPerBatch,
  totalTries,
  elapsedMs: Math.round(elapsedMs),
  attemptsPerSecond: Math.round(totalTries / (elapsedMs / 1000)),
  foundSpend: completed,
}, null, 2));
