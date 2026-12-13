import assert from 'node:assert/strict';
import test from 'node:test';
import { createDappRequestActionQueue } from '../src/dapp-request-queue.js';

test('serializes commitment rechecks with payment settlement for one request', async () => {
  const queue = createDappRequestActionQueue();
  let committed = false;
  let settled = false;
  let releaseCommit;
  let announceCommit;
  const commitStarted = new Promise((resolve) => { announceCommit = resolve; });
  const commitCanFinish = new Promise((resolve) => { releaseCommit = resolve; });

  const commit = queue.run('payment', 'request-1', async () => {
    announceCommit();
    await commitCanFinish;
    committed = true;
  });
  await commitStarted;
  const recheck = queue.run('payment', 'request-1', async () => {
    if (!committed) settled = true;
  });

  releaseCommit();
  await Promise.all([commit, recheck]);
  assert.equal(committed, true);
  assert.equal(settled, false, 'the recheck sees the commitment before settling the request');
});

test('serializes only actions for the same request', async () => {
  const queue = createDappRequestActionQueue();
  let release;
  let started;
  const startedPromise = new Promise((resolve) => { started = resolve; });
  const wait = new Promise((resolve) => { release = resolve; });
  const first = queue.run('connect', 'request-1', async () => {
    started();
    await wait;
  });
  await startedPromise;
  let otherFinished = false;
  await queue.run('connect', 'request-2', async () => { otherFinished = true; });
  assert.equal(otherFinished, true);
  release();
  await first;
});
