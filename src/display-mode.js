export const WALLET_DISPLAY_MODE_KEY = 'pq-wallet-display-mode-v1';

export function createDisplayModeQueue() {
  let queue = Promise.resolve();
  return (apply) => {
    const task = queue.catch(() => {}).then(apply);
    queue = task;
    return task;
  };
}

export async function applyWalletDisplayMode(mode, { storage, action, sidePanel, previousMode: previousModeOverride } = {}) {
  if (mode !== 'popup' && mode !== 'sidepanel') throw new Error('Unsupported wallet display mode.');
  if (!action?.setPopup || !sidePanel?.setPanelBehavior || !sidePanel?.setOptions) {
    throw new Error('Switching between popup and side panel is unavailable.');
  }

  const stored = await storage?.get?.(WALLET_DISPLAY_MODE_KEY);
  const previousMode = previousModeOverride === 'popup' || previousModeOverride === 'sidepanel'
    ? previousModeOverride
    : stored?.[WALLET_DISPLAY_MODE_KEY] === 'sidepanel' ? 'sidepanel' : 'popup';
  const configure = async (targetMode) => {
    if (targetMode === 'sidepanel') {
      await action.setPopup({ popup: '' });
      await sidePanel.setOptions({ enabled: true });
      await sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    } else {
      await sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
      await sidePanel.setOptions({ enabled: false });
      await action.setPopup({ popup: 'popup.html' });
    }
  };

  try {
    await configure(mode);
    await storage?.set({ [WALLET_DISPLAY_MODE_KEY]: mode });
  } catch (error) {
    if (mode !== previousMode) {
      const rollbackSteps = previousMode === 'sidepanel'
        ? [
            () => action.setPopup({ popup: '' }),
            () => sidePanel.setOptions({ enabled: true }),
            () => sidePanel.setPanelBehavior({ openPanelOnActionClick: true }),
          ]
        : [
            () => sidePanel.setPanelBehavior({ openPanelOnActionClick: false }),
            () => sidePanel.setOptions({ enabled: false }),
            () => action.setPopup({ popup: 'popup.html' }),
          ];
      for (const rollback of rollbackSteps) {
        try { await rollback(); } catch { /* Continue restoring other browser settings; keep the original error. */ }
      }
    }
    throw error;
  }
  return mode;
}
