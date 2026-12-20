import assert from 'node:assert/strict';
import test from 'node:test';
import { createLocalePreferenceCoordinator, LANGUAGE_PREFERENCE_KEY } from '../src/locale-preference.js';

test('a queued locale commit cannot be overwritten by an earlier rollback', async () => {
  const writes = [];
  let storedLocale = 'fr';
  let releaseRead;
  let readStarted;
  const readGate = new Promise((resolve) => { releaseRead = resolve; });
  const started = new Promise((resolve) => { readStarted = resolve; });
  const storage = {
    get: async () => {
      readStarted();
      await readGate;
      return { [LANGUAGE_PREFERENCE_KEY]: storedLocale };
    },
    set: async (value) => {
      storedLocale = value[LANGUAGE_PREFERENCE_KEY];
      writes.push(storedLocale);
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
  assert.equal(storedLocale, 'es');
});

test('a rollback skips a locale that another surface already committed', async () => {
  let storedLocale = 'fr';
  const storage = {
    get: async () => ({ [LANGUAGE_PREFERENCE_KEY]: storedLocale }),
    set: async (value) => { storedLocale = value[LANGUAGE_PREFERENCE_KEY]; },
  };
  const coordinator = createLocalePreferenceCoordinator(storage);

  const french = await coordinator.commit('fr');
  await coordinator.commit('es');
  assert.deepEqual(await coordinator.restoreIfCurrent('fr', 'en', french.commitId), { restored: false });
  assert.equal(storedLocale, 'es');
});

test('a later commit of the same locale cannot be mistaken for the superseded commit', async () => {
  let storedLocale = 'en';
  const storage = {
    get: async () => ({ [LANGUAGE_PREFERENCE_KEY]: storedLocale }),
    set: async (value) => { storedLocale = value[LANGUAGE_PREFERENCE_KEY]; },
  };
  const coordinator = createLocalePreferenceCoordinator(storage);

  const supersededFrench = await coordinator.commit('fr');
  const currentFrench = await coordinator.commit('fr');
  assert.notEqual(currentFrench.commitId, supersededFrench.commitId);
  assert.deepEqual(await coordinator.restoreIfCurrent('fr', 'en', supersededFrench.commitId), { restored: false });
  assert.equal(storedLocale, 'fr');
});
