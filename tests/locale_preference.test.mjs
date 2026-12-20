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

  const rollback = coordinator.restoreIfCurrent('fr', 'en');
  await started;
  const spanishCommit = coordinator.commit('es');
  releaseRead();

  assert.deepEqual(await rollback, { restored: true });
  assert.deepEqual(await spanishCommit, { committed: true });
  assert.deepEqual(writes, ['en', 'es']);
  assert.equal(storedLocale, 'es');
});

test('a rollback skips a locale that another surface already committed', async () => {
  let storedLocale = 'fr';
  const storage = {
    get: async () => ({ [LANGUAGE_PREFERENCE_KEY]: storedLocale }),
    set: async (value) => { storedLocale = value[LANGUAGE_PREFERENCE_KEY]; },
  };
  const coordinator = createLocalePreferenceCoordinator(storage);

  await coordinator.commit('es');
  assert.deepEqual(await coordinator.restoreIfCurrent('fr', 'en'), { restored: false });
  assert.equal(storedLocale, 'es');
});
