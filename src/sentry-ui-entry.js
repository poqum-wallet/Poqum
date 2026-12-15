import * as Sentry from '@sentry/browser';

const DIAGNOSTICS_KEY = 'pq-wallet-diagnostics-enabled';
const DIAGNOSTICS_DSN = 'https://d194383c53fc2d19d20b44fa4a1bf647@o4508399609184256.ingest.us.sentry.io/4512602254082048';
let sentryInitialized = false;
let diagnosticsEnabled = false;
let replayIntegrationInstance = null;
let persistentSurface = false;
let sentryStartPromise = null;
let sentryStopPromise = null;

export function initializeSentryUi() {
  if (sentryStartPromise) return sentryStartPromise;
  sentryStartPromise = (async () => {
    if (sentryStopPromise) await sentryStopPromise;
    const storage = globalThis.chrome?.storage?.local;
    if (!storage) return false;
    const stored = await storage.get(DIAGNOSTICS_KEY);
    if (stored[DIAGNOSTICS_KEY] !== true) return false;

    if (typeof globalThis.browser?.runtime?.getBrowserInfo === 'function') {
      const permissions = await globalThis.browser.permissions.getAll();
      if (!permissions.data_collection?.includes('technicalAndInteraction')) return false;
    }
    const latestConsent = await storage.get(DIAGNOSTICS_KEY);
    if (latestConsent[DIAGNOSTICS_KEY] !== true) return false;

    if (sentryInitialized) {
      diagnosticsEnabled = true;
      if (persistentSurface) {
        if (Math.random() < 0.05) replayIntegrationInstance?.start();
        else replayIntegrationInstance?.startBuffering();
      }
      return true;
    }

    const extensionRuntime = globalThis.browser?.runtime || globalThis.chrome?.runtime;
    const extensionVersion = extensionRuntime?.getManifest?.().version;
    persistentSurface = document.documentElement.classList.contains('fullscreen')
      || document.documentElement.classList.contains('sidepanel');
    replayIntegrationInstance = Sentry.replayIntegration({
      maskAllText: true,
      maskAllInputs: true,
      blockAllMedia: true,
      block: ['#receive-address', '#receive-explorer', '#receive-qr', '.drawer-address-value', '.seed-words'],
      networkDetailAllowUrls: [],
      useCompression: false,
      beforeAddRecordingEvent(event) {
        if (!diagnosticsEnabled) return null;
        const tag = event.data?.tag;
        const payload = event.data?.payload;
        if (tag === 'performanceSpan' && (payload?.op === 'resource.fetch' || payload?.op === 'resource.xhr')) return null;
        if (tag === 'breadcrumb' && (payload?.category === 'fetch' || payload?.category === 'xhr')) return null;
        return event;
      },
    });
    diagnosticsEnabled = true;

    Sentry.init({
      dsn: DIAGNOSTICS_DSN,
      release: extensionVersion ? `poqum-wallet@${extensionVersion}` : undefined,
      environment: 'production',
      integrations: [replayIntegrationInstance],
      replaysSessionSampleRate: persistentSurface ? 0.05 : 0,
      replaysOnErrorSampleRate: persistentSurface ? 1 : 0,
      dataCollection: {
        userInfo: false,
        urlQueryParams: false,
        httpHeaders: { request: false, response: false },
        cookies: false,
      },
      beforeBreadcrumb(breadcrumb) {
        return diagnosticsEnabled ? breadcrumb : null;
      },
      beforeSend(event) {
        if (!diagnosticsEnabled) return null;
        if (event.breadcrumbs) {
          event.breadcrumbs = event.breadcrumbs.filter((breadcrumb) => breadcrumb.category !== 'fetch' && breadcrumb.category !== 'xhr');
        }
        return event;
      },
    });
    sentryInitialized = true;
    return true;
  })();
  return sentryStartPromise.finally(() => { sentryStartPromise = null; });
}

export function stopSentryUi() {
  if (sentryStopPromise) return sentryStopPromise;
  diagnosticsEnabled = false;
  Sentry.getCurrentScope().clearBreadcrumbs();
  Sentry.getIsolationScope().clearBreadcrumbs();
  Sentry.getGlobalScope().clearBreadcrumbs();
  sentryStopPromise = (async () => {
    if (!sentryInitialized) return;
    await replayIntegrationInstance?.stop({ flush: false });
  })();
  return sentryStopPromise.finally(() => { sentryStopPromise = null; });
}
