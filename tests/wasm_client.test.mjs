import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadPqsbWasm } from '../src/pqsb-wasm.js';

const wasmPath = new URL('../wasm/pqsb_core.wasm', import.meta.url);

test('extension client loads current packaged WASM and rejects legacy signature versions', async () => {
  const wasmBytes = await readFile(wasmPath);
  const originalFetch = globalThis.fetch;
  const originalChrome = globalThis.chrome;
  globalThis.chrome = { runtime: { getURL: (name) => `chrome-extension://test/${name}` } };
  globalThis.fetch = async () => new Response(wasmBytes, { status: 200 });
  try {
    const core = await loadPqsbWasm();
    assert.throws(() => core.run({ level: 42 }), /unsupported PQSB level/);
    assert.throws(() => core.run({
      action: 'create-lock', level: 72, networkId: 'testnet4', entropy: '00'.repeat(32), signatureVersion: 1,
    }), /only version 2 is supported/);
    const created = core.run({
      action: 'create-lock', level: 72, networkId: 'testnet4', entropy: '00'.repeat(32), signatureVersion: 2,
    });
    assert.equal(created.signatureVersion, 2);
    assert.equal(created.lock.sighashType, 0x81);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = originalChrome;
  }
});
