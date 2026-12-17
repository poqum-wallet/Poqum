export function isMainScrollAtTop(scrollTop) {
  return Number.isFinite(scrollTop) && scrollTop <= 0;
}

export function shouldPullToRefreshWithTouch(scrollTop, fingerDeltaY) {
  return isMainScrollAtTop(scrollTop) && Number.isFinite(fingerDeltaY) && fingerDeltaY > 0;
}

export function shouldPullToRefreshWithWheel(scrollTop, wheelDeltaY) {
  return isMainScrollAtTop(scrollTop) && Number.isFinite(wheelDeltaY) && wheelDeltaY < 0;
}
