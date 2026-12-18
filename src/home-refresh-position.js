export function observeBalanceCardForRefreshPosition(balanceCard, indicators, ResizeObserverImpl = globalThis.ResizeObserver) {
  const updatePosition = () => {
    const top = `${balanceCard.offsetHeight + 8}px`;
    for (const indicator of indicators) indicator.style.top = top;
  };

  updatePosition();
  if (typeof ResizeObserverImpl !== 'function') return null;

  const observer = new ResizeObserverImpl(updatePosition);
  observer.observe(balanceCard);
  return observer;
}
