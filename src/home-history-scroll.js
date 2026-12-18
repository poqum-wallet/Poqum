export function isMainScrollAtTop(scrollTop) {
  return Number.isFinite(scrollTop) && scrollTop <= 0;
}
