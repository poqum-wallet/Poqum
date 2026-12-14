import * as Sentry from '@sentry/browser';

const extensionRuntime = globalThis.browser?.runtime || globalThis.chrome?.runtime;
const extensionVersion = extensionRuntime?.getManifest?.().version;

Sentry.init({
  dsn: 'https://d194383c53fc2d19d20b44fa4a1bf647@o4508399609184256.ingest.us.sentry.io/4512602254082048',
  release: extensionVersion ? `poqum-wallet@${extensionVersion}` : undefined,
  environment: 'production',
  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration({
      maskAllText: true,
      maskAllInputs: true,
      blockAllMedia: true,
      networkDetailAllowUrls: [],
    }),
  ],
  tracesSampleRate: 0.1,
  replaysSessionSampleRate: 0.05,
  replaysOnErrorSampleRate: 1.0,
  sendDefaultPii: false,
});
