import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeHistoryPreservingConfirmation, reconcileConfirmationStatus } from '../src/history-merge.js';

test('refresh keeps a confirmation already established by a transaction status check', () => {
  const fresh = [{
    txid: 'tx-1', direction: 'received', amountSats: 227_163, confirmed: false, blockHeight: 0,
  }];
  const previous = [{
    txid: 'tx-1', direction: 'received', amountSats: 227_163, confirmed: true,
    blockHeight: 900, blockTime: 1_700_000_000, firstSeen: 123,
  }];

  const merged = mergeHistoryPreservingConfirmation(fresh, previous).get('tx-1:received');

  assert.equal(merged.confirmed, true);
  assert.equal(merged.blockHeight, 900);
  assert.equal(merged.blockTime, 1_700_000_000);
  assert.equal(merged.firstSeen, 123);
  assert.equal(merged.confirmationNeedsRecheck, true);
});

test('fresh confirmation data replaces stale pending state and metadata', () => {
  const fresh = [{ txid: 'tx-2', direction: 'received', confirmed: true, blockHeight: 901, blockTime: 1_700_000_100 }];
  const previous = [{ txid: 'tx-2', direction: 'received', confirmed: false, firstSeen: 456 }];

  const merged = mergeHistoryPreservingConfirmation(fresh, previous).get('tx-2:received');

  assert.equal(merged.confirmed, true);
  assert.equal(merged.blockHeight, 901);
  assert.equal(merged.firstSeen, 456);
});

test('authoritative pending status clears cached confirmation after a reorg', () => {
  const cached = mergeHistoryPreservingConfirmation(
    [{ txid: 'tx-reorg', direction: 'received', confirmed: false, blockHeight: 0, blockTime: 0 }],
    [{ txid: 'tx-reorg', direction: 'received', confirmed: true, blockHeight: 900, blockTime: 1_700_000_000 }],
  ).get('tx-reorg:received');

  const reconciled = reconcileConfirmationStatus(cached, { confirmed: false });

  assert.equal(reconciled.confirmed, false);
  assert.equal(reconciled.blockHeight, 0);
  assert.equal(reconciled.blockTime, 0);
  assert.equal('confirmationNeedsRecheck' in reconciled, false);
});

test('failed or inconclusive reorg recheck preserves cached confirmation', () => {
  const cached = { txid: 'tx-reorg', confirmed: true, blockHeight: 900, blockTime: 1_700_000_000, confirmationNeedsRecheck: true };

  const reconciled = reconcileConfirmationStatus(cached, {});

  assert.equal(reconciled.confirmed, true);
  assert.equal(reconciled.blockHeight, 900);
  assert.equal(reconciled.blockTime, 1_700_000_000);
});
