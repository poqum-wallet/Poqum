import assert from 'node:assert/strict';
import test from 'node:test';
import { createLocalePreferenceCoordinator, LANGUAGE_PREFERENCE_COMMIT_KEY, LANGUAGE_PREFERENCE_KEY } from '../src/locale-preference.js';

test('a queued locale commit cannot be overwritten by an earlier rollback', async () => {
  const writes = [];
  const stored = { [LANGUAGE_PREFERENCE_KEY]: 'fr' };
  let releaseRead;
  let readStarted;
  const readGate = new Promise((resolve) => { releaseRead = resolve; });
  const started = new Promise((resolve) => { readStarted = resolve; });
  const storage = {
    get: async (keys) => {
      readStarted();
      await readGate;
      return Object.fromEntries(keys.map((key) => [key, stored[key]]));
    },
    set: async (value) => {
      Object.assign(stored, value);
      writes.push(stored[LANGUAGE_PREFERENCE_KEY]);
    },
  };
  const coordinator = createLocalePreferenceCoordinator(storage);

  const french = await coordinator.commit('fr');
  const rollback = coordinator.restoreIfCurrent('fr', 'en', french.commitId);
  await started;
  const spanishCommit = coordinator.commit('es');
  releaseRead();

  assert.deepEqual(await rollback, { restored: true });
  assert.equal((await spanishCommit).committed, true);
  assert.deepEqual(writes, ['fr', 'en', 'es']);
  assert.equal(stored[LANGUAGE_PREFERENCE_KEY], 'es');
});

test('a rollback skips a locale that another surface already committed', async () => {
  const stored = { [LANGUAGE_PREFERENCE_KEY]: 'fr' };
  const storage = {
    get: async (keys) => Object.fromEntries(keys.map((key) => [key, stored[key]])),
    set: async (value) => { Object.assign(stored, value); },
  };
  const coordinator = createLocalePreferenceCoordinator(storage);

  const french = await coordinator.commit('fr');
  await coordinator.commit('es');
  assert.deepEqual(await coordinator.restoreIfCurrent('fr', 'en', french.commitId), { restored: false });
  assert.equal(stored[LANGUAGE_PREFERENCE_KEY], 'es');
});

test('a later commit of the same locale cannot be mistaken for the superseded commit', async () => {
  const stored = { [LANGUAGE_PREFERENCE_KEY]: 'en' };
  const storage = {
    get: async (keys) => Object.fromEntries(keys.map((key) => [key, stored[key]])),
    set: async (value) => { Object.assign(stored, value); },
  };
  const coordinator = createLocalePreferenceCoordinator(storage);

  const supersededFrench = await coordinator.commit('fr');
  const currentFrench = await coordinator.commit('fr');
  assert.notEqual(currentFrench.commitId, supersededFrench.commitId);
  assert.deepEqual(await coordinator.restoreIfCurrent('fr', 'en', supersededFrench.commitId), { restored: false });
  assert.equal(stored[LANGUAGE_PREFERENCE_KEY], 'fr');
});

test('commit ownership survives a service worker coordinator restart', async () => {
  const stored = { [LANGUAGE_PREFERENCE_KEY]: 'en' };
  const storage = {
    get: async (keys) => Object.fromEntries(keys.map((key) => [key, stored[key]])),
    set: async (value) => { Object.assign(stored, value); },
  };
  const firstCoordinator = createLocalePreferenceCoordinator(storage);
  const french = await firstCoordinator.commit('fr');
  assert.equal(typeof stored[LANGUAGE_PREFERENCE_COMMIT_KEY], 'string');

  const restartedCoordinator = createLocalePreferenceCoordinator(storage);
  assert.deepEqual(await restartedCoordinator.restoreIfCurrent('fr', 'en', french.commitId), { restored: true });
  assert.equal(stored[LANGUAGE_PREFERENCE_KEY], 'en');
});
