export function isSupportedDappUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname));
  } catch {
    return false;
  }
}

export function isSupportedDappSender(sender) {
  return Number.isInteger(sender?.tab?.id)
    && sender?.frameId === 0
    && isSupportedDappUrl(sender?.url);
}
