export const WALLET_DISPLAY_MODE_KEY = 'pq-wallet-display-mode-v1';

export async function applyWalletDisplayMode(mode, { storage, action, sidePanel } = {}) {
  if (mode !== 'popup' && mode !== 'sidepanel') throw new Error('Unsupported wallet display mode.');
  if (!action?.setPopup || !sidePanel?.setPanelBehavior || !sidePanel?.setOptions) {
    throw new Error('Switching between popup and side panel is unavailable.');
  }

  if (mode === 'sidepanel') {
    await action.setPopup({ popup: '' });
    await sidePanel.setOptions({ enabled: true });
    await sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } else {
    await sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
    await sidePanel.setOptions({ enabled: false });
    await action.setPopup({ popup: 'popup.html' });
  }
  await storage?.set({ [WALLET_DISPLAY_MODE_KEY]: mode });
  return mode;
}
