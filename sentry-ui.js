// node_modules/@sentry/core/build/esm/debug-build.js
var DEBUG_BUILD = typeof __SENTRY_DEBUG__ === "undefined" || __SENTRY_DEBUG__;

// node_modules/@sentry/core/build/esm/utils/worldwide.js
var GLOBAL_OBJ = globalThis;

// node_modules/@sentry/core/build/esm/utils/version.js
var SDK_VERSION = "11.27.0";

// node_modules/@sentry/core/build/esm/carrier.js
function getMainCarrier() {
  getSentryCarrier(GLOBAL_OBJ);
  return GLOBAL_OBJ;
}
function getSentryCarrier(carrier) {
  const __SENTRY__ = carrier.__SENTRY__ = carrier.__SENTRY__ || {};
  __SENTRY__.version = __SENTRY__.version || "11.27.0";
  return __SENTRY__[SDK_VERSION] = __SENTRY__["11.27.0"] || {};
}
function getGlobalSingleton(name, creator, obj = GLOBAL_OBJ) {
  const __SENTRY__ = obj.__SENTRY__ = obj.__SENTRY__ || {};
  const carrier = __SENTRY__[SDK_VERSION] = __SENTRY__["11.27.0"] || {};
  return carrier[name] || (carrier[name] = creator());
}

// node_modules/@sentry/core/build/esm/utils/debug-logger.js
var CONSOLE_LEVELS = [
  "debug",
  "info",
  "warn",
  "error",
  "log",
  "assert",
  "trace"
];
var PREFIX = "Sentry Logger ";
var originalConsoleMethods = {};
function consoleSandbox(callback) {
  if (!("console" in GLOBAL_OBJ)) return callback();
  const console2 = GLOBAL_OBJ.console;
  const wrappedFuncs = {};
  const wrappedLevels = Object.keys(originalConsoleMethods);
  wrappedLevels.forEach((level) => {
    const originalConsoleMethod = originalConsoleMethods[level];
    wrappedFuncs[level] = console2[level];
    console2[level] = originalConsoleMethod;
  });
  try {
    return callback();
  } finally {
    wrappedLevels.forEach((level) => {
      console2[level] = wrappedFuncs[level];
    });
  }
}
function enable() {
  _getLoggerSettings().enabled = true;
}
function disable() {
  _getLoggerSettings().enabled = false;
}
function isEnabled() {
  return _getLoggerSettings().enabled;
}
function log(...args) {
  _maybeLog("log", ...args);
}
function warn(...args) {
  _maybeLog("warn", ...args);
}
function error(...args) {
  _maybeLog("error", ...args);
}
function _maybeLog(level, ...args) {
  if (!DEBUG_BUILD) return;
  if (isEnabled()) consoleSandbox(() => {
    GLOBAL_OBJ.console[level](`${PREFIX}[${level}]:`, ...args);
  });
}
function _getLoggerSettings() {
  if (!DEBUG_BUILD) return { enabled: false };
  return getGlobalSingleton("loggerSettings", () => ({ enabled: false }));
}
var debug = {
  /** Enable logging. */
  enable,
  /** Disable logging. */
  disable,
  /** Check if logging is enabled. */
  isEnabled,
  /** Log a message. */
  log,
  /** Log a warning. */
  warn,
  /** Log an error. */
  error
};

// node_modules/@sentry/core/build/esm/utils/stacktrace.js
var UNKNOWN_FUNCTION = "?";
var WEBPACK_ERROR_REGEXP = /\(error: (.*)\)/;
var STRIP_FRAME_REGEXP = /captureMessage|captureException/;
function createStackParser(...parsers) {
  const sortedParsers = parsers.sort((a2, b3) => a2[0] - b3[0]).map((p3) => p3[1]);
  return (stack, skipFirstLines = 0, framesToPop = 0) => {
    const frames = [];
    const lines = stack.split("\n");
    for (let i3 = skipFirstLines; i3 < lines.length; i3++) {
      let line = lines[i3];
      if (line.length > 1024) line = line.slice(0, 1024);
      const cleanedLine = WEBPACK_ERROR_REGEXP.test(line) ? line.replace(WEBPACK_ERROR_REGEXP, "$1") : line;
      if (cleanedLine.includes("Error: ")) continue;
      for (const parser of sortedParsers) {
        const frame = parser(cleanedLine);
        if (frame) {
          frames.push(frame);
          break;
        }
      }
      if (frames.length >= 50 + framesToPop) break;
    }
    return stripSentryFramesAndReverse(frames.slice(framesToPop));
  };
}
function stackParserFromStackParserOptions(stackParser) {
  if (Array.isArray(stackParser)) return createStackParser(...stackParser);
  return stackParser;
}
function stripSentryFramesAndReverse(stack) {
  if (!stack.length) return [];
  const localStack = Array.from(stack);
  if (/sentryWrapped/.test(getLastStackFrame(localStack).function || "")) localStack.pop();
  localStack.reverse();
  if (STRIP_FRAME_REGEXP.test(getLastStackFrame(localStack).function || "")) {
    localStack.pop();
    if (STRIP_FRAME_REGEXP.test(getLastStackFrame(localStack).function || "")) localStack.pop();
  }
  return localStack.slice(0, 50).map((frame) => ({
    ...frame,
    filename: frame.filename || getLastStackFrame(localStack).filename,
    function: frame.function || "?"
  }));
}
function getLastStackFrame(arr) {
  return arr[arr.length - 1] || {};
}
var defaultFunctionName = "<anonymous>";
function getFunctionName(fn) {
  try {
    if (!fn || typeof fn !== "function") return defaultFunctionName;
    return fn.name || defaultFunctionName;
  } catch {
    return defaultFunctionName;
  }
}
function getFramesFromEvent(event) {
  const exception = event.exception;
  if (exception) {
    const frames = [];
    try {
      exception.values.forEach((value) => {
        if (value.stacktrace.frames) frames.push(...value.stacktrace.frames);
      });
      return frames;
    } catch {
      return;
    }
  }
}

// node_modules/@sentry/core/build/esm/instrument/handlers.js
var handlers = {};
var instrumented = {};
function addHandler(type, handler) {
  handlers[type] = handlers[type] || [];
  handlers[type].push(handler);
  return () => {
    const typeHandlers = handlers[type];
    if (typeHandlers) {
      const index = typeHandlers.indexOf(handler);
      if (index !== -1) typeHandlers.splice(index, 1);
    }
  };
}
function maybeInstrument(type, instrumentFn) {
  if (!instrumented[type]) {
    instrumented[type] = true;
    try {
      instrumentFn();
    } catch (e3) {
      DEBUG_BUILD && debug.error(`Error while instrumenting ${type}`, e3);
    }
  }
}
function triggerHandlers(type, data) {
  const typeHandlers = type && handlers[type];
  if (!typeHandlers) return;
  for (const handler of typeHandlers) try {
    handler(data);
  } catch (e3) {
    DEBUG_BUILD && debug.error(`Error while triggering instrumentation handler.
Type: ${type}
Name: ${getFunctionName(handler)}
Error:`, e3);
  }
}

// node_modules/@sentry/core/build/esm/utils/is.js
var objectToString = Object.prototype.toString;
function isError(wat) {
  switch (objectToString.call(wat)) {
    case "[object Error]":
    case "[object Exception]":
    case "[object DOMException]":
    case "[object WebAssembly.Exception]":
      return true;
    default:
      return isInstanceOf(wat, Error);
  }
}
function isBuiltin(wat, className) {
  return objectToString.call(wat) === `[object ${className}]`;
}
function isErrorEvent(wat) {
  return isBuiltin(wat, "ErrorEvent");
}
function isDOMError(wat) {
  return isBuiltin(wat, "DOMError");
}
function isDOMException(wat) {
  return isBuiltin(wat, "DOMException");
}
function isString(wat) {
  return isBuiltin(wat, "String");
}
function isParameterizedString(wat) {
  return typeof wat === "object" && wat !== null && "__sentry_template_string__" in wat && "__sentry_template_values__" in wat;
}
function isPrimitive(wat) {
  return wat === null || isParameterizedString(wat) || typeof wat !== "object" && typeof wat !== "function";
}
function isPlainObject(wat) {
  return isBuiltin(wat, "Object");
}
function isObjectLike(wat) {
  return typeof wat === "object" && wat !== null;
}
function isEvent(wat) {
  return typeof Event !== "undefined" && isInstanceOf(wat, Event);
}
function isRegExp(wat) {
  return isBuiltin(wat, "RegExp");
}
function isThenable(wat) {
  return Boolean(wat?.then && typeof wat.then === "function");
}
function isInstanceOf(wat, base) {
  try {
    return wat instanceof base;
  } catch {
    return false;
  }
}
function isRequest(request) {
  return typeof Request !== "undefined" && isInstanceOf(request, Request);
}

// node_modules/@sentry/core/build/esm/utils/object.js
function fill(source, name, replacementFactory) {
  if (!(name in source)) return;
  const original = source[name];
  if (typeof original !== "function") return;
  const wrapped = replacementFactory(original);
  if (typeof wrapped === "function") markFunctionWrapped(wrapped, original);
  try {
    source[name] = wrapped;
  } catch {
    DEBUG_BUILD && debug.log(`Failed to replace method "${String(name)}" in object`, source);
  }
}
function addNonEnumerableProperty(obj, name, value) {
  try {
    Object.defineProperty(obj, name, {
      value,
      writable: true,
      configurable: true
    });
  } catch {
    DEBUG_BUILD && debug.log(`Failed to add non-enumerable property "${String(name)}" to object`, obj);
  }
}
function markFunctionWrapped(wrapped, original) {
  try {
    wrapped.prototype = original.prototype = original.prototype || {};
    addNonEnumerableProperty(wrapped, "__sentry_original__", original);
  } catch {
  }
}
function getOriginalFunction(func) {
  return func.__sentry_original__;
}
function convertToPlainObject(value) {
  if (isError(value)) return {
    message: value.message,
    name: value.name,
    stack: value.stack,
    ...getOwnProperties(value)
  };
  if (isEvent(value)) {
    const { type, target, currentTarget, detail } = value;
    return {
      type,
      target,
      currentTarget,
      ...detail ? { detail } : {},
      ...getOwnProperties(value)
    };
  }
  return value;
}
function getOwnProperties(obj) {
  if (isObjectLike(obj)) return Object.fromEntries(Object.entries(obj));
  return {};
}
function extractExceptionKeysForMessage(exception) {
  const keys = Object.keys(convertToPlainObject(exception));
  keys.sort();
  return !keys[0] ? "[object has no keys]" : keys.join(", ");
}

// node_modules/@sentry/core/build/esm/utils/randomSafeContext.js
var RESOLVED_RUNNER;
function withRandomSafeContext(cb) {
  if (RESOLVED_RUNNER !== void 0) return RESOLVED_RUNNER ? RESOLVED_RUNNER(cb) : cb();
  const sym = /* @__PURE__ */ Symbol.for("__SENTRY_SAFE_RANDOM_ID_WRAPPER__");
  const globalWithSymbol = GLOBAL_OBJ;
  if (sym in globalWithSymbol && typeof globalWithSymbol[sym] === "function") {
    RESOLVED_RUNNER = globalWithSymbol[sym];
    return RESOLVED_RUNNER(cb);
  }
  RESOLVED_RUNNER = null;
  return cb();
}
function safeMathRandom() {
  return withRandomSafeContext(() => Math.random());
}
function safeDateNow() {
  return withRandomSafeContext(() => Date.now());
}

// node_modules/@sentry/core/build/esm/utils/normalizationHints.js
var SENTRY_SKIP_NORMALIZATION = /* @__PURE__ */ Symbol.for("sentry.skipNormalization");
var SENTRY_OVERRIDE_NORMALIZATION_DEPTH = /* @__PURE__ */ Symbol.for("sentry.overrideNormalizationDepth");
function hasSkipNormalizationHint(value) {
  return Boolean(value[SENTRY_SKIP_NORMALIZATION]);
}
function getNormalizationDepthOverrideHint(value) {
  const v2 = value[SENTRY_OVERRIDE_NORMALIZATION_DEPTH];
  return typeof v2 === "number" ? v2 : void 0;
}

// node_modules/@sentry/core/build/esm/utils/normalize.js
var stringifier;
function setNormalizeStringifier(newStringifier) {
  stringifier = newStringifier;
}
function normalize(input, depth = 100, maxProperties = Infinity) {
  try {
    return visit("", input, depth, maxProperties);
  } catch (err) {
    return { ERROR: `**non-serializable** (${stringifyCaughtValue(err)})` };
  }
}
function stringifyCaughtValue(err) {
  try {
    return String(err);
  } catch {
    return "unknown error";
  }
}
function normalizeToSize(object, depth = 3, maxSize = 102400) {
  const normalized = normalize(object, depth);
  if (jsonSize(normalized) > maxSize) return normalizeToSize(object, depth - 1, maxSize);
  return normalized;
}
function visit(key, value, depth = Infinity, maxProperties = Infinity, memo = memoBuilder()) {
  const [memoize, unmemoize] = memo;
  if (value == null || ["boolean", "string"].includes(typeof value) || typeof value === "number" && Number.isFinite(value)) return value;
  const stringified = stringifyValue(key, value);
  if (!stringified.startsWith("[object ")) return stringified;
  if (hasSkipNormalizationHint(value)) return value;
  const overrideDepth = getNormalizationDepthOverrideHint(value);
  const remainingDepth = overrideDepth !== void 0 ? overrideDepth : depth;
  if (remainingDepth === 0) return stringified.replace("object ", "");
  if (memoize(value)) return "[Circular ~]";
  const valueWithToJSON = value;
  if (valueWithToJSON && typeof valueWithToJSON.toJSON === "function") try {
    return visit("", valueWithToJSON.toJSON(), remainingDepth - 1, maxProperties, memo);
  } catch {
  }
  const normalized = Array.isArray(value) ? [] : {};
  let numAdded = 0;
  const visitable = convertToPlainObject(value);
  for (const visitKey in visitable) {
    if (!Object.prototype.hasOwnProperty.call(visitable, visitKey)) continue;
    if (numAdded >= maxProperties) {
      normalized[visitKey] = "[MaxProperties ~]";
      break;
    }
    normalized[visitKey] = visit(visitKey, visitable[visitKey], remainingDepth - 1, maxProperties, memo);
    numAdded++;
  }
  unmemoize(value);
  return normalized;
}
function stringifyValue(key, value) {
  try {
    if (stringifier) {
      const stringified = stringifier(value);
      if (stringified) return stringified;
    }
    if (typeof global !== "undefined" && value === global) return "[Global]";
    if (typeof value === "number" && !Number.isFinite(value)) return `[${value}]`;
    if (typeof value === "function") return `[Function: ${getFunctionName(value)}]`;
    if (typeof value === "symbol") return `[${String(value)}]`;
    if (typeof value === "bigint") return `[BigInt: ${String(value)}]`;
    return `[object ${getConstructorName(value)}]`;
  } catch (err) {
    return `**non-serializable** (${stringifyCaughtValue(err)})`;
  }
}
function getConstructorName(value) {
  const prototype = Object.getPrototypeOf(value);
  return prototype?.constructor ? prototype.constructor.name : "null prototype";
}
function utf8Length(value) {
  return ~-encodeURI(value).split(/%..|./).length;
}
function jsonSize(value) {
  return utf8Length(JSON.stringify(value));
}
function memoBuilder() {
  const inner = /* @__PURE__ */ new WeakSet();
  function memoize(obj) {
    if (inner.has(obj)) return true;
    inner.add(obj);
    return false;
  }
  function unmemoize(obj) {
    inner.delete(obj);
  }
  return [memoize, unmemoize];
}

// node_modules/@sentry/core/build/esm/utils/string.js
function stringify(value, fallback = "[unserializable]") {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return typeof fallback === "function" ? fallback(value) : fallback;
  }
}
function truncate(str, max = 0) {
  if (typeof str !== "string" || max === 0) return str;
  return str.length <= max ? str : `${str.slice(0, max)}...`;
}
function safeJoin(input, delimiter) {
  if (!Array.isArray(input)) return "";
  const output = [];
  for (let i3 = 0; i3 < input.length; i3++) {
    const value = input[i3];
    if (isPrimitive(value)) output.push(String(value));
    else if (value instanceof Error) output.push(value.message ? `${value.name}: ${value.message}` : value.name);
    else output.push(stringifyValue(void 0, value));
  }
  return output.join(delimiter);
}
function isMatchingPattern(value, pattern, requireExactStringMatch = false) {
  if (!isString(value)) return false;
  if (isRegExp(pattern)) return pattern.test(value);
  if (isString(pattern)) return requireExactStringMatch ? value === pattern : value.includes(pattern);
  if (typeof pattern === "function") return pattern(value);
  return false;
}
function stringMatchesSomePattern(testString, patterns = [], requireExactStringMatch = false) {
  for (const pattern of patterns) if (isMatchingPattern(testString, pattern, requireExactStringMatch)) return true;
  return false;
}

// node_modules/@sentry/core/build/esm/utils/misc.js
function getCrypto() {
  const gbl = GLOBAL_OBJ;
  return gbl.crypto || gbl.msCrypto;
}
var emptyUuid;
function getRandomByte() {
  return safeMathRandom() * 16;
}
function uuid4(crypto = getCrypto()) {
  try {
    if (crypto?.randomUUID) return withRandomSafeContext(() => crypto.randomUUID()).replace(/-/g, "");
  } catch {
  }
  if (!emptyUuid) emptyUuid = "10000000100040008000100000000000";
  return emptyUuid.replace(/[018]/g, (c2) => (c2 ^ (getRandomByte() & 15) >> c2 / 4).toString(16));
}
function getFirstException(event) {
  return event.exception?.values?.[0];
}
function getEventDescription(event) {
  const { message, event_id: eventId } = event;
  if (message) return message;
  const firstException = getFirstException(event);
  if (firstException) {
    if (firstException.type && firstException.value) return `${firstException.type}: ${firstException.value}`;
    return firstException.type || firstException.value || eventId || "<unknown>";
  }
  return eventId || "<unknown>";
}
function addExceptionTypeValue(event, value, type) {
  const exception = event.exception = event.exception || {};
  const values = exception.values = exception.values || [];
  const firstException = values[0] = values[0] || {};
  if (!firstException.value) firstException.value = value || "";
  if (!firstException.type) firstException.type = type || "Error";
}
function addExceptionMechanism(event, newMechanism) {
  const firstException = getFirstException(event);
  if (!firstException) return;
  applyExceptionMechanism(firstException, newMechanism);
}
function addExceptionMechanismToCapturedException(event, newMechanism) {
  const exceptions = event.exception?.values;
  const capturedException = exceptions?.find((exception) => exception.mechanism?.exception_id === 0) ?? exceptions?.[0];
  if (!capturedException) return;
  applyExceptionMechanism(capturedException, newMechanism);
}
function applyExceptionMechanism(exception, newMechanism) {
  const defaultMechanism = {
    type: "generic",
    handled: true
  };
  const currentMechanism = exception.mechanism;
  exception.mechanism = {
    ...defaultMechanism,
    ...currentMechanism,
    ...newMechanism
  };
  if (newMechanism && "data" in newMechanism) exception.mechanism.data = {
    ...currentMechanism?.data,
    ...newMechanism.data
  };
}
function checkOrSetAlreadyCaught(exception) {
  if (isAlreadyCaptured(exception)) return true;
  try {
    addNonEnumerableProperty(exception, "__sentry_captured__", true);
  } catch {
  }
  return false;
}
function isAlreadyCaptured(exception) {
  try {
    return exception.__sentry_captured__;
  } catch {
  }
}

// node_modules/@sentry/core/build/esm/utils/time.js
var ONE_SECOND_IN_MS = 1e3;
var CLOCK_DRIFT_THRESHOLD_MS = 1e3;
var MAX_TIME_ORIGIN_SEGMENTS = 100;
function dateTimestampInSeconds() {
  return safeDateNow() / ONE_SECOND_IN_MS;
}
var _timeOriginSegments = [];
function createUnixTimestampInSecondsFunc() {
  const { performance: performance2 } = GLOBAL_OBJ;
  if (!performance2?.now || !performance2.timeOrigin) {
    if (performance2?.now) _timeOriginSegments = [{
      from: 0,
      origin: safeDateNow() - withRandomSafeContext(() => performance2.now())
    }];
    return dateTimestampInSeconds;
  }
  let correctedTimeOrigin = performance2.timeOrigin;
  _timeOriginSegments = [{
    from: 0,
    origin: correctedTimeOrigin
  }];
  let isFirstCall = true;
  let lastCheckedPerformanceNow = 0;
  return () => {
    return withRandomSafeContext(() => {
      const performanceNow = performance2.now();
      const dateNow = Date.now();
      if (Math.abs(correctedTimeOrigin + performanceNow - dateNow) > CLOCK_DRIFT_THRESHOLD_MS) {
        correctedTimeOrigin = dateNow - performanceNow;
        if (isFirstCall) _timeOriginSegments = [{
          from: 0,
          origin: correctedTimeOrigin
        }];
        else {
          _timeOriginSegments.push({
            from: lastCheckedPerformanceNow,
            origin: correctedTimeOrigin
          });
          if (_timeOriginSegments.length > MAX_TIME_ORIGIN_SEGMENTS) _timeOriginSegments.splice(1, 1);
        }
      }
      isFirstCall = false;
      lastCheckedPerformanceNow = performanceNow;
      return (correctedTimeOrigin + performanceNow) / ONE_SECOND_IN_MS;
    });
  };
}
function safePerformanceNow() {
  const { performance: performance2 } = GLOBAL_OBJ;
  return performance2?.now ? withRandomSafeContext(() => performance2.now()) : void 0;
}
var _cachedTimestampInSecondsFn;
var _checkedForDriftInThisTask = false;
function performanceTimeToSeconds(monotonicTimeInMs, entryStartTimeInMs = monotonicTimeInMs) {
  const origin = browserPerformanceTimeOrigin(entryStartTimeInMs);
  return origin == null ? void 0 : (origin + monotonicTimeInMs) / ONE_SECOND_IN_MS;
}
function timestampInSeconds() {
  return (_cachedTimestampInSecondsFn ?? (_cachedTimestampInSecondsFn = createUnixTimestampInSecondsFunc()))();
}
function browserPerformanceTimeOrigin(monotonicTimeInMs = 0) {
  if (!_checkedForDriftInThisTask) {
    _checkedForDriftInThisTask = true;
    Promise.resolve().then(() => {
      _checkedForDriftInThisTask = false;
    });
    timestampInSeconds();
  }
  let segment;
  for (const candidate of _timeOriginSegments) {
    if (segment && candidate.from > monotonicTimeInMs) break;
    segment = candidate;
  }
  return segment?.origin;
}

// node_modules/@sentry/core/build/esm/session.js
function makeSession(context) {
  const startingTime = timestampInSeconds();
  const session = {
    sid: uuid4(),
    init: true,
    timestamp: startingTime,
    started: startingTime,
    duration: 0,
    status: "ok",
    errors: 0,
    ignoreDuration: false,
    toJSON: () => sessionToJSON(session)
  };
  if (context) updateSession(session, context);
  return session;
}
function updateSession(session, context = {}) {
  if (context.user) {
    if (!session.ipAddress && context.user.ip_address) session.ipAddress = context.user.ip_address;
    if (!session.did && !context.did) session.did = context.user.id || context.user.email || context.user.username;
  }
  session.timestamp = context.timestamp || timestampInSeconds();
  if (context.abnormal_mechanism) session.abnormal_mechanism = context.abnormal_mechanism;
  if (context.ignoreDuration) session.ignoreDuration = context.ignoreDuration;
  if (context.sid) session.sid = context.sid.length === 32 ? context.sid : uuid4();
  if (context.init !== void 0) session.init = context.init;
  if (!session.did && context.did) session.did = `${context.did}`;
  if (typeof context.started === "number") session.started = context.started;
  if (session.ignoreDuration) session.duration = void 0;
  else if (typeof context.duration === "number") session.duration = context.duration;
  else {
    const duration = session.timestamp - session.started;
    session.duration = duration >= 0 ? duration : 0;
  }
  if (context.release) session.release = context.release;
  if (context.environment) session.environment = context.environment;
  if (!session.ipAddress && context.ipAddress) session.ipAddress = context.ipAddress;
  if (!session.userAgent && context.userAgent) session.userAgent = context.userAgent;
  if (typeof context.errors === "number") session.errors = context.errors;
  if (context.status) session.status = context.status;
}
function closeSession(session, status) {
  let context = {};
  if (status) context = { status };
  else if (session.status === "ok") context = { status: "exited" };
  updateSession(session, context);
}
function sessionToJSON(session) {
  return {
    sid: `${session.sid}`,
    init: session.init,
    started: (/* @__PURE__ */ new Date(session.started * 1e3)).toISOString(),
    timestamp: (/* @__PURE__ */ new Date(session.timestamp * 1e3)).toISOString(),
    status: session.status,
    errors: session.errors,
    did: typeof session.did === "number" || typeof session.did === "string" ? `${session.did}` : void 0,
    duration: session.duration,
    abnormal_mechanism: session.abnormal_mechanism,
    attrs: {
      release: session.release,
      environment: session.environment,
      ip_address: session.ipAddress,
      user_agent: session.userAgent
    }
  };
}

// node_modules/@sentry/core/build/esm/utils/merge.js
function merge(initialObj, mergeObj, levels = 2) {
  if (!mergeObj || typeof mergeObj !== "object" || levels <= 0) return mergeObj;
  if (initialObj && Object.keys(mergeObj).length === 0) return initialObj;
  const output = { ...initialObj };
  for (const key in mergeObj) if (Object.prototype.hasOwnProperty.call(mergeObj, key)) output[key] = merge(output[key], mergeObj[key], levels - 1);
  return output;
}

// node_modules/@sentry/core/build/esm/utils/propagationContext.js
function generateTraceId() {
  return uuid4();
}
function generateSpanId() {
  return uuid4().substring(16);
}

// node_modules/@sentry/core/build/esm/scope.js
var DEFAULT_MAX_BREADCRUMBS = 100;
var Scope = class Scope2 {
  constructor() {
    this._notifyingListeners = false;
    this._scopeListeners = [];
    this._eventProcessors = [];
    this._breadcrumbs = [];
    this._attachments = [];
    this._user = {};
    this._tags = {};
    this._attributes = {};
    this._extra = {};
    this._contexts = {};
    this._sdkProcessingMetadata = {};
    addNonEnumerableProperty(this, "refs", {});
    this._propagationContext = {
      traceId: generateTraceId(),
      sampleRand: safeMathRandom()
    };
  }
  /**
  * Clone all data from this scope into a new scope.
  */
  clone() {
    const newScope = new Scope2();
    newScope._breadcrumbs = [...this._breadcrumbs];
    newScope._tags = { ...this._tags };
    newScope._attributes = { ...this._attributes };
    newScope._extra = { ...this._extra };
    newScope._contexts = { ...this._contexts };
    if (this._contexts.flags) newScope._contexts.flags = { values: [...this._contexts.flags.values] };
    newScope._user = this._user;
    newScope._level = this._level;
    newScope._session = this._session;
    newScope._transactionName = this._transactionName;
    newScope._fingerprint = this._fingerprint;
    newScope._eventProcessors = [...this._eventProcessors];
    newScope._attachments = [...this._attachments];
    newScope._sdkProcessingMetadata = { ...this._sdkProcessingMetadata };
    newScope._propagationContext = { ...this._propagationContext };
    newScope._client = this._client;
    newScope._lastEventId = this._lastEventId;
    newScope._conversationId = this._conversationId;
    newScope.refs = { ...this.refs };
    return newScope;
  }
  /**
  * Update the client assigned to this scope.
  * Note that not every scope will have a client assigned - isolation scopes & the global scope will generally not have a client,
  * as well as manually created scopes.
  */
  setClient(client) {
    this._client = client;
  }
  /**
  * Set the ID of the last captured error event.
  * This is generally only captured on the isolation scope.
  */
  setLastEventId(lastEventId2) {
    this._lastEventId = lastEventId2;
  }
  /**
  * Get the client assigned to this scope.
  */
  getClient() {
    return this._client;
  }
  /**
  * Get the ID of the last captured error event.
  * This is generally only available on the isolation scope.
  */
  lastEventId() {
    return this._lastEventId;
  }
  /**
  * @inheritDoc
  */
  addScopeListener(callback) {
    this._scopeListeners.push(callback);
  }
  /**
  * Add an event processor that will be called before an event is sent.
  */
  addEventProcessor(callback) {
    this._eventProcessors.push(callback);
    return this;
  }
  /**
  * Set the user for this scope.
  * Set to `null` to unset the user.
  */
  setUser(user) {
    this._user = user || {
      email: void 0,
      id: void 0,
      ip_address: void 0,
      username: void 0
    };
    if (this._session) updateSession(this._session, { user });
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Get the user from this scope.
  */
  getUser() {
    return this._user;
  }
  /**
  * Set the conversation ID for this scope.
  * Set to `null` to unset the conversation ID.
  */
  setConversationId(conversationId) {
    this._conversationId = conversationId || void 0;
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Set an object that will be merged into existing tags on the scope,
  * and will be sent as tags data with the event.
  */
  setTags(tags) {
    this._tags = {
      ...this._tags,
      ...tags
    };
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Set a single tag that will be sent as tags data with the event.
  */
  setTag(key, value) {
    return this.setTags({ [key]: value });
  }
  /**
  * Sets attributes onto the scope.
  *
  * These attributes are applied to logs, metrics and streamed spans.
  *
  * Supported attribute value types are `string`, `number`, `boolean`, `string[]`, `number[]` and `boolean[]`.
  *
  * @param newAttributes - The attributes to set on the scope, as key-value pairs.
  *
  * @example
  * ```typescript
  * scope.setAttributes({
  *   is_admin: true,
  *   payment_selection: 'credit_card',
  *   render_duration: 150,
  * });
  * ```
  */
  setAttributes(newAttributes) {
    this._attributes = {
      ...this._attributes,
      ...newAttributes
    };
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Sets an attribute onto the scope.
  *
  * These attributes are applied to logs, metrics and streamed spans.
  *
  * Supported attribute value types are `string`, `number`, `boolean`, `string[]`, `number[]` and `boolean[]`.
  *
  * @param key - The attribute key.
  * @param value - The attribute value.
  *
  * @example
  * ```typescript
  * scope.setAttribute('is_admin', true);
  * scope.setAttribute('render_duration', 150);
  * ```
  */
  setAttribute(key, value) {
    return this.setAttributes({ [key]: value });
  }
  /**
  * Removes the attribute with the given key from the scope.
  *
  * @param key - The attribute key.
  *
  * @example
  * ```typescript
  * scope.removeAttribute('is_admin');
  * ```
  */
  removeAttribute(key) {
    if (key in this._attributes) {
      delete this._attributes[key];
      this._notifyScopeListeners();
    }
    return this;
  }
  /**
  * Set an object that will be merged into existing extra on the scope,
  * and will be sent as extra data with the event.
  */
  setExtras(extras) {
    this._extra = {
      ...this._extra,
      ...extras
    };
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Set a single key:value extra entry that will be sent as extra data with the event.
  */
  setExtra(key, extra) {
    this._extra = {
      ...this._extra,
      [key]: extra
    };
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Sets the fingerprint on the scope to send with the events.
  * @param {string[]} fingerprint Fingerprint to group events in Sentry.
  */
  setFingerprint(fingerprint) {
    this._fingerprint = fingerprint;
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Sets the level on the scope for future events.
  */
  setLevel(level) {
    this._level = level;
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Sets the transaction name on the scope so that the name of e.g. taken server route or
  * the page location is attached to future events.
  *
  * IMPORTANT: Calling this function does NOT change the name of the currently active
  * root span. If you want to change the name of the active root span, use
  * `Sentry.updateSpanName(rootSpan, 'new name')` instead.
  *
  * By default, the SDK updates the scope's transaction name automatically on sensible
  * occasions, such as a page navigation or when handling a new request on the server.
  */
  setTransactionName(name) {
    this._transactionName = name;
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Sets context data with the given name.
  * Data passed as context will be normalized. You can also pass `null` to unset the context.
  * Note that context data will not be merged - calling `setContext` will overwrite an existing context with the same key.
  */
  setContext(key, context) {
    if (context === null) delete this._contexts[key];
    else this._contexts[key] = context;
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Set the session for the scope.
  */
  setSession(session) {
    if (!session) delete this._session;
    else this._session = session;
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Get the session from the scope.
  */
  getSession() {
    return this._session;
  }
  /**
  * Updates the scope with provided data. Can work in three variations:
  * - plain object containing updatable attributes
  * - Scope instance that'll extract the attributes from
  * - callback function that'll receive the current scope as an argument and allow for modifications
  */
  update(captureContext) {
    if (!captureContext) return this;
    const scopeToMerge = typeof captureContext === "function" ? captureContext(this) : captureContext;
    const { tags, attributes, extra, user, contexts, level, fingerprint = [], propagationContext, conversationId } = (scopeToMerge instanceof Scope2 ? scopeToMerge.getScopeData() : isPlainObject(scopeToMerge) ? captureContext : void 0) || {};
    this._tags = {
      ...this._tags,
      ...tags
    };
    this._attributes = {
      ...this._attributes,
      ...attributes
    };
    this._extra = {
      ...this._extra,
      ...extra
    };
    this._contexts = {
      ...this._contexts,
      ...contexts
    };
    if (user && Object.keys(user).length) this._user = user;
    if (level) this._level = level;
    if (fingerprint.length) this._fingerprint = fingerprint;
    if (propagationContext) this._propagationContext = propagationContext;
    if (conversationId) this._conversationId = conversationId;
    return this;
  }
  /**
  * Adds a breadcrumb to the scope.
  * By default, the last 100 breadcrumbs are kept.
  */
  addBreadcrumb(breadcrumb, maxBreadcrumbs) {
    const maxCrumbs = typeof maxBreadcrumbs === "number" ? maxBreadcrumbs : DEFAULT_MAX_BREADCRUMBS;
    if (maxCrumbs <= 0) return this;
    const mergedBreadcrumb = {
      timestamp: dateTimestampInSeconds(),
      ...breadcrumb,
      message: breadcrumb.message ? truncate(breadcrumb.message, 2048) : breadcrumb.message
    };
    this._breadcrumbs.push(mergedBreadcrumb);
    if (this._breadcrumbs.length > maxCrumbs) this._breadcrumbs = this._breadcrumbs.slice(-maxCrumbs);
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Get the last breadcrumb of the scope.
  */
  getLastBreadcrumb() {
    return this._breadcrumbs[this._breadcrumbs.length - 1];
  }
  /**
  * Clear all breadcrumbs from the scope.
  */
  clearBreadcrumbs() {
    this._breadcrumbs = [];
    this._notifyScopeListeners();
    return this;
  }
  /**
  * Add an attachment to the scope.
  */
  addAttachment(attachment) {
    this._attachments.push(attachment);
    return this;
  }
  /**
  * Clear all attachments from the scope.
  */
  clearAttachments() {
    this._attachments = [];
    return this;
  }
  /**
  * Get the data of this scope, which should be applied to an event during processing.
  */
  getScopeData() {
    return {
      breadcrumbs: this._breadcrumbs,
      attachments: this._attachments,
      contexts: this._contexts,
      tags: this._tags,
      attributes: this._attributes,
      extra: this._extra,
      user: this._user,
      level: this._level,
      fingerprint: this._fingerprint || [],
      eventProcessors: this._eventProcessors,
      propagationContext: this._propagationContext,
      sdkProcessingMetadata: this._sdkProcessingMetadata,
      transactionName: this._transactionName,
      conversationId: this._conversationId
    };
  }
  /**
  * Add data which will be accessible during event processing but won't get sent to Sentry.
  */
  setSDKProcessingMetadata(newData) {
    this._sdkProcessingMetadata = merge(this._sdkProcessingMetadata, newData, 2);
    return this;
  }
  /**
  * Add propagation context to the scope, used for distributed tracing
  */
  setPropagationContext(context) {
    this._propagationContext = context;
    return this;
  }
  /**
  * Get propagation context from the scope, used for distributed tracing
  */
  getPropagationContext() {
    return this._propagationContext;
  }
  /**
  * Capture an exception for this scope.
  *
  * @returns {string} The id of the captured Sentry event.
  */
  captureException(exception, hint) {
    const eventId = hint?.event_id || uuid4();
    if (!this._client) {
      DEBUG_BUILD && debug.warn("No client configured on scope - will not capture exception!");
      return eventId;
    }
    const syntheticException = /* @__PURE__ */ new Error("Sentry syntheticException");
    this._client.captureException(exception, {
      originalException: exception,
      syntheticException,
      ...hint,
      event_id: eventId
    }, this);
    return eventId;
  }
  /**
  * Capture a message for this scope.
  *
  * @returns {string} The id of the captured message.
  */
  captureMessage(message, level, hint) {
    const eventId = hint?.event_id || uuid4();
    if (!this._client) {
      DEBUG_BUILD && debug.warn("No client configured on scope - will not capture message!");
      return eventId;
    }
    const syntheticException = hint?.syntheticException ?? new Error(message);
    this._client.captureMessage(message, level, {
      originalException: message,
      syntheticException,
      ...hint,
      event_id: eventId
    }, this);
    return eventId;
  }
  /**
  * Capture a Sentry event for this scope.
  *
  * @returns {string} The id of the captured event.
  */
  captureEvent(event, hint) {
    const eventId = event.event_id || hint?.event_id || uuid4();
    if (!this._client) {
      DEBUG_BUILD && debug.warn("No client configured on scope - will not capture event!");
      return eventId;
    }
    this._client.captureEvent(event, {
      ...hint,
      event_id: eventId
    }, this);
    return eventId;
  }
  /**
  * This will be called on every set call.
  */
  _notifyScopeListeners() {
    if (!this._notifyingListeners) {
      this._notifyingListeners = true;
      this._scopeListeners.forEach((callback) => {
        callback(this);
      });
      this._notifyingListeners = false;
    }
  }
};

// node_modules/@sentry/core/build/esm/defaultScopes.js
function getDefaultCurrentScope() {
  return getGlobalSingleton("defaultCurrentScope", () => new Scope());
}
function getDefaultIsolationScope() {
  return getGlobalSingleton("defaultIsolationScope", () => new Scope());
}

// node_modules/@sentry/core/build/esm/tracing/constants.js
var SUPPRESS_TRACING_KEY = "__SENTRY_SUPPRESS_TRACING__";

// node_modules/@sentry/core/build/esm/utils/chain-and-copy-promiselike.js
var isActualPromise = (p3) => p3 instanceof Promise && !p3[kChainedCopy];
var kChainedCopy = /* @__PURE__ */ Symbol("chained PromiseLike");
var chainAndCopyPromiseLike = (original, onSuccess, onError) => {
  const chained = original.then((value) => {
    onSuccess(value);
    return value;
  }, (err) => {
    onError(err);
    throw err;
  });
  return isActualPromise(chained) && isActualPromise(original) ? chained : copyProps(original, chained);
};
var copyProps = (original, chained) => {
  if (!chained) return original;
  let mutated = false;
  for (const key in original) {
    if (key in chained) continue;
    mutated = true;
    const value = original[key];
    if (typeof value === "function") Object.defineProperty(chained, key, {
      value: (...args) => value.apply(original, args),
      enumerable: true,
      configurable: true,
      writable: true
    });
    else chained[key] = value;
  }
  if (mutated) Object.assign(chained, { [kChainedCopy]: true });
  return chained;
};

// node_modules/@sentry/core/build/esm/asyncContext/stackStrategy.js
var AsyncContextStack = class {
  constructor(scope, isolationScope) {
    let assignedScope;
    if (!scope) assignedScope = new Scope();
    else assignedScope = scope;
    let assignedIsolationScope;
    if (!isolationScope) assignedIsolationScope = new Scope();
    else assignedIsolationScope = isolationScope;
    this._stack = [{ scope: assignedScope }];
    this._isolationScope = assignedIsolationScope;
  }
  /**
  * Fork a scope for the stack.
  */
  withScope(callback) {
    const scope = this._pushScope();
    let maybePromiseResult;
    try {
      maybePromiseResult = callback(scope);
    } catch (e3) {
      this._popScope();
      throw e3;
    }
    if (isThenable(maybePromiseResult)) return chainAndCopyPromiseLike(maybePromiseResult, () => this._popScope(), () => this._popScope());
    this._popScope();
    return maybePromiseResult;
  }
  /**
  * Get the client of the stack.
  */
  getClient() {
    return this.getStackTop().client;
  }
  /**
  * Returns the scope of the top stack.
  */
  getScope() {
    return this.getStackTop().scope;
  }
  /**
  * Get the isolation scope for the stack.
  */
  getIsolationScope() {
    return this._isolationScope;
  }
  /**
  * Returns the topmost scope layer in the order domain > local > process.
  */
  getStackTop() {
    return this._stack[this._stack.length - 1];
  }
  /**
  * Push a scope to the stack.
  */
  _pushScope() {
    const scope = this.getScope().clone();
    this._stack.push({
      client: this.getClient(),
      scope
    });
    return scope;
  }
  /**
  * Pop a scope from the stack.
  */
  _popScope() {
    if (this._stack.length <= 1) return false;
    return !!this._stack.pop();
  }
};
function getAsyncContextStack() {
  const registry = getMainCarrier();
  const sentry = getSentryCarrier(registry);
  return sentry.stack = sentry.stack || new AsyncContextStack(getDefaultCurrentScope(), getDefaultIsolationScope());
}
function withScope(callback) {
  return getAsyncContextStack().withScope(callback);
}
function withSetScope(scope, callback) {
  const stack = getAsyncContextStack();
  return stack.withScope(() => {
    stack.getStackTop().scope = scope;
    return callback(scope);
  });
}
function withIsolationScope(callback) {
  return getAsyncContextStack().withScope(() => {
    return callback(getAsyncContextStack().getIsolationScope());
  });
}
function getStackAsyncContextStrategy() {
  return {
    suppressTracing: suppressTracingInStack,
    withIsolationScope,
    withScope,
    withSetScope,
    withSetIsolationScope: (_isolationScope, callback) => {
      return withIsolationScope(callback);
    },
    getCurrentScope: () => getAsyncContextStack().getScope(),
    getIsolationScope: () => getAsyncContextStack().getIsolationScope()
  };
}
function suppressTracingInStack(callback) {
  return withScope((scope) => {
    scope.setSDKProcessingMetadata({ [SUPPRESS_TRACING_KEY]: true });
    const res = callback();
    scope.setSDKProcessingMetadata({ [SUPPRESS_TRACING_KEY]: void 0 });
    return res;
  });
}

// node_modules/@sentry/core/build/esm/asyncContext/index.js
function getAsyncContextStrategy(carrier) {
  const sentry = getSentryCarrier(carrier);
  if (sentry.acs) return sentry.acs;
  return getStackAsyncContextStrategy();
}

// node_modules/@sentry/core/build/esm/attributes.js
function isAttributeObject(maybeObj) {
  return typeof maybeObj === "object" && maybeObj != null && !Array.isArray(maybeObj) && Object.keys(maybeObj).includes("value");
}
function attributeValueToTypedAttributeValue(rawValue, useFallback) {
  const { value, unit } = isAttributeObject(rawValue) ? rawValue : {
    value: rawValue,
    unit: void 0
  };
  const attributeValue = getTypedAttributeValue(value);
  const checkedUnit = unit && typeof unit === "string" ? { unit } : {};
  if (attributeValue) return {
    ...attributeValue,
    ...checkedUnit
  };
  if (!useFallback || useFallback === "skip-undefined" && value === void 0) return;
  let stringValue = "";
  try {
    stringValue = JSON.stringify(value) ?? "";
  } catch {
  }
  return {
    value: stringValue,
    type: "string",
    ...checkedUnit
  };
}
function serializeAttributes(attributes, fallback = false) {
  const serializedAttributes = {};
  for (const [key, value] of Object.entries(attributes ?? {})) {
    const typedValue = attributeValueToTypedAttributeValue(value, fallback);
    if (typedValue) serializedAttributes[key] = typedValue;
  }
  return serializedAttributes;
}
function estimateTypedAttributesSizeInBytes(attributes) {
  if (!attributes) return 0;
  let weight = 0;
  for (const [key, attr] of Object.entries(attributes)) {
    weight += key.length * 2;
    weight += attr.type.length * 2;
    weight += (attr.unit?.length ?? 0) * 2;
    const val = attr.value;
    if (Array.isArray(val)) weight += estimatePrimitiveSizeInBytes(val[0]) * val.length;
    else if (isPrimitive(val)) weight += estimatePrimitiveSizeInBytes(val);
    else weight += 100;
  }
  return weight;
}
function estimatePrimitiveSizeInBytes(value) {
  if (typeof value === "string") return value.length * 2;
  else if (typeof value === "boolean") return 4;
  else if (typeof value === "number") return 8;
  return 0;
}
function getTypedAttributeValue(value) {
  if (Array.isArray(value)) return {
    value,
    type: "array"
  };
  const primitiveType = typeof value === "string" ? "string" : typeof value === "boolean" ? "boolean" : typeof value === "number" && !Number.isNaN(value) ? Number.isInteger(value) ? "integer" : "double" : null;
  if (primitiveType) return {
    value,
    type: primitiveType
  };
}

// node_modules/@sentry/core/build/esm/currentScopes.js
function getExternalPropagationContext() {
  return getSentryCarrier(getMainCarrier()).externalPropagationContextProvider?.();
}
function hasExternalPropagationContext() {
  return getSentryCarrier(getMainCarrier()).externalPropagationContextProvider !== void 0;
}
function getCurrentScope() {
  const carrier = getMainCarrier();
  return getAsyncContextStrategy(carrier).getCurrentScope();
}
function getIsolationScope() {
  const carrier = getMainCarrier();
  return getAsyncContextStrategy(carrier).getIsolationScope();
}
function getGlobalScope() {
  return getGlobalSingleton("globalScope", () => new Scope());
}
function withScope2(...rest) {
  const carrier = getMainCarrier();
  const acs = getAsyncContextStrategy(carrier);
  if (rest.length === 2) {
    const [scope, callback] = rest;
    if (!scope) return acs.withScope(callback);
    return acs.withSetScope(scope, callback);
  }
  return acs.withScope(rest[0]);
}
function getClient() {
  return getCurrentScope().getClient();
}
function getTraceContextFromScope(scope) {
  const externalContext = getExternalPropagationContext();
  if (externalContext) return {
    trace_id: externalContext.traceId,
    span_id: externalContext.spanId
  };
  const { traceId, parentSpanId, propagationSpanId } = scope.getPropagationContext();
  const traceContext = {
    trace_id: traceId,
    span_id: propagationSpanId || generateSpanId()
  };
  if (parentSpanId) traceContext.parent_span_id = parentSpanId;
  return traceContext;
}

// node_modules/@sentry/conventions/dist/attributes.mjs
var Q = "angular.version";
var Zt = "browser.navigation.id";
var $t = "browser.navigation.type";
var ei = "browser.paint.type";
var ti = "browser.performance.navigation.activation_start";
var ii = "browser.performance.time_origin";
var si = "browser.script.invoker";
var ri = "browser.script.invoker_type";
var ni = "browser.script.source_char_position";
var bi = "browser.web_vital.inp.input_delay";
var gi = "browser.web_vital.inp.interaction_type";
var yi = "browser.web_vital.inp.presentation_delay";
var _i = "browser.web_vital.inp.processing_duration";
var hi = "browser.web_vital.inp.target";
var fi = "browser.web_vital.lcp.element";
var ki = "browser.web_vital.lcp.element_render_delay";
var Si = "browser.web_vital.lcp.id";
var Ti = "browser.web_vital.lcp.load_time";
var Ei = "browser.web_vital.lcp.render_time";
var Oi = "browser.web_vital.lcp.resource_load_delay";
var Ai = "browser.web_vital.lcp.resource_load_duration";
var wi = "browser.web_vital.lcp.size";
var xi = "browser.web_vital.lcp.url";
var Ni = "browser.web_vital.ttfb.request_time";
var ka = "code.file.path";
var Ta = "code.function.name";
var Aa = "connectionType";
var xa = "culture.calendar";
var Ca = "culture.locale";
var qa = "culture.timezone";
var rs = "deviceMemory";
var Os = "device.memory.estimated_capacity";
var qs = "device.processor_count";
var Fs = "effectiveConnectionType";
var Jr = "gen_ai.conversation.id";
var Bo = "hardwareConcurrency";
var rl = "http.request.connection_end";
var nl = "http.request.connect_start";
var pl = "http.request.domain_lookup_end";
var cl = "http.request.domain_lookup_start";
var ul = "http.request.fetch_start";
var bl = "http.request.header";
var gl = "http.request.method";
var _l = "http.request.redirect_end";
var hl = "http.request.redirect_start";
var vl = "http.request.request_start";
var kl = "http.request.response_end";
var Sl = "http.request.response_start";
var Tl = "http.request.same_origin";
var El = "http.request.secure_connection_start";
var Il = "http.request.time_to_first_byte";
var Ol = "http.request.worker_start";
var Al = "http.response.body.decoded_size";
var wl = "http.response.body.size";
var Cl = "http.response_delivery_type";
var Ll = "http.response.size";
var Ml = "http.response.status_code";
var mp = "lcp.element";
var bp = "lcp.id";
var gp = "lcp.loadTime";
var yp = "lcp.renderTime";
var _p = "lcp.size";
var hp = "lcp.url";
var Dd = "network.connection.effective_type";
var Ld = "network.connection.rtt";
var Md = "network.connection.type";
var zd = "network.protocol.name";
var Kd = "network.protocol.version";
var Ou = "performance.activationStart";
var Au = "performance.timeOrigin";
var tm = "react.version";
var dm = "resource.render_blocking_status";
var Lm = "sentry.cancellation_reason";
var ub = "sentry.environment";
var _b = "sentry.exclusive_time";
var Eb = "sentry.idle_span_finish_reason";
var Ib = "sentry.is_localhost";
var Ab = "sentry.kind";
var wb = "sentry.link.type";
var Vb = "sentry.op";
var Wb = "sentry.origin";
var Hb = "sentry.pageload.span_id";
var Jb = "sentry.profiler_id";
var Xb = "sentry.profile_id";
var eg = "sentry.release";
var tg = "sentry.replay_id";
var og = "sentry.sdk.integrations";
var lg = "sentry.sdk.name";
var pg = "sentry.sdk.version";
var cg = "sentry.segment.id";
var ug = "sentry.segment.name";
var mg = "sentry.segment.name.source";
var kg = "sentry.status.message";
var wg = "sentry.trace_lifecycle";
var Ng = "sentry.transaction";
var zg = "server.address";
var Wg = "server.port";
var ey = "state.type";
var Cy = "ui.component_name";
var Wy = "url.domain";
var jy = "url.fragment";
var Fy = "url.full";
var Hy = "url.path";
var e_ = "url.query";
var i_ = "url.scheme";
var s_ = "user_agent.original";
var r_ = "user.email";
var m_ = "user.id";
var b_ = "user.ip_address";
var g_ = "user.name";

// node_modules/@sentry/core/build/esm/semanticAttributes.js
var SEMANTIC_ATTRIBUTE_SENTRY_SAMPLE_RATE = "sentry.sample_rate";
var SEMANTIC_ATTRIBUTE_SENTRY_PREVIOUS_TRACE_SAMPLE_RATE = "sentry.previous_trace_sample_rate";
var SEMANTIC_ATTRIBUTE_SENTRY_MEASUREMENT_UNIT = "sentry.measurement_unit";
var SEMANTIC_ATTRIBUTE_SENTRY_MEASUREMENT_VALUE = "sentry.measurement_value";
var SEMANTIC_ATTRIBUTE_SENTRY_CUSTOM_SPAN_NAME = "sentry.custom_span_name";

// node_modules/@sentry/core/build/esm/types/spanStatus.js
var SPAN_STATUS_TYPES = [
  "ok",
  "deadline_exceeded",
  "unauthenticated",
  "permission_denied",
  "not_found",
  "resource_exhausted",
  "invalid_argument",
  "unimplemented",
  "unavailable",
  "internal_error",
  "unknown_error",
  "cancelled",
  "already_exists",
  "failed_precondition",
  "aborted",
  "out_of_range",
  "data_loss"
];

// node_modules/@sentry/core/build/esm/tracing/spanstatus.js
var SPAN_STATUS_ERROR = 2;
function isStatusErrorMessageValid(message) {
  return message !== "ok" && SPAN_STATUS_TYPES.includes(message);
}
function getSpanStatusFromHttpCode(httpStatus) {
  if (httpStatus < 400 && httpStatus >= 100) return { code: 1 };
  if (httpStatus >= 400 && httpStatus < 500) switch (httpStatus) {
    case 401:
      return {
        code: 2,
        message: "unauthenticated"
      };
    case 403:
      return {
        code: 2,
        message: "permission_denied"
      };
    case 404:
      return {
        code: 2,
        message: "not_found"
      };
    case 409:
      return {
        code: 2,
        message: "already_exists"
      };
    case 413:
      return {
        code: 2,
        message: "failed_precondition"
      };
    case 429:
      return {
        code: 2,
        message: "resource_exhausted"
      };
    case 499:
      return {
        code: 2,
        message: "cancelled"
      };
    default:
      return {
        code: 2,
        message: "invalid_argument"
      };
  }
  if (httpStatus >= 500 && httpStatus < 600) switch (httpStatus) {
    case 501:
      return {
        code: 2,
        message: "unimplemented"
      };
    case 503:
      return {
        code: 2,
        message: "unavailable"
      };
    case 504:
      return {
        code: 2,
        message: "deadline_exceeded"
      };
    default:
      return {
        code: 2,
        message: "internal_error"
      };
  }
  return {
    code: 2,
    message: "internal_error"
  };
}
function setHttpStatus(span, httpStatus) {
  span.setAttribute(Ml, httpStatus);
  const spanStatus = getSpanStatusFromHttpCode(httpStatus);
  if (spanStatus.message !== "unknown_error") span.setStatus(spanStatus);
}

// node_modules/@sentry/core/build/esm/utils/weakRef.js
function makeWeakRef(value) {
  try {
    const WeakRefImpl = GLOBAL_OBJ.WeakRef;
    if (typeof WeakRefImpl === "function") return new WeakRefImpl(value);
  } catch {
  }
  return value;
}
function derefWeakRef(ref) {
  if (!ref) return;
  if (typeof ref === "object" && "deref" in ref && typeof ref.deref === "function") try {
    return ref.deref();
  } catch {
    return;
  }
  return ref;
}

// node_modules/@sentry/core/build/esm/tracing/utils.js
var SCOPE_ON_START_SPAN_FIELD = "_sentryScope";
var ISOLATION_SCOPE_ON_START_SPAN_FIELD = "_sentryIsolationScope";
var TRACER_PROVIDER_SPAN_FIELD = /* @__PURE__ */ Symbol.for("sentry.tracerProviderSpan");
function setCapturedScopesOnSpan(span, scope, isolationScope) {
  if (span) {
    addNonEnumerableProperty(span, ISOLATION_SCOPE_ON_START_SPAN_FIELD, makeWeakRef(isolationScope));
    addNonEnumerableProperty(span, SCOPE_ON_START_SPAN_FIELD, scope);
  }
}
function getCapturedScopesOnSpan(span) {
  const spanWithScopes = span;
  return {
    scope: spanWithScopes[SCOPE_ON_START_SPAN_FIELD],
    isolationScope: derefWeakRef(spanWithScopes[ISOLATION_SCOPE_ON_START_SPAN_FIELD])
  };
}
function spanIsTracerProviderSpan(span) {
  return span[TRACER_PROVIDER_SPAN_FIELD] === true;
}

// node_modules/@sentry/core/build/esm/utils/baggage.js
var SENTRY_BAGGAGE_KEY_PREFIX = "sentry-";
function baggageHeaderToDynamicSamplingContext(baggageHeader) {
  const baggageObject = parseBaggageHeader(baggageHeader);
  if (!baggageObject) return;
  const dynamicSamplingContext = Object.entries(baggageObject).reduce((acc, [key, value]) => {
    if (key.startsWith("sentry-")) {
      const nonPrefixedKey = key.slice(7);
      acc[nonPrefixedKey] = value;
    }
    return acc;
  }, {});
  if (Object.keys(dynamicSamplingContext).length > 0) return dynamicSamplingContext;
  else return;
}
function dynamicSamplingContextToSentryBaggageHeader(dynamicSamplingContext) {
  if (!dynamicSamplingContext) return;
  return objectToBaggageHeader(Object.entries(dynamicSamplingContext).reduce((acc, [dscKey, dscValue]) => {
    if (dscValue) acc[`${SENTRY_BAGGAGE_KEY_PREFIX}${dscKey}`] = dscValue;
    return acc;
  }, {}));
}
function parseBaggageHeader(baggageHeader) {
  if (!baggageHeader || !isString(baggageHeader) && !Array.isArray(baggageHeader)) return;
  if (Array.isArray(baggageHeader)) return baggageHeader.reduce((acc, curr) => {
    const currBaggageObject = baggageHeaderToObject(curr);
    Object.entries(currBaggageObject).forEach(([key, value]) => {
      acc[key] = value;
    });
    return acc;
  }, {});
  return baggageHeaderToObject(baggageHeader);
}
function baggageHeaderToObject(baggageHeader) {
  return baggageHeader.split(",").map((baggageEntry) => {
    const eqIdx = baggageEntry.indexOf("=");
    if (eqIdx === -1) return [];
    return [baggageEntry.slice(0, eqIdx), baggageEntry.slice(eqIdx + 1)].map((keyOrValue) => {
      try {
        return decodeURIComponent(keyOrValue.trim());
      } catch {
        return;
      }
    });
  }).reduce((acc, [key, value]) => {
    if (key && value) acc[key] = value;
    return acc;
  }, {});
}
function objectToBaggageHeader(object) {
  if (Object.keys(object).length === 0) return;
  return Object.entries(object).reduce((baggageHeader, [objectKey, objectValue], currentIndex) => {
    const baggageEntry = `${encodeURIComponent(objectKey)}=${encodeURIComponent(objectValue)}`;
    const newBaggageHeader = currentIndex === 0 ? baggageEntry : `${baggageHeader},${baggageEntry}`;
    if (newBaggageHeader.length > 8192) {
      DEBUG_BUILD && debug.warn(`Not adding key: ${objectKey} with val: ${objectValue} to baggage header due to exceeding baggage size limits.`);
      return baggageHeader;
    } else return newBaggageHeader;
  }, "");
}

// node_modules/@sentry/core/build/esm/utils/dsn.js
var ORG_ID_REGEX = /^o(\d+)\./;
var DSN_REGEX = /^(?:(\w+):)\/\/(?:(\w+)(?::(\w+)?)?@)((?:\[[:.%\w]+\]|[\w.-]+))(?::(\d+))?\/(.+)/;
function isValidProtocol(protocol) {
  return protocol === "http" || protocol === "https";
}
function dsnToString(dsn, withPassword = false) {
  const { host, path, pass, port, projectId, protocol, publicKey } = dsn;
  return `${protocol}://${publicKey}${withPassword && pass ? `:${pass}` : ""}@${host}${port ? `:${port}` : ""}/${path ? `${path}/` : path}${projectId}`;
}
function dsnFromString(str) {
  const match = DSN_REGEX.exec(str);
  if (!match) {
    consoleSandbox(() => {
      console.error(`Invalid Sentry Dsn: ${str}`);
    });
    return;
  }
  const [protocol, publicKey, pass = "", host = "", port = "", lastPath = ""] = match.slice(1);
  let path = "";
  let projectId = lastPath;
  const split = projectId.split("/");
  if (split.length > 1) {
    path = split.slice(0, -1).join("/");
    projectId = split.pop();
  }
  if (projectId) {
    const projectMatch = projectId.match(/^\d+/);
    if (projectMatch) projectId = projectMatch[0];
  }
  return dsnFromComponents({
    host,
    pass,
    path,
    projectId,
    port,
    protocol,
    publicKey
  });
}
function dsnFromComponents(components) {
  return {
    protocol: components.protocol,
    publicKey: components.publicKey || "",
    pass: components.pass || "",
    host: components.host,
    port: components.port || "",
    path: components.path || "",
    projectId: components.projectId
  };
}
function validateDsn(dsn) {
  if (!DEBUG_BUILD) return true;
  const { port, projectId, protocol } = dsn;
  if ([
    "protocol",
    "publicKey",
    "host",
    "projectId"
  ].find((component) => {
    if (!dsn[component]) {
      debug.error(`Invalid Sentry Dsn: ${component} missing`);
      return true;
    }
    return false;
  })) return false;
  if (!projectId.match(/^\d+$/)) {
    debug.error(`Invalid Sentry Dsn: Invalid projectId ${projectId}`);
    return false;
  }
  if (!isValidProtocol(protocol)) {
    debug.error(`Invalid Sentry Dsn: Invalid protocol ${protocol}`);
    return false;
  }
  if (port && isNaN(parseInt(port, 10))) {
    debug.error(`Invalid Sentry Dsn: Invalid port ${port}`);
    return false;
  }
  return true;
}
function extractOrgIdFromDsnHost(host) {
  return host.match(ORG_ID_REGEX)?.[1];
}
function extractOrgIdFromClient(client) {
  const options = client.getOptions();
  const { host } = client.getDsn() || {};
  let org_id;
  if (options.orgId) org_id = String(options.orgId);
  else if (host) org_id = extractOrgIdFromDsnHost(host);
  return org_id;
}
function makeDsn(from) {
  const components = typeof from === "string" ? dsnFromString(from) : dsnFromComponents(from);
  if (!components || !validateDsn(components)) return;
  return components;
}

// node_modules/@sentry/core/build/esm/utils/parseSampleRate.js
function parseSampleRate(sampleRate) {
  if (typeof sampleRate === "boolean") return Number(sampleRate);
  const rate = typeof sampleRate === "string" ? parseFloat(sampleRate) : sampleRate;
  if (typeof rate !== "number" || isNaN(rate) || rate < 0 || rate > 1) return;
  return rate;
}

// node_modules/@sentry/core/build/esm/utils/tracing.js
var TRACEPARENT_REGEXP = /* @__PURE__ */ new RegExp("^[ \\t]*([0-9a-f]{32})?-?([0-9a-f]{16})?-?([01])?[ \\t]*$");
function extractTraceparentData(traceparent) {
  if (!traceparent) return;
  const matches = traceparent.match(TRACEPARENT_REGEXP);
  if (!matches) return;
  let parentSampled;
  if (matches[3] === "1") parentSampled = true;
  else if (matches[3] === "0") parentSampled = false;
  return {
    traceId: matches[1],
    parentSampled,
    parentSpanId: matches[2]
  };
}
function propagationContextFromHeaders(sentryTrace, baggage) {
  const traceparentData = extractTraceparentData(sentryTrace);
  const dynamicSamplingContext = baggageHeaderToDynamicSamplingContext(baggage);
  if (!traceparentData?.traceId) return {
    traceId: generateTraceId(),
    sampleRand: safeMathRandom()
  };
  const sampleRand = getSampleRandFromTraceparentAndDsc(traceparentData, dynamicSamplingContext);
  if (dynamicSamplingContext) dynamicSamplingContext.sample_rand = sampleRand.toString();
  const { traceId, parentSpanId, parentSampled } = traceparentData;
  return {
    traceId,
    parentSpanId,
    sampled: parentSampled,
    dsc: dynamicSamplingContext,
    sampleRand
  };
}
function generateSentryTraceHeader(traceId = generateTraceId(), spanId = generateSpanId(), sampled) {
  let sampledString = "";
  if (sampled !== void 0) sampledString = sampled ? "-1" : "-0";
  return `${traceId}-${spanId}${sampledString}`;
}
function generateTraceparentHeader(traceId = generateTraceId(), spanId = generateSpanId(), sampled) {
  return `00-${traceId}-${spanId}-${sampled ? "01" : "00"}`;
}
function getSampleRandFromTraceparentAndDsc(traceparentData, dsc) {
  const parsedSampleRand = parseSampleRate(dsc?.sample_rand);
  if (parsedSampleRand !== void 0) return parsedSampleRand;
  const parsedSampleRate = parseSampleRate(dsc?.sample_rate);
  if (parsedSampleRate && traceparentData?.parentSampled !== void 0) return traceparentData.parentSampled ? safeMathRandom() * parsedSampleRate : parsedSampleRate + safeMathRandom() * (1 - parsedSampleRate);
  else return safeMathRandom();
}

// node_modules/@sentry/core/build/esm/utils/spanOnScope.js
var SCOPE_SPAN_FIELD = "span";
function _setSpanForScope(scope, span) {
  if (span) scope.refs[SCOPE_SPAN_FIELD] = makeWeakRef(span);
  else delete scope.refs[SCOPE_SPAN_FIELD];
}
function _getSpanForScope(scope) {
  return derefWeakRef(scope.refs[SCOPE_SPAN_FIELD]);
}

// node_modules/@sentry/core/build/esm/utils/spanUtils.js
function spanToTransactionTraceContext(span) {
  const { spanId: span_id, traceId: trace_id } = span.spanContext();
  const { data, op, parent_span_id, status, origin, links } = spanToStaticSpanJSON(span);
  return {
    parent_span_id,
    span_id,
    trace_id,
    data,
    op,
    status,
    origin,
    links
  };
}
function spanToTraceContext(span) {
  const { spanId, traceId: trace_id, isRemote } = span.spanContext();
  const parent_span_id = isRemote ? spanId : spanToStaticSpanJSON(span).parent_span_id;
  const scope = getCapturedScopesOnSpan(span).scope;
  return {
    parent_span_id,
    span_id: isRemote ? scope?.getPropagationContext().propagationSpanId || generateSpanId() : spanId,
    trace_id
  };
}
function spanToTraceHeader(span) {
  const { traceId, spanId } = span.spanContext();
  const sampled = spanIsSampled(span);
  return generateSentryTraceHeader(traceId, spanId, sampled);
}
function spanToTraceparentHeader(span) {
  const { traceId, spanId } = span.spanContext();
  const sampled = spanIsSampled(span);
  return generateTraceparentHeader(traceId, spanId, sampled);
}
function convertSpanLinksForEnvelope(links) {
  if (links && links.length > 0) return links.map(({ context: { spanId, traceId, traceFlags, ...restContext }, attributes }) => ({
    span_id: spanId,
    trace_id: traceId,
    sampled: traceFlags === 1,
    attributes,
    ...restContext
  }));
  else return;
}
function getStreamedSpanLinks(links) {
  if (links?.length) return links.map(({ context: { spanId, traceId, traceFlags }, attributes }) => ({
    span_id: spanId,
    trace_id: traceId,
    sampled: traceFlags === 1,
    attributes
  }));
  else return;
}
function spanTimeInputToSeconds(input) {
  if (typeof input === "number") return ensureTimestampInSeconds(input);
  if (Array.isArray(input)) return input[0] + input[1] / 1e9;
  if (input instanceof Date) return ensureTimestampInSeconds(input.getTime());
  return timestampInSeconds();
}
function ensureTimestampInSeconds(timestamp) {
  return timestamp > 9999999999 ? timestamp / 1e3 : timestamp;
}
function otelTimeInputToSeconds(input) {
  if (typeof input !== "number") return spanTimeInputToSeconds(input);
  if (input < 1e12) return performanceTimeToSeconds(input) ?? timestampInSeconds();
  return input / 1e3;
}
function spanToStaticSpanJSON(span) {
  if (spanIsSentrySpan(span)) return span.getStaticSpanJSON();
  const { spanId: span_id, traceId: trace_id } = span.spanContext();
  if (spanIsOpenTelemetrySdkTraceBaseSpan(span)) {
    const { attributes, startTime, name, endTime, status, links } = span;
    return {
      span_id,
      trace_id,
      data: attributes,
      description: name,
      parent_span_id: getOtelParentSpanId(span),
      start_timestamp: spanTimeInputToSeconds(startTime),
      timestamp: spanTimeInputToSeconds(endTime) || void 0,
      status: getStatusMessage(status),
      op: attributes[Vb],
      origin: attributes[Wb],
      links: convertSpanLinksForEnvelope(links)
    };
  }
  return {
    span_id,
    trace_id,
    start_timestamp: 0,
    status: "ok",
    data: {}
  };
}
function spanToJSON(span) {
  if (spanIsSentrySpan(span)) return span.getSpanJSON();
  const { spanId: span_id, traceId: trace_id } = span.spanContext();
  if (spanIsOpenTelemetrySdkTraceBaseSpan(span)) {
    const { attributes, startTime, name, endTime, status, links } = span;
    return {
      name,
      span_id,
      trace_id,
      parent_span_id: getOtelParentSpanId(span),
      start_timestamp: spanTimeInputToSeconds(startTime),
      end_timestamp: spanTimeInputToSeconds(endTime) || void 0,
      is_segment: spanIsSegment(span),
      status: getSimpleStatus(status),
      attributes: addStatusMessageAttribute(attributes, status),
      links: getStreamedSpanLinks(links)
    };
  }
  return {
    span_id,
    trace_id,
    start_timestamp: 0,
    name: "",
    status: "ok",
    is_segment: spanIsSegment(span),
    attributes: {}
  };
}
function getOtelParentSpanId(span) {
  return "parentSpanId" in span ? span.parentSpanId : "parentSpanContext" in span ? span.parentSpanContext?.spanId : void 0;
}
function streamedSpanJsonToSerializedSpan(spanJson) {
  return {
    ...spanJson,
    end_timestamp: spanJson.end_timestamp ?? spanJson.start_timestamp,
    attributes: serializeAttributes(spanJson.attributes),
    links: spanJson.links?.map((link) => ({
      ...link,
      attributes: serializeAttributes(link.attributes)
    }))
  };
}
function spanIsOpenTelemetrySdkTraceBaseSpan(span) {
  const castSpan = span;
  return !!castSpan.attributes && !!castSpan.startTime && !!castSpan.name && !!castSpan.endTime && !!castSpan.status;
}
function spanIsSentrySpan(span) {
  return typeof span.getSpanJSON === "function";
}
function spanIsSampled(span) {
  const { traceFlags } = span.spanContext();
  return traceFlags === 1;
}
function getStatusMessage(status) {
  if (!status || status.code === 0) return "ok";
  if (status.code === 1) return "ok";
  return status.message && isStatusErrorMessageValid(status.message) ? status.message : "internal_error";
}
function getSimpleStatus(status) {
  return !status || status.code === 1 || status.code === 0 || status.message === "cancelled" ? "ok" : "error";
}
function addStatusMessageAttribute(attributes, status) {
  const statusMessage = getSimpleStatus(status) === "error" ? status?.message : void 0;
  return {
    ...statusMessage && { [kg]: statusMessage },
    ...attributes
  };
}
var CHILD_SPANS_FIELD = "_sentryChildSpans";
var ROOT_SPAN_FIELD = "_sentryRootSpan";
function addChildSpanToSpan(span, childSpan) {
  const rootSpan = span[ROOT_SPAN_FIELD] || span;
  addNonEnumerableProperty(childSpan, ROOT_SPAN_FIELD, rootSpan);
  childSpan.setAttribute(mg, void 0);
  if (!spanIsSampled(span)) return;
  if (!span.isRecording() && !rootSpan.isRecording()) return;
  if (span[CHILD_SPANS_FIELD]) span[CHILD_SPANS_FIELD].add(childSpan);
  else addNonEnumerableProperty(span, CHILD_SPANS_FIELD, /* @__PURE__ */ new Set([childSpan]));
}
function removeChildSpanFromSpan(span, childSpan) {
  if (span[CHILD_SPANS_FIELD]) span[CHILD_SPANS_FIELD].delete(childSpan);
}
function getSpanDescendants(span) {
  const resultSet = /* @__PURE__ */ new Set();
  function addSpanChildren(span2) {
    if (resultSet.has(span2)) return;
    else if (spanIsSampled(span2)) {
      resultSet.add(span2);
      const childSpans = span2[CHILD_SPANS_FIELD] ? Array.from(span2[CHILD_SPANS_FIELD]) : [];
      for (const childSpan of childSpans) addSpanChildren(childSpan);
    }
  }
  addSpanChildren(span);
  return Array.from(resultSet);
}
var getRootSpan = INTERNAL_getSegmentSpan;
function INTERNAL_getSegmentSpan(span) {
  return span[ROOT_SPAN_FIELD] || span;
}
function spanIsSegment(span) {
  return span === INTERNAL_getSegmentSpan(span);
}
function getActiveSpan(scope) {
  const carrier = getMainCarrier();
  const acs = getAsyncContextStrategy(carrier);
  if (acs.getActiveSpan) return acs.getActiveSpan(scope);
  return _getSpanForScope(scope || getCurrentScope());
}
function INTERNAL_setSegmentNameSourceIfSegment(span, source) {
  if (spanIsSegment(span)) span.setAttribute(mg, source);
}

// node_modules/@sentry/core/build/esm/utils/hasSpansEnabled.js
function hasSpansEnabled(maybeOptions) {
  if (typeof __SENTRY_TRACING__ === "boolean" && !__SENTRY_TRACING__) return false;
  const options = maybeOptions || getClient()?.getOptions();
  return !!options && (options.tracesSampleRate != null || !!options.tracesSampler);
}

// node_modules/@sentry/core/build/esm/utils/should-ignore-span.js
function logIgnoredSpan(droppedSpan) {
  debug.log(`Ignoring span ${droppedSpan.op} - ${droppedSpan.description} because it matches \`ignoreSpans\`.`);
}
function shouldIgnoreSpan(span, ignoreSpans) {
  if (!ignoreSpans?.length) return false;
  for (const pattern of ignoreSpans) {
    if (isStringOrRegExp(pattern)) {
      if (span.description && isMatchingPattern(span.description, pattern)) {
        DEBUG_BUILD && logIgnoredSpan(span);
        return true;
      }
      continue;
    }
    const hasAttributes = !!pattern.attributes && Object.keys(pattern.attributes).length > 0;
    if (!pattern.name && !pattern.op && !hasAttributes) continue;
    const nameMatches = pattern.name ? span.description && isMatchingPattern(span.description, pattern.name) : true;
    const opMatches = pattern.op ? span.op && isMatchingPattern(span.op, pattern.op) : true;
    const attrsMatch = pattern.attributes ? Object.entries(pattern.attributes).every(([key, valuePattern]) => _matchesAttributeValue(span.attributes?.[key], valuePattern)) : true;
    if (nameMatches && opMatches && attrsMatch) {
      DEBUG_BUILD && logIgnoredSpan(span);
      return true;
    }
  }
  return false;
}
function _matchesAttributeValue(actual, pat) {
  if (typeof actual === "string" && (typeof pat === "string" || pat instanceof RegExp)) return isMatchingPattern(actual, pat);
  if (Array.isArray(actual) && Array.isArray(pat)) return actual.length === pat.length && actual.every((v2, i3) => v2 === pat[i3]);
  return actual === pat;
}
function reparentChildSpans(spans, dropSpan) {
  const droppedSpanParentId = dropSpan.parent_span_id;
  const droppedSpanId = dropSpan.span_id;
  if (!droppedSpanParentId) return;
  for (const span of spans) if (span.parent_span_id === droppedSpanId) span.parent_span_id = droppedSpanParentId;
}
function isStringOrRegExp(value) {
  return typeof value === "string" || value instanceof RegExp;
}

// node_modules/@sentry/core/build/esm/integration.js
var installedIntegrations = [];
function filterDuplicates(integrations) {
  const integrationsByName = {};
  integrations.forEach((currentInstance) => {
    const { name } = currentInstance;
    const existingInstance = integrationsByName[name];
    if (existingInstance && !existingInstance.isDefaultInstance && currentInstance.isDefaultInstance) return;
    integrationsByName[name] = currentInstance;
  });
  return Object.values(integrationsByName);
}
function getIntegrationsToSetup(options) {
  const defaultIntegrations = options.defaultIntegrations || [];
  const userIntegrations = options.integrations;
  defaultIntegrations.forEach((integration) => {
    integration.isDefaultInstance = true;
  });
  let integrations;
  if (Array.isArray(userIntegrations)) integrations = [...defaultIntegrations, ...userIntegrations];
  else if (typeof userIntegrations === "function") {
    const resolvedUserIntegrations = userIntegrations(defaultIntegrations);
    integrations = Array.isArray(resolvedUserIntegrations) ? resolvedUserIntegrations : [resolvedUserIntegrations];
  } else integrations = defaultIntegrations;
  return filterDuplicates(integrations);
}
function setupIntegrations(client, integrations) {
  const integrationIndex = {};
  integrations.forEach((integration) => {
    if (integration?.beforeSetup) integration.beforeSetup(client);
  });
  integrations.forEach((integration) => {
    if (integration) setupIntegration(client, integration, integrationIndex);
  });
  return integrationIndex;
}
function afterSetupIntegrations(client, integrations) {
  for (const integration of integrations) if (integration?.afterAllSetup) integration.afterAllSetup(client);
}
function setupIntegration(client, integration, integrationIndex) {
  if (integrationIndex[integration.name]) {
    DEBUG_BUILD && debug.log(`Integration skipped because it was already installed: ${integration.name}`);
    return;
  }
  integrationIndex[integration.name] = integration;
  if (!installedIntegrations.includes(integration.name) && typeof integration.setupOnce === "function") {
    integration.setupOnce();
    installedIntegrations.push(integration.name);
  }
  if (integration.setup && typeof integration.setup === "function") integration.setup(client);
  if (typeof integration.preprocessEvent === "function") {
    const callback = integration.preprocessEvent.bind(integration);
    client.on("preprocessEvent", (event, hint) => callback(event, hint, client));
  }
  if (typeof integration.processEvent === "function") {
    const callback = integration.processEvent.bind(integration);
    const processor = Object.assign((event, hint) => callback(event, hint, client), { id: integration.name });
    client.addEventProcessor(processor);
  }
  ["processSpan", "processSegmentSpan"].forEach((hook) => {
    const callback = integration[hook];
    if (typeof callback === "function") client.on(hook, (span) => callback.call(integration, span, client));
  });
  DEBUG_BUILD && debug.log(`Integration installed: ${integration.name}`);
}
// @__NO_SIDE_EFFECTS__
function defineIntegration(fn, config) {
  return (...args) => {
    const options = isPlainObject(args[0]) ? { ...args[0] } : args[0];
    const integration = fn(...args);
    integration._options = options;
    integration._libraryOptions = config?.libraryOptions;
    return integration;
  };
}

// node_modules/@sentry/core/build/esm/constants.js
var DEFAULT_ENVIRONMENT = "production";

// node_modules/@sentry/core/build/esm/tracing/sentryNonRecordingSpan.js
var NON_RECORDING_SPAN_FIELD = /* @__PURE__ */ Symbol.for("sentry.nonRecordingSpan");
var SentryNonRecordingSpan = class {
  constructor(spanContext = {}) {
    this._traceId = spanContext.traceId || generateTraceId();
    this._spanId = spanContext.spanId || generateSpanId();
    this.dropReason = spanContext.dropReason;
    addNonEnumerableProperty(this, NON_RECORDING_SPAN_FIELD, true);
  }
  /** @inheritdoc */
  spanContext() {
    return {
      spanId: this._spanId,
      traceId: this._traceId,
      traceFlags: 0
    };
  }
  /** @inheritdoc */
  end(_timestamp) {
  }
  /** @inheritdoc */
  setAttribute(_key, _value) {
    return this;
  }
  /** @inheritdoc */
  setAttributes(_values) {
    return this;
  }
  /** @inheritdoc */
  setStatus(_status) {
    return this;
  }
  /** @inheritdoc */
  updateName(_name) {
    return this;
  }
  /** @inheritdoc */
  isRecording() {
    return false;
  }
  /** @inheritdoc */
  addEvent(_name, _attributesOrStartTime, _startTime) {
    return this;
  }
  /** @inheritDoc */
  addLink(_link) {
    return this;
  }
  /** @inheritDoc */
  addLinks(_links) {
    return this;
  }
  /**
  * This should generally not be used,
  * but we need it for being compliant with the OTEL Span interface.
  *
  * @hidden
  * @internal
  */
  recordException(_exception, _time) {
  }
};
function spanIsNonRecordingSpan(span) {
  return !!span && span[NON_RECORDING_SPAN_FIELD] === true;
}

// node_modules/@sentry/core/build/esm/tracing/dynamicSamplingContext.js
var FROZEN_DSC_FIELD = "_frozenDsc";
function freezeDscOnSpan(span, dsc) {
  addNonEnumerableProperty(span, FROZEN_DSC_FIELD, dsc);
}
function getDynamicSamplingContextFromClient(trace_id, client) {
  const options = client.getOptions();
  const { publicKey: public_key } = client.getDsn() || {};
  const dsc = {
    environment: options.environment || "production",
    release: options.release,
    public_key,
    trace_id,
    org_id: extractOrgIdFromClient(client)
  };
  client.emit("createDsc", dsc);
  return dsc;
}
function getDynamicSamplingContextFromScope(client, scope) {
  if (getExternalPropagationContext()) return;
  const propagationContext = scope.getPropagationContext();
  return propagationContext.dsc || getDynamicSamplingContextFromClient(propagationContext.traceId, client);
}
function getDynamicSamplingContextFromSpan(span) {
  const client = getClient();
  if (!client) return {};
  const rootSpan = getRootSpan(span);
  const rootSpanJson = spanToStaticSpanJSON(rootSpan);
  const rootSpanAttributes = rootSpanJson.data;
  const traceState = rootSpan.spanContext().traceState;
  const rootSpanSampleRate = traceState?.get("sentry.sample_rate") ?? rootSpanAttributes["sentry.sample_rate"] ?? rootSpanAttributes["sentry.previous_trace_sample_rate"];
  function applyLocalSampleRateToDsc(dsc2) {
    if (typeof rootSpanSampleRate === "number" || typeof rootSpanSampleRate === "string") dsc2.sample_rate = `${rootSpanSampleRate}`;
    return dsc2;
  }
  const frozenDsc = rootSpan[FROZEN_DSC_FIELD];
  if (frozenDsc) return applyLocalSampleRateToDsc(frozenDsc);
  const isNonRecordingRoot = spanIsNonRecordingSpan(rootSpan);
  const isIgnoredRoot = isNonRecordingRoot && rootSpan.dropReason === "ignored";
  if (isNonRecordingRoot && (!hasSpansEnabled(client.getOptions()) || isIgnoredRoot)) {
    const capturedScope = getCapturedScopesOnSpan(rootSpan).scope;
    const scopeDsc = capturedScope && getDynamicSamplingContextFromScope(client, capturedScope);
    if (scopeDsc) {
      const dsc2 = { ...scopeDsc };
      if (isIgnoredRoot) dsc2.sampled = "false";
      return applyLocalSampleRateToDsc(dsc2);
    }
  }
  const traceStateDsc = traceState?.get("sentry.dsc");
  const dscOnTraceState = traceStateDsc && baggageHeaderToDynamicSamplingContext(traceStateDsc);
  if (dscOnTraceState) return applyLocalSampleRateToDsc(dscOnTraceState);
  const dsc = getDynamicSamplingContextFromClient(span.spanContext().traceId, client);
  const source = rootSpanAttributes[mg];
  const name = rootSpanJson.description;
  if (source !== "url" && name) dsc.transaction = name;
  if (hasSpansEnabled()) {
    const propagationContext = getCapturedScopesOnSpan(rootSpan).scope?.getPropagationContext();
    const sampled = spanIsSampled(rootSpan);
    dsc.sampled = String(sampled);
    dsc.sample_rand = traceState?.get("sentry.sample_rand") ?? propagationContext?.sampleRand.toString();
    if (rootSpanSampleRate == null && typeof propagationContext?.sampled === "boolean") dsc.sample_rate = sampled ? "1" : "0";
  }
  applyLocalSampleRateToDsc(dsc);
  client.emit("createDsc", dsc, rootSpan);
  return dsc;
}

// node_modules/@sentry/core/build/esm/utils/scopeData.js
function applyScopeDataToEvent(event, data) {
  const { fingerprint, breadcrumbs, sdkProcessingMetadata } = data;
  applyDataToEvent(event, data);
  applyFingerprintToEvent(event, fingerprint);
  applyBreadcrumbsToEvent(event, breadcrumbs);
  applySdkMetadataToEvent(event, sdkProcessingMetadata);
}
function mergeScopeData(data, mergeData) {
  const { extra, tags, attributes, user, contexts, level, sdkProcessingMetadata, breadcrumbs, fingerprint, eventProcessors, attachments, propagationContext, transactionName } = mergeData;
  mergeAndOverwriteScopeData(data, "extra", extra);
  mergeAndOverwriteScopeData(data, "tags", tags);
  mergeAndOverwriteScopeData(data, "attributes", attributes);
  mergeAndOverwriteScopeData(data, "user", user);
  mergeAndOverwriteScopeData(data, "contexts", contexts);
  data.sdkProcessingMetadata = merge(data.sdkProcessingMetadata, sdkProcessingMetadata, 2);
  if (level) data.level = level;
  if (transactionName) data.transactionName = transactionName;
  if (breadcrumbs.length) data.breadcrumbs = [...data.breadcrumbs, ...breadcrumbs];
  if (fingerprint.length) data.fingerprint = [...data.fingerprint, ...fingerprint];
  if (eventProcessors.length) data.eventProcessors = [...data.eventProcessors, ...eventProcessors];
  if (attachments.length) data.attachments = [...data.attachments, ...attachments];
  data.propagationContext = {
    ...data.propagationContext,
    ...propagationContext
  };
}
function mergeAndOverwriteScopeData(data, prop, mergeVal) {
  data[prop] = merge(data[prop], mergeVal, 1);
}
function getCombinedScopeData(isolationScope, currentScope) {
  const scopeData = getGlobalScope().getScopeData();
  isolationScope && mergeScopeData(scopeData, isolationScope.getScopeData());
  currentScope && mergeScopeData(scopeData, currentScope.getScopeData());
  return scopeData;
}
function applyDataToEvent(event, data) {
  const { extra, tags, user, contexts, level, transactionName } = data;
  if (Object.keys(extra).length) event.extra = {
    ...extra,
    ...event.extra
  };
  if (Object.keys(tags).length) event.tags = {
    ...tags,
    ...event.tags
  };
  if (Object.keys(user).length) event.user = {
    ...user,
    ...event.user
  };
  if (Object.keys(contexts).length) event.contexts = {
    ...contexts,
    ...event.contexts
  };
  if (level) event.level = level;
  if (transactionName && event.type !== "transaction") event.transaction = transactionName;
}
function applyBreadcrumbsToEvent(event, breadcrumbs) {
  const mergedBreadcrumbs = [...event.breadcrumbs || [], ...breadcrumbs];
  event.breadcrumbs = mergedBreadcrumbs.length ? mergedBreadcrumbs : void 0;
}
function applySdkMetadataToEvent(event, sdkProcessingMetadata) {
  event.sdkProcessingMetadata = {
    ...event.sdkProcessingMetadata,
    ...sdkProcessingMetadata
  };
}
function applySpanToEvent(event, span) {
  event.contexts = {
    trace: spanToTraceContext(span),
    ...event.contexts
  };
  event.sdkProcessingMetadata = {
    dynamicSamplingContext: getDynamicSamplingContextFromSpan(span),
    ...event.sdkProcessingMetadata
  };
  const rootSpan = getRootSpan(span);
  const transactionName = spanToStaticSpanJSON(rootSpan).description;
  if (transactionName && !event.transaction && event.type === "transaction") event.transaction = transactionName;
}
function applyFingerprintToEvent(event, fingerprint) {
  event.fingerprint = event.fingerprint ? Array.isArray(event.fingerprint) ? event.fingerprint : [event.fingerprint] : [];
  if (fingerprint) event.fingerprint = event.fingerprint.concat(fingerprint);
  if (!event.fingerprint.length) delete event.fingerprint;
}

// node_modules/@sentry/core/build/esm/utils/safeCallback.js
function safeCallback(message, fn, fallback) {
  let result;
  try {
    result = fn();
  } catch (error2) {
    return recover(message, error2, fallback);
  }
  if (isThenable(result)) return result.then(void 0, (error2) => recover(message, error2, fallback));
  return result;
}
function recover(message, error2, fallback) {
  DEBUG_BUILD && debug.error(message, error2);
  return fallback(error2);
}

// node_modules/@sentry/core/build/esm/tracing/spans/beforeSendSpan.js
function isStaticBeforeSendSpanCallback(callback) {
  return !!callback && typeof callback === "function" && "_static" in callback && !!callback._static;
}
function applyBeforeSendSpanCallback(span, beforeSendSpan) {
  return safeCallback(DEBUG_BUILD ? "The `beforeSendSpan` callback threw an error, sending the span unmodified:" : "", () => beforeSendSpan(span), () => span) || span;
}

// node_modules/@sentry/core/build/esm/tracing/spans/spanJsonToStreamedSpan.js
function spanJsonToSerializedStreamedSpan(span) {
  const streamedSpan = {
    trace_id: span.trace_id,
    span_id: span.span_id,
    parent_span_id: span.parent_span_id,
    name: span.description || "",
    start_timestamp: span.start_timestamp,
    end_timestamp: span.timestamp,
    status: !span.status || span.status === "ok" || span.status === "cancelled" ? "ok" : "error",
    is_segment: false,
    attributes: { ...span.data },
    links: span.links
  };
  return streamedSpanJsonToSerializedSpan(streamedSpan);
}

// node_modules/@sentry/core/build/esm/tracing/spans/scopeContextAttributes.js
function scopeContextsToSpanAttributes(contexts) {
  const attrs = {};
  const { response, profile, cloud_resource, culture, state } = contexts;
  if (response) {
    if (response.status_code != null) attrs[Ml] = response.status_code;
    if (response.body_size != null) attrs[wl] = response.body_size;
  }
  if (profile) {
    if (profile.profile_id) attrs[Xb] = profile.profile_id;
    if (profile.profiler_id) attrs[Jb] = profile.profiler_id;
  }
  if (cloud_resource) {
    for (const [key, value] of Object.entries(cloud_resource)) if (value != null) attrs[key] = value;
  }
  if (culture) {
    if (culture.locale) attrs[Ca] = culture.locale;
    if (culture.timezone) attrs[qa] = culture.timezone;
  }
  if (state?.state && typeof state.state.type === "string") attrs[ey] = state.state.type;
  const angular = contexts["angular"];
  if (angular) {
    const version = angular["version"];
    if (typeof version === "string" || typeof version === "number") attrs[Q] = version;
  }
  const react = contexts["react"];
  if (react) {
    const version = react["version"];
    if (typeof version === "string" || typeof version === "number") attrs[tm] = version;
  }
  return attrs;
}

// node_modules/@sentry/core/build/esm/tracing/spans/captureSpan.js
function captureSpan(span, client) {
  const spanJSON = spanToJSON(span);
  if (spanJSON.attributes) delete spanJSON.attributes[SEMANTIC_ATTRIBUTE_SENTRY_CUSTOM_SPAN_NAME];
  const segmentSpan = INTERNAL_getSegmentSpan(span);
  const serializedSegmentSpan = spanToJSON(segmentSpan);
  const { isolationScope: spanIsolationScope, scope: spanScope } = getCapturedScopesOnSpan(span);
  const finalScopeData = getCombinedScopeData(spanIsolationScope, spanScope);
  applyCommonSpanAttributes(spanJSON, serializedSegmentSpan, client, finalScopeData);
  client.emit("preprocessSpan", spanJSON);
  if (spanJSON.is_segment) {
    freezeDscOnSpan(segmentSpan, getDynamicSamplingContextFromSpan(segmentSpan));
    applyScopeToSegmentSpan(spanJSON, finalScopeData);
    applySdkMetadataToSegmentSpan(spanJSON, client);
    client.emit("processSegmentSpan", spanJSON);
  }
  client.emit("processSpan", spanJSON);
  const { beforeSendSpan, traceLifecycle } = client.getOptions();
  const processedSpan = traceLifecycle !== "static" && beforeSendSpan && !isStaticBeforeSendSpanCallback(beforeSendSpan) ? applyBeforeSendSpanCallback(spanJSON, beforeSendSpan) : spanJSON;
  return {
    ...streamedSpanJsonToSerializedSpan(processedSpan),
    _segmentSpan: segmentSpan,
    _segmentNameAtCapture: serializedSegmentSpan.name
  };
}
function applyScopeToSegmentSpan(segmentSpanJSON, scopeData) {
  safeSetSpanJSONAttributes(segmentSpanJSON, scopeContextsToSpanAttributes(scopeData.contexts));
}
function safeSetSpanJSONAttributes(spanJSON, newAttributes) {
  const originalAttributes = spanJSON.attributes ?? (spanJSON.attributes = {});
  Object.entries(newAttributes).forEach(([key, value]) => {
    if (value != null && !(key in originalAttributes)) originalAttributes[key] = value;
  });
}
function applySdkMetadataToSegmentSpan(segmentSpanJSON, client) {
  const integrationNames = client.getIntegrationNames();
  if (!integrationNames.length) return;
  safeSetSpanJSONAttributes(segmentSpanJSON, { [og]: integrationNames });
}
function commonSpanAttributes(serializedSegmentSpan, client, scopeData, includeScopeAttributes = true) {
  const sdk = client.getSdkMetadata();
  const { release, environment } = client.getOptions();
  return {
    [wg]: "stream",
    [ug]: serializedSegmentSpan.name,
    [cg]: serializedSegmentSpan.span_id,
    [lg]: sdk?.sdk?.name,
    [pg]: sdk?.sdk?.version,
    [eg]: release,
    [ub]: environment || "production",
    [m_]: scopeData.user?.id,
    [r_]: scopeData.user?.email,
    [b_]: scopeData.user?.ip_address,
    [g_]: scopeData.user?.username,
    ...includeScopeAttributes ? scopeData.attributes : void 0
  };
}
function applyCommonSpanAttributes(spanJSON, serializedSegmentSpan, client, scopeData) {
  safeSetSpanJSONAttributes(spanJSON, commonSpanAttributes(serializedSegmentSpan, client, scopeData));
}
function captureStandaloneSpanWithStaticCallback(span, client, beforeSendSpan) {
  const spanJSON = spanToStaticSpanJSON(span);
  const segmentSpan = INTERNAL_getSegmentSpan(span);
  const serializedSegmentSpan = spanToJSON(segmentSpan);
  const { isolationScope: spanIsolationScope, scope: spanScope } = getCapturedScopesOnSpan(span);
  const commonAttributes = commonSpanAttributes(serializedSegmentSpan, client, getCombinedScopeData(spanIsolationScope, spanScope), false);
  Object.entries(commonAttributes).forEach(([key, value]) => {
    if (value != null && !(key in spanJSON.data)) spanJSON.data[key] = value;
  });
  const processedSpan = applyBeforeSendSpanCallback(spanJSON, beforeSendSpan);
  return spanJsonToSerializedStreamedSpan(processedSpan);
}

// node_modules/@sentry/core/build/esm/tracing/spans/hasSpanStreamingEnabled.js
function hasSpanStreamingEnabled(client) {
  return client.getOptions().traceLifecycle === "stream";
}

// node_modules/@sentry/core/build/esm/utils/timer.js
function safeUnref(timer) {
  if (typeof timer === "object" && typeof timer.unref === "function") timer.unref();
  return timer;
}

// node_modules/@sentry/core/build/esm/utils/envelope.js
function createEnvelope(headers, items = []) {
  return [headers, items];
}
function addItemToEnvelope(envelope, newItem) {
  const [headers, items] = envelope;
  return [headers, [...items, newItem]];
}
function forEachEnvelopeItem(envelope, callback) {
  const envelopeItems = envelope[1];
  for (const envelopeItem of envelopeItems) if (callback(envelopeItem, envelopeItem[0].type)) return true;
  return false;
}
function envelopeContainsItemType(envelope, types) {
  return forEachEnvelopeItem(envelope, (_3, type) => types.includes(type));
}
function encodeUTF8(input) {
  const carrier = getSentryCarrier(GLOBAL_OBJ);
  return carrier.encodePolyfill ? carrier.encodePolyfill(input) : new TextEncoder().encode(input);
}
function serializeEnvelope(envelope) {
  const [envHeaders, items] = envelope;
  let parts = JSON.stringify(envHeaders);
  function append(next) {
    if (typeof parts === "string") parts = typeof next === "string" ? parts + next : [encodeUTF8(parts), next];
    else parts.push(typeof next === "string" ? encodeUTF8(next) : next);
  }
  for (const item of items) {
    const [itemHeaders, payload] = item;
    append(`
${JSON.stringify(itemHeaders)}
`);
    if (typeof payload === "string" || payload instanceof Uint8Array) append(payload);
    else {
      let stringifiedPayload;
      try {
        stringifiedPayload = JSON.stringify(payload);
      } catch {
        stringifiedPayload = JSON.stringify(normalize(payload));
      }
      append(stringifiedPayload);
    }
  }
  return typeof parts === "string" ? parts : concatBuffers(parts);
}
function concatBuffers(buffers) {
  const totalLength = buffers.reduce((acc, buf) => acc + buf.length, 0);
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const buffer of buffers) {
    merged.set(buffer, offset);
    offset += buffer.length;
  }
  return merged;
}
function createAttachmentEnvelopeItem(attachment) {
  const buffer = typeof attachment.data === "string" ? encodeUTF8(attachment.data) : attachment.data;
  return [{
    type: "attachment",
    length: buffer.length,
    filename: attachment.filename,
    content_type: attachment.contentType,
    attachment_type: attachment.attachmentType
  }, buffer];
}
var DATA_CATEGORY_OVERRIDES = {
  sessions: "session",
  event: "error",
  client_report: "internal",
  user_report: "default",
  profile_chunk: "profile",
  replay_event: "replay",
  replay_recording: "replay",
  check_in: "monitor",
  raw_security: "security",
  log: "log_item",
  metric: "trace_metric"
};
function _isOverriddenType(type) {
  return type in DATA_CATEGORY_OVERRIDES;
}
function envelopeItemTypeToDataCategory(type) {
  return _isOverriddenType(type) ? DATA_CATEGORY_OVERRIDES[type] : type;
}
function getSdkMetadataForEnvelopeHeader(metadataOrEvent) {
  if (!metadataOrEvent?.sdk) return;
  const { name, version } = metadataOrEvent.sdk;
  return {
    name,
    version
  };
}
function createEventEnvelopeHeaders(event, sdkInfo, tunnel, dsn) {
  const dynamicSamplingContext = event.sdkProcessingMetadata?.dynamicSamplingContext;
  return {
    event_id: event.event_id,
    sent_at: new Date(safeDateNow()).toISOString(),
    ...sdkInfo && { sdk: sdkInfo },
    ...!!tunnel && dsn && { dsn: dsnToString(dsn) },
    ...dynamicSamplingContext && { trace: dynamicSamplingContext }
  };
}
function getDataCategoryByType(type) {
  return type === "replay_event" ? "replay" : type || "error";
}

// node_modules/@sentry/core/build/esm/utils/env.js
function isBrowserBundle() {
  return typeof __SENTRY_BROWSER_BUNDLE__ !== "undefined" && !!__SENTRY_BROWSER_BUNDLE__;
}
function getSDKSource() {
  return "npm";
}

// node_modules/@sentry/core/build/esm/utils/node.js
function isNodeEnv() {
  return !isBrowserBundle() && Object.prototype.toString.call(typeof process !== "undefined" ? process : 0) === "[object process]";
}

// node_modules/@sentry/core/build/esm/utils/isBrowser.js
function isBrowser() {
  return typeof window !== "undefined" && (!isNodeEnv() || isElectronNodeRenderer());
}
function isElectronNodeRenderer() {
  return GLOBAL_OBJ.process?.type === "renderer";
}

// node_modules/@sentry/core/build/esm/tracing/spans/envelope.js
function createStreamedSpanEnvelope(serializedSpans, dsc, client) {
  const options = client.getOptions();
  const dsn = client.getDsn();
  const tunnel = options.tunnel;
  const sdk = getSdkMetadataForEnvelopeHeader(options._metadata);
  const headers = {
    sent_at: new Date(safeDateNow()).toISOString(),
    ...dscHasRequiredProps(dsc) && { trace: dsc },
    ...sdk && { sdk },
    ...!!tunnel && dsn && { dsn: dsnToString(dsn) }
  };
  return createEnvelope(headers, [createSpanContainerItem(serializedSpans, client)]);
}
function createSpanContainerItem(serializedSpans, client) {
  const inferSetting = client.getDataCollectionOptions().userInfo ? "auto" : "never";
  return [{
    type: "span",
    item_count: serializedSpans.length,
    content_type: "application/vnd.sentry.items.span.v2+json"
  }, {
    version: 2,
    ingest_settings: isBrowser() ? {
      infer_ip: inferSetting,
      infer_user_agent: inferSetting
    } : void 0,
    items: serializedSpans
  }];
}
function dscHasRequiredProps(dsc) {
  return !!dsc.trace_id && !!dsc.public_key;
}

// node_modules/@sentry/core/build/esm/tracing/spans/estimateSize.js
function estimateSerializedSpanSizeInBytes(span) {
  let weight = 156;
  weight += span.name.length * 2;
  weight += estimateTypedAttributesSizeInBytes(span.attributes);
  if (span.links && span.links.length > 0) {
    const attributes = span.links[0]?.attributes;
    const linkWeight = 100 + (attributes ? estimateTypedAttributesSizeInBytes(attributes) : 0);
    weight += linkWeight * span.links.length;
  }
  return weight;
}

// node_modules/@sentry/core/build/esm/tracing/spans/spanBuffer.js
var MAX_SPANS_PER_ENVELOPE = 1e3;
var MAX_TRACE_WEIGHT_IN_BYTES = 5e6;
var SpanBuffer = class {
  constructor(client, options) {
    this._traceBuckets = /* @__PURE__ */ new Map();
    this._client = client;
    const { maxSpanLimit, flushInterval, maxTraceWeightInBytes } = options ?? {};
    this._maxSpanLimit = maxSpanLimit && maxSpanLimit > 0 && maxSpanLimit <= MAX_SPANS_PER_ENVELOPE ? maxSpanLimit : MAX_SPANS_PER_ENVELOPE;
    this._flushInterval = flushInterval && flushInterval > 0 ? flushInterval : 5e3;
    this._maxTraceWeight = maxTraceWeightInBytes && maxTraceWeightInBytes > 0 ? maxTraceWeightInBytes : MAX_TRACE_WEIGHT_IN_BYTES;
    this._client.on("flush", () => {
      this.drain();
    });
    this._client.on("close", () => {
      this._traceBuckets.forEach((bucket) => {
        clearTimeout(bucket.timeout);
      });
      this._traceBuckets.clear();
    });
  }
  /**
  * Add a span to the buffer.
  */
  add(spanJSON) {
    const traceId = spanJSON.trace_id;
    let bucket = this._traceBuckets.get(traceId);
    if (!bucket) {
      bucket = {
        spans: /* @__PURE__ */ new Set(),
        size: 0,
        timeout: safeUnref(setTimeout(() => {
          this.flush(traceId);
        }, this._flushInterval))
      };
      this._traceBuckets.set(traceId, bucket);
    }
    bucket.spans.add(spanJSON);
    bucket.size += estimateSerializedSpanSizeInBytes(spanJSON);
    if (bucket.spans.size >= this._maxSpanLimit || bucket.size >= this._maxTraceWeight) this.flush(traceId);
  }
  /**
  * Drain and flush all buffered traces.
  */
  drain() {
    if (!this._traceBuckets.size) return;
    DEBUG_BUILD && debug.log(`Flushing span tree map with ${this._traceBuckets.size} traces`);
    this._traceBuckets.forEach((_3, traceId) => {
      this.flush(traceId);
    });
  }
  /**
  * Flush spans of a specific trace.
  * In contrast to {@link SpanBuffer.drain}, this method does not flush all traces, but only the one with the given traceId.
  */
  flush(traceId) {
    const bucket = this._traceBuckets.get(traceId);
    if (!bucket) return;
    if (!bucket.spans.size) {
      this._removeTrace(traceId);
      return;
    }
    const spans = Array.from(bucket.spans);
    const segmentSpan = spans[0]?._segmentSpan;
    if (!segmentSpan) {
      DEBUG_BUILD && debug.warn("No segment span reference found on span JSON, cannot compute DSC");
      this._removeTrace(traceId);
      return;
    }
    const dsc = getDynamicSamplingContextFromSpan(segmentSpan);
    freezeDscOnSpan(segmentSpan, dsc);
    const currentSegmentNames = /* @__PURE__ */ new Map();
    const getCurrentSegmentName = (span) => {
      let name = currentSegmentNames.get(span);
      if (name === void 0) {
        name = spanToJSON(span).name;
        currentSegmentNames.set(span, name);
      }
      return name;
    };
    const cleanedSpans = spans.map((spanJSON) => {
      const { _segmentSpan, _segmentNameAtCapture, ...cleanSpanJSON } = spanJSON;
      refreshSegmentName(cleanSpanJSON, _segmentNameAtCapture, () => getCurrentSegmentName(_segmentSpan));
      return cleanSpanJSON;
    });
    const envelope = createStreamedSpanEnvelope(cleanedSpans, dsc, this._client);
    DEBUG_BUILD && debug.log(`Sending span envelope for trace ${traceId} with ${cleanedSpans.length} spans`);
    this._client.sendEnvelope(envelope).then(null, (reason) => {
      DEBUG_BUILD && debug.error("Error while sending streamed span envelope:", reason);
    });
    this._removeTrace(traceId);
  }
  _removeTrace(traceId) {
    const bucket = this._traceBuckets.get(traceId);
    if (bucket) clearTimeout(bucket.timeout);
    this._traceBuckets.delete(traceId);
  }
};
function refreshSegmentName(spanJSON, segmentNameAtCapture, getCurrentSegmentName) {
  const segmentNameAttribute = spanJSON.attributes[ug];
  if (segmentNameAtCapture === void 0 || segmentNameAttribute?.value !== segmentNameAtCapture) return;
  const currentSegmentName = getCurrentSegmentName();
  if (currentSegmentName !== segmentNameAtCapture) spanJSON.attributes[ug] = {
    ...segmentNameAttribute,
    value: currentSegmentName
  };
}

// node_modules/@sentry/core/build/esm/integrations/spanStreaming.js
var INTEGRATION_NAME = "SpanStreaming";
var spanStreamingIntegration = /* @__PURE__ */ defineIntegration((options = {}) => {
  const flushOnSegmentEnd = options.flushOnSegmentEnd ?? true;
  return {
    name: INTEGRATION_NAME,
    setup(client) {
      if (!hasSpanStreamingEnabled(client)) {
        DEBUG_BUILD && debug.log(`[SpanStreaming] \`traceLifecycle\` is "static", skipping setup.`);
        return;
      }
      const buffer = new SpanBuffer(client);
      client.on("afterSpanEnd", (span) => {
        if (!spanIsSampled(span)) return;
        buffer.add(captureSpan(span, client));
      });
      client.on("flushTraceSpans", (traceId) => {
        buffer.flush(traceId);
      });
      if (flushOnSegmentEnd) client.on("afterSegmentSpanEnd", (segmentSpan) => {
        const traceId = segmentSpan.spanContext().traceId;
        safeUnref(setTimeout(() => {
          buffer.flush(traceId);
        }, 500));
      });
    }
  };
});

// node_modules/@sentry/core/build/esm/utils/errorSpanAttribution.js
var escapedSpanTraceContexts = /* @__PURE__ */ new WeakMap();
function toWeakMapKey(error2) {
  return isPrimitive(error2) ? void 0 : error2;
}
function applyEscapedErrorSpanToEvent(event, hint, scope) {
  const key = toWeakMapKey(hint.originalException);
  const traceContext = key && escapedSpanTraceContexts.get(key);
  if (!traceContext) return;
  const eventTraceContext = event.contexts?.trace;
  if ((eventTraceContext?.trace_id ?? (scope && getTraceContextFromScope(scope).trace_id)) !== traceContext.trace_id) return;
  event.contexts = {
    ...event.contexts,
    trace: {
      ...eventTraceContext,
      ...traceContext
    }
  };
}

// node_modules/@sentry/core/build/esm/tracing/logSpans.js
function logSpanStart(span) {
  if (!DEBUG_BUILD) return;
  const { description = "< unknown name >", op = "< unknown op >", parent_span_id: parentSpanId } = spanToStaticSpanJSON(span);
  const { spanId } = span.spanContext();
  const sampled = spanIsSampled(span);
  const rootSpan = getRootSpan(span);
  const isRootSpan = rootSpan === span;
  const header = `[Tracing] Starting ${sampled ? "sampled" : "unsampled"} ${isRootSpan ? "root " : ""}span`;
  const infoParts = [
    `op: ${op}`,
    `name: ${description}`,
    `ID: ${spanId}`
  ];
  if (parentSpanId) infoParts.push(`parent ID: ${parentSpanId}`);
  if (!isRootSpan) {
    const { op: op2, description: description2 } = spanToStaticSpanJSON(rootSpan);
    infoParts.push(`root ID: ${rootSpan.spanContext().spanId}`);
    if (op2) infoParts.push(`root op: ${op2}`);
    if (description2) infoParts.push(`root description: ${description2}`);
  }
  debug.log(`${header}
  ${infoParts.join("\n  ")}`);
}
function logSpanEnd(span) {
  if (!DEBUG_BUILD) return;
  const { description = "< unknown name >", op = "< unknown op >" } = spanToStaticSpanJSON(span);
  const { spanId } = span.spanContext();
  const msg = `[Tracing] Finishing "${op}" ${getRootSpan(span) === span ? "root " : ""}span "${description}" with ID ${spanId}`;
  debug.log(msg);
}

// node_modules/@sentry/core/build/esm/tracing/sampling.js
function sampleSpan(options, samplingContext, sampleRand) {
  if (!hasSpansEnabled(options)) return [false];
  const resolved = resolveSampleRate(options, samplingContext);
  if (!resolved) return [
    false,
    void 0,
    void 0,
    "callback_error"
  ];
  const [sampleRate, localSampleRateWasApplied] = resolved;
  const parsedSampleRate = parseSampleRate(sampleRate);
  if (parsedSampleRate === void 0) {
    DEBUG_BUILD && debug.warn(`[Tracing] Discarding root span because of invalid sample rate. Sample rate must be a boolean or a number between 0 and 1. Got ${JSON.stringify(sampleRate)} of type ${JSON.stringify(typeof sampleRate)}.`);
    return [false];
  }
  if (!parsedSampleRate) {
    DEBUG_BUILD && debug.log(`[Tracing] Discarding transaction because ${typeof options.tracesSampler === "function" ? "tracesSampler returned 0 or false" : "a negative sampling decision was inherited or tracesSampleRate is set to 0"}`);
    return [
      false,
      parsedSampleRate,
      localSampleRateWasApplied
    ];
  }
  const shouldSample = sampleRand < parsedSampleRate;
  if (!shouldSample) DEBUG_BUILD && debug.log(`[Tracing] Discarding transaction because it's not included in the random sample (sampling rate = ${Number(sampleRate)})`);
  return [
    shouldSample,
    parsedSampleRate,
    localSampleRateWasApplied
  ];
}
function resolveSampleRate(options, samplingContext) {
  const { tracesSampler, tracesSampleRate } = options;
  if (typeof tracesSampler === "function") {
    const samplerResult = safeCallback(DEBUG_BUILD ? "The `tracesSampler` callback threw an error, falling back to the parent sampling decision or `tracesSampleRate`:" : "", () => [tracesSampler({
      ...samplingContext,
      inheritOrSampleWith: (fallbackSampleRate) => {
        if (typeof samplingContext.parentSampleRate === "number") return samplingContext.parentSampleRate;
        if (typeof samplingContext.parentSampled === "boolean") return Number(samplingContext.parentSampled);
        return fallbackSampleRate;
      }
    }), true], () => void 0);
    if (samplerResult) return samplerResult;
  }
  if (samplingContext.parentSampled !== void 0) return [samplingContext.parentSampled];
  if (typeof tracesSampleRate !== "undefined") return [tracesSampleRate, true];
}

// node_modules/@sentry/core/build/esm/tracing/measurement.js
function setMeasurement(name, value, unit, activeSpan = getActiveSpan()) {
  const rootSpan = activeSpan && getRootSpan(activeSpan);
  if (rootSpan) {
    DEBUG_BUILD && debug.log(`[Measurement] Setting measurement on root span: ${name} = ${value} ${unit}`);
    rootSpan.addEvent(name, {
      [SEMANTIC_ATTRIBUTE_SENTRY_MEASUREMENT_VALUE]: value,
      [SEMANTIC_ATTRIBUTE_SENTRY_MEASUREMENT_UNIT]: unit
    });
  }
}
function timedEventsToMeasurements(events) {
  if (!events || events.length === 0) return;
  const measurements = {};
  events.forEach((event) => {
    const attributes = event.attributes || {};
    const unit = attributes[SEMANTIC_ATTRIBUTE_SENTRY_MEASUREMENT_UNIT];
    const value = attributes[SEMANTIC_ATTRIBUTE_SENTRY_MEASUREMENT_VALUE];
    if (typeof unit === "string" && typeof value === "number") measurements[event.name] = {
      value,
      unit
    };
  });
  return measurements;
}

// node_modules/@sentry/core/build/esm/tracing/segmentSpanCaptureStrategy.js
function getSegmentSpanCaptureStrategy() {
  return getSentryCarrier(getMainCarrier()).segmentSpanCaptureStrategy;
}

// node_modules/@sentry/core/build/esm/tracing/sentrySpan.js
var MAX_SPAN_COUNT = 1e3;
var SentrySpan = class {
  /**
  * You should never call the constructor manually, always use `Sentry.startSpan()`
  * or other span methods.
  * @internal
  * @hideconstructor
  * @hidden
  */
  constructor(spanContext = {}) {
    this._traceId = spanContext.traceId || generateTraceId();
    this._spanId = spanContext.spanId || generateSpanId();
    if (spanContext.startTimestamp) this._startTime = spanContext.startTimestamp;
    else {
      this._startTime = timestampInSeconds();
      this._startPerformanceNow = safePerformanceNow();
    }
    this._links = spanContext.links;
    this._attributes = {};
    this.setAttributes({
      [Wb]: "manual",
      [Vb]: spanContext.op,
      ...spanContext.attributes
    });
    this._name = spanContext.name;
    if (spanContext.parentSpanId) this._parentSpanId = spanContext.parentSpanId;
    if ("sampled" in spanContext) this._sampled = spanContext.sampled;
    this._events = [];
    this._isStandaloneSpan = spanContext.isStandalone;
  }
  /** @inheritDoc */
  addLink(link) {
    if (this._frozen) return this;
    if (this._links) this._links.push(link);
    else this._links = [link];
    return this;
  }
  /** @inheritDoc */
  addLinks(links) {
    if (this._frozen) return this;
    if (this._links) this._links.push(...links);
    else this._links = links;
    return this;
  }
  /**
  * This should generally not be used,
  * but it is needed for being compliant with the OTEL Span interface.
  *
  * @hidden
  * @internal
  */
  recordException(_exception, _time) {
  }
  /** @inheritdoc */
  spanContext() {
    const { _spanId: spanId, _traceId: traceId, _sampled: sampled } = this;
    return {
      spanId,
      traceId,
      traceFlags: sampled ? 1 : 0
    };
  }
  /** @inheritdoc */
  setAttribute(key, value) {
    if (this._frozen) return this;
    if (key === mg && value !== void 0 && !spanIsSegment(this)) {
      DEBUG_BUILD && debug.warn("[Tracing] Ignoring name source on a child span: this attribute is only valid on the root span.");
      return this;
    }
    if (value === void 0) delete this._attributes[key];
    else this._attributes[key] = value;
    return this;
  }
  /** @inheritdoc */
  setAttributes(attributes) {
    Object.keys(attributes).forEach((key) => this.setAttribute(key, attributes[key]));
    return this;
  }
  /**
  * This should generally not be used,
  * but we need it for browser tracing where we want to adjust the start time afterwards.
  * USE THIS WITH CAUTION!
  *
  * @hidden
  * @internal
  */
  updateStartTime(timeInput) {
    if (this._frozen) return;
    this._startTime = timeInputToSeconds(this, timeInput);
    this._startPerformanceNow = void 0;
  }
  /**
  * @inheritDoc
  */
  setStatus(value) {
    if (this._frozen) return this;
    this._status = value;
    return this;
  }
  /**
  * @inheritDoc
  */
  updateName(name) {
    if (this._frozen) return this;
    this._name = name;
    INTERNAL_setSegmentNameSourceIfSegment(this, "custom");
    return this;
  }
  /** @inheritdoc */
  end(endTimestamp) {
    if (this._endTime) return;
    this._endTime = endTimestamp == null ? this._getEndTimeFromDuration() : timeInputToSeconds(this, endTimestamp);
    logSpanEnd(this);
    this._onSpanEnded();
    this._frozen = spanIsTracerProviderSpan(this);
  }
  /**
  * Get JSON representation of this span.
  *
  * @hidden
  * @internal This method is purely for internal purposes and should not be used outside
  * of SDK code. If you need to get a JSON representation of a span,
  * use `spanToJSON(span)` instead.
  */
  getStaticSpanJSON() {
    return {
      data: this._attributes,
      description: this._name,
      op: this._attributes[Vb],
      parent_span_id: this._parentSpanId,
      span_id: this._spanId,
      start_timestamp: this._startTime,
      status: getStatusMessage(this._status),
      timestamp: this._endTime,
      trace_id: this._traceId,
      origin: this._attributes[Wb],
      profile_id: this._attributes[Xb],
      exclusive_time: this._attributes[_b],
      measurements: timedEventsToMeasurements(this._events),
      links: convertSpanLinksForEnvelope(this._links)
    };
  }
  /**
  * Get {@link StreamedSpanJSON} representation of this span.
  *
  * @hidden
  * @internal This method is purely for internal purposes and should not be used outside
  * of SDK code. If you need to get a JSON representation of a span,
  * use `spanToJSON(span)` instead.
  */
  getSpanJSON() {
    return {
      name: this._name ?? "",
      span_id: this._spanId,
      trace_id: this._traceId,
      parent_span_id: this._parentSpanId,
      start_timestamp: this._startTime,
      end_timestamp: this._endTime,
      is_segment: spanIsSegment(this),
      status: getSimpleStatus(this._status),
      attributes: addStatusMessageAttribute(this._attributes, this._status),
      links: getStreamedSpanLinks(this._links)
    };
  }
  /** @inheritdoc */
  isRecording() {
    return !this._endTime && !!this._sampled;
  }
  /**
  * @inheritdoc
  */
  addEvent(name, attributesOrStartTime, startTime) {
    if (this._frozen) return this;
    DEBUG_BUILD && debug.log("[Tracing] Adding an event to span:", name);
    const time = isSpanTimeInput(attributesOrStartTime) ? attributesOrStartTime : startTime || void 0;
    const attributes = isSpanTimeInput(attributesOrStartTime) ? {} : attributesOrStartTime || {};
    const event = {
      name,
      time: timeInputToSeconds(this, time),
      attributes
    };
    this._events.push(event);
    return this;
  }
  /**
  * Whether this span is sent on its own (as a v2 streamed span) rather than as part of a
  * transaction. Used internally; see `_isStandaloneSpan`.
  * @internal
  */
  isStandaloneSpan() {
    return !!this._isStandaloneSpan;
  }
  /**
  * Returns the start time plus the `performance.now()` time since the span started.
  *
  * This way, the duration is correct even if the time origin was corrected while the span was running (e.g. after the
  * device slept), and it can never be negative.
  */
  _getEndTimeFromDuration() {
    const performanceNow = safePerformanceNow();
    if (this._startPerformanceNow == null || performanceNow == null) return timestampInSeconds();
    return this._startTime + (performanceNow - this._startPerformanceNow) / 1e3;
  }
  /** Emit `spanEnd` when the span is ended. */
  _onSpanEnded() {
    const client = getClient();
    client?.emit("spanEnd", this);
    if (this._isStandaloneSpan) {
      if (!client) return;
      if (this._sampled) {
        sendStandaloneSpan(this, client);
        return;
      }
      DEBUG_BUILD && debug.log("[Tracing] Discarding standalone span because its trace was not chosen to be sampled.");
      return;
    }
    client?.emit("afterSpanEnd", this);
    const rootSpan = getRootSpan(this);
    if (rootSpan !== this) {
      const strategy2 = getSegmentSpanCaptureStrategy();
      if (strategy2) {
        const scope2 = getCapturedScopesOnSpan(this).scope || getCurrentScope();
        strategy2.onChildSpanEnded(this, rootSpan, (options) => this._convertSpanToTransaction(options), scope2);
      }
      return;
    }
    if (client && hasSpanStreamingEnabled(client)) {
      client.emit("afterSegmentSpanEnd", this);
      return;
    }
    const scope = getCapturedScopesOnSpan(this).scope || getCurrentScope();
    const strategy = getSegmentSpanCaptureStrategy();
    if (strategy) strategy.onSegmentSpanEnded((options) => this._convertSpanToTransaction(options), scope);
    else {
      const transactionEvent = this._convertSpanToTransaction();
      if (transactionEvent) scope.captureEvent(transactionEvent);
    }
  }
  /**
  * Finish the transaction & prepare the event to send to Sentry.
  */
  _convertSpanToTransaction(options = {}) {
    if (!isFullFinishedSpan(spanToStaticSpanJSON(this))) return;
    if (!this._name) {
      DEBUG_BUILD && debug.warn("Transaction has no name, falling back to `<unlabeled transaction>`.");
      this._name = "<unlabeled transaction>";
    }
    const { scope: capturedSpanScope, isolationScope: capturedSpanIsolationScope } = getCapturedScopesOnSpan(this);
    const normalizedRequest = capturedSpanScope?.getScopeData().sdkProcessingMetadata?.normalizedRequest;
    if (this._sampled !== true) return;
    options.onSpanCaptured?.(this);
    const spans = [];
    let droppedUnfinishedSpanCount = 0;
    for (const descendant of getSpanDescendants(this)) {
      if (descendant === this || isStandaloneSpan(descendant) || options.isSpanAlreadyCaptured?.(descendant)) continue;
      const spanJSON = spanToStaticSpanJSON(descendant);
      if (!isFullFinishedSpan(spanJSON)) {
        if (!options.onSpanCaptured) droppedUnfinishedSpanCount++;
        continue;
      }
      options.onSpanCaptured?.(descendant);
      spans.push(spanJSON);
    }
    const client = capturedSpanScope?.getClient() || getClient();
    if (droppedUnfinishedSpanCount) client?.recordDroppedEvent("invalid", "span", droppedUnfinishedSpanCount);
    if (spans.length > MAX_SPAN_COUNT) client?.recordDroppedEvent("buffer_overflow", "span", spans.length - MAX_SPAN_COUNT);
    const source = this._attributes[mg];
    delete this._attributes[SEMANTIC_ATTRIBUTE_SENTRY_CUSTOM_SPAN_NAME];
    let hasGenAiSpans = false;
    spans.forEach((span) => {
      delete span.data[SEMANTIC_ATTRIBUTE_SENTRY_CUSTOM_SPAN_NAME];
      if (span.op?.startsWith("gen_ai.")) hasGenAiSpans = true;
    });
    const transaction = {
      contexts: { trace: spanToTransactionTraceContext(this) },
      spans: spans.length > MAX_SPAN_COUNT ? spans.sort((a2, b3) => a2.start_timestamp - b3.start_timestamp).slice(0, MAX_SPAN_COUNT) : spans,
      start_timestamp: this._startTime,
      timestamp: this._endTime,
      transaction: this._name,
      type: "transaction",
      sdkProcessingMetadata: {
        capturedSpanScope,
        capturedSpanIsolationScope,
        dynamicSamplingContext: getDynamicSamplingContextFromSpan(this),
        hasGenAiSpans
      },
      request: normalizedRequest,
      ...source && { transaction_info: { source } }
    };
    const measurements = timedEventsToMeasurements(this._events);
    if (measurements && Object.keys(measurements).length) {
      DEBUG_BUILD && debug.log("[Measurements] Adding measurements to transaction event", JSON.stringify(measurements, void 0, 2));
      transaction.measurements = measurements;
    }
    return transaction;
  }
};
function timeInputToSeconds(span, input) {
  return spanIsTracerProviderSpan(span) ? otelTimeInputToSeconds(input) : spanTimeInputToSeconds(input);
}
function isSpanTimeInput(value) {
  return value && typeof value === "number" || value instanceof Date || Array.isArray(value);
}
function isFullFinishedSpan(input) {
  return !!input.start_timestamp && !!input.timestamp && !!input.span_id && !!input.trace_id;
}
function isStandaloneSpan(span) {
  return span instanceof SentrySpan && span.isStandaloneSpan();
}
function sendStandaloneSpan(span, client) {
  const { beforeSendSpan, traceLifecycle } = client.getOptions();
  if (traceLifecycle === "static" && isStaticBeforeSendSpanCallback(beforeSendSpan)) {
    const serializedSpan2 = captureStandaloneSpanWithStaticCallback(span, client, beforeSendSpan);
    const dsc2 = getDynamicSamplingContextFromSpan(span);
    client.sendEnvelope(createStreamedSpanEnvelope([serializedSpan2], dsc2, client));
    return;
  }
  const { _segmentSpan, _segmentNameAtCapture, ...serializedSpan } = captureSpan(span, client);
  const dsc = getDynamicSamplingContextFromSpan(_segmentSpan);
  client.sendEnvelope(createStreamedSpanEnvelope([serializedSpan], dsc, client));
}

// node_modules/@sentry/core/build/esm/tracing/trace.js
function startInactiveSpan(options) {
  const spanArguments = parseSentrySpanArguments(options);
  const { forceTransaction, parentSpan: customParentSpan, scope: customScope } = options;
  return (customScope ? (callback) => withScope2(customScope, callback) : customParentSpan !== void 0 ? (callback) => withActiveSpan(customParentSpan, callback) : (callback) => callback())(() => {
    const scope = getCurrentScope();
    const parentSpan = getParentSpan(customScope ?? scope, customParentSpan);
    const client = getClient();
    if (options.onlyIfParent && !parentSpan) return startMissingRequiredParentSpan(scope, client);
    return createChildOrRootSpan({
      parentSpan,
      spanArguments,
      forceTransaction,
      scope
    });
  });
}
function withActiveSpan(span, callback) {
  const activeSpan = span && getSpanOrUnignoredParent(span);
  const acs = getAcs();
  if (acs.withActiveSpan) return acs.withActiveSpan(activeSpan, callback);
  return withScope2((scope) => {
    _setSpanForScope(scope, activeSpan || void 0);
    return callback(scope);
  });
}
function isTracingSuppressed(scope = getCurrentScope()) {
  const acs = getAcs();
  if (acs.isTracingSuppressed) return acs.isTracingSuppressed(scope);
  return scope.getScopeData().sdkProcessingMetadata[SUPPRESS_TRACING_KEY] === true;
}
function startMissingRequiredParentSpan(scope, client) {
  client?.recordDroppedEvent("no_parent_span", "span");
  const span = new SentryNonRecordingSpan({
    dropReason: "no_parent_span",
    traceId: scope.getPropagationContext().traceId
  });
  setCapturedScopesOnSpan(span, scope, getIsolationScope());
  return span;
}
var IGNORED_SPAN_PARENT_FIELD = "_sentryIgnoredSpanParent";
function getSpanOrUnignoredParent(span) {
  return span[IGNORED_SPAN_PARENT_FIELD] || span;
}
function createChildOrRootSpan({ parentSpan: resolvedParentSpan, spanArguments, forceTransaction, scope: currentScope }) {
  const isolationScope = getIsolationScope();
  const spanScope = {
    scope: currentScope,
    parentSpan: resolvedParentSpan
  };
  getClient()?.emit("prepareSpanScope", spanScope);
  const { scope, parentSpan } = spanScope;
  if (!hasSpansEnabled()) {
    const scopePropagationContext = scope.getPropagationContext();
    const traceId = parentSpan ? parentSpan.spanContext().traceId : scopePropagationContext.traceId;
    const span2 = new SentryNonRecordingSpan({ traceId });
    if (parentSpan && !forceTransaction) addChildSpanToSpan(parentSpan, span2);
    setCapturedScopesOnSpan(span2, scope, isolationScope);
    return span2;
  }
  const client = getClient();
  if (_shouldIgnoreStreamedSpan(client, spanArguments)) {
    if (!isTracingSuppressed(scope)) client?.recordDroppedEvent("ignored", "span");
    const ignoredSpan = new SentryNonRecordingSpan({
      dropReason: "ignored",
      traceId: parentSpan?.spanContext().traceId ?? scope.getPropagationContext().traceId
    });
    if (parentSpan && !forceTransaction) {
      addChildSpanToSpan(parentSpan, ignoredSpan);
      addNonEnumerableProperty(ignoredSpan, IGNORED_SPAN_PARENT_FIELD, parentSpan);
    }
    setCapturedScopesOnSpan(ignoredSpan, scope, isolationScope);
    return ignoredSpan;
  }
  let span;
  if (parentSpan && !forceTransaction) {
    span = _startChildSpan(parentSpan, scope, spanArguments, isolationScope);
    addChildSpanToSpan(parentSpan, span);
  } else if (parentSpan) {
    const dsc = getDynamicSamplingContextFromSpan(parentSpan);
    const { traceId, spanId: parentSpanId } = parentSpan.spanContext();
    const parentSampled = spanIsSampled(parentSpan);
    span = _startRootSpan({
      traceId,
      parentSpanId,
      ...spanArguments
    }, scope, isolationScope, parentSampled);
    freezeDscOnSpan(span, dsc);
  } else {
    const { traceId, dsc, parentSpanId, sampled: parentSampled } = scope.getPropagationContext();
    span = _startRootSpan({
      traceId,
      parentSpanId,
      ...spanArguments
    }, scope, isolationScope, parentSampled);
    if (dsc) freezeDscOnSpan(span, dsc);
  }
  logSpanStart(span);
  return span;
}
function parseSentrySpanArguments(options) {
  const initialCtx = {
    isStandalone: options.experimental?.standalone,
    ...options
  };
  if (options.op) initialCtx.attributes = {
    [Vb]: options.op,
    ...options.attributes
  };
  if (options.startTime) {
    const ctx = { ...initialCtx };
    ctx.startTimestamp = spanTimeInputToSeconds(options.startTime);
    delete ctx.startTime;
    return ctx;
  }
  return initialCtx;
}
function getAcs() {
  const carrier = getMainCarrier();
  return getAsyncContextStrategy(carrier);
}
function _startRootSpan(spanArguments, scope, isolationScope, parentSampled) {
  const client = getClient();
  const options = client?.getOptions() || {};
  const { name = "" } = spanArguments;
  const mutableSpanSamplingData = {
    spanAttributes: { ...spanArguments.attributes },
    spanName: name,
    parentSampled
  };
  client?.emit("beforeSampling", mutableSpanSamplingData, { decision: false });
  const finalParentSampled = mutableSpanSamplingData.parentSampled ?? parentSampled;
  const finalAttributes = mutableSpanSamplingData.spanAttributes;
  const currentPropagationContext = scope.getPropagationContext();
  const _isTracingSuppressed = isTracingSuppressed(scope);
  const [sampled, sampleRate, localSampleRateWasApplied, dropReason] = _isTracingSuppressed ? [false] : sampleSpan(options, {
    name,
    parentSampled: finalParentSampled,
    attributes: finalAttributes,
    normalizedRequest: isolationScope.getScopeData().sdkProcessingMetadata.normalizedRequest,
    parentSampleRate: parseSampleRate(currentPropagationContext.dsc?.sample_rate)
  }, currentPropagationContext.sampleRand);
  const rootSpan = new SentrySpan({
    ...spanArguments,
    attributes: {
      [mg]: "custom",
      [SEMANTIC_ATTRIBUTE_SENTRY_SAMPLE_RATE]: sampleRate !== void 0 && localSampleRateWasApplied ? sampleRate : void 0,
      ...finalAttributes
    },
    sampled
  });
  if (!sampled && client && !_isTracingSuppressed) {
    DEBUG_BUILD && debug.log("[Tracing] Discarding root span because its trace was not chosen to be sampled.");
    const outcomeReason = dropReason || "sample_rate";
    if (!hasSpanStreamingEnabled(client) && !spanArguments.isStandalone) client.recordDroppedEvent(outcomeReason, "transaction");
    client.recordDroppedEvent(outcomeReason, "span");
  }
  setCapturedScopesOnSpan(rootSpan, scope, isolationScope);
  if (client) client.emit("spanStart", rootSpan);
  return rootSpan;
}
function _startChildSpan(parentSpan, scope, spanArguments, isolationScope) {
  const { spanId, traceId } = parentSpan.spanContext();
  const _isTracingSuppressed = isTracingSuppressed(scope);
  const sampled = _isTracingSuppressed ? false : spanIsSampled(parentSpan);
  const childSpan = sampled ? new SentrySpan({
    ...spanArguments,
    parentSpanId: spanId,
    traceId,
    sampled
  }) : new SentryNonRecordingSpan({ traceId });
  addChildSpanToSpan(parentSpan, childSpan);
  setCapturedScopesOnSpan(childSpan, scope, isolationScope);
  const client = getClient();
  if (!client) return childSpan;
  if (spanIsNonRecordingSpan(childSpan)) {
    if (spanIsNonRecordingSpan(parentSpan) && parentSpan.dropReason) {
      childSpan.dropReason = parentSpan.dropReason;
      client.recordDroppedEvent(parentSpan.dropReason, "span");
    } else if (!_isTracingSuppressed) {
      childSpan.dropReason = "sample_rate";
      client.recordDroppedEvent("sample_rate", "span");
    }
  }
  client.emit("spanStart", childSpan);
  return childSpan;
}
function getParentSpan(scope, customParentSpan) {
  if (customParentSpan) return getSpanOrUnignoredParent(customParentSpan);
  if (customParentSpan === null) return;
  const span = getActiveSpan(scope);
  if (!span) return;
  const client = getClient();
  if ((client ? client.getOptions() : {}).parentSpanIsAlwaysRootSpan) return getRootSpan(span);
  return getSpanOrUnignoredParent(span);
}
function _shouldIgnoreStreamedSpan(client, spanArguments) {
  const ignoreSpans = client?.getOptions().ignoreSpans;
  if (!client || !hasSpanStreamingEnabled(client) || !ignoreSpans?.length) return false;
  return shouldIgnoreSpan({
    description: spanArguments.name || "",
    op: spanArguments.attributes?.[Vb] || spanArguments.op,
    attributes: spanArguments.attributes
  }, ignoreSpans);
}
function spanIsIgnored(span) {
  return spanIsNonRecordingSpan(span) && span.dropReason === "ignored";
}

// node_modules/@sentry/core/build/esm/tracing/browserSpanApi.js
var clientsWithIntegration = /* @__PURE__ */ new WeakSet();
function _INTERNAL_ensureBrowserSpanStreaming(client = getClient()) {
  if (!client || clientsWithIntegration.has(client) || !hasSpanStreamingEnabled(client)) return;
  clientsWithIntegration.add(client);
  client.addIntegration(spanStreamingIntegration());
}
function startInactiveSpan2(options) {
  _INTERNAL_ensureBrowserSpanStreaming();
  return startInactiveSpan(options);
}

// node_modules/@sentry/core/build/esm/tracing/idleSpan.js
var TRACING_DEFAULTS = {
  idleTimeout: 1e3,
  finalTimeout: 3e4,
  childSpanTimeout: 15e3
};
var FINISH_REASON_HEARTBEAT_FAILED = "heartbeatFailed";
var FINISH_REASON_IDLE_TIMEOUT = "idleTimeout";
var FINISH_REASON_FINAL_TIMEOUT = "finalTimeout";
var FINISH_REASON_EXTERNAL_FINISH = "externalFinish";
function startIdleSpan(startSpanOptions, options = {}) {
  const client = getClient();
  _INTERNAL_ensureBrowserSpanStreaming(client);
  const activities = /* @__PURE__ */ new Map();
  let _finished = false;
  let _idleTimeoutID;
  let _childSpanTimeoutID;
  let _finalTimeoutID;
  let _finishReason = FINISH_REASON_EXTERNAL_FINISH;
  let _autoFinishAllowed = !options.disableAutoFinish;
  const _cleanupHooks = [];
  const { idleTimeout = TRACING_DEFAULTS.idleTimeout, finalTimeout = TRACING_DEFAULTS.finalTimeout, childSpanTimeout = TRACING_DEFAULTS.childSpanTimeout, trimIdleSpanEndTimestamp = true } = options;
  const scope = getCurrentScope();
  if (!client || !hasSpansEnabled()) {
    const span2 = new SentryNonRecordingSpan({ traceId: scope.getPropagationContext().traceId });
    setCapturedScopesOnSpan(span2, scope, getIsolationScope());
    return span2;
  }
  const previousActiveSpan = getActiveSpan();
  const span = startInactiveSpan(startSpanOptions);
  _setSpanForScope(getCurrentScope(), span);
  DEBUG_BUILD && debug.log("[Tracing] Started span is an idle span");
  span.end = new Proxy(span.end, { apply(target, thisArg, args) {
    client.emit("beforeIdleSpanEnd", span);
    if (spanIsNonRecordingSpan(thisArg)) return;
    const [definedEndTimestamp, ...rest] = args;
    const timestamp = definedEndTimestamp || timestampInSeconds();
    const spanEndTimestamp = spanTimeInputToSeconds(timestamp);
    const spans = getSpanDescendants(span).filter((child) => child !== span);
    const spanJson = spanToStaticSpanJSON(span);
    if (!spans.length || !trimIdleSpanEndTimestamp) {
      onIdleSpanEnded(spanEndTimestamp);
      return Reflect.apply(target, thisArg, [spanEndTimestamp, ...rest]);
    }
    const ignoreSpans = client.getOptions().ignoreSpans;
    const latestSpanEndTimestamp = spans?.reduce((acc, current) => {
      const currentSpanJson = spanToStaticSpanJSON(current);
      if (!currentSpanJson.timestamp) return acc;
      if (ignoreSpans && shouldIgnoreSpan({
        description: currentSpanJson.description,
        op: currentSpanJson.op,
        attributes: currentSpanJson.data
      }, ignoreSpans)) return acc;
      return acc ? Math.max(acc, currentSpanJson.timestamp) : currentSpanJson.timestamp;
    }, void 0);
    const spanStartTimestamp = spanJson.start_timestamp;
    const endTimestamp = Math.min(spanStartTimestamp ? spanStartTimestamp + finalTimeout / 1e3 : Infinity, Math.max(spanStartTimestamp || -Infinity, Math.min(spanEndTimestamp, latestSpanEndTimestamp || Infinity)));
    onIdleSpanEnded(endTimestamp);
    return Reflect.apply(target, thisArg, [endTimestamp, ...rest]);
  } });
  function _cancelIdleTimeout() {
    if (_idleTimeoutID) {
      clearTimeout(_idleTimeoutID);
      _idleTimeoutID = void 0;
    }
  }
  function _cancelChildSpanTimeout() {
    if (_childSpanTimeoutID) {
      clearTimeout(_childSpanTimeoutID);
      _childSpanTimeoutID = void 0;
    }
  }
  function _restartIdleTimeout(endTimestamp) {
    _cancelIdleTimeout();
    _idleTimeoutID = setTimeout(() => {
      if (!_finished && activities.size === 0 && _autoFinishAllowed) {
        _finishReason = FINISH_REASON_IDLE_TIMEOUT;
        span.end(endTimestamp);
      }
    }, idleTimeout);
  }
  function _restartChildSpanTimeout(endTimestamp) {
    _cancelChildSpanTimeout();
    _childSpanTimeoutID = setTimeout(() => {
      if (!_finished && _autoFinishAllowed) {
        _finishReason = FINISH_REASON_HEARTBEAT_FAILED;
        span.end(endTimestamp);
      }
    }, childSpanTimeout);
  }
  function _pushActivity(spanId) {
    _cancelIdleTimeout();
    activities.set(spanId, true);
    _restartChildSpanTimeout(timestampInSeconds() + childSpanTimeout / 1e3);
  }
  function _popActivity(spanId) {
    if (activities.has(spanId)) activities.delete(spanId);
    if (activities.size === 0) {
      _restartIdleTimeout(timestampInSeconds() + idleTimeout / 1e3);
      _cancelChildSpanTimeout();
    }
  }
  function onIdleSpanEnded(endTimestamp) {
    _finished = true;
    activities.clear();
    _cancelIdleTimeout();
    _cancelChildSpanTimeout();
    clearTimeout(_finalTimeoutID);
    _cleanupHooks.forEach((cleanup) => cleanup());
    _setSpanForScope(scope, previousActiveSpan);
    const spanJSON = spanToStaticSpanJSON(span);
    const { start_timestamp: startTimestamp } = spanJSON;
    if (!startTimestamp) return;
    if (!spanJSON.data[Eb]) span.setAttribute(Eb, _finishReason);
    const currentStatus = spanJSON.status;
    if (!currentStatus || currentStatus === "unknown") span.setStatus({ code: 1 });
    DEBUG_BUILD && debug.log(`[Tracing] Idle span "${spanJSON.op}" finished`);
    const childSpans = getSpanDescendants(span).filter((child) => child !== span);
    let discardedSpans = 0;
    childSpans.forEach((childSpan) => {
      if (childSpan.isRecording()) {
        childSpan.setStatus({
          code: 2,
          message: "cancelled"
        });
        childSpan.end(endTimestamp);
        DEBUG_BUILD && debug.log("[Tracing] Cancelling span since span ended early", JSON.stringify(childSpan, void 0, 2));
      }
      const { timestamp: childEndTimestamp = 0, start_timestamp: childStartTimestamp = 0 } = spanToStaticSpanJSON(childSpan);
      const spanStartedBeforeIdleSpanEnd = childStartTimestamp <= endTimestamp;
      const timeoutWithMarginOfError = (finalTimeout + idleTimeout) / 1e3;
      const spanEndedBeforeFinalTimeout = childEndTimestamp - childStartTimestamp <= timeoutWithMarginOfError;
      if (DEBUG_BUILD) {
        const stringifiedSpan = JSON.stringify(childSpan, void 0, 2);
        if (!spanStartedBeforeIdleSpanEnd) debug.log("[Tracing] Discarding span since it happened after idle span was finished", stringifiedSpan);
        else if (!spanEndedBeforeFinalTimeout) debug.log("[Tracing] Discarding span since it finished after idle span final timeout", stringifiedSpan);
      }
      if (!spanEndedBeforeFinalTimeout || !spanStartedBeforeIdleSpanEnd) {
        removeChildSpanFromSpan(span, childSpan);
        discardedSpans++;
      }
    });
    if (discardedSpans > 0) span.setAttribute("sentry.idle_span_discarded_spans", discardedSpans);
  }
  _cleanupHooks.push(client.on("spanStart", (startedSpan) => {
    if (_finished || startedSpan === span || !!spanToJSON(startedSpan).end_timestamp || startedSpan instanceof SentrySpan && startedSpan.isStandaloneSpan()) return;
    if (getSpanDescendants(span).includes(startedSpan)) _pushActivity(startedSpan.spanContext().spanId);
  }));
  _cleanupHooks.push(client.on("spanEnd", (endedSpan) => {
    if (_finished) return;
    _popActivity(endedSpan.spanContext().spanId);
  }));
  _cleanupHooks.push(client.on("idleSpanEnableAutoFinish", (spanToAllowAutoFinish) => {
    if (spanToAllowAutoFinish === span) {
      _autoFinishAllowed = true;
      _restartIdleTimeout();
      if (activities.size) _restartChildSpanTimeout();
    }
  }));
  if (!options.disableAutoFinish) _restartIdleTimeout();
  _finalTimeoutID = setTimeout(() => {
    if (!_finished) {
      span.setStatus({
        code: 2,
        message: "deadline_exceeded"
      });
      _finishReason = FINISH_REASON_FINAL_TIMEOUT;
      span.end();
    }
  }, finalTimeout);
  return span;
}

// node_modules/@sentry/core/build/esm/utils/debounce.js
function debounce(func, wait, options) {
  let callbackReturnValue;
  let timerId;
  let maxTimerId;
  const maxWait = options?.maxWait ? Math.max(options.maxWait, wait) : 0;
  const setTimeoutImpl = options?.setTimeoutImpl || setTimeout;
  function invokeFunc() {
    cancelTimers();
    callbackReturnValue = func();
    return callbackReturnValue;
  }
  function cancelTimers() {
    timerId !== void 0 && clearTimeout(timerId);
    maxTimerId !== void 0 && clearTimeout(maxTimerId);
    timerId = maxTimerId = void 0;
  }
  function flush2() {
    if (timerId !== void 0 || maxTimerId !== void 0) return invokeFunc();
    return callbackReturnValue;
  }
  function debounced() {
    if (timerId) clearTimeout(timerId);
    timerId = setTimeoutImpl(invokeFunc, wait);
    if (maxWait && maxTimerId === void 0) maxTimerId = setTimeoutImpl(invokeFunc, maxWait);
    return callbackReturnValue;
  }
  debounced.cancel = cancelTimers;
  debounced.flush = flush2;
  return debounced;
}

// node_modules/@sentry/conventions/dist/op.mjs
var e = "pageload";
var E = "navigation";
var _ = "navigation.redirect";
var u = "resource.other";
var s = "browser.paint";
var S = "browser.unload_event";
var d = "browser.redirect";
var l = "browser.dom_content_loaded_event";
var D = "browser.load_event";
var L = "browser.connect";
var p = "browser.tls_ssl";
var P = "browser.cache";
var m = "browser.dns";
var M = "browser.request";
var b = "browser.response";
var h = "ui.long_task";
var q = "ui.long_animation_frame";
var H = "ui.interaction.click";
var Q2 = "ui.interaction.hover";
var k = "ui.interaction.drag";
var K = "ui.interaction.press";
var j = "ui.webvital.lcp";
var J = "ui.webvital.cls";
var Te = "cache.get";
var ie = "cache.put";
var Ie = "cache.remove";
var CE = "http.client";

// node_modules/@sentry/core/build/esm/tracing/spans/spanNames.js
var PAGELOAD_SPAN_NAME_FALLBACK = "Pageload";
var NAVIGATION_SPAN_NAME_FALLBACK = "Navigation";
var RESOURCE_SPAN_NAME_FALLBACK = "Resource";
var UI_LONG_TASK_SPAN_NAME_FALLBACK = "Main UI thread blocked";
var UI_INTERACTION_CLICK_SPAN_NAME_FALLBACK = "Click";
var UI_INTERACTION_HOVER_SPAN_NAME_FALLBACK = "Hover";
var UI_INTERACTION_DRAG_SPAN_NAME_FALLBACK = "Drag";
var UI_INTERACTION_PRESS_SPAN_NAME_FALLBACK = "Key press";
var UI_WEBVITAL_LCP_SPAN_NAME_FALLBACK = "Largest contentful paint";
var UI_WEBVITAL_CLS_SPAN_NAME_FALLBACK = "Layout shift";
var CACHE_OPERATION_NAMES = {
  [Te]: "get",
  [ie]: "put",
  [Ie]: "remove"
};
var BROWSER_NAVIGATION_TIMING_SPAN_NAMES = {
  [P]: "Cache lookup",
  [m]: "DNS lookup",
  [L]: "Connect",
  [p]: "TLS handshake",
  [d]: "Redirect",
  [M]: "Request",
  [b]: "Response",
  [S]: "Unload event",
  [l]: "DOMContentLoaded event",
  [D]: "Load event"
};

// node_modules/@sentry/core/build/esm/envelope.js
function _enhanceEventWithSdkInfo(event, newSdkInfo) {
  if (!newSdkInfo) return event;
  const eventSdkInfo = event.sdk || {};
  event.sdk = {
    ...eventSdkInfo,
    name: eventSdkInfo.name || newSdkInfo.name,
    version: eventSdkInfo.version || newSdkInfo.version,
    integrations: [...event.sdk?.integrations || [], ...newSdkInfo.integrations || []],
    packages: [...event.sdk?.packages || [], ...newSdkInfo.packages || []],
    settings: event.sdk?.settings || newSdkInfo.settings ? {
      ...event.sdk?.settings,
      ...newSdkInfo.settings
    } : void 0
  };
  return event;
}
function createSessionEnvelope(session, dsn, metadata, tunnel) {
  const sdkInfo = getSdkMetadataForEnvelopeHeader(metadata);
  const envelopeHeaders = {
    sent_at: new Date(safeDateNow()).toISOString(),
    ...sdkInfo && { sdk: sdkInfo },
    ...!!tunnel && dsn && { dsn: dsnToString(dsn) }
  };
  const envelopeItem = "aggregates" in session ? [{ type: "sessions" }, session] : [{ type: "session" }, session.toJSON()];
  return createEnvelope(envelopeHeaders, [envelopeItem]);
}
function createEventEnvelope(event, dsn, metadata, tunnel) {
  const sdkInfo = getSdkMetadataForEnvelopeHeader(metadata);
  const eventType = event.type && event.type !== "replay_event" ? event.type : "event";
  _enhanceEventWithSdkInfo(event, metadata?.sdk);
  const envelopeHeaders = createEventEnvelopeHeaders(event, sdkInfo, tunnel, dsn);
  delete event.sdkProcessingMetadata;
  return createEnvelope(envelopeHeaders, [[{ type: eventType }, event]]);
}

// node_modules/@sentry/core/build/esm/utils/data-collection/filtering-snippets.js
var FILTERED_VALUE = "[Filtered]";
var SENSITIVE_KEY_SNIPPETS = [
  "auth",
  "token",
  "secret",
  "session",
  "password",
  "passwd",
  "pwd",
  "key",
  "jwt",
  "bearer",
  "sso",
  "saml",
  "csrf",
  "xsrf",
  "credentials",
  "sid",
  "identity",
  "set-cookie",
  "cookie"
];

// node_modules/@sentry/core/build/esm/utils/data-collection/filterKeyValueData.js
function isSensitiveKey(lower, denySnippets) {
  return denySnippets.some((snippet) => lower.includes(snippet));
}
function shouldFilterDataKey(key, behavior, additionalDenyTerms) {
  if (behavior === false) return true;
  const lowerKey = key.toLowerCase();
  if (isSensitiveKey(lowerKey, additionalDenyTerms != null ? [...SENSITIVE_KEY_SNIPPETS, ...additionalDenyTerms] : SENSITIVE_KEY_SNIPPETS)) return true;
  if (behavior === true) return false;
  const matchesConfiguredTerm = ("deny" in behavior ? behavior.deny : behavior.allow).some((term) => lowerKey.includes(term.toLowerCase()));
  return "deny" in behavior ? matchesConfiguredTerm : !matchesConfiguredTerm;
}
function filterKeyValueData(data, behavior, additionalDenyTerms) {
  if (behavior === false) return {};
  const result = {};
  for (const [key, value] of Object.entries(data)) result[key] = shouldFilterDataKey(key, behavior, additionalDenyTerms) ? FILTERED_VALUE : value;
  return result;
}

// node_modules/@sentry/core/build/esm/utils/syncpromise.js
var STATE_PENDING = 0;
var STATE_RESOLVED = 1;
var STATE_REJECTED = 2;
function resolvedSyncPromise(value) {
  return new SyncPromise((resolve) => {
    resolve(value);
  });
}
function rejectedSyncPromise(reason) {
  return new SyncPromise((_3, reject) => {
    reject(reason);
  });
}
var SyncPromise = class SyncPromise2 {
  constructor(executor) {
    this._state = STATE_PENDING;
    this._handlers = [];
    this._runExecutor(executor);
  }
  /** @inheritdoc */
  then(onfulfilled, onrejected) {
    return new SyncPromise2((resolve, reject) => {
      this._handlers.push([
        false,
        (result) => {
          if (!onfulfilled) resolve(result);
          else try {
            resolve(onfulfilled(result));
          } catch (e3) {
            reject(e3);
          }
        },
        (reason) => {
          if (!onrejected) reject(reason);
          else try {
            resolve(onrejected(reason));
          } catch (e3) {
            reject(e3);
          }
        }
      ]);
      this._executeHandlers();
    });
  }
  /** @inheritdoc */
  catch(onrejected) {
    return this.then((val) => val, onrejected);
  }
  /** @inheritdoc */
  finally(onfinally) {
    return new SyncPromise2((resolve, reject) => {
      let val;
      let isRejected;
      return this.then((value) => {
        isRejected = false;
        val = value;
        if (onfinally) onfinally();
      }, (reason) => {
        isRejected = true;
        val = reason;
        if (onfinally) onfinally();
      }).then(() => {
        if (isRejected) {
          reject(val);
          return;
        }
        resolve(val);
      });
    });
  }
  /** Excute the resolve/reject handlers. */
  _executeHandlers() {
    if (this._state === STATE_PENDING) return;
    const cachedHandlers = this._handlers.slice();
    this._handlers = [];
    cachedHandlers.forEach((handler) => {
      if (handler[0]) return;
      if (this._state === STATE_RESOLVED) handler[1](this._value);
      if (this._state === STATE_REJECTED) handler[2](this._value);
      handler[0] = true;
    });
  }
  /** Run the executor for the SyncPromise. */
  _runExecutor(executor) {
    const setResult = (state, value) => {
      if (this._state !== STATE_PENDING) return;
      if (isThenable(value)) {
        value.then(resolve, reject);
        return;
      }
      this._state = state;
      this._value = value;
      this._executeHandlers();
    };
    const resolve = (value) => {
      setResult(STATE_RESOLVED, value);
    };
    const reject = (reason) => {
      setResult(STATE_REJECTED, reason);
    };
    try {
      executor(resolve, reject);
    } catch (e3) {
      reject(e3);
    }
  }
};

// node_modules/@sentry/core/build/esm/eventProcessors.js
function notifyEventProcessors(processors, event, hint, index = 0, onDrop) {
  try {
    const result = _notifyEventProcessors(event, hint, processors, index, onDrop);
    return isThenable(result) ? result : resolvedSyncPromise(result);
  } catch (error2) {
    return rejectedSyncPromise(error2);
  }
}
function _notifyEventProcessors(event, hint, processors, index, onDrop) {
  const processor = processors[index];
  if (!event || !processor) return event;
  const processorName = `Event processor "${processor.id || "?"}"`;
  let callbackError = false;
  const result = safeCallback(DEBUG_BUILD ? `${processorName} threw an error, dropping event:` : "", () => processor({ ...event }, hint), () => {
    callbackError = true;
    return null;
  });
  DEBUG_BUILD && result === null && debug.log(`${processorName} dropped event`);
  if (isThenable(result)) return result.then((final) => {
    if (!final) {
      onDrop?.(callbackError ? "callback_error" : "event_processor");
      return null;
    }
    return _notifyEventProcessors(final, hint, processors, index + 1, onDrop);
  });
  if (!result) {
    onDrop?.(callbackError ? "callback_error" : "event_processor");
    return null;
  }
  return _notifyEventProcessors(result, hint, processors, index + 1, onDrop);
}

// node_modules/@sentry/core/build/esm/utils/debug-ids.js
var parsedStackResults;
var lastSentryKeysCount;
var lastNativeKeysCount;
var cachedFilenameDebugIds;
function getFilenameToDebugIdMap(stackParser) {
  const sentryDebugIdMap = GLOBAL_OBJ._sentryDebugIds;
  const nativeDebugIdMap = GLOBAL_OBJ._debugIds;
  if (!sentryDebugIdMap && !nativeDebugIdMap) return {};
  const sentryDebugIdKeys = sentryDebugIdMap ? Object.keys(sentryDebugIdMap) : [];
  const nativeDebugIdKeys = nativeDebugIdMap ? Object.keys(nativeDebugIdMap) : [];
  if (cachedFilenameDebugIds && sentryDebugIdKeys.length === lastSentryKeysCount && nativeDebugIdKeys.length === lastNativeKeysCount) return cachedFilenameDebugIds;
  lastSentryKeysCount = sentryDebugIdKeys.length;
  lastNativeKeysCount = nativeDebugIdKeys.length;
  cachedFilenameDebugIds = {};
  if (!parsedStackResults) parsedStackResults = {};
  const processDebugIds = (debugIdKeys, debugIdMap) => {
    for (const key of debugIdKeys) {
      const debugId = debugIdMap[key];
      const result = parsedStackResults?.[key];
      if (result && cachedFilenameDebugIds && debugId) {
        cachedFilenameDebugIds[result[0]] = debugId;
        if (parsedStackResults) parsedStackResults[key] = [result[0], debugId];
      } else if (debugId) {
        const parsedStack = stackParser(key);
        for (let i3 = parsedStack.length - 1; i3 >= 0; i3--) {
          const filename = parsedStack[i3]?.filename;
          if (filename && cachedFilenameDebugIds && parsedStackResults) {
            cachedFilenameDebugIds[filename] = debugId;
            parsedStackResults[key] = [filename, debugId];
            break;
          }
        }
      }
    }
  };
  if (sentryDebugIdMap) processDebugIds(sentryDebugIdKeys, sentryDebugIdMap);
  if (nativeDebugIdMap) processDebugIds(nativeDebugIdKeys, nativeDebugIdMap);
  return cachedFilenameDebugIds;
}

// node_modules/@sentry/core/build/esm/utils/eventUtils.js
function isInternalException(hint) {
  return hint.data?.__sentry__ === true;
}
function getPossibleEventMessages(event) {
  const possibleMessages = [];
  if (event.message) possibleMessages.push(event.message);
  try {
    const lastException = event.exception.values[event.exception.values.length - 1];
    if (lastException?.value) {
      possibleMessages.push(lastException.value);
      if (lastException.type) possibleMessages.push(`${lastException.type}: ${lastException.value}`);
    }
  } catch {
  }
  return possibleMessages;
}

// node_modules/@sentry/core/build/esm/utils/prepareEvent.js
function prepareEvent(options, event, hint, scope, client, isolationScope) {
  const { normalizeDepth = 3, normalizeMaxBreadth = 1e3 } = options;
  const prepared = {
    ...event,
    event_id: event.event_id || hint.event_id || uuid4(),
    timestamp: event.timestamp || dateTimestampInSeconds()
  };
  const integrations = hint.integrations || options.integrations.map((i3) => i3.name);
  applyClientOptions(prepared, options);
  applyIntegrationsMetadata(prepared, integrations);
  if (client) client.emit("applyFrameMetadata", event);
  if (event.type === void 0) applyDebugIds(prepared, options.stackParser);
  const finalScope = getFinalScope(scope, hint.captureContext);
  if (hint.mechanism) addExceptionMechanismToCapturedException(prepared, hint.mechanism);
  const clientEventProcessors = client ? client.getEventProcessors() : [];
  const data = getCombinedScopeData(isolationScope, finalScope);
  const attachments = [...hint.attachments || [], ...data.attachments];
  if (attachments.length) hint.attachments = attachments;
  applyScopeDataToEvent(prepared, data);
  const span = getActiveSpan(finalScope);
  if (span) applySpanToEvent(prepared, span);
  applyEscapedErrorSpanToEvent(prepared, hint, finalScope);
  const eventProcessors = [...clientEventProcessors, ...data.eventProcessors];
  const isTransaction = event.type === "transaction";
  const spanCountBeforeProcessing = event.spans?.length || 0;
  return (isInternalException(hint) ? resolvedSyncPromise(prepared) : notifyEventProcessors(eventProcessors, prepared, hint, 0, (reason) => {
    if (!client) return;
    client.recordDroppedEvent(reason, getDataCategoryByType(event.type));
    if (isTransaction) client.recordDroppedEvent(reason, "span", 1 + spanCountBeforeProcessing);
  })).then((evt) => {
    if (!evt) return null;
    if (isTransaction && client) {
      const droppedSpanCount = spanCountBeforeProcessing - (evt.spans?.length || 0);
      if (droppedSpanCount > 0) client.recordDroppedEvent("event_processor", "span", droppedSpanCount);
    }
    applyDebugMeta(evt);
    if (typeof normalizeDepth === "number" && normalizeDepth > 0) return normalizeEvent(evt, normalizeDepth, normalizeMaxBreadth);
    return evt;
  });
}
function applyClientOptions(event, options) {
  const { environment, release, dist, maxValueLength } = options;
  event.environment = event.environment || environment || "production";
  if (!event.release && release) event.release = release;
  if (!event.dist && dist) event.dist = dist;
  const request = event.request;
  if (request?.url && maxValueLength) request.url = truncate(request.url, maxValueLength);
  if (maxValueLength) event.exception?.values?.forEach((exception) => {
    if (exception.value) exception.value = truncate(exception.value, maxValueLength);
  });
}
function applyDebugIds(event, stackParser) {
  const filenameDebugIdMap = getFilenameToDebugIdMap(stackParser);
  event.exception?.values?.forEach((exception) => {
    exception.stacktrace?.frames?.forEach((frame) => {
      if (frame.filename) frame.debug_id = filenameDebugIdMap[frame.filename];
    });
  });
}
function applyDebugMeta(event) {
  const filenameDebugIdMap = {};
  event.exception?.values?.forEach((exception) => {
    exception.stacktrace?.frames?.forEach((frame) => {
      if (frame.debug_id) {
        if (frame.abs_path) filenameDebugIdMap[frame.abs_path] = frame.debug_id;
        else if (frame.filename) filenameDebugIdMap[frame.filename] = frame.debug_id;
        delete frame.debug_id;
      }
    });
  });
  if (Object.keys(filenameDebugIdMap).length === 0) return;
  event.debug_meta = event.debug_meta || {};
  event.debug_meta.images = event.debug_meta.images || [];
  const images = event.debug_meta.images;
  Object.entries(filenameDebugIdMap).forEach(([filename, debug_id]) => {
    images.push({
      type: "sourcemap",
      code_file: filename,
      debug_id
    });
  });
}
function applyIntegrationsMetadata(event, integrationNames) {
  if (integrationNames.length > 0) {
    event.sdk = event.sdk || {};
    event.sdk.integrations = [...event.sdk.integrations || [], ...integrationNames];
  }
}
function normalizeEvent(event, depth, maxBreadth) {
  if (!event) return null;
  const normalized = {
    ...event,
    ...event.breadcrumbs && { breadcrumbs: event.breadcrumbs.map((b3) => ({
      ...b3,
      ...b3.data && { data: normalize(b3.data, depth, maxBreadth) }
    })) },
    ...event.user && { user: normalize(event.user, depth, maxBreadth) },
    ...event.contexts && { contexts: normalize(event.contexts, depth, maxBreadth) },
    ...event.extra && { extra: normalize(event.extra, depth, maxBreadth) }
  };
  if (event.contexts?.trace && normalized.contexts) {
    normalized.contexts.trace = event.contexts.trace;
    if (event.contexts.trace.data) normalized.contexts.trace.data = normalize(event.contexts.trace.data, depth, maxBreadth);
  }
  if (event.spans) normalized.spans = event.spans.map((span) => {
    return {
      ...span,
      ...span.data && { data: normalize(span.data, depth, maxBreadth) }
    };
  });
  if (event.contexts?.flags && normalized.contexts) normalized.contexts.flags = normalize(event.contexts.flags, 3, maxBreadth);
  return normalized;
}
function getFinalScope(scope, captureContext) {
  if (!captureContext) return scope;
  const finalScope = scope ? scope.clone() : new Scope();
  finalScope.update(captureContext);
  return finalScope;
}
function parseEventHintOrCaptureContext(hint) {
  if (!hint) return;
  if (hintIsScopeOrFunction(hint)) return { captureContext: hint };
  if (hintIsScopeContext(hint)) return { captureContext: hint };
  return hint;
}
function hintIsScopeOrFunction(hint) {
  return hint instanceof Scope || typeof hint === "function";
}
var captureContextKeys = [
  "user",
  "level",
  "extra",
  "contexts",
  "tags",
  "fingerprint",
  "propagationContext"
];
function hintIsScopeContext(hint) {
  return Object.keys(hint).some((key) => captureContextKeys.includes(key));
}

// node_modules/@sentry/core/build/esm/exports.js
function captureException(exception, hint) {
  return getCurrentScope().captureException(exception, parseEventHintOrCaptureContext(hint));
}
function captureEvent(event, hint) {
  return getCurrentScope().captureEvent(event, hint);
}
function setContext(name, context) {
  getIsolationScope().setContext(name, context);
}
function isEnabled2() {
  const client = getClient();
  return client?.getOptions().enabled !== false && !!client?.getTransport();
}
function addEventProcessor(callback) {
  getIsolationScope().addEventProcessor(callback);
}
function startSession(context) {
  const isolationScope = getIsolationScope();
  const { user } = getCombinedScopeData(isolationScope, getCurrentScope());
  let userAgent = GLOBAL_OBJ.navigator?.userAgent;
  if (userAgent) {
    const headerCollection = getClient()?.getDataCollectionOptions().httpHeaders.request ?? true;
    userAgent = filterKeyValueData({ "User-Agent": userAgent }, headerCollection)["User-Agent"];
  }
  const session = makeSession({
    user,
    userAgent,
    ...context
  });
  const currentSession = isolationScope.getSession();
  if (currentSession?.status === "ok") updateSession(currentSession, { status: "exited" });
  endSession();
  isolationScope.setSession(session);
  return session;
}
function endSession() {
  const isolationScope = getIsolationScope();
  const session = getCurrentScope().getSession() || isolationScope.getSession();
  if (session) closeSession(session);
  _sendSessionUpdate();
  isolationScope.setSession();
}
function _sendSessionUpdate() {
  const isolationScope = getIsolationScope();
  const client = getClient();
  const session = isolationScope.getSession();
  if (session && client) client.captureSession(session);
}
function captureSession(end = false) {
  if (end) {
    endSession();
    return;
  }
  _sendSessionUpdate();
}

// node_modules/@sentry/core/build/esm/api.js
function getBaseApiEndpoint(dsn) {
  const protocol = dsn.protocol ? `${dsn.protocol}:` : "";
  const port = dsn.port ? `:${dsn.port}` : "";
  return `${protocol}//${dsn.host}${port}${dsn.path ? `/${dsn.path}` : ""}/api/`;
}
function _getIngestEndpoint(dsn) {
  return `${getBaseApiEndpoint(dsn)}${dsn.projectId}/envelope/`;
}
function _encodedAuth(dsn, sdkInfo) {
  const params = { sentry_version: "7" };
  if (dsn.publicKey) params.sentry_key = dsn.publicKey;
  if (sdkInfo) params.sentry_client = `${sdkInfo.name}/${sdkInfo.version}`;
  return new URLSearchParams(params).toString();
}
function getEnvelopeEndpointWithUrlEncodedAuth(dsn, tunnel, sdkInfo) {
  return tunnel ? tunnel : `${_getIngestEndpoint(dsn)}?${_encodedAuth(dsn, sdkInfo)}`;
}
function getReportDialogEndpoint(dsnLike, dialogOptions) {
  const dsn = makeDsn(dsnLike);
  if (!dsn) return "";
  const endpoint = `${getBaseApiEndpoint(dsn)}embed/error-page/`;
  let encodedOptions = `dsn=${dsnToString(dsn)}`;
  for (const key in dialogOptions) {
    if (key === "dsn") continue;
    if (key === "onClose" || key === "onError") continue;
    if (key === "user") {
      const user = dialogOptions.user;
      if (!user) continue;
      if (user.name) encodedOptions += `&name=${encodeURIComponent(user.name)}`;
      if (user.email) encodedOptions += `&email=${encodeURIComponent(user.email)}`;
    } else encodedOptions += `&${encodeURIComponent(key)}=${encodeURIComponent(dialogOptions[key])}`;
  }
  return `${endpoint}?${encodedOptions}`;
}

// node_modules/@sentry/core/build/esm/tracing/spans/extractGenAiSpans.js
function extractGenAiSpansFromEvent(event, client) {
  if (event.type !== "transaction" || !event.spans?.length || !event.sdkProcessingMetadata?.hasGenAiSpans || hasSpanStreamingEnabled(client)) return;
  const genAiSpans = [];
  const remainingSpans = [];
  for (const span of event.spans) if (span.op?.startsWith("gen_ai.")) genAiSpans.push(spanJsonToSerializedStreamedSpan(span));
  else remainingSpans.push(span);
  if (genAiSpans.length === 0) return;
  event.spans = remainingSpans;
  return createSpanContainerItem(genAiSpans, client);
}

// node_modules/@sentry/core/build/esm/utils/promisebuffer.js
var SENTRY_BUFFER_FULL_ERROR = /* @__PURE__ */ Symbol.for("SentryBufferFullError");
function makePromiseBuffer(limit = 100) {
  const buffer = /* @__PURE__ */ new Set();
  function isReady() {
    return buffer.size < limit;
  }
  function remove(task) {
    buffer.delete(task);
  }
  function add(taskProducer) {
    if (!isReady()) return rejectedSyncPromise(SENTRY_BUFFER_FULL_ERROR);
    const task = taskProducer();
    buffer.add(task);
    task.then(() => remove(task), () => remove(task));
    return task;
  }
  function drain(timeout) {
    if (!buffer.size) return resolvedSyncPromise(true);
    const drainPromise = Promise.allSettled(Array.from(buffer)).then(() => true);
    if (!timeout) return drainPromise;
    const promises = [drainPromise, new Promise((resolve) => safeUnref(setTimeout(() => resolve(false), timeout)))];
    return Promise.race(promises);
  }
  return {
    get $() {
      return Array.from(buffer);
    },
    add,
    drain
  };
}

// node_modules/@sentry/core/build/esm/utils/ratelimit.js
var DEFAULT_RETRY_AFTER = 6e4;
function parseRetryAfterHeader(header, now = safeDateNow()) {
  const headerDelay = parseInt(`${header}`, 10);
  if (!isNaN(headerDelay)) return headerDelay * 1e3;
  const headerDate = Date.parse(`${header}`);
  if (!isNaN(headerDate)) return headerDate - now;
  return DEFAULT_RETRY_AFTER;
}
function disabledUntil(limits, dataCategory) {
  return limits[dataCategory] || limits.all || 0;
}
function isRateLimited(limits, dataCategory, now = safeDateNow()) {
  return disabledUntil(limits, dataCategory) > now;
}
function updateRateLimits(limits, response, now = safeDateNow()) {
  const updatedRateLimits = { ...limits };
  forEachRateLimit(response, now, (category, until) => {
    updatedRateLimits[category] = Math.max(updatedRateLimits[category] || 0, until);
  });
  return updatedRateLimits;
}
function forEachRateLimit({ statusCode, headers }, now, extendRateLimit) {
  const rateLimitHeader = headers?.["x-sentry-rate-limits"];
  const retryAfterHeader = headers?.["retry-after"];
  if (rateLimitHeader)
    for (const limit of rateLimitHeader.trim().split(",")) {
      const [retryAfter, categories, , , namespaces] = limit.split(":", 5);
      const headerDelay = parseInt(retryAfter, 10);
      const delay = (!isNaN(headerDelay) ? headerDelay : 60) * 1e3;
      if (!categories) extendRateLimit("all", now + delay);
      else for (const category of categories.split(";")) if (category === "metric_bucket") {
        if (!namespaces || namespaces.split(";").includes("custom")) extendRateLimit(category, now + delay);
      } else extendRateLimit(category, now + delay);
    }
  else if (retryAfterHeader) extendRateLimit("all", now + parseRetryAfterHeader(retryAfterHeader, now));
  else if (statusCode === 429) extendRateLimit("all", now + 6e4);
}

// node_modules/@sentry/core/build/esm/transports/base.js
function createTransport(options, makeRequest, buffer = makePromiseBuffer(options.bufferSize || 64)) {
  let rateLimits = {};
  const flush2 = (timeout) => buffer.drain(timeout);
  function recordItemLoss(reason, [headers, payload], type) {
    const dataCategory = envelopeItemTypeToDataCategory(type);
    if (type === "transaction") options.recordDroppedEvent(reason, "span", (payload.spans?.length ?? 0) + 1);
    options.recordDroppedEvent(reason, dataCategory, typeof headers.item_count === "number" ? headers.item_count : 1);
  }
  function send(envelope) {
    const filteredEnvelopeItems = [];
    forEachEnvelopeItem(envelope, (item, type) => {
      if (isRateLimited(rateLimits, envelopeItemTypeToDataCategory(type))) recordItemLoss("ratelimit_backoff", item, type);
      else filteredEnvelopeItems.push(item);
    });
    if (filteredEnvelopeItems.length === 0) return Promise.resolve({});
    const filteredEnvelope = createEnvelope(envelope[0], filteredEnvelopeItems);
    const recordEnvelopeLoss = (reason) => {
      if (envelopeContainsItemType(filteredEnvelope, ["client_report"])) {
        DEBUG_BUILD && debug.warn(`Dropping client report. Will not send outcomes (reason: ${reason}).`);
        return;
      }
      forEachEnvelopeItem(filteredEnvelope, (item, type) => {
        recordItemLoss(reason, item, type);
      });
    };
    const requestTask = () => makeRequest({ body: serializeEnvelope(filteredEnvelope) }).then((response) => {
      if (response.statusCode === 413) {
        DEBUG_BUILD && debug.error("Sentry responded with status code 413. Envelope was discarded due to exceeding size limits.");
        recordEnvelopeLoss("send_error");
        return response;
      }
      if (DEBUG_BUILD && response.statusCode !== void 0 && (response.statusCode < 200 || response.statusCode >= 300)) debug.warn(`Sentry responded with status code ${response.statusCode} to sent event.`);
      rateLimits = updateRateLimits(rateLimits, response);
      return response;
    }, (error2) => {
      recordEnvelopeLoss("network_error");
      DEBUG_BUILD && debug.error("Encountered error running transport request:", error2);
      throw error2;
    });
    return buffer.add(requestTask).then((result) => result, (error2) => {
      if (error2 === SENTRY_BUFFER_FULL_ERROR) {
        DEBUG_BUILD && debug.error("Skipped sending event because buffer is full.");
        recordEnvelopeLoss("queue_overflow");
        return Promise.resolve({});
      } else throw error2;
    });
  }
  return {
    send,
    flush: flush2
  };
}

// node_modules/@sentry/core/build/esm/utils/clientreport.js
function createClientReportEnvelope(discarded_events, dsn, timestamp) {
  const clientReportItem = [{ type: "client_report" }, {
    timestamp: timestamp || dateTimestampInSeconds(),
    discarded_events
  }];
  return createEnvelope(dsn ? { dsn } : {}, [clientReportItem]);
}

// node_modules/@sentry/core/build/esm/utils/transactionEvent.js
function convertTransactionEventToSpanJson(event) {
  const { trace_id, parent_span_id, span_id, status, origin, data, op, links } = event.contexts?.trace ?? {};
  return {
    data: data ?? {},
    description: event.transaction,
    op,
    parent_span_id,
    span_id: span_id ?? "",
    start_timestamp: event.start_timestamp ?? 0,
    status: status ?? "ok",
    timestamp: event.timestamp,
    trace_id: trace_id ?? "",
    origin,
    links,
    profile_id: data?.[Xb],
    exclusive_time: data?.[_b],
    measurements: event.measurements,
    is_segment: true
  };
}
function convertSpanJsonToTransactionEvent(span) {
  return {
    type: "transaction",
    timestamp: span.timestamp,
    start_timestamp: span.start_timestamp,
    transaction: span.description,
    contexts: { trace: {
      trace_id: span.trace_id,
      span_id: span.span_id,
      parent_span_id: span.parent_span_id,
      op: span.op,
      status: span.status,
      origin: span.origin,
      links: span.links,
      data: {
        ...span.data,
        ...span.profile_id && { [Xb]: span.profile_id },
        ...span.exclusive_time && { [_b]: span.exclusive_time }
      }
    } },
    measurements: span.measurements
  };
}

// node_modules/@sentry/core/build/esm/utils/warnAboutIgnoredTransactionOptions.js
function maybeWarnAboutIgnoredTransactionOptions(options) {
  if (options.traceLifecycle !== "stream" || !(options.beforeSendTransaction || options.ignoreTransactions?.length)) return;
  consoleSandbox(() => {
    console.warn("[Sentry] `beforeSendTransaction` and `ignoreTransactions` are ignored with `traceLifecycle: 'stream'` (enabled by default). Use `beforeSendSpan` and `ignoreSpans` instead, or set `traceLifecycle: 'static'`.");
  });
}

// node_modules/@sentry/core/build/esm/utils/data-collection/resolveDataCollectionOptions.js
var DEFAULTS = {
  userInfo: true,
  cookies: true,
  httpHeaders: {
    request: true,
    response: true
  },
  httpBodies: [
    "incomingRequest",
    "outgoingRequest",
    "incomingResponse",
    "outgoingResponse"
  ],
  urlQueryParams: true,
  graphQL: {
    document: true,
    variables: true
  },
  genAI: {
    inputs: true,
    outputs: true
  },
  mcp: {
    inputs: true,
    outputs: true
  },
  databaseQueryData: true,
  queues: true,
  stackFrameVariables: true,
  frameContextLines: 5
};
function isCollectBehavior(value) {
  return typeof value === "boolean" || "allow" in value || "deny" in value;
}
function resolveHttpHeaders(httpHeaders) {
  if (httpHeaders === void 0) return { ...DEFAULTS.httpHeaders };
  if (isCollectBehavior(httpHeaders)) return {
    request: httpHeaders,
    response: httpHeaders
  };
  return {
    request: httpHeaders.request ?? DEFAULTS.httpHeaders.request,
    response: httpHeaders.response ?? DEFAULTS.httpHeaders.response
  };
}
function resolveDataCollectionOptions(options) {
  const dc = options.dataCollection ?? {};
  return {
    userInfo: dc.userInfo ?? DEFAULTS.userInfo,
    cookies: dc.cookies ?? DEFAULTS.cookies,
    httpHeaders: resolveHttpHeaders(dc.httpHeaders),
    httpBodies: dc.httpBodies ?? DEFAULTS.httpBodies,
    urlQueryParams: dc.urlQueryParams ?? DEFAULTS.urlQueryParams,
    graphQL: {
      document: dc.graphQL?.document ?? DEFAULTS.graphQL.document,
      variables: dc.graphQL?.variables ?? DEFAULTS.graphQL.variables
    },
    genAI: {
      inputs: dc.genAI?.inputs ?? DEFAULTS.genAI.inputs,
      outputs: dc.genAI?.outputs ?? DEFAULTS.genAI.outputs
    },
    mcp: {
      inputs: dc.mcp?.inputs ?? DEFAULTS.mcp.inputs,
      outputs: dc.mcp?.outputs ?? DEFAULTS.mcp.outputs
    },
    databaseQueryData: dc.databaseQueryData ?? DEFAULTS.databaseQueryData,
    queues: dc.queues ?? DEFAULTS.queues,
    stackFrameVariables: dc.stackFrameVariables ?? DEFAULTS.stackFrameVariables,
    frameContextLines: dc.frameContextLines ?? DEFAULTS.frameContextLines
  };
}

// node_modules/@sentry/core/build/esm/client.js
var ALREADY_SEEN_ERROR = "Not capturing exception because it's already been captured.";
var MISSING_RELEASE_FOR_SESSION_ERROR = "Discarded session because of missing or non-string release";
var INTERNAL_ERROR_SYMBOL = /* @__PURE__ */ Symbol.for("SentryInternalError");
var DO_NOT_SEND_EVENT_SYMBOL = /* @__PURE__ */ Symbol.for("SentryDoNotSendEventError");
var CLOSED_CLIENT_SYMBOL = /* @__PURE__ */ Symbol.for("SentryClosedClient");
function isClientClosed(client) {
  return CLOSED_CLIENT_SYMBOL in client;
}
function _makeInternalError(message) {
  return {
    message,
    [INTERNAL_ERROR_SYMBOL]: true
  };
}
function _makeDoNotSendEventError(message) {
  return {
    message,
    [DO_NOT_SEND_EVENT_SYMBOL]: true
  };
}
function _makeSampledOutError(sampleRate) {
  return _makeDoNotSendEventError(`Discarding event because it's not included in the random sample (sampling rate = ${sampleRate})`);
}
function _isInternalError(error2) {
  return isObjectLike(error2) && INTERNAL_ERROR_SYMBOL in error2;
}
function _isDoNotSendEventError(error2) {
  return isObjectLike(error2) && DO_NOT_SEND_EVENT_SYMBOL in error2;
}
var Client = class {
  /**
  * Initializes this client instance.
  *
  * @param options Options for the client.
  */
  constructor(options) {
    this._options = {
      attachStacktrace: true,
      ...options,
      traceLifecycle: options.traceLifecycle === "static" ? "static" : "stream"
    };
    this._integrations = {};
    this._numProcessing = 0;
    this._outcomes = {};
    this._hooks = {};
    this._eventProcessors = [];
    this._promiseBuffer = makePromiseBuffer(options.transportOptions?.bufferSize ?? 64);
    this._dataCollection = resolveDataCollectionOptions(options);
    this._unhandledSessionStatus = "crashed";
    this._attachStacktraceIsDefault = options.attachStacktrace === void 0;
    if (options.dsn) this._dsn = makeDsn(options.dsn);
    else DEBUG_BUILD && debug.warn("No DSN provided, client will not send events.");
    const { beforeSendSpan, traceLifecycle } = this._options;
    if (DEBUG_BUILD && beforeSendSpan && isStaticBeforeSendSpanCallback(beforeSendSpan) !== (traceLifecycle === "static")) consoleSandbox(() => {
      console.warn(`Ignoring \`beforeSendSpan\`: ${traceLifecycle === "static" ? "wrap it with" : "remove"} \`Sentry.withStaticSpan\` to use it with \`traceLifecycle: "${traceLifecycle}"\`.`);
    });
    if (this._dsn) {
      const url = getEnvelopeEndpointWithUrlEncodedAuth(this._dsn, options.tunnel, options._metadata ? options._metadata.sdk : void 0);
      this._transport = safeCallback(DEBUG_BUILD ? "Failed to create the transport, client will not send events:" : "", () => options.transport({
        tunnel: this._options.tunnel,
        recordDroppedEvent: this.recordDroppedEvent.bind(this),
        ...options.transportOptions,
        url
      }), () => void 0);
    }
  }
  /**
  * Captures an exception event and sends it to Sentry.
  *
  * Unlike `captureException` exported from every SDK, this method requires that you pass it the current scope.
  */
  captureException(exception, hint, scope) {
    const eventId = uuid4();
    if (checkOrSetAlreadyCaught(exception)) {
      DEBUG_BUILD && debug.log(ALREADY_SEEN_ERROR);
      return eventId;
    }
    const hintWithEventId = {
      event_id: eventId,
      ...hint
    };
    this._process(() => this.eventFromException(exception, hintWithEventId).then((event) => this._captureEvent(event, hintWithEventId, scope)).then((res) => res), "error");
    return hintWithEventId.event_id;
  }
  /**
  * Captures a message event and sends it to Sentry.
  *
  * Unlike `captureMessage` exported from every SDK, this method requires that you pass it the current scope.
  */
  captureMessage(message, level, hint, currentScope) {
    const hintWithEventId = {
      event_id: uuid4(),
      ...hint
    };
    const eventMessage = isParameterizedString(message) ? message : String(message);
    const isMessage = isPrimitive(message);
    const promisedEvent = isMessage ? this.eventFromMessage(eventMessage, level, hintWithEventId).then((event) => {
      if (event.exception && this._attachStacktraceIsDefault) event.sdkProcessingMetadata = {
        ...event.sdkProcessingMetadata,
        hasDefaultSyntheticStacktrace: true
      };
      return event;
    }) : this.eventFromException(message, hintWithEventId);
    this._process(() => promisedEvent.then((event) => this._captureEvent(event, hintWithEventId, currentScope)), isMessage ? "unknown" : "error");
    return hintWithEventId.event_id;
  }
  /**
  * Captures a manually created event and sends it to Sentry.
  *
  * Unlike `captureEvent` exported from every SDK, this method requires that you pass it the current scope.
  */
  captureEvent(event, hint, currentScope) {
    const eventId = uuid4();
    if (hint?.originalException && checkOrSetAlreadyCaught(hint.originalException)) {
      DEBUG_BUILD && debug.log(ALREADY_SEEN_ERROR);
      return eventId;
    }
    const hintWithEventId = {
      event_id: eventId,
      ...hint
    };
    const sdkProcessingMetadata = event.sdkProcessingMetadata || {};
    const capturedSpanScope = sdkProcessingMetadata.capturedSpanScope;
    const capturedSpanIsolationScope = sdkProcessingMetadata.capturedSpanIsolationScope;
    const dataCategory = getDataCategoryByType(event.type);
    this._process(() => this._captureEvent(event, hintWithEventId, capturedSpanScope || currentScope, capturedSpanIsolationScope), dataCategory);
    return hintWithEventId.event_id;
  }
  /**
  * Captures a session.
  */
  captureSession(session) {
    this.sendSession(session);
    updateSession(session, { init: false });
  }
  /**
  * Get the current Dsn.
  */
  getDsn() {
    return this._dsn;
  }
  /**
  * Get the current options.
  */
  getOptions() {
    return this._options;
  }
  /**
  * Get the resolved data collection configuration.
  */
  getDataCollectionOptions() {
    return this._dataCollection;
  }
  /**
  * Get the SDK metadata.
  * @see SdkMetadata
  */
  getSdkMetadata() {
    return this._options._metadata;
  }
  /**
  * Returns the transport that is used by the client.
  * Please note that the transport gets lazy initialized so it will only be there once the first event has been sent.
  */
  getTransport() {
    return this._transport;
  }
  /**
  * Wait for all events to be sent or the timeout to expire, whichever comes first.
  *
  * @param timeout Maximum time in ms the client should wait for events to be flushed. Omitting this parameter will
  *   cause the client to wait until all events are sent before resolving the promise.
  * @returns A promise that will resolve with `true` if all events are sent before the timeout, or `false` if there are
  * still events in the queue when the timeout is reached.
  */
  async flush(timeout) {
    const transport = this._transport;
    this.emit("flush");
    if (!transport) return true;
    const clientFinished = await this._isClientDoneProcessing(timeout);
    if (this._options.sendClientReports) this._flushOutcomes();
    const transportFlushed = await transport.flush(timeout);
    return clientFinished && transportFlushed;
  }
  /**
  * Flush the event queue and set the client to `enabled = false`. See {@link Client.flush}.
  *
  * @param {number} timeout Maximum time in ms the client should wait before shutting down. Omitting this parameter will cause
  *   the client to wait until all events are sent before disabling itself.
  * @returns {Promise<boolean>} A promise which resolves to `true` if the flush completes successfully before the timeout, or `false` if
  * it doesn't.
  */
  async close(timeout) {
    Object.defineProperty(this, CLOSED_CLIENT_SYMBOL, { value: true });
    const result = await this.flush(timeout);
    this.getOptions().enabled = false;
    this.emit("close");
    return result;
  }
  /**
  * Get all installed event processors.
  */
  getEventProcessors() {
    return this._eventProcessors;
  }
  /**
  * Adds an event processor that applies to any event processed by this client.
  */
  addEventProcessor(eventProcessor) {
    this._eventProcessors.push(eventProcessor);
  }
  /**
  * Initialize this client.
  * Call this after the client was set on a scope.
  */
  init() {
    if (this._isEnabled() || this._options.integrations.some(({ name }) => name.startsWith("Spotlight"))) {
      this._setupIntegrations();
      maybeWarnAboutIgnoredTransactionOptions(this._options);
    }
  }
  /**
  * Gets an installed integration by its name.
  *
  * @returns {Integration|undefined} The installed integration or `undefined` if no integration with that `name` was installed.
  */
  getIntegrationByName(integrationName) {
    return this._integrations[integrationName];
  }
  /**
  * Returns the names of all installed integrations.
  */
  getIntegrationNames() {
    return Object.keys(this._integrations);
  }
  /**
  * Add an integration to the client.
  * This can be used to e.g. lazy load integrations.
  * In most cases, this should not be necessary,
  * and you're better off just passing the integrations via `integrations: []` at initialization time.
  * However, if you find the need to conditionally load & add an integration, you can use `addIntegration` to do so.
  */
  addIntegration(integration) {
    const isAlreadyInstalled = this._integrations[integration.name];
    if (!isAlreadyInstalled && integration.beforeSetup) integration.beforeSetup(this);
    setupIntegration(this, integration, this._integrations);
    if (!isAlreadyInstalled) afterSetupIntegrations(this, [integration]);
  }
  /**
  * Send a fully prepared event to Sentry.
  */
  sendEvent(event, hint = {}) {
    this.emit("beforeSendEvent", event, hint);
    const genAiSpanItem = extractGenAiSpansFromEvent(event, this);
    let env = createEventEnvelope(event, this._dsn, this._options._metadata, this._options.tunnel);
    if (!isInternalException(hint)) for (const attachment of hint.attachments || []) env = addItemToEnvelope(env, createAttachmentEnvelopeItem(attachment));
    if (genAiSpanItem) env = addItemToEnvelope(env, genAiSpanItem);
    this.sendEnvelope(env).then((sendResponse) => this.emit("afterSendEvent", event, sendResponse));
  }
  /**
  * Send a session or session aggregrates to Sentry.
  */
  sendSession(session) {
    const { release: clientReleaseOption, environment: clientEnvironmentOption = DEFAULT_ENVIRONMENT } = this._options;
    if ("aggregates" in session) {
      const sessionAttrs = session.attrs || {};
      if (!sessionAttrs.release && !clientReleaseOption) {
        DEBUG_BUILD && debug.warn(MISSING_RELEASE_FOR_SESSION_ERROR);
        return;
      }
      sessionAttrs.release = sessionAttrs.release || clientReleaseOption;
      sessionAttrs.environment = sessionAttrs.environment || clientEnvironmentOption;
      session.attrs = sessionAttrs;
    } else {
      if (!session.release && !clientReleaseOption) {
        DEBUG_BUILD && debug.warn(MISSING_RELEASE_FOR_SESSION_ERROR);
        return;
      }
      session.release = session.release || clientReleaseOption;
      session.environment = session.environment || clientEnvironmentOption;
    }
    this.emit("beforeSendSession", session);
    const env = createSessionEnvelope(session, this._dsn, this._options._metadata, this._options.tunnel);
    this.sendEnvelope(env);
  }
  /**
  * Record on the client that an event got dropped (ie, an event that will not be sent to Sentry).
  */
  recordDroppedEvent(reason, category, count = 1) {
    if (this._options.sendClientReports) {
      const key = `${reason}:${category}`;
      DEBUG_BUILD && debug.log(`Recording outcome: "${key}"${count > 1 ? ` (${count} times)` : ""}`);
      this._outcomes[key] = (this._outcomes[key] || 0) + count;
    }
  }
  /**
  * Register a hook on this client.
  */
  on(hook, callback) {
    const hookCallbacks = this._hooks[hook] = this._hooks[hook] || /* @__PURE__ */ new Set();
    const uniqueCallback = (...args) => callback(...args);
    hookCallbacks.add(uniqueCallback);
    return () => {
      hookCallbacks.delete(uniqueCallback);
    };
  }
  /**
  * Emit a hook that was previously registered via `on()`.
  */
  emit(hook, ...rest) {
    const callbacks = this._hooks[hook];
    if (callbacks) callbacks.forEach((callback) => callback(...rest));
  }
  /**
  * Send an envelope to Sentry.
  */
  async sendEnvelope(envelope) {
    this.emit("beforeEnvelope", envelope);
    if (this._isEnabled() && this._transport) try {
      const result = await this._transport.send(envelope);
      this.emit("afterEnvelope", envelope);
      return result;
    } catch (reason) {
      DEBUG_BUILD && debug.error("Error while sending envelope:", reason);
      return {};
    }
    DEBUG_BUILD && debug.error("Transport disabled");
    return {};
  }
  /**
  * Register a cleanup function to be called when the client is disposed.
  * This is useful for integrations that need to clean up global state.
  *
  * NOTE: This is a no-op in the base `Client` class. Subclasses like `ServerRuntimeClient`
  * override this method to actually register and execute cleanup callbacks.
  */
  registerCleanup(callback) {
  }
  /**
  * Disposes of the client and releases all resources.
  *
  * Subclasses should override this method to clean up their own resources, including invoking
  * any callbacks registered via {@link Client.registerCleanup}. The base implementation is a
  * no-op and does NOT execute registered cleanup callbacks.
  *
  * After calling dispose(), the client should not be used anymore.
  */
  dispose() {
  }
  /** Setup integrations for this client. */
  _setupIntegrations() {
    const { integrations } = this._options;
    this._integrations = setupIntegrations(this, integrations);
    afterSetupIntegrations(this, integrations);
  }
  /**
  * Updates the sessions that an error counts towards. Runs after event processors and `beforeSend` kept the error,
  * also when sampling drops it: sampling only saves quota, so the error must still count.
  */
  _updateSessions(event, currentScope, isolationScope) {
    const session = currentScope.getSession() || isolationScope.getSession();
    if (session) this._updateSessionFromEvent(session, event);
  }
  /**
  * Whether an error can still change a session that {@link Client._updateSessions} updates.
  *
  * Event processing can still make the error fatal (e.g. the scope level), so any error can change an `ok` session.
  */
  _canErrorChangeSessions(_event, _hint, currentScope, isolationScope) {
    return (currentScope.getSession() || isolationScope.getSession())?.status === "ok";
  }
  /**
  * Counts a sampled-out error in sessions if the filters keep it, because sampling only saves quota.
  * Records the outcome of the error.
  */
  _countSampledOutError(event, hint, currentScope, isolationScope) {
    if (!this._canErrorChangeSessions(event, hint, currentScope, isolationScope)) {
      this.recordDroppedEvent("sample_rate", "error");
      return resolvedSyncPromise();
    }
    return this._applyFilters(event, hint, currentScope, isolationScope).then((processedEvent) => {
      this._updateSessions(processedEvent, currentScope, isolationScope);
      this.recordDroppedEvent("sample_rate", "error");
    });
  }
  /** Updates existing session based on the provided event */
  _updateSessionFromEvent(session, event) {
    let unhandled = event.level === "fatal";
    let errored = false;
    const exceptions = event.exception?.values;
    if (exceptions) {
      errored = true;
      unhandled = false;
      for (const ex of exceptions) if (ex.mechanism?.handled === false) {
        unhandled = true;
        break;
      }
    }
    const sessionNonTerminal = session.status === "ok";
    if (sessionNonTerminal && session.errors === 0 || sessionNonTerminal && unhandled) {
      updateSession(session, {
        ...unhandled && { status: this._unhandledSessionStatus },
        errors: session.errors || Number(errored || unhandled)
      });
      this.captureSession(session);
    }
  }
  /**
  * Determine if the client is finished processing. Returns a promise because it will wait `timeout` ms before saying
  * "no" (resolving to `false`) in order to give the client a chance to potentially finish first.
  *
  * @param timeout The time, in ms, after which to resolve to `false` if the client is still busy. Passing `0` (or not
  * passing anything) will make the promise wait as long as it takes for processing to finish before resolving to
  * `true`.
  * @returns A promise which will resolve to `true` if processing is already done or finishes before the timeout, and
  * `false` otherwise
  */
  async _isClientDoneProcessing(timeout) {
    let ticked = 0;
    while (!timeout || ticked < timeout) {
      await new Promise((resolve) => setTimeout(resolve, 1));
      if (!this._numProcessing) return true;
      ticked++;
    }
    return false;
  }
  /** Determines whether this SDK is enabled and a transport is present. */
  _isEnabled() {
    return this.getOptions().enabled !== false && this._transport !== void 0;
  }
  /**
  * Adds common information to events.
  *
  * The information includes release and environment from `options`,
  * breadcrumbs and context (extra, tags and user) from the scope.
  *
  * Information that is already present in the event is never overwritten. For
  * nested objects, such as the context, keys are merged.
  *
  * @param event The original event.
  * @param hint May contain additional information about the original exception.
  * @param currentScope A scope containing event metadata.
  * @returns A new event with more information.
  */
  _prepareEvent(event, hint, currentScope, isolationScope) {
    const options = this.getOptions();
    const integrations = this.getIntegrationNames();
    if (!hint.integrations && integrations.length) hint.integrations = integrations;
    this.emit("preprocessEvent", event, hint);
    if (!event.type) isolationScope.setLastEventId(event.event_id || hint.event_id);
    return prepareEvent(options, event, hint, currentScope, this, isolationScope).then((evt) => {
      if (evt === null) return evt;
      this.emit("postprocessEvent", evt, hint);
      evt.contexts = {
        trace: {
          ...evt.contexts?.trace,
          ...getTraceContextFromScope(currentScope)
        },
        ...evt.contexts
      };
      evt.sdkProcessingMetadata = {
        dynamicSamplingContext: getDynamicSamplingContextFromScope(this, currentScope),
        ...evt.sdkProcessingMetadata
      };
      return evt;
    });
  }
  /**
  * Processes the event and logs an error in case of rejection
  * @param event
  * @param hint
  * @param scope
  */
  _captureEvent(event, hint = {}, currentScope = getCurrentScope(), isolationScope = getIsolationScope()) {
    if (DEBUG_BUILD && isErrorEvent2(event)) debug.log(`Captured error event \`${getPossibleEventMessages(event)[0] || "<unknown>"}\``);
    return this._processEvent(event, hint, currentScope, isolationScope).then((finalEvent) => {
      return finalEvent.event_id;
    }, (reason) => {
      if (DEBUG_BUILD) {
        if (_isDoNotSendEventError(reason)) debug.log(reason.message);
        else if (_isInternalError(reason)) debug.warn(reason.message);
        else debug.warn(reason);
      }
    });
  }
  /**
  * Processes an event (either error or message) and sends it to Sentry.
  *
  * This also adds breadcrumbs and context information to the event. However,
  * platform specific meta data (such as the User's IP address) must be added
  * by the SDK implementor.
  *
  *
  * @param event The event to send to Sentry.
  * @param hint May contain additional information about the original exception.
  * @param currentScope A scope containing event metadata.
  * @returns A SyncPromise that resolves with the event or rejects in case event was/will not be send.
  */
  _processEvent(event, hint, currentScope, isolationScope) {
    const { sampleRate } = this.getOptions();
    return (rollSampleRate(event, sampleRate) ? this._countSampledOutError(event, hint, currentScope, isolationScope).then(() => {
      throw _makeSampledOutError(sampleRate);
    }) : this._applyFilters(event, hint, currentScope, isolationScope).then((processedEvent) => {
      if (isErrorEvent2(event)) this._updateSessions(processedEvent, currentScope, isolationScope);
      this.sendEvent(processedEvent, hint);
      return processedEvent;
    })).then(null, (reason) => {
      if (_isDoNotSendEventError(reason) || _isInternalError(reason)) throw reason;
      this.captureException(reason, {
        mechanism: {
          handled: false,
          type: "internal"
        },
        data: { __sentry__: true },
        originalException: reason
      });
      throw _makeInternalError(`Event processing pipeline threw an error, original event will not be sent. Details have been sent as a new event.
Reason: ${reason}`);
    });
  }
  /**
  * Runs the event processors and the matching `beforeSend*` callback, and records an outcome when one of them drops
  * the event.
  *
  * @returns A SyncPromise that resolves with the processed event, or rejects when the event is dropped.
  */
  _applyFilters(event, hint, currentScope, isolationScope) {
    const options = this.getOptions();
    const isTransaction = isTransactionEvent(event);
    const beforeSendLabel = `before send for type \`${event.type || "error"}\``;
    const dataCategory = getDataCategoryByType(event.type);
    let beforeSendDropReason = "before_send";
    let ignoredSpanCount = 0;
    let preparedSpanCount = 0;
    return this._prepareEvent(event, hint, currentScope, isolationScope).then((prepared) => {
      if (prepared === null) throw _makeDoNotSendEventError("An event processor returned `null`, will not send event.");
      preparedSpanCount = prepared.spans?.length || 0;
      if (isInternalException(hint)) return prepared;
      return processBeforeSend(options, prepared, hint, (reason) => {
        beforeSendDropReason = reason;
      }, (count) => {
        ignoredSpanCount = count;
      });
    }).then((processedEvent) => {
      if (ignoredSpanCount) this.recordDroppedEvent("ignored", "span", ignoredSpanCount);
      if (!isPlainObject(processedEvent) || processedEvent === null) {
        this.recordDroppedEvent(beforeSendDropReason, dataCategory);
        if (isTransaction) this.recordDroppedEvent(beforeSendDropReason, "span", 1 + preparedSpanCount - ignoredSpanCount);
        if (processedEvent !== null) throw _makeInternalError(`${beforeSendLabel} must return \`null\` or a valid event.`);
        throw _makeDoNotSendEventError(`${beforeSendDropReason === "ignored" ? "Transaction matched `ignoreSpans`" : `${beforeSendLabel} ${beforeSendDropReason === "callback_error" ? "threw an error" : "returned `null`"}`}, will not send event.`);
      }
      if (isTransaction) {
        const droppedSpanCount = preparedSpanCount - ignoredSpanCount - (processedEvent.spans?.length || 0);
        if (droppedSpanCount > 0) this.recordDroppedEvent("before_send", "span", droppedSpanCount);
      }
      const transactionInfo = processedEvent.transaction_info;
      if (isTransaction && transactionInfo && processedEvent.transaction !== event.transaction) {
        const source = "custom";
        processedEvent.transaction_info = {
          ...transactionInfo,
          source
        };
      }
      return processedEvent;
    });
  }
  /**
  * Occupies the client with processing and event
  */
  _process(taskProducer, dataCategory) {
    this._numProcessing++;
    this._promiseBuffer.add(taskProducer).then((value) => {
      this._numProcessing--;
      return value;
    }, (reason) => {
      this._numProcessing--;
      if (reason === SENTRY_BUFFER_FULL_ERROR) this.recordDroppedEvent("queue_overflow", dataCategory);
      return reason;
    });
  }
  /**
  * Clears outcomes on this client and returns them.
  */
  _clearOutcomes() {
    const outcomes = this._outcomes;
    this._outcomes = {};
    return Object.entries(outcomes).map(([key, quantity]) => {
      const [reason, category] = key.split(":");
      return {
        reason,
        category,
        quantity
      };
    });
  }
  /**
  * Sends client reports as an envelope.
  */
  _flushOutcomes() {
    DEBUG_BUILD && debug.log("Flushing outcomes...");
    const outcomes = this._clearOutcomes();
    if (outcomes.length === 0) {
      DEBUG_BUILD && debug.log("No outcomes to send");
      return;
    }
    if (!this._dsn) {
      DEBUG_BUILD && debug.log("No dsn provided, will not send outcomes");
      return;
    }
    DEBUG_BUILD && debug.log("Sending outcomes:", outcomes);
    const envelope = createClientReportEnvelope(outcomes, this._options.tunnel && dsnToString(this._dsn));
    this.sendEnvelope(envelope);
  }
};
function processBeforeSend(options, event, hint, onDrop, onIgnoredSpans) {
  const { beforeSend, ignoreSpans, beforeSendTransaction } = options;
  const beforeSendSpan = isStaticBeforeSendSpanCallback(options.beforeSendSpan) && options.beforeSendSpan;
  let processedEvent = event;
  if (isErrorEvent2(processedEvent) && beforeSend) {
    const errorEvent = processedEvent;
    return safeCallback(DEBUG_BUILD ? "The `beforeSend` callback threw an error, dropping the event:" : "", () => beforeSend(errorEvent, hint), () => {
      onDrop("callback_error");
      return null;
    });
  }
  if (isTransactionEvent(processedEvent)) {
    if (beforeSendSpan || ignoreSpans) {
      const rootSpanJson = convertTransactionEventToSpanJson(processedEvent);
      if (ignoreSpans?.length && shouldIgnoreSpan({
        description: rootSpanJson.description,
        op: rootSpanJson.op,
        attributes: rootSpanJson.data
      }, ignoreSpans)) {
        onDrop("ignored");
        return null;
      }
      if (beforeSendSpan) {
        const processedRootSpanJson = applyBeforeSendSpanCallback(rootSpanJson, beforeSendSpan);
        processedEvent = merge(event, convertSpanJsonToTransactionEvent(processedRootSpanJson));
      }
      if (processedEvent.spans) {
        const processedSpans = [];
        const initialSpans = processedEvent.spans;
        for (const span of initialSpans) {
          if (ignoreSpans?.length && shouldIgnoreSpan({
            description: span.description,
            op: span.op,
            attributes: span.data
          }, ignoreSpans)) {
            reparentChildSpans(initialSpans, span);
            continue;
          }
          if (beforeSendSpan) processedSpans.push(applyBeforeSendSpanCallback(span, beforeSendSpan));
          else processedSpans.push(span);
        }
        onIgnoredSpans(initialSpans.length - processedSpans.length);
        processedEvent.spans = processedSpans;
      }
    }
    if (beforeSendTransaction) return safeCallback(DEBUG_BUILD ? "The `beforeSendTransaction` callback threw an error, dropping the event:" : "", () => beforeSendTransaction(processedEvent, hint), () => {
      onDrop("callback_error");
      return null;
    });
  }
  return processedEvent;
}
function rollSampleRate(event, sampleRate) {
  const parsedSampleRate = typeof sampleRate === "undefined" ? void 0 : parseSampleRate(sampleRate);
  return isErrorEvent2(event) && typeof parsedSampleRate === "number" && safeMathRandom() > parsedSampleRate;
}
function isErrorEvent2(event) {
  return event.type === void 0;
}
function isTransactionEvent(event) {
  return event.type === "transaction";
}

// node_modules/@sentry/core/build/esm/sdk.js
function initAndBind(clientClass, options) {
  if (options.debug === true) {
    if (DEBUG_BUILD) debug.enable();
    else consoleSandbox(() => {
      console.warn("[Sentry] Cannot initialize SDK with `debug` option using a non-debug bundle.");
    });
  }
  warnIfClientIsActive();
  getCurrentScope().update(options.initialScope);
  const client = new clientClass(options);
  setCurrentClient(client);
  client.init();
  return client;
}
function warnIfClientIsActive() {
  const client = getClient();
  if (client && !isClientClosed(client)) consoleSandbox(() => {
    console.warn("[Sentry] `Sentry.init()` was called more than once. The new client replaces the active client, but the active client is not closed, so state from both can mix. Call `Sentry.init()` only once, or call `await Sentry.close()` before you call it again.");
  });
}
function setCurrentClient(client) {
  getCurrentScope().setClient(client);
}

// node_modules/@sentry/core/build/esm/utils/data-collection/filterQueryParams.js
function decodeQueryKey(encodedKey) {
  try {
    return decodeURIComponent(encodedKey.replace(/\+/g, " "));
  } catch {
    return;
  }
}
function filterQueryPair(pair, behavior) {
  const separatorIndex = pair.indexOf("=");
  const encodedKey = separatorIndex === -1 ? pair : pair.slice(0, separatorIndex);
  const key = decodeQueryKey(encodedKey);
  return key === void 0 || shouldFilterDataKey(key, behavior) ? `${encodedKey}=${FILTERED_VALUE}` : pair;
}
function filterQueryParams(queryString, behavior) {
  if (!queryString || behavior === false) return;
  return queryString.split("&").map((pair) => filterQueryPair(pair, behavior)).join("&");
}

// node_modules/@sentry/core/build/esm/utils/data-collection/filterUrlFragment.js
function filterUrlFragment(fragment, behavior) {
  if (!fragment || behavior === false) return;
  const queryStart = fragment.indexOf("?");
  return `${queryStart === -1 ? "" : fragment.slice(0, queryStart + 1)}${(queryStart === -1 ? fragment : fragment.slice(queryStart + 1)).split("&").map((segment) => segment.includes("=") ? filterQueryPair(segment, behavior) : segment).join("&")}`;
}

// node_modules/@sentry/core/build/esm/utils/data-collection/filterUrlQuery.js
function filterUrlQuery(url, behavior) {
  const fragmentStart = url.indexOf("#");
  const beforeFragment = fragmentStart === -1 ? url : url.slice(0, fragmentStart);
  const fragment = fragmentStart === -1 ? void 0 : url.slice(fragmentStart + 1);
  const queryStart = beforeFragment.indexOf("?");
  let filteredUrl = beforeFragment;
  if (queryStart !== -1) {
    const filteredQuery = filterQueryParams(beforeFragment.slice(queryStart + 1), behavior);
    filteredUrl = `${beforeFragment.slice(0, queryStart)}${filteredQuery ? `?${filteredQuery}` : ""}`;
  }
  const filteredFragment = fragment === void 0 ? void 0 : filterUrlFragment(fragment, behavior);
  return filteredFragment ? `${filteredUrl}#${filteredFragment}` : filteredUrl;
}

// node_modules/@sentry/core/build/esm/utils/data-collection/filterCollectedUrl.js
function urlQueryParamsBehavior(client) {
  return (client ?? getClient())?.getDataCollectionOptions().urlQueryParams ?? true;
}
function filterCollectedUrl(url, client) {
  return url === void 0 ? void 0 : filterUrlQuery(url, urlQueryParamsBehavior(client));
}
function filterCollectedUrlQuery(query, client) {
  return query ? filterQueryParams(query, urlQueryParamsBehavior(client)) : void 0;
}
function filterCollectedUrlFragment(fragment, client) {
  return fragment ? filterUrlFragment(fragment, urlQueryParamsBehavior(client)) : void 0;
}

// node_modules/@sentry/core/build/esm/utils/url.js
var DEFAULT_BASE_URL = "thismessage:/";
function isURLObjectRelative(url) {
  return "isRelative" in url;
}
function parseStringToURLObject(url, urlBase) {
  const isRelative = url.indexOf("://") <= 0 && url.indexOf("//") !== 0;
  const base = urlBase ?? (isRelative ? DEFAULT_BASE_URL : void 0);
  try {
    if ("canParse" in URL && !URL.canParse(url, base)) return;
    const fullUrlObject = new URL(url, base);
    if (isRelative) return {
      isRelative,
      pathname: fullUrlObject.pathname,
      search: fullUrlObject.search,
      hash: fullUrlObject.hash
    };
    return fullUrlObject;
  } catch {
  }
}
function getSanitizedUrlStringFromUrlObject(url) {
  if (isURLObjectRelative(url)) return url.pathname;
  const newUrl = new URL(url);
  newUrl.search = "";
  newUrl.hash = "";
  if (["80", "443"].includes(newUrl.port)) newUrl.port = "";
  if (newUrl.password) newUrl.password = "%filtered%";
  if (newUrl.username) newUrl.username = "%filtered%";
  return newUrl.toString();
}
function getUrlQuery(query) {
  return query?.replace(/^\?/, "") || void 0;
}
function getUrlFragment(fragment) {
  return fragment?.replace(/^#/, "") || void 0;
}
function getUrlDomain(url, base) {
  try {
    return new URL(url, base).hostname || void 0;
  } catch {
    return;
  }
}
function parseUrl(url) {
  if (!url) return {};
  const match = url.match(/^(([^:/?#]+):)?(\/\/([^/?#]*))?([^?#]*)(\?([^#]*))?(#(.*))?$/);
  if (!match) return {};
  const query = match[6] || "";
  const fragment = match[8] || "";
  return {
    host: match[4],
    path: match[5],
    protocol: match[2],
    search: query,
    hash: fragment,
    relative: match[5] + query + fragment
  };
}
function stripUrlQueryAndFragment(urlPath) {
  return urlPath.split(/[?#]/, 1)[0];
}
function stripDataUrlContent(url, includeDataPrefix = true) {
  if (url.startsWith("data:")) {
    const match = url.match(/^data:([^;,]+)/);
    const mimeType = match ? match[1] : "text/plain";
    const isBase64 = url.includes(";base64,");
    const dataStart = url.indexOf(",");
    let dataPrefix = "";
    if (includeDataPrefix && dataStart !== -1) {
      const data = url.slice(dataStart + 1);
      dataPrefix = data.length > 10 ? `${data.slice(0, 10)}... [truncated]` : data;
    }
    return `data:${mimeType}${isBase64 ? ",base64" : ""}${dataPrefix ? `,${dataPrefix}` : ""}`;
  }
  return url;
}

// node_modules/@sentry/core/build/esm/utils/isSentryRequestUrl.js
function isSentryRequestUrl(url, client) {
  const dsn = client?.getDsn();
  const tunnel = client?.getOptions().tunnel;
  return checkDsn(url, dsn) || checkTunnel(url, tunnel);
}
function checkTunnel(url, tunnel) {
  if (!tunnel) return false;
  return removeTrailingSlash(url) === removeTrailingSlash(tunnel);
}
function checkDsn(url, dsn) {
  const urlParts = parseStringToURLObject(url);
  if (!urlParts || isURLObjectRelative(urlParts)) return false;
  if (!dsn) return false;
  return hostnameMatchesDsnHost(urlParts.hostname, dsn.host) && /(^|&|\?)sentry_key=/.test(urlParts.search);
}
function hostnameMatchesDsnHost(hostname, dsnHost) {
  return hostname === dsnHost || dsnHost.length > 0 && hostname.endsWith(`.${dsnHost}`);
}
function removeTrailingSlash(str) {
  return str[str.length - 1] === "/" ? str.slice(0, -1) : str;
}

// node_modules/@sentry/core/build/esm/utils/hash.js
function fnv1a32(input) {
  let hash = 2166136261;
  for (let i3 = 0; i3 < input.length; i3++) {
    hash ^= input.charCodeAt(i3);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

// node_modules/@sentry/core/build/esm/utils/tunnel.js
function getTunnelPath(dsn) {
  const components = dsn ? makeDsn(dsn) : getClient()?.getDsn();
  return components ? `/${fnv1a32(dsnToString(components))}` : void 0;
}
function normalizeTunnelBasePath(basePath) {
  const path = (basePath?.startsWith("./") ? basePath.slice(1) : basePath ?? "").replace(/\/$/, "");
  return !path || path.startsWith("/") ? path : `/${path}`;
}

// node_modules/@sentry/core/build/esm/utils/ipAddress.js
function addAutoIpAddressToSession(session) {
  if ("aggregates" in session) {
    if (session.attrs?.["ip_address"] === void 0) session.attrs = {
      ...session.attrs,
      ip_address: "{{auto}}"
    };
  } else if (session.ipAddress === void 0) session.ipAddress = "{{auto}}";
}

// node_modules/@sentry/core/build/esm/utils/array.js
function uniq(input) {
  return Array.from(new Set(input));
}

// node_modules/@sentry/core/build/esm/utils/sdkMetadata.js
function captureOptionsSetByUser(options) {
  if (options._metadata?.optionsSetByUser) return options;
  const { integrations } = options;
  const metadata = {
    ...options._metadata,
    optionsSetByUser: Object.keys(options).filter((key) => key !== "_metadata").sort()
  };
  if (Array.isArray(integrations)) metadata.integrationsSetByUser = uniq(integrations.map((integration) => integration.name));
  return {
    ...options,
    _metadata: metadata,
    ...typeof integrations === "function" && { integrations: (defaults) => {
      const passedIn = new Set(defaults);
      const result = integrations(defaults);
      const resolved = Array.isArray(result) ? result : [result];
      const resolvedNames = /* @__PURE__ */ new Set();
      const setByUser = /* @__PURE__ */ new Set();
      for (const integration of resolved) {
        resolvedNames.add(integration.name);
        if (!passedIn.has(integration) && !integration.isDefaultInstance) setByUser.add(integration.name);
      }
      const removed = /* @__PURE__ */ new Set();
      for (const integration of passedIn) if (!resolvedNames.has(integration.name)) removed.add(integration.name);
      metadata.integrationsSetByUser = Array.from(setByUser);
      if (removed.size) metadata.removedDefaultIntegrations = Array.from(removed).sort();
      return resolved;
    } }
  };
}
function applySdkMetadata(options, name, names = [name], source = "npm") {
  const sdk = (options._metadata = options._metadata || {}).sdk = options._metadata.sdk || {};
  if (!sdk.name) {
    sdk.name = `sentry.javascript.${name}`;
    sdk.packages = names.map((name2) => ({
      name: `${source}:@sentry/${name2}`,
      version: SDK_VERSION
    }));
    sdk.version = SDK_VERSION;
  }
}

// node_modules/@sentry/core/build/esm/utils/traceData.js
function getTraceData(options = {}) {
  const client = options.client || getClient();
  if (!isEnabled2() || !client) return {};
  const carrier = getMainCarrier();
  const acs = getAsyncContextStrategy(carrier);
  if (acs.getTraceData) return acs.getTraceData(options);
  const scope = options.scope || getCurrentScope();
  const span = options.span || getActiveSpan();
  const isTwpPlaceholder = spanIsNonRecordingSpan(span) && !hasSpansEnabled(client.getOptions());
  if (!span && hasExternalPropagationContext()) return {};
  const sentryTrace = span && !isTwpPlaceholder ? spanToTraceHeader(span) : scopeToTraceHeader(scope);
  const dsc = span ? getDynamicSamplingContextFromSpan(span) : getDynamicSamplingContextFromScope(client, scope);
  const baggage = dynamicSamplingContextToSentryBaggageHeader(dsc);
  if (!TRACEPARENT_REGEXP.test(sentryTrace)) {
    DEBUG_BUILD && debug.warn("Invalid sentry-trace data. Cannot generate trace data");
    return {};
  }
  const traceData = {
    "sentry-trace": sentryTrace,
    baggage
  };
  if (options.propagateTraceparent) traceData.traceparent = span && !isTwpPlaceholder ? spanToTraceparentHeader(span) : scopeToTraceparentHeader(scope);
  return traceData;
}
function scopeToTraceHeader(scope) {
  const { traceId, sampled, propagationSpanId } = scope.getPropagationContext();
  return generateSentryTraceHeader(traceId, propagationSpanId, sampled);
}
function scopeToTraceparentHeader(scope) {
  const { traceId, sampled, propagationSpanId } = scope.getPropagationContext();
  return generateTraceparentHeader(traceId, propagationSpanId, sampled);
}

// node_modules/@sentry/core/build/esm/utils/tracePropagationTargets.js
var NORMALIZED_REGEXP_CACHE = /* @__PURE__ */ new WeakMap();
function normalizeRegExpTarget(pattern) {
  const flags = `${pattern.flags.replace(/[gy]/g, "")}${pattern.ignoreCase ? "" : "i"}`;
  if (flags === pattern.flags) return pattern;
  const cached = NORMALIZED_REGEXP_CACHE.get(pattern);
  if (cached) return cached;
  const normalizedPattern = new RegExp(pattern.source, flags);
  NORMALIZED_REGEXP_CACHE.set(pattern, normalizedPattern);
  return normalizedPattern;
}
function matchesTracePropagationTargets(value, tracePropagationTargets, requireExactStringMatch = false) {
  const lowerCaseValue = value.toLowerCase();
  for (const target of tracePropagationTargets) if (isString(target)) {
    const lowerCaseTarget = target.toLowerCase();
    if (requireExactStringMatch ? lowerCaseValue === lowerCaseTarget : lowerCaseValue.includes(lowerCaseTarget)) return true;
  } else if (isRegExp(target) && normalizeRegExpTarget(target).test(value)) return true;
  return false;
}

// node_modules/@sentry/core/build/esm/utils/meta.js
var RELEASE_META_TAG_NAME = "sentry-release";

// node_modules/@sentry/core/build/esm/breadcrumbs.js
var DEFAULT_BREADCRUMBS = 100;
function addBreadcrumb(breadcrumb, hint) {
  const client = getClient();
  const isolationScope = getIsolationScope();
  if (!client) return;
  const { beforeBreadcrumb = null, maxBreadcrumbs = DEFAULT_BREADCRUMBS } = client.getOptions();
  if (maxBreadcrumbs <= 0) return;
  const mergedBreadcrumb = {
    timestamp: dateTimestampInSeconds(),
    ...breadcrumb
  };
  const finalBreadcrumb = beforeBreadcrumb ? safeCallback(DEBUG_BUILD ? "The `beforeBreadcrumb` callback threw an error, dropping the breadcrumb:" : "", () => consoleSandbox(() => beforeBreadcrumb(mergedBreadcrumb, hint)), () => null) : mergedBreadcrumb;
  if (finalBreadcrumb === null) return;
  if (client.emit) client.emit("beforeAddBreadcrumb", finalBreadcrumb, hint);
  isolationScope.addBreadcrumb(finalBreadcrumb, maxBreadcrumbs);
}

// node_modules/@sentry/core/build/esm/integrations/functiontostring.js
var INTEGRATION_NAME2 = "FunctionToString";
var SETUP_CLIENTS = /* @__PURE__ */ new WeakMap();
var _functionToStringIntegration = (() => {
  return {
    name: INTEGRATION_NAME2,
    setupOnce() {
      const originalFunctionToString = Function.prototype.toString;
      const callOriginalFunctionToString = Function.prototype.call.bind(originalFunctionToString);
      const hasOwnProperty = Function.prototype.call.bind(Object.prototype.hasOwnProperty);
      try {
        Function.prototype.toString = function() {
          let unwrappedFunction;
          try {
            if (SETUP_CLIENTS.has(getClient()) && hasOwnProperty(this, "__sentry_original__")) unwrappedFunction = getOriginalFunction(this);
          } catch {
          }
          return callOriginalFunctionToString(unwrappedFunction ?? this);
        };
      } catch {
      }
    },
    setup(client) {
      SETUP_CLIENTS.set(client, true);
    }
  };
});
var functionToStringIntegration = /* @__PURE__ */ defineIntegration(_functionToStringIntegration);

// node_modules/@sentry/core/build/esm/integrations/eventFilters.js
var DEFAULT_IGNORE_ERRORS = [
  /^Script error\.?$/,
  /^Javascript error: Script error\.? on line 0$/,
  /^ResizeObserver loop completed with undelivered notifications.$/,
  /^Cannot redefine property: googletag$/,
  /^Can't find variable: gmo$/,
  /^undefined is not an object \(evaluating 'a\.[A-Z]'\)$/,
  /can't redefine non-configurable property "solana"/,
  /vv\(\)\.getRestrictions is not a function/,
  /Can't find variable: _AutofillCallbackHandler/,
  /Object Not Found Matching Id:\d+, MethodName:simulateEvent/,
  /Java exception was raised during method invocation$/,
  /Java object is gone$/
];
var INTEGRATION_NAME3 = "EventFilters";
var eventFiltersIntegration = /* @__PURE__ */ defineIntegration((options = {}) => {
  let mergedOptions;
  return {
    name: INTEGRATION_NAME3,
    setup(client) {
      mergedOptions = _mergeOptions(options, client.getOptions());
    },
    processEvent(event, _hint, client) {
      if (!mergedOptions) mergedOptions = _mergeOptions(options, client.getOptions());
      return _shouldDropEvent(event, mergedOptions) ? null : event;
    }
  };
});
function _mergeOptions(internalOptions = {}, clientOptions = {}) {
  return {
    allowUrls: [...internalOptions.allowUrls || [], ...clientOptions.allowUrls || []],
    denyUrls: [...internalOptions.denyUrls || [], ...clientOptions.denyUrls || []],
    ignoreErrors: [
      ...internalOptions.ignoreErrors || [],
      ...clientOptions.ignoreErrors || [],
      ...internalOptions.disableErrorDefaults ? [] : DEFAULT_IGNORE_ERRORS
    ],
    ignoreTransactions: [...internalOptions.ignoreTransactions || [], ...clientOptions.ignoreTransactions || []]
  };
}
function _shouldDropEvent(event, options) {
  if (!event.type) {
    if (_isIgnoredError(event, options.ignoreErrors)) {
      DEBUG_BUILD && debug.warn(`Event dropped due to being matched by \`ignoreErrors\` option.
Event: ${getEventDescription(event)}`);
      return true;
    }
    if (_isUselessError(event)) {
      DEBUG_BUILD && debug.warn(`Event dropped due to not having an error message, error type or stacktrace.
Event: ${getEventDescription(event)}`);
      return true;
    }
    if (_isDeniedUrl(event, options.denyUrls)) {
      DEBUG_BUILD && debug.warn(`Event dropped due to being matched by \`denyUrls\` option.
Event: ${getEventDescription(event)}.
Url: ${_getEventFilterUrl(event)}`);
      return true;
    }
    if (!_isAllowedUrl(event, options.allowUrls)) {
      DEBUG_BUILD && debug.warn(`Event dropped due to not being matched by \`allowUrls\` option.
Event: ${getEventDescription(event)}.
Url: ${_getEventFilterUrl(event)}`);
      return true;
    }
  } else if (event.type === "transaction") {
    if (_isIgnoredTransaction(event, options.ignoreTransactions)) {
      DEBUG_BUILD && debug.warn(`Event dropped due to being matched by \`ignoreTransactions\` option.
Event: ${getEventDescription(event)}`);
      return true;
    }
  }
  return false;
}
function _isIgnoredError(event, ignoreErrors) {
  if (!ignoreErrors?.length) return false;
  return getPossibleEventMessages(event).some((message) => stringMatchesSomePattern(message, ignoreErrors));
}
function _isIgnoredTransaction(event, ignoreTransactions) {
  if (!ignoreTransactions?.length) return false;
  const name = event.transaction;
  return name ? stringMatchesSomePattern(name, ignoreTransactions) : false;
}
function _isDeniedUrl(event, denyUrls) {
  if (!denyUrls?.length) return false;
  const url = _getEventFilterUrl(event);
  return !url ? false : stringMatchesSomePattern(url, denyUrls);
}
function _isAllowedUrl(event, allowUrls) {
  if (!allowUrls?.length) return true;
  const url = _getEventFilterUrl(event);
  return !url ? true : stringMatchesSomePattern(url, allowUrls);
}
function _getLastValidUrl(frames = []) {
  for (let i3 = frames.length - 1; i3 >= 0; i3--) {
    const frame = frames[i3];
    if (frame && frame.filename !== "<anonymous>" && frame.filename !== "[native code]") return frame.filename || null;
  }
  return null;
}
function _getEventFilterUrl(event) {
  try {
    const frames = [...event.exception?.values ?? []].reverse().find((value) => value.mechanism?.parent_id === void 0 && value.stacktrace?.frames?.length)?.stacktrace?.frames;
    return frames ? _getLastValidUrl(frames) : null;
  } catch {
    DEBUG_BUILD && debug.error(`Cannot extract url for event ${getEventDescription(event)}`);
    return null;
  }
}
function _isUselessError(event) {
  if (!event.exception?.values?.length) return false;
  return !event.message && !event.exception.values.some((value) => value.stacktrace || value.type && value.type !== "Error" || value.value);
}

// node_modules/@sentry/core/build/esm/utils/aggregate-errors.js
function applyAggregateErrorsToEvent(exceptionFromErrorImplementation, parser, key, limit, event, hint) {
  if (!event.exception?.values || !hint || !isError(hint.originalException)) return;
  const originalException = event.exception.values.length > 0 ? event.exception.values[event.exception.values.length - 1] : void 0;
  if (originalException) event.exception.values = aggregateExceptionsFromError(exceptionFromErrorImplementation, parser, limit, hint.originalException, key, event.exception.values, originalException, 0);
}
function aggregateExceptionsFromError(exceptionFromErrorImplementation, parser, limit, error2, key, prevExceptions, exception, exceptionId) {
  if (prevExceptions.length >= limit + 1) return prevExceptions;
  let newExceptions = [...prevExceptions];
  if (isError(error2[key])) {
    applyExceptionGroupFieldsForParentException(exception, exceptionId, error2);
    const newException = exceptionFromErrorImplementation(parser, error2[key]);
    const newExceptionId = newExceptions.length;
    applyExceptionGroupFieldsForChildException(newException, key, newExceptionId, exceptionId);
    newExceptions = aggregateExceptionsFromError(exceptionFromErrorImplementation, parser, limit, error2[key], key, [newException, ...newExceptions], newException, newExceptionId);
  }
  if (isExceptionGroup(error2)) error2.errors.forEach((childError, i3) => {
    if (newExceptions.length < limit + 1 && isError(childError)) {
      applyExceptionGroupFieldsForParentException(exception, exceptionId, error2);
      const newException = exceptionFromErrorImplementation(parser, childError);
      const newExceptionId = newExceptions.length;
      applyExceptionGroupFieldsForChildException(newException, `errors[${i3}]`, newExceptionId, exceptionId);
      newExceptions = aggregateExceptionsFromError(exceptionFromErrorImplementation, parser, limit, childError, key, [newException, ...newExceptions], newException, newExceptionId);
    }
  });
  if (isSuppressedError(error2)) ["error", "suppressed"].forEach((property) => {
    const childError = error2[property];
    if (newExceptions.length < limit + 1 && isError(childError)) {
      applyExceptionGroupFieldsForParentException(exception, exceptionId, error2);
      const newException = exceptionFromErrorImplementation(parser, childError);
      const newExceptionId = newExceptions.length;
      applyExceptionGroupFieldsForChildException(newException, property, newExceptionId, exceptionId);
      newExceptions = aggregateExceptionsFromError(exceptionFromErrorImplementation, parser, limit, childError, key, [newException, ...newExceptions], newException, newExceptionId);
    }
  });
  return newExceptions;
}
function isExceptionGroup(error2) {
  return Array.isArray(error2.errors);
}
function isSuppressedError(error2) {
  return "error" in error2 && "suppressed" in error2;
}
function applyExceptionGroupFieldsForParentException(exception, exceptionId, error2) {
  exception.mechanism = {
    handled: true,
    type: "auto.core.linked_errors",
    ...isExceptionGroup(error2) && { is_exception_group: true },
    ...exception.mechanism,
    exception_id: exceptionId
  };
}
function applyExceptionGroupFieldsForChildException(exception, source, exceptionId, parentId) {
  exception.mechanism = {
    handled: true,
    ...exception.mechanism,
    type: "chained",
    source,
    exception_id: exceptionId,
    parent_id: parentId
  };
}

// node_modules/@sentry/core/build/esm/utils/eventbuilder.js
var FETCH_ERROR_STACK_KEY = "__sentry_fetch_stack__";
function setFetchErrorStack(error2, stack) {
  addNonEnumerableProperty(error2, FETCH_ERROR_STACK_KEY, stack);
}
function getFetchErrorStack(error2) {
  const stack = error2[FETCH_ERROR_STACK_KEY];
  return typeof stack === "string" ? stack : void 0;
}
var FETCH_ERROR_URL_HOST_KEY = "__sentry_fetch_url_host__";
function setFetchErrorUrlHost(error2, host) {
  addNonEnumerableProperty(error2, FETCH_ERROR_URL_HOST_KEY, host);
}
function getFetchErrorUrlHost(error2) {
  const host = isError(error2) ? error2[FETCH_ERROR_URL_HOST_KEY] : void 0;
  return typeof host === "string" ? host : void 0;
}
function _enhanceErrorWithSentryInfo(error2) {
  const message = errorMessageToString(error2.message);
  const host = getFetchErrorUrlHost(error2);
  if (host) return `${message} (${host})`;
  return message;
}
function errorMessageToString(message) {
  if (typeof message === "string") return message;
  if (message == null) return "";
  if (isPrimitive(message)) return String(message);
  if (isPlainObject(message) || Array.isArray(message)) {
    const json = stringify(message, "");
    if (json) return json;
  }
  return stringifyValue(void 0, message);
}

// node_modules/@sentry/core/build/esm/instrument/console.js
var _filter = /* @__PURE__ */ new Set([]);
function addConsoleInstrumentationHandler(handler) {
  const type = "console";
  const removeHandler = addHandler(type, handler);
  maybeInstrument(type, instrumentConsole);
  return removeHandler;
}
function addConsoleInstrumentationFilter(filter) {
  for (const f2 of filter) _filter.add(f2);
  return () => {
    for (const f2 of filter) _filter.delete(f2);
  };
}
var instrumentedLevels = /* @__PURE__ */ new Set();
function instrumentConsole() {
  if (!("console" in GLOBAL_OBJ)) return;
  CONSOLE_LEVELS.forEach(function(level) {
    if (instrumentedLevels.has(level) || !(level in GLOBAL_OBJ.console)) return;
    instrumentedLevels.add(level);
    fill(GLOBAL_OBJ.console, level, function(originalConsoleMethod) {
      originalConsoleMethods[level] = originalConsoleMethod;
      return function(...args) {
        const firstArg = args[0];
        const log2 = originalConsoleMethods[level];
        const isFiltered = _filter.size && typeof firstArg === "string" && stringMatchesSomePattern(firstArg, _filter);
        if (!isFiltered) triggerHandlers("console", {
          args,
          level
        });
        if (!isFiltered || DEBUG_BUILD && debug.isEnabled()) log2?.apply(GLOBAL_OBJ.console, args);
      };
    });
  });
}

// node_modules/@sentry/core/build/esm/utils/severity.js
function severityLevelFromString(level) {
  return level === "warn" ? "warning" : [
    "fatal",
    "error",
    "warning",
    "log",
    "info",
    "debug"
  ].includes(level) ? level : "log";
}

// node_modules/@sentry/core/build/esm/integrations/dedupe.js
var INTEGRATION_NAME4 = "Dedupe";
var _dedupeIntegration = (() => {
  let previousSerializedEvent = [];
  return {
    name: INTEGRATION_NAME4,
    processEvent(currentEvent) {
      if (currentEvent.type) return currentEvent;
      const serializedEvent = _serializeEvent(currentEvent);
      if (_isSameEvent(serializedEvent, previousSerializedEvent)) {
        DEBUG_BUILD && debug.warn("Event dropped due to being a duplicate of previously captured event.");
        return null;
      }
      previousSerializedEvent = serializedEvent;
      return currentEvent;
    }
  };
});
var dedupeIntegration = /* @__PURE__ */ defineIntegration(_dedupeIntegration);
function _isSameEvent(serializedEvent, previousSerializedEvent) {
  return serializedEvent.some((field, i3) => field && field === previousSerializedEvent[i3]);
}
function _serializeEvent(event) {
  const exception = event.exception?.values?.[0];
  try {
    const fingerprintAndFrames = JSON.stringify([event.fingerprint, getFramesFromEvent(event)?.map((frame) => [
      frame.filename,
      frame.lineno,
      frame.colno,
      frame.function
    ])]);
    return [event.message ? JSON.stringify(event.message) + fingerprintAndFrames : void 0, exception ? JSON.stringify([exception.type, exception.value]) + fingerprintAndFrames : void 0];
  } catch {
    return [];
  }
}

// node_modules/@sentry/core/build/esm/integrations/console.js
var INTEGRATION_NAME5 = "Console";
var consoleIntegration = /* @__PURE__ */ defineIntegration((options = {}) => {
  const levels = new Set(options.levels || CONSOLE_LEVELS);
  return {
    name: INTEGRATION_NAME5,
    setup(client) {
      const unsubscribe = addConsoleInstrumentationHandler(({ args, level }) => {
        if (getClient() !== client || !levels.has(level)) return;
        addConsoleBreadcrumb(level, args);
      });
      client.registerCleanup(unsubscribe);
      if (options.filter) {
        const unsubscribe2 = addConsoleInstrumentationFilter(options.filter);
        client.registerCleanup(unsubscribe2);
      }
    }
  };
});
function addConsoleBreadcrumb(level, args) {
  const breadcrumb = {
    category: "console",
    data: {
      arguments: args,
      logger: "console"
    },
    level: severityLevelFromString(level),
    message: formatConsoleArgs(args)
  };
  if (level === "assert") {
    if (args[0] === false) {
      const assertionArgs = args.slice(1);
      breadcrumb.message = assertionArgs.length > 0 ? `Assertion failed: ${formatConsoleArgs(assertionArgs)}` : "Assertion failed";
      breadcrumb.data.arguments = assertionArgs;
    } else return;
  }
  addBreadcrumb(breadcrumb, {
    input: args,
    level
  });
}
function formatConsoleArgs(values) {
  return "util" in GLOBAL_OBJ && typeof GLOBAL_OBJ.util.format === "function" ? GLOBAL_OBJ.util.format(...values) : safeJoin(values, " ");
}

// node_modules/@sentry/core/build/esm/integrations/conversationId.js
var INTEGRATION_NAME6 = "ConversationId";
var _conversationIdIntegration = (() => {
  return {
    name: INTEGRATION_NAME6,
    setup(client) {
      client.on("spanStart", (span) => {
        const scopeData = getCurrentScope().getScopeData();
        const isolationScopeData = getIsolationScope().getScopeData();
        const conversationId = scopeData.conversationId || isolationScopeData.conversationId;
        if (conversationId) {
          const { op, data: attributes, description: name } = spanToStaticSpanJSON(span);
          if (!op?.startsWith("gen_ai.") && !attributes["ai.operationId"] && !name?.startsWith("ai.")) return;
          span.setAttribute(Jr, conversationId);
        }
      });
    }
  };
});
var conversationIdIntegration = /* @__PURE__ */ defineIntegration(_conversationIdIntegration);

// node_modules/@sentry/core/build/esm/fetch.js
function instrumentFetchRequest(handlerData, shouldCreateSpan, shouldAttachHeaders2, spans, instrumentFetchRequestOptions) {
  if (!handlerData.fetchData) return;
  const { method, url } = handlerData.fetchData;
  const shouldCreateSpanResult = hasSpansEnabled() && shouldCreateSpan(url);
  if (handlerData.endTimestamp) {
    const spanId = handlerData.fetchData.__span;
    if (!spanId) return;
    const span2 = spans[spanId];
    if (span2) {
      if (shouldCreateSpanResult) {
        endSpan(span2, handlerData);
        _callOnRequestSpanEnd(span2, handlerData, instrumentFetchRequestOptions);
      }
      delete spans[spanId];
    }
    return;
  }
  const { spanOrigin = "auto.http.browser", propagateTraceparent = false, urlBase } = instrumentFetchRequestOptions ?? {};
  const client = getClient();
  const hasParent = !!getActiveSpan();
  const shouldEmitSpan = hasParent || !!client && hasSpanStreamingEnabled(client);
  const span = shouldCreateSpanResult && shouldEmitSpan ? startInactiveSpan(getSpanStartOptions(url, method, spanOrigin, client, urlBase)) : new SentryNonRecordingSpan();
  const spanForTraceHeaders = spanIsIgnored(span) && hasParent ? void 0 : span;
  if (shouldCreateSpanResult && !shouldEmitSpan) client?.recordDroppedEvent("no_parent_span", "span");
  handlerData.fetchData.__span = span.spanContext().spanId;
  spans[span.spanContext().spanId] = span;
  if (shouldAttachHeaders2(handlerData.fetchData.url)) {
    const request = handlerData.args[0];
    const options = { ...handlerData.args[1] || {} };
    const headers = _INTERNAL_getTracingHeadersForFetchRequest(request, options, hasSpansEnabled() && shouldEmitSpan ? spanForTraceHeaders : void 0, propagateTraceparent);
    if (headers) {
      handlerData.args[1] = options;
      options.headers = headers;
    }
  }
  if (client) {
    const fetchHint = {
      input: handlerData.args,
      response: handlerData.response,
      startTimestamp: handlerData.startTimestamp,
      endTimestamp: handlerData.endTimestamp
    };
    client.emit("beforeOutgoingRequestSpan", span, fetchHint);
  }
  return span;
}
function _callOnRequestSpanEnd(span, handlerData, instrumentFetchRequestOptions) {
  instrumentFetchRequestOptions?.onRequestSpanEnd?.(span, {
    headers: handlerData.response?.headers,
    error: handlerData.error
  });
}
function _INTERNAL_getTracingHeadersForFetchRequest(request, fetchOptionsObj, span, propagateTraceparent) {
  const traceHeaders = getTraceData({
    span,
    propagateTraceparent
  });
  const sentryTrace = traceHeaders["sentry-trace"];
  const baggage = traceHeaders.baggage;
  const traceparent = traceHeaders.traceparent;
  if (!sentryTrace) return;
  const originalHeaders = fetchOptionsObj.headers || (isRequest(request) ? request.headers : void 0);
  if (!originalHeaders) return {
    "sentry-trace": sentryTrace,
    ...baggage && { baggage },
    ...traceparent && { traceparent }
  };
  else if (isHeaders(originalHeaders)) {
    const newHeaders = new Headers(originalHeaders);
    if (!newHeaders.get("sentry-trace")) newHeaders.set("sentry-trace", sentryTrace);
    if (propagateTraceparent && traceparent && !newHeaders.get("traceparent")) newHeaders.set("traceparent", traceparent);
    if (baggage) {
      const prevBaggageHeader = newHeaders.get("baggage");
      if (!prevBaggageHeader) newHeaders.set("baggage", baggage);
      else if (!baggageHeaderHasSentryBaggageValues(prevBaggageHeader)) newHeaders.set("baggage", `${prevBaggageHeader},${baggage}`);
    }
    return newHeaders;
  } else if (isHeadersInitTupleArray(originalHeaders)) {
    const newHeaders = [...originalHeaders];
    if (!newHeaders.find((header) => header[0] === "sentry-trace")) newHeaders.push(["sentry-trace", sentryTrace]);
    if (propagateTraceparent && traceparent && !newHeaders.find((header) => header[0] === "traceparent")) newHeaders.push(["traceparent", traceparent]);
    const prevBaggageHeaderWithSentryValues = originalHeaders.find((header) => header[0] === "baggage" && typeof header[1] === "string" && baggageHeaderHasSentryBaggageValues(header[1]));
    if (baggage && !prevBaggageHeaderWithSentryValues) newHeaders.push(["baggage", baggage]);
    return newHeaders;
  } else {
    const existingSentryTraceHeader = "sentry-trace" in originalHeaders ? originalHeaders["sentry-trace"] : void 0;
    const existingTraceparentHeader = "traceparent" in originalHeaders ? originalHeaders.traceparent : void 0;
    const existingBaggageHeader = "baggage" in originalHeaders ? originalHeaders.baggage : void 0;
    const newBaggageHeaders = existingBaggageHeader ? Array.isArray(existingBaggageHeader) ? [...existingBaggageHeader] : [existingBaggageHeader] : [];
    const prevBaggageHeaderWithSentryValues = existingBaggageHeader && (Array.isArray(existingBaggageHeader) ? existingBaggageHeader.find((headerItem) => baggageHeaderHasSentryBaggageValues(headerItem)) : baggageHeaderHasSentryBaggageValues(existingBaggageHeader));
    if (baggage && !prevBaggageHeaderWithSentryValues) newBaggageHeaders.push(baggage);
    const newHeaders = Object.assign({}, originalHeaders, {
      "sentry-trace": existingSentryTraceHeader ?? sentryTrace,
      ...newBaggageHeaders.length > 0 && { baggage: newBaggageHeaders.join(",") }
    });
    if (propagateTraceparent && traceparent && !existingTraceparentHeader) newHeaders.traceparent = traceparent;
    return newHeaders;
  }
}
function endSpan(span, handlerData) {
  if (handlerData.response) {
    setHttpStatus(span, handlerData.response.status);
    const contentLength = handlerData.response?.headers?.get("content-length");
    if (contentLength) {
      const contentLengthNum = parseInt(contentLength);
      if (contentLengthNum > 0) span.setAttribute(wl, contentLengthNum);
    }
  } else if (handlerData.error) span.setStatus({
    code: 2,
    message: "internal_error"
  });
  span.end();
}
function baggageHeaderHasSentryBaggageValues(baggageHeader) {
  if (typeof baggageHeader !== "string") return false;
  return baggageHeader.split(",").some((baggageEntry) => baggageEntry.trim().startsWith(SENTRY_BAGGAGE_KEY_PREFIX));
}
function isHeaders(headers) {
  return typeof Headers !== "undefined" && isInstanceOf(headers, Headers);
}
function isHeadersInitTupleArray(headers) {
  if (!Array.isArray(headers)) return false;
  return headers.every((item) => Array.isArray(item) && item.length === 2 && typeof item[0] === "string");
}
function getSpanStartOptions(url, method, spanOrigin, client, urlBase) {
  const isStreamed = !!client && hasSpanStreamingEnabled(client);
  const domain = getUrlDomain(url, urlBase);
  if (url.startsWith("data:")) {
    const sanitizedUrl2 = stripDataUrlContent(url);
    return {
      name: isStreamed ? method : `${method} ${sanitizedUrl2}`,
      attributes: getFetchSpanAttributes(url, void 0, method, spanOrigin, client, domain)
    };
  }
  const parsedUrl = parseStringToURLObject(url);
  const sanitizedUrl = parsedUrl ? getSanitizedUrlStringFromUrlObject(parsedUrl) : url;
  return {
    name: isStreamed ? domain ? `${method} ${domain}` : method : `${method} ${sanitizedUrl}`,
    attributes: getFetchSpanAttributes(url, parsedUrl, method, spanOrigin, client, domain, urlBase)
  };
}
function getFetchSpanAttributes(url, parsedUrl, method, spanOrigin, client, domain, urlBase) {
  const attributes = {
    [Fy]: filterCollectedUrl(stripDataUrlContent(url), client),
    type: "fetch",
    [gl]: method,
    [Wb]: spanOrigin,
    [Vb]: CE,
    [Ab]: "client",
    [Wy]: domain
  };
  if (parsedUrl) {
    if (!isURLObjectRelative(parsedUrl)) {
      attributes[Fy] = filterCollectedUrl(stripDataUrlContent(parsedUrl.href), client);
      attributes[zg] = parsedUrl.hostname;
      attributes[Wg] = parsedUrl.port ? Number(parsedUrl.port) : void 0;
      attributes[Hy] = parsedUrl.pathname;
      attributes[i_] = parsedUrl.protocol.replace(/:$/, "");
    } else if (urlBase) try {
      const resolvedUrl = new URL(url, urlBase);
      attributes[Hy] = resolvedUrl.pathname;
      attributes[i_] = resolvedUrl.protocol.replace(/:$/, "");
    } catch {
    }
    attributes[e_] = filterCollectedUrlQuery(getUrlQuery(parsedUrl.search), client);
    attributes[jy] = filterCollectedUrlFragment(getUrlFragment(parsedUrl.hash), client);
  }
  return attributes;
}

// node_modules/@sentry/core/build/esm/utils/supports.js
var WINDOW = GLOBAL_OBJ;
function _isFetchSupported() {
  if (!("fetch" in WINDOW)) return false;
  try {
    new Headers();
    new Request("data:,");
    new Response();
    return true;
  } catch {
    return false;
  }
}
function isNativeFunction(func) {
  return func && /^function\s+\w+\(\)\s+\{\s+\[native code\]\s+\}$/.test(func.toString());
}
function supportsNativeFetch() {
  if (typeof EdgeRuntime === "string") return true;
  if (!_isFetchSupported()) return false;
  if (isNativeFunction(WINDOW.fetch)) return true;
  let result = false;
  const doc = WINDOW.document;
  if (doc && typeof doc.createElement === "function") try {
    const sandbox = doc.createElement("iframe");
    sandbox.hidden = true;
    doc.head.appendChild(sandbox);
    if (sandbox.contentWindow?.fetch) result = isNativeFunction(sandbox.contentWindow.fetch);
    doc.head.removeChild(sandbox);
  } catch (err) {
    DEBUG_BUILD && debug.warn("Could not create sandbox iframe for pure fetch check, bailing to window.fetch: ", err);
  }
  return result;
}

// node_modules/@sentry/core/build/esm/instrument/fetch.js
function addFetchInstrumentationHandler(handler) {
  const type = "fetch";
  const removeHandler = addHandler(type, handler);
  maybeInstrument(type, () => instrumentFetch());
  return removeHandler;
}
function instrumentFetch(onFetchResolved) {
  if (isBrowser() && !supportsNativeFetch()) return;
  fill(GLOBAL_OBJ, "fetch", function(originalFetch) {
    return new Proxy(originalFetch, { apply(target, _thisArg, args) {
      const virtualError = /* @__PURE__ */ new Error();
      const { method, url } = parseFetchArgs(args);
      const handlerData = {
        args,
        fetchData: {
          method,
          url
        },
        startTimestamp: timestampInSeconds() * 1e3,
        virtualError,
        headers: getHeadersFromFetchArgs(args)
      };
      if (!onFetchResolved) triggerHandlers("fetch", { ...handlerData });
      return Reflect.apply(target, GLOBAL_OBJ, args).then(async (response) => {
        if (onFetchResolved) onFetchResolved(response);
        else triggerHandlers("fetch", {
          ...handlerData,
          endTimestamp: timestampInSeconds() * 1e3,
          response
        });
        return response;
      }, (error2) => {
        triggerHandlers("fetch", {
          ...handlerData,
          endTimestamp: timestampInSeconds() * 1e3,
          error: error2
        });
        if (isError(error2) && error2.stack === void 0) setFetchErrorStack(error2, virtualError.stack);
        else if (isBrowser() && isNativeFunction(target) && isError(error2) && error2.name === "TypeError") addNonEnumerableProperty(error2, "__sentry_fetch_frame__", true);
        const enhanceOption = getClient()?.getOptions().enhanceFetchErrorMessages ?? "always";
        if (enhanceOption !== false && isError(error2) && error2.name === "TypeError" && (error2.message === "Failed to fetch" || error2.message === "Load failed" || error2.message === "NetworkError when attempting to fetch resource.")) try {
          const hostname = new URL(handlerData.fetchData.url, GLOBAL_OBJ.location?.href).host;
          if (hostname) {
            if (enhanceOption === "always") error2.message = `${error2.message} (${hostname})`;
            else setFetchErrorUrlHost(error2, hostname);
          }
        } catch {
        }
        throw error2;
      });
    } });
  });
}
function hasProp(obj, prop) {
  return isObjectLike(obj) && !!obj[prop];
}
function getUrlFromResource(resource) {
  if (typeof resource === "string") return resource;
  if (!resource) return "";
  if (hasProp(resource, "url")) return resource.url;
  if (resource.toString) return resource.toString();
  return "";
}
function parseFetchArgs(fetchArgs) {
  if (fetchArgs.length === 0) return {
    method: "GET",
    url: ""
  };
  if (fetchArgs.length === 2) {
    const [resource, options] = fetchArgs;
    return {
      url: getUrlFromResource(resource),
      method: hasProp(options, "method") ? String(options.method).toUpperCase() : isRequest(resource) && hasProp(resource, "method") ? String(resource.method).toUpperCase() : "GET"
    };
  }
  const arg = fetchArgs[0];
  return {
    url: getUrlFromResource(arg),
    method: hasProp(arg, "method") ? String(arg.method).toUpperCase() : "GET"
  };
}
function getHeadersFromFetchArgs(fetchArgs) {
  const [requestArgument, optionsArgument] = fetchArgs;
  try {
    if (typeof optionsArgument === "object" && optionsArgument !== null && "headers" in optionsArgument && optionsArgument.headers) return new Headers(optionsArgument.headers);
    if (isRequest(requestArgument)) return new Headers(requestArgument.headers);
  } catch {
  }
}

// node_modules/@sentry/core/build/esm/utils/breadcrumb-log-level.js
function getBreadcrumbLogLevelFromHttpStatusCode(statusCode) {
  if (statusCode === void 0) return;
  else if (statusCode >= 400 && statusCode < 500) return "warning";
  else if (statusCode >= 500) return "error";
  else return;
}

// node_modules/@sentry/core/build/esm/utils/lru.js
var LRUMap = class {
  constructor(_maxSize) {
    this._maxSize = _maxSize;
    this._cache = /* @__PURE__ */ new Map();
  }
  /** Get the current size of the cache */
  get size() {
    return this._cache.size;
  }
  /** Get an entry or undefined if it was not in the cache. Re-inserts to update the recently used order */
  get(key) {
    const value = this._cache.get(key);
    if (value === void 0) return;
    this._cache.delete(key);
    this._cache.set(key, value);
    return value;
  }
  /** Insert an entry and evict an older entry if we've reached maxSize */
  set(key, value) {
    this._cache.delete(key);
    if (this._cache.size >= this._maxSize) {
      const nextKey = this._cache.keys().next().value;
      this._cache.delete(nextKey);
    }
    this._cache.set(key, value);
  }
  /** Remove an entry and return the entry if it was in the cache */
  remove(key) {
    const value = this._cache.get(key);
    if (value) this._cache.delete(key);
    return value;
  }
  /** Clear all entries */
  clear() {
    this._cache.clear();
  }
  /** Get all the keys */
  keys() {
    return Array.from(this._cache.keys());
  }
  /** Get all the values */
  values() {
    const values = [];
    this._cache.forEach((value) => values.push(value));
    return values;
  }
};

// node_modules/web-vitals/dist/web-vitals.js
var t = -1;
var n = () => t;
var e2 = (n3) => {
  addEventListener("pageshow", (e3) => {
    e3.persisted && (t = e3.timeStamp, n3(e3));
  }, true);
};
var i = (t3, n3, e3, i3) => {
  let o2, s3;
  return (a2) => {
    n3.value >= 0 && (a2 || i3) && (s3 = n3.value - (o2 ?? 0), (s3 || void 0 === o2) && (o2 = n3.value, n3.delta = s3, n3.rating = ((t4, n4) => t4 > n4[1] ? "poor" : t4 > n4[0] ? "needs-improvement" : "good")(n3.value, e3), t3(n3)));
  };
};
var o = (t3) => {
  requestAnimationFrame(() => requestAnimationFrame(() => t3()));
};
var s2 = () => {
  const t3 = performance.getEntriesByType("navigation")[0];
  if (t3 && t3.responseStart > 0 && t3.responseStart < performance.now()) return t3;
};
var a = () => s2()?.activationStart ?? 0;
var r = -1;
var c = /* @__PURE__ */ new Set();
var f = () => "hidden" !== document.visibilityState || document.prerendering ? 1 / 0 : 0;
var h2 = (t3) => {
  if ("hidden" === document.visibilityState) {
    if ("visibilitychange" === t3.type) for (const t4 of c) t4();
    isFinite(r) || (r = "visibilitychange" === t3.type ? t3.timeStamp : 0, removeEventListener("prerenderingchange", h2, true));
  }
};
var d2 = (t3 = false) => {
  if (t3 && (r = 1 / 0), r < 0) {
    const t4 = a(), n3 = document.prerendering ? void 0 : globalThis.performance.getEntriesByType("visibility-state").find((n4) => "hidden" === n4.name && n4.startTime >= t4)?.startTime;
    r = n3 ?? f(), addEventListener("visibilitychange", h2, true), addEventListener("prerenderingchange", h2, true), e2(() => {
      setTimeout(() => {
        r = f();
      });
    });
  }
  return { get firstHiddenTime() {
    return r;
  }, onHidden(t4) {
    c.add(t4);
  } };
};
var l2 = (t3, e3 = -1, i3, o2 = 0, r2, c2, f2) => {
  const h3 = s2(), d3 = h3?.navigationId || 0;
  let l3 = "navigate";
  i3 ? l3 = i3 : n() >= 0 ? l3 = "back-forward-cache" : h3 && (document.prerendering || a() > 0 ? l3 = "prerender" : document.wasDiscarded ? l3 = "restore" : h3.type && (l3 = h3.type.replace(/_/g, "-")));
  return { name: t3, value: e3, rating: "good", delta: 0, entries: [], id: `v6-${Date.now()}-${Math.floor(8999999999999 * Math.random()) + 1e12}`, navigationType: l3, navigationId: o2 || d3, navigationInteractionId: r2, navigationURL: c2 || h3?.name, navigationStartTime: f2 || 0 };
};
var g = /* @__PURE__ */ new WeakMap();
function u2(t3, n3) {
  let e3 = g.get(n3);
  return e3 || (e3 = /* @__PURE__ */ new WeakMap(), g.set(n3, e3)), e3.get(t3) || e3.set(t3, new n3()), e3.get(t3);
}
var v = class {
  t;
  i = 0;
  o = [];
  h(t3) {
    if (t3.hadRecentInput) return;
    const n3 = this.o[0], e3 = this.o.at(-1);
    this.i && n3 && e3 && t3.startTime - e3.startTime < 1e3 && t3.startTime - n3.startTime < 5e3 ? (this.i += t3.value, this.o.push(t3)) : (this.i = t3.value, this.o = [t3]), this.t?.(t3);
  }
};
var m2 = (t3, n3, e3 = {}) => {
  try {
    const i3 = t3.filter((t4) => PerformanceObserver.supportedEntryTypes.includes(t4));
    if (i3.length > 0) {
      const t4 = new PerformanceObserver((t5) => {
        queueMicrotask(() => {
          const e4 = t5.getEntries();
          i3.length > 1 && e4.sort((t6, n4) => t6.startTime + t6.duration - (n4.startTime + n4.duration)), n3(e4);
        });
      });
      for (const n4 of i3) t4.observe({ type: n4, buffered: true, ...e3 });
      return t4;
    }
  } catch {
  }
};
var p2 = (t3) => globalThis.PerformanceObserver?.supportedEntryTypes?.includes("soft-navigation") && "function" == typeof globalThis.PerformanceSoftNavigation?.prototype?.getLargestInteractionContentfulPaint && t3 && t3.reportSoftNavs;
var b2 = (t3, n3) => {
  if (t3.set(n3.navigationId, n3), t3.size > 2) {
    const n4 = t3.keys().next().value;
    void 0 !== n4 && t3.delete(n4);
  }
};
var T = (t3) => {
  let n3 = false;
  return () => {
    n3 || (t3(), n3 = true);
  };
};
var y = class {
  l;
};
var _2 = (t3) => {
  document.prerendering ? addEventListener("prerenderingchange", t3, true) : t3();
};
var E2 = [1800, 3e3];
var M2 = (t3, s3 = {}) => {
  const r2 = p2(s3);
  _2(() => {
    const c2 = u2(s3, y), f2 = d2();
    let h3, g2 = l2("FCP");
    const v2 = m2(["paint"], (t4) => {
      for (const n3 of t4) "first-contentful-paint" === n3.name && (v2.disconnect(), n3.startTime < f2.firstHiddenTime && (g2.value = Math.max(n3.startTime - a(), 0), g2.entries.push(n3), g2.navigationId = n3.navigationId || g2.navigationId, h3(true)));
    });
    if (v2 && (h3 = i(t3, g2, E2, s3.reportAllChanges), e2((e3) => {
      g2 = l2("FCP", -1, "back-forward-cache", g2.navigationId, g2.navigationInteractionId, g2.navigationURL, n()), h3 = i(t3, g2, E2, s3.reportAllChanges), o(() => {
        g2.value = performance.now() - e3.timeStamp, h3(true);
      });
    })), r2) {
      m2(["soft-navigation"], (n3) => {
        n3.forEach((n4) => {
          c2.l && n4.navigationId && b2(c2.l, n4);
          const e3 = Math.max((n4.presentationTime || n4.paintTime || 0) - n4.startTime, 0);
          g2 = l2("FCP", e3, "soft-navigation", n4.navigationId, n4.interactionId, n4.name, n4.startTime), h3 = i(t3, g2, E2, s3.reportAllChanges), h3(true);
        });
      }, s3);
    }
  });
};
var L2 = [0.1, 0.25];
var P2 = (t3, s3 = {}) => {
  const a2 = d2();
  M2(T(() => {
    let r2, c2 = l2("CLS", 0);
    const f2 = u2(s3, v), h3 = (n3, e3, o2, a3, h4) => {
      c2 = l2("CLS", 0, n3, e3, o2, a3, h4), f2.i = 0, r2 = i(t3, c2, L2, s3.reportAllChanges);
    }, d3 = (t4 = false) => {
      f2.i > c2.value && (c2.value = f2.i, c2.entries = f2.o), r2(t4);
    }, g2 = (t4) => {
      d3(true), h3("soft-navigation", t4.navigationId, t4.interactionId, t4.name, t4.startTime);
    }, b3 = (t4) => {
      for (const n3 of t4) "soft-navigation" !== n3.entryType ? f2.h(n3) : g2(n3);
      d3();
    }, T2 = ["layout-shift"];
    p2(s3) && T2.push("soft-navigation");
    const y2 = m2(T2, b3);
    y2 && (r2 = i(t3, c2, L2, s3.reportAllChanges), a2.onHidden(() => {
      b3(y2.takeRecords()), r2(true);
    }), e2(() => {
      h3("back-forward-cache", c2.navigationId, c2.navigationInteractionId, c2.navigationURL, n()), o(r2);
    }), setTimeout(r2));
  }));
};
var w = 0;
var I = 1 / 0;
var k2 = 0;
var C = (t3) => {
  for (const n3 of t3) n3.interactionId && (I = Math.min(I, n3.interactionId), k2 = Math.max(k2, n3.interactionId), w = k2 ? (k2 - I) / 7 + 1 : 0);
};
var F;
var N = () => F ? w : performance.interactionCount ?? 0;
var B = () => {
  "interactionCount" in performance || F || (F = m2(["event"], C, { durationThreshold: 0 }));
};
var S2 = class {
  u = 0;
  v = [];
  m = /* @__PURE__ */ new Map();
  p;
  T;
  _() {
    return N() - this.u;
  }
  M() {
    this.u = N(), this.v.length = 0, this.m.clear();
  }
  L(t3) {
    const n3 = this._(), e3 = Math.min(this.v.length - 1, Math.floor(n3 / 50));
    return !n3 || -1 !== e3 || "soft-navigation" !== t3 && "back-forward-cache" !== t3 ? this.v[e3] : { P: 8, id: -1, entries: [] };
  }
  h(t3) {
    if (this.p?.(t3), !t3.interactionId) return;
    const n3 = this.v.at(-1);
    let e3 = this.m.get(t3.interactionId);
    if (e3 || this.v.length < 10 || t3.duration > n3.P) {
      if (e3 ? t3.duration > e3.P ? (e3.entries = [t3], e3.P = t3.duration) : t3.duration === e3.P && t3.startTime === e3.entries[0].startTime && e3.entries.push(t3) : (e3 = { id: t3.interactionId, entries: [t3], P: t3.duration }, this.m.set(e3.id, e3), this.v.push(e3)), this.v.sort((t4, n4) => n4.P - t4.P), this.v.length > 10) {
        const t4 = this.v.splice(10);
        for (const n4 of t4) this.m.delete(n4.id);
      }
      this.T?.(e3);
    }
  }
};
var q2 = (t3) => {
  const n3 = "requestIdleCallback" in globalThis ? 1e3 : 0, e3 = globalThis.requestIdleCallback || setTimeout, i3 = globalThis.cancelIdleCallback || clearTimeout;
  if ("hidden" === document.visibilityState) t3();
  else {
    const o2 = T(t3);
    let s3 = -1;
    const a2 = () => {
      i3(s3), o2();
    };
    addEventListener("visibilitychange", a2, { once: true, capture: true }), s3 = e3(() => {
      removeEventListener("visibilitychange", a2, { capture: true }), o2();
    }, { timeout: n3 });
  }
};
var A = [200, 500];
var x = (t3, o2 = {}) => {
  if (!globalThis.PerformanceEventTiming || !("interactionId" in PerformanceEventTiming.prototype)) return;
  const s3 = d2();
  _2(() => {
    B();
    let a2, r2 = l2("INP");
    const c2 = u2(o2, S2), f2 = (n3, e3, s4, f3, h4) => {
      c2.M(), r2 = l2("INP", -1, n3, e3, s4, f3, h4), a2 = i(t3, r2, A, o2.reportAllChanges);
    }, h3 = () => {
      const t4 = c2.L(r2.navigationType);
      t4 && t4.P !== r2.value && (r2.value = t4.P, r2.entries = t4.entries, a2());
    }, d3 = (t4) => {
      h3(), a2(true), f2("soft-navigation", t4.navigationId, t4.interactionId, t4.name, t4.startTime);
    }, g2 = (t4, n3 = false) => {
      q2(() => {
        for (const n4 of t4) "soft-navigation" !== n4.entryType ? c2.h(n4) : d3(n4);
        h3(), n3 && a2(true);
      });
    }, v2 = ["event", "first-input"];
    p2(o2) && v2.push("soft-navigation");
    const b3 = m2(v2, g2, { ...o2, durationThreshold: o2.durationThreshold ?? 40 });
    a2 = i(t3, r2, A, o2.reportAllChanges), b3 && (s3.onHidden(() => {
      g2(b3.takeRecords(), true);
    }), e2(() => {
      f2("back-forward-cache", r2.navigationId, r2.navigationInteractionId, r2.navigationURL, n());
    }));
  });
};
var H2 = class {
  p;
  l;
  h(t3) {
    this.p?.(t3);
  }
};
var O = [2500, 4e3];
var U = (t3, s3 = {}) => {
  let r2 = false;
  const c2 = p2(s3);
  _2(() => {
    let f2, h3 = d2(), g2 = l2("LCP");
    const v2 = u2(s3, H2), p3 = (n3, e3, o2, a2, c3) => {
      g2 = l2("LCP", -1, n3, e3, o2, a2, c3), f2 = i(t3, g2, O, s3.reportAllChanges), r2 = false, "soft-navigation" === n3 && (h3 = d2(true));
    }, T2 = (t4) => {
      v2.l && t4.navigationId && b2(v2.l, t4), r2 || f2(true), p3("soft-navigation", t4.navigationId, t4.interactionId, t4.name, t4.startTime);
      const n3 = t4.getLargestInteractionContentfulPaint?.();
      n3 && y2([n3]);
    }, y2 = (t4) => {
      s3.reportAllChanges || c2 || (t4 = t4.slice(-1));
      for (const n3 of t4) {
        if (!n3) continue;
        if ("soft-navigation" === n3.entryType) {
          T2(n3);
          continue;
        }
        let t5 = 0, e3 = [], i3 = n3.startTime;
        if ("largest-contentful-paint" === n3.entryType) t5 = Math.max(n3.startTime - a(), 0), v2.h(n3), e3 = [n3];
        else if ("interaction-contentful-paint" === n3.entryType) {
          const o2 = n3;
          if (!g2.navigationId) continue;
          if ("interactionId" in o2 && o2.interactionId != g2.navigationInteractionId) continue;
          i3 = o2.largestContentfulPaint?.renderTime || 0, t5 = Math.max(i3 - n3.startTime, 0), o2.largestContentfulPaint && (v2.h(o2.largestContentfulPaint), e3 = [o2.largestContentfulPaint]);
        }
        i3 < h3.firstHiddenTime && (g2.value = t5, g2.entries = e3, f2());
      }
    }, _3 = ["largest-contentful-paint"];
    c2 && _3.push("interaction-contentful-paint", "soft-navigation");
    const E3 = m2(_3, y2);
    if (E3) {
      f2 = i(t3, g2, O, s3.reportAllChanges);
      const a2 = ["keydown", "click", "visibilitychange"], h4 = (t4) => {
        if (t4.isTrusted && !r2) {
          const t5 = g2.id;
          q2(() => {
            if (!r2) {
              if (!c2) {
                E3.disconnect();
                for (const t6 of a2) removeEventListener(t6, h4, { capture: true });
              }
              t5 === g2.id && (r2 = true, f2(true));
            }
          });
        }
      };
      for (const t4 of a2) addEventListener(t4, h4, { capture: true });
      e2((e3) => {
        p3("back-forward-cache", g2.navigationId, g2.navigationInteractionId, g2.navigationURL, n()), f2 = i(t3, g2, O, s3.reportAllChanges), o(() => {
          g2.value = performance.now() - e3.timeStamp, r2 = true, f2(true);
        });
      });
    }
  });
};
var W = [800, 1800];
var $ = (t3) => {
  document.prerendering ? _2(() => $(t3)) : "complete" !== document.readyState ? addEventListener("load", () => $(t3), true) : setTimeout(t3);
};
var D2 = (t3, o2 = {}) => {
  const r2 = p2(o2);
  let c2 = l2("TTFB"), f2 = i(t3, c2, W, o2.reportAllChanges);
  $(() => {
    const h3 = s2();
    if (h3) {
      const s3 = h3.responseStart;
      if (c2.value = Math.max(s3 - a(), 0), c2.entries = [h3], f2(true), e2(() => {
        c2 = l2("TTFB", 0, "back-forward-cache", c2.navigationId, c2.navigationInteractionId, c2.navigationURL, n()), f2 = i(t3, c2, W, o2.reportAllChanges), f2(true);
      }), r2) {
        m2(["soft-navigation"], (n3) => {
          n3.forEach((n4) => {
            n4.navigationId && (c2 = l2("TTFB", 0, "soft-navigation", n4.navigationId, n4.interactionId, n4.name, n4.startTime), c2.entries = [n4], f2 = i(t3, c2, W, o2.reportAllChanges), f2(true));
          });
        }, o2);
      }
    }
  });
};

// node_modules/@sentry/browser-utils/build/esm/debug-build.js
var DEBUG_BUILD2 = typeof __SENTRY_DEBUG__ === "undefined" || __SENTRY_DEBUG__;

// node_modules/@sentry/browser-utils/build/esm/instrumentation/performanceObserver.js
var handlers2 = {};
var instrumented2 = {};
var _previousCls;
var _previousLcp;
var _previousTtfb;
var _previousInp;
var _previousFcp;
var stopListeners = {};
var _reportSoftNavs = false;
var _reportBfcache = false;
function enableSoftNavigationReporting() {
  _reportSoftNavs = true;
}
function enableBfcacheReporting() {
  _reportBfcache = true;
}
function addClsInstrumentationHandler(callback, stopOnCallback = false) {
  return addMetricObserver("cls", callback, instrumentCls, _previousCls, stopOnCallback);
}
function addLcpInstrumentationHandler(callback, stopOnCallback = false) {
  return addMetricObserver("lcp", callback, instrumentLcp, _previousLcp, stopOnCallback);
}
function addTtfbInstrumentationHandler(callback) {
  return addMetricObserver("ttfb", callback, instrumentTtfb, _previousTtfb);
}
function addFcpInstrumentationHandler(callback) {
  return addMetricObserver("fcp", callback, instrumentFcp, _previousFcp);
}
function addInpInstrumentationHandler(callback) {
  return addMetricObserver("inp", callback, instrumentInp, _previousInp);
}
function addPerformanceInstrumentationHandler(type, callback) {
  addHandler2(type, callback);
  if (!instrumented2[type]) {
    instrumentPerformanceObserver(type);
    instrumented2[type] = true;
  }
  return getCleanupCallback(type, callback);
}
function triggerHandlers2(type, data) {
  const typeHandlers = handlers2[type];
  if (!typeHandlers?.length) return;
  for (const handler of typeHandlers) try {
    handler(data);
  } catch (e3) {
    DEBUG_BUILD2 && debug.error(`Error while triggering instrumentation handler.
Type: ${type}
Name: ${getFunctionName(handler)}
Error:`, e3);
  }
}
function unlessBfcacheDisabled(callback) {
  return (metric) => {
    if (!_reportBfcache && metric.navigationType === "back-forward-cache") return;
    callback(metric);
  };
}
function instrumentCls() {
  if (!("at" in Array.prototype)) return;
  return P2(unlessBfcacheDisabled((metric) => {
    triggerHandlers2("cls", { metric });
    _previousCls = metric;
  }), {
    reportAllChanges: !_reportSoftNavs && !_reportBfcache,
    reportSoftNavs: _reportSoftNavs
  });
}
function instrumentLcp() {
  return U(unlessBfcacheDisabled((metric) => {
    triggerHandlers2("lcp", { metric });
    _previousLcp = metric;
  }), {
    reportAllChanges: !_reportSoftNavs && !_reportBfcache,
    reportSoftNavs: _reportSoftNavs
  });
}
function instrumentTtfb() {
  return D2(unlessBfcacheDisabled((metric) => {
    triggerHandlers2("ttfb", { metric });
    _previousTtfb = metric;
  }));
}
function instrumentFcp() {
  return M2(unlessBfcacheDisabled((metric) => {
    triggerHandlers2("fcp", { metric });
    _previousFcp = metric;
  }));
}
function instrumentInp() {
  return x(unlessBfcacheDisabled((metric) => {
    triggerHandlers2("inp", { metric });
    _previousInp = metric;
  }), { reportSoftNavs: _reportSoftNavs });
}
function addMetricObserver(type, callback, instrumentFn, previousValue, stopOnCallback = false) {
  addHandler2(type, callback);
  if (!instrumented2[type]) {
    instrumented2[type] = true;
    Promise.resolve().then(() => {
      stopListeners[type] = instrumentFn();
    });
  }
  if (previousValue) callback({ metric: previousValue });
  return getCleanupCallback(type, callback, stopOnCallback);
}
function instrumentPerformanceObserver(type) {
  const options = {
    type,
    buffered: true
  };
  if (type === "event") options.durationThreshold = 0;
  try {
    if (PerformanceObserver.supportedEntryTypes.includes(type)) new PerformanceObserver((list) => {
      Promise.resolve().then(() => {
        triggerHandlers2(type, { entries: list.getEntries() });
      });
    }).observe(options);
  } catch {
  }
}
function addHandler2(type, handler) {
  handlers2[type] = handlers2[type] || [];
  handlers2[type].push(handler);
}
function getCleanupCallback(type, callback, stopOnCleanup = false) {
  return () => {
    if (stopOnCleanup) stopListeners[type]?.();
    const typeHandlers = handlers2[type];
    if (!typeHandlers) return;
    const index = typeHandlers.indexOf(callback);
    if (index !== -1) typeHandlers.splice(index, 1);
  };
}
function isPerformanceEventTiming(entry) {
  return "duration" in entry;
}

// node_modules/@sentry/browser-utils/build/esm/types.js
var WINDOW2 = GLOBAL_OBJ;

// node_modules/@sentry/browser-utils/build/esm/web-vitals/softNavs.js
var MAX_TRACKED_NAVIGATIONS = 5;
var INTERACTION_MATCH_TOLERANCE_MS = 5;
var _pendingNavigation;
var _pendingInteraction;
var _lastInteractionTimestamp;
var _interactionIdToNavigationSpan = new LRUMap(MAX_TRACKED_NAVIGATIONS);
var _navigationIdToNavigationSpan = new LRUMap(MAX_TRACKED_NAVIGATIONS);
var _correlationStarted = false;
function interactionMatches(entryStartTime, interactionTimestamp) {
  return Math.abs(entryStartTime - interactionTimestamp) <= INTERACTION_MATCH_TOLERANCE_MS;
}
function supportsSoftNavigations() {
  try {
    return PerformanceObserver.supportedEntryTypes.includes("soft-navigation") && typeof WINDOW2.PerformanceSoftNavigation?.prototype?.getLargestInteractionContentfulPaint === "function";
  } catch {
    return false;
  }
}
function startSoftNavigationCorrelation(client) {
  if (_correlationStarted || !supportsSoftNavigations()) return;
  _correlationStarted = true;
  const onInteraction = (event) => {
    if (event.isTrusted) _lastInteractionTimestamp = event.timeStamp;
  };
  WINDOW2.addEventListener("click", onInteraction, {
    capture: true,
    passive: true
  });
  WINDOW2.addEventListener("keydown", onInteraction, {
    capture: true,
    passive: true
  });
  client.on("spanStart", (span) => {
    if (spanToJSON(span).attributes?.[Vb] !== "navigation") return;
    _pendingNavigation = void 0;
    const interactionTimestamp = _lastInteractionTimestamp;
    if (interactionTimestamp == null) return;
    if (_pendingInteraction?.interactionTimestamp === interactionTimestamp) {
      _interactionIdToNavigationSpan.set(_pendingInteraction.interactionId, span);
      _pendingInteraction = void 0;
      return;
    }
    _pendingNavigation = {
      span,
      interactionTimestamp
    };
  });
  const bindInteractionToNavigationSpan = ({ entries }) => {
    for (const entry of entries) {
      if (!isPerformanceEventTiming(entry) || !entry.interactionId) continue;
      const pending = _pendingNavigation;
      if (pending && interactionMatches(entry.startTime, pending.interactionTimestamp)) {
        _interactionIdToNavigationSpan.set(entry.interactionId, pending.span);
        _pendingNavigation = void 0;
        continue;
      }
      if (_interactionIdToNavigationSpan.get(entry.interactionId)) continue;
      if (_lastInteractionTimestamp != null && interactionMatches(entry.startTime, _lastInteractionTimestamp)) _pendingInteraction = {
        interactionId: entry.interactionId,
        interactionTimestamp: _lastInteractionTimestamp
      };
    }
  };
  addPerformanceInstrumentationHandler("event", bindInteractionToNavigationSpan);
  addPerformanceInstrumentationHandler("first-input", bindInteractionToNavigationSpan);
  addPerformanceInstrumentationHandler("soft-navigation", ({ entries }) => {
    for (const entry of entries) {
      const span = _interactionIdToNavigationSpan.get(entry.interactionId);
      if (!span) {
        DEBUG_BUILD2 && debug.log(`[SoftNav] No navigation span found for soft navigation ${entry.navigationId}`, entry);
        continue;
      }
      _navigationIdToNavigationSpan.set(entry.navigationId, span);
      span.setAttribute(Zt, entry.navigationId);
    }
  });
}
function getNavigationSpanForMetric(metric) {
  if (metric.navigationType !== "soft-navigation") return;
  const span = _navigationIdToNavigationSpan.get(metric.navigationId);
  if (span) return span;
  return metric.navigationInteractionId != null ? _interactionIdToNavigationSpan.get(metric.navigationInteractionId) : void 0;
}

// node_modules/@sentry/browser-utils/build/esm/performance/utils.js
function isMeasurementValue(value) {
  return typeof value === "number" && isFinite(value);
}
function startAndEndSpan(parentSpan, startTimeInSeconds, endTime, { ...ctx }) {
  const parentStartTime = spanToStaticSpanJSON(parentSpan).start_timestamp;
  if (parentStartTime && parentStartTime > startTimeInSeconds) {
    if (typeof parentSpan.updateStartTime === "function") parentSpan.updateStartTime(startTimeInSeconds);
  }
  return withActiveSpan(parentSpan, () => {
    const span = startInactiveSpan2({
      startTime: startTimeInSeconds,
      ...ctx
    });
    if (span) span.end(endTime);
    return span;
  });
}
function getBrowserPerformanceAPI() {
  return WINDOW2.addEventListener && WINDOW2.performance;
}
function msToSec(time) {
  return time / 1e3;
}
function extractNetworkProtocol(nextHopProtocol) {
  let name = "unknown";
  let version = "unknown";
  let _name = "";
  for (const char of nextHopProtocol) {
    if (char === "/") {
      [name, version] = nextHopProtocol.split("/");
      break;
    }
    if (!isNaN(Number(char))) {
      name = _name === "h" ? "http" : _name;
      version = nextHopProtocol.split(_name)[1];
      break;
    }
    _name += char;
  }
  if (_name === nextHopProtocol) name = _name;
  return {
    name,
    version
  };
}
function supportsWebVital(entryType) {
  try {
    return PerformanceObserver.supportedEntryTypes.includes(entryType);
  } catch {
    return false;
  }
}

// node_modules/@sentry/browser-utils/build/esm/performance/resourceTiming.js
function resourceTimingToSpanAttributes(resourceTiming) {
  const timingSpanData = {};
  if (resourceTiming.nextHopProtocol != void 0) {
    const { name, version } = extractNetworkProtocol(resourceTiming.nextHopProtocol);
    timingSpanData[Kd] = version;
    timingSpanData[zd] = name;
  }
  if (performanceTimeToSeconds(resourceTiming.startTime) === void 0) return timingSpanData;
  const getAbsoluteTime2 = (time) => time ? performanceTimeToSeconds(time, resourceTiming.startTime) : time;
  return dropUndefinedKeysFromObject({
    ...timingSpanData,
    [hl]: getAbsoluteTime2(resourceTiming.redirectStart),
    [_l]: getAbsoluteTime2(resourceTiming.redirectEnd),
    [Ol]: getAbsoluteTime2(resourceTiming.workerStart),
    [ul]: getAbsoluteTime2(resourceTiming.fetchStart),
    [cl]: getAbsoluteTime2(resourceTiming.domainLookupStart),
    [pl]: getAbsoluteTime2(resourceTiming.domainLookupEnd),
    [nl]: getAbsoluteTime2(resourceTiming.connectStart),
    [El]: getAbsoluteTime2(resourceTiming.secureConnectionStart),
    [rl]: getAbsoluteTime2(resourceTiming.connectEnd),
    [vl]: getAbsoluteTime2(resourceTiming.requestStart),
    [Sl]: getAbsoluteTime2(resourceTiming.responseStart),
    [kl]: getAbsoluteTime2(resourceTiming.responseEnd),
    [Il]: resourceTiming.responseStart != null ? msToSec(resourceTiming.responseStart) : void 0
  });
}
function dropUndefinedKeysFromObject(attrs) {
  return Object.fromEntries(Object.entries(attrs).filter(([, value]) => value != null));
}

// node_modules/@sentry/browser-utils/build/esm/performance/entries.js
var MAX_INT_AS_BYTES = 2147483647;
var _performanceCursor = 0;
var _resourceCursor = 0;
function startTrackingLongTasks() {
  addPerformanceInstrumentationHandler("longtask", ({ entries }) => {
    const parent = getActiveSpan();
    if (!parent) return;
    const { attributes: parentAttributes, start_timestamp: parentStartTimestamp } = spanToJSON(parent);
    for (const entry of entries) {
      const startTime = performanceTimeToSeconds(entry.startTime);
      if (!startTime) continue;
      const duration = msToSec(entry.duration);
      if (parentAttributes[Vb] === "navigation" && parentStartTimestamp && startTime < parentStartTimestamp) continue;
      startAndEndSpan(parent, startTime, startTime + duration, {
        name: UI_LONG_TASK_SPAN_NAME_FALLBACK,
        op: h,
        attributes: { [Wb]: "auto.ui.browser.metrics" }
      });
    }
  });
}
function startTrackingLongAnimationFrames() {
  new PerformanceObserver((list) => {
    const parent = getActiveSpan();
    if (!parent) return;
    for (const entry of list.getEntries()) {
      const startTime = performanceTimeToSeconds(entry.startTime);
      if (!startTime || !entry.scripts[0]) continue;
      const { start_timestamp: parentStartTimestamp, attributes: { [Vb]: parentOp } } = spanToJSON(parent);
      if (parentOp === "navigation" && parentStartTimestamp && startTime < parentStartTimestamp) continue;
      const duration = msToSec(entry.duration);
      const attributes = { [Wb]: "auto.ui.browser.metrics" };
      const { invoker, invokerType, sourceURL, sourceFunctionName, sourceCharPosition } = entry.scripts.reduce((longest, script) => script.duration > longest.duration ? script : longest);
      attributes[si] = invoker;
      attributes[ri] = invokerType;
      if (sourceURL) attributes[ka] = sourceURL;
      if (sourceFunctionName) attributes[Ta] = sourceFunctionName;
      if (sourceCharPosition !== -1) attributes[ni] = sourceCharPosition;
      startAndEndSpan(parent, startTime, startTime + duration, {
        name: UI_LONG_TASK_SPAN_NAME_FALLBACK,
        op: q,
        attributes
      });
    }
  }).observe({
    type: "long-animation-frame",
    buffered: true
  });
}
function addPerformanceEntries(span, options) {
  const { spanStreamingEnabled } = options;
  const cursor = forEachPerformanceEntry(span, _performanceCursor, (entry, startTimestamp, duration) => {
    switch (entry.entryType) {
      case "navigation":
        _addNavigationSpans(span, entry, spanStreamingEnabled);
        break;
      case "paint":
        _addPaintSpan(span, entry, startTimestamp, duration);
    }
  });
  if (cursor === void 0) return;
  _performanceCursor = cursor;
  _trackNavigator(span, spanStreamingEnabled);
}
function addResourceSpans(span, options) {
  const { spanStreamingEnabled, ignoreResourceSpans } = options;
  const cursor = forEachPerformanceEntry(span, _resourceCursor, (entry, startTimestamp, duration) => {
    if (entry.entryType === "resource") _addResourceSpans(span, entry, entry.name, startTimestamp, duration, ignoreResourceSpans, spanStreamingEnabled);
  });
  if (cursor !== void 0) _resourceCursor = cursor;
}
function forEachPerformanceEntry(span, cursor, callback) {
  const performance2 = getBrowserPerformanceAPI();
  if (!performance2?.getEntries) return;
  const performanceEntries = performance2.getEntries();
  const { attributes, start_timestamp: transactionStartTime } = spanToJSON(span);
  performanceEntries.slice(cursor).forEach((entry) => {
    const startTimestamp = performanceTimeToSeconds(entry.startTime);
    if (!startTimestamp) return;
    const duration = msToSec(Math.max(0, entry.duration));
    if (attributes[Vb] === "navigation" && transactionStartTime && startTimestamp < transactionStartTime) return;
    callback(entry, startTimestamp, duration);
  });
  return Math.max(performanceEntries.length - 1, 0);
}
function _addPaintSpan(span, entry, startTimestamp, duration) {
  startAndEndSpan(span, startTimestamp, startTimestamp + duration, {
    name: entry.name,
    attributes: {
      [Vb]: s,
      [Wb]: "auto.resource.browser.metrics",
      [ei]: entry.name
    }
  });
}
function _addNavigationSpans(span, entry, spanStreamingEnabled) {
  _addPerformanceNavigationTiming(span, entry, "unloadEvent", spanStreamingEnabled);
  _addPerformanceNavigationTiming(span, entry, "redirect", spanStreamingEnabled);
  _addPerformanceNavigationTiming(span, entry, "domContentLoadedEvent", spanStreamingEnabled);
  _addPerformanceNavigationTiming(span, entry, "loadEvent", spanStreamingEnabled);
  _addPerformanceNavigationTiming(span, entry, "connect", spanStreamingEnabled);
  _addPerformanceNavigationTiming(span, entry, "secureConnection", spanStreamingEnabled);
  _addPerformanceNavigationTiming(span, entry, "fetch", spanStreamingEnabled);
  _addPerformanceNavigationTiming(span, entry, "domainLookup", spanStreamingEnabled);
  _addRequest(span, entry, spanStreamingEnabled);
}
function _navigationTimeToSeconds(entry, time) {
  return performanceTimeToSeconds(time, entry.startTime);
}
var NAVIGATION_TIMING_SPAN_OPS = {
  secureConnection: p,
  fetch: P,
  domainLookup: m,
  unloadEvent: S,
  redirect: d,
  connect: L,
  domContentLoadedEvent: l,
  loadEvent: D
};
function _addPerformanceNavigationTiming(span, entry, event, spanStreamingEnabled) {
  const end = entry[_getEndPropertyNameForNavigationTiming(event)];
  const start = entry[`${event}Start`];
  if (!start || !end) return;
  const op = NAVIGATION_TIMING_SPAN_OPS[event];
  const filteredUrl = filterCollectedUrl(entry.name);
  startAndEndSpan(span, _navigationTimeToSeconds(entry, start), _navigationTimeToSeconds(entry, end), {
    name: spanStreamingEnabled ? BROWSER_NAVIGATION_TIMING_SPAN_NAMES[op] : filteredUrl,
    attributes: {
      [Vb]: op,
      [Wb]: "auto.ui.browser.metrics",
      [Fy]: filteredUrl,
      ...event === "redirect" && entry.redirectCount != null ? { "http.redirect_count": entry.redirectCount } : {}
    }
  });
}
function _getEndPropertyNameForNavigationTiming(event) {
  if (event === "secureConnection") return "connectEnd";
  if (event === "fetch") return "domainLookupStart";
  return `${event}End`;
}
function _addRequest(span, entry, spanStreamingEnabled) {
  const requestStartTimestamp = _navigationTimeToSeconds(entry, entry.requestStart);
  const responseEndTimestamp = _navigationTimeToSeconds(entry, entry.responseEnd);
  const responseStartTimestamp = _navigationTimeToSeconds(entry, entry.responseStart);
  if (entry.responseEnd) {
    const filteredUrl = filterCollectedUrl(entry.name);
    startAndEndSpan(span, requestStartTimestamp, responseEndTimestamp, {
      name: spanStreamingEnabled ? BROWSER_NAVIGATION_TIMING_SPAN_NAMES[M] : filteredUrl,
      attributes: {
        [Vb]: M,
        [Wb]: "auto.ui.browser.metrics",
        [Fy]: filteredUrl
      }
    });
    startAndEndSpan(span, responseStartTimestamp, responseEndTimestamp, {
      name: spanStreamingEnabled ? BROWSER_NAVIGATION_TIMING_SPAN_NAMES[b] : filteredUrl,
      attributes: {
        [Vb]: b,
        [Wb]: "auto.ui.browser.metrics",
        [Fy]: filteredUrl
      }
    });
  }
}
function _addResourceSpans(span, entry, resourceUrl, startTimestamp, duration, ignoredResourceSpanOps, spanStreamingEnabled) {
  if (entry.initiatorType === "xmlhttprequest" || entry.initiatorType === "fetch") return;
  const op = entry.initiatorType ? `resource.${entry.initiatorType}` : u;
  if (ignoredResourceSpanOps?.includes(op)) return;
  const attributes = { [Wb]: "auto.resource.browser.metrics" };
  const parsedUrl = parseUrl(resourceUrl);
  if (parsedUrl.protocol) attributes[i_] = parsedUrl.protocol.split(":").pop();
  const host = parsedUrl.host?.replace(/^.*@/, "");
  if (host) attributes[zg] = host;
  const domain = host?.replace(/:\d+$/, "");
  if (domain) attributes[Wy] = domain;
  attributes[Tl] = resourceUrl.includes(WINDOW2.location.origin);
  const filteredUrl = filterCollectedUrl(resourceUrl);
  attributes[Fy] = filteredUrl;
  _setResourceRequestAttributes(entry, attributes, [
    ["responseStatus", Ml],
    ["transferSize", Ll],
    ["encodedBodySize", wl],
    ["decodedBodySize", Al],
    ["renderBlockingStatus", dm],
    ["deliveryType", Cl]
  ]);
  const attributesWithResourceTiming = {
    ...attributes,
    ...resourceTimingToSpanAttributes(entry)
  };
  const endTimestamp = startTimestamp + duration;
  startAndEndSpan(span, startTimestamp, endTimestamp, {
    name: spanStreamingEnabled ? domain || RESOURCE_SPAN_NAME_FALLBACK : filteredUrl.replace(WINDOW2.location.origin, ""),
    op,
    attributes: attributesWithResourceTiming
  });
}
function _trackNavigator(span, spanStreamingEnabled) {
  const navigator = WINDOW2.navigator;
  if (!navigator) return;
  const connection = navigator.connection;
  if (connection) {
    if (connection.effectiveType) span.setAttribute(spanStreamingEnabled ? Dd : Fs, connection.effectiveType);
    if (connection.type) span.setAttribute(spanStreamingEnabled ? Md : Aa, connection.type);
    if (isMeasurementValue(connection.rtt)) {
      if (spanStreamingEnabled) span.setAttribute(Ld, connection.rtt);
      else if (spanToJSON(span).attributes[Vb] === "pageload") setMeasurement("connection.rtt", connection.rtt, "millisecond");
    }
  }
  if (isMeasurementValue(navigator.deviceMemory)) {
    if (spanStreamingEnabled) span.setAttribute(Os, navigator.deviceMemory);
    else span.setAttribute(rs, `${navigator.deviceMemory} GB`);
  }
  if (isMeasurementValue(navigator.hardwareConcurrency)) {
    if (spanStreamingEnabled) span.setAttribute(qs, navigator.hardwareConcurrency);
    else span.setAttribute(Bo, String(navigator.hardwareConcurrency));
  }
}
function _setResourceRequestAttributes(entry, attributes, properties) {
  properties.forEach(([entryKey, attributeKey]) => {
    const entryVal = entry[entryKey];
    if (entryVal != null && (typeof entryVal === "number" && entryVal < MAX_INT_AS_BYTES || typeof entryVal === "string")) attributes[attributeKey] = entryVal;
  });
}

// node_modules/@sentry/browser-utils/build/esm/htmlTreeAsString.js
var DEFAULT_MAX_STRING_LENGTH = 80;
var accessors = {};
try {
  if (typeof Node !== "undefined") accessors.parentNode = Object.getOwnPropertyDescriptor(Node.prototype, "parentNode").get;
  if (typeof Element !== "undefined") {
    accessors.tagName = Object.getOwnPropertyDescriptor(Element.prototype, "tagName").get;
    accessors.id = Object.getOwnPropertyDescriptor(Element.prototype, "id").get;
    accessors.className = Object.getOwnPropertyDescriptor(Element.prototype, "className").get;
    accessors.getAttribute = Element.prototype.getAttribute;
  }
  if (typeof HTMLElement !== "undefined") accessors.dataset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "dataset").get;
} catch {
}
function _safeRead(el, prop, arg) {
  const fn = accessors[prop];
  if (fn) try {
    return fn.call(el, arg);
  } catch {
  }
  const val = el[prop];
  return typeof val === "function" ? val.call(el, arg) : val;
}
function htmlTreeAsString(elem, options = {}) {
  if (!elem) return "<unknown>";
  try {
    let currentElem = elem;
    const MAX_TRAVERSE_HEIGHT = 5;
    const out = [];
    let height = 0;
    let len = 0;
    const separator = " > ";
    const sepLength = 3;
    let nextStr;
    const keyAttrs = Array.isArray(options) ? options : options.keyAttrs;
    const maskAttributeFn = Array.isArray(options) ? void 0 : options.maskAttributeFn;
    const maxStringLength = !Array.isArray(options) && options.maxStringLength || DEFAULT_MAX_STRING_LENGTH;
    while (currentElem && height++ < MAX_TRAVERSE_HEIGHT) {
      nextStr = _htmlElementAsString(currentElem, keyAttrs, maskAttributeFn);
      if (nextStr === "html" || height > 1 && len + out.length * sepLength + nextStr.length >= maxStringLength) break;
      out.push(nextStr);
      len += nextStr.length;
      currentElem = _safeRead(currentElem, "parentNode");
    }
    return out.reverse().join(separator);
  } catch {
    return "<unknown>";
  }
}
function _htmlElementAsString(el, keyAttrs, maskAttributeFn) {
  const out = [];
  const tagName = _safeRead(el, "tagName");
  if (!tagName) return "";
  if (typeof HTMLElement !== "undefined") {
    if (el instanceof HTMLElement) {
      const dataset = _safeRead(el, "dataset");
      if (dataset) {
        if (dataset["sentryComponent"]) return maskAttributeFn ? maskAttributeFn("data-sentry-component", dataset["sentryComponent"], el) : dataset["sentryComponent"];
        if (dataset["sentryElement"]) return maskAttributeFn ? maskAttributeFn("data-sentry-element", dataset["sentryElement"], el) : dataset["sentryElement"];
      }
    }
  }
  out.push(tagName.toLowerCase());
  const keyAttrPairs = keyAttrs?.length ? keyAttrs.filter((keyAttr) => _safeRead(el, "getAttribute", keyAttr)).map((keyAttr) => [keyAttr, _safeRead(el, "getAttribute", keyAttr)]) : null;
  if (keyAttrPairs?.length) keyAttrPairs.forEach(([key, value]) => {
    out.push(`[${key}="${maskAttributeFn && value ? maskAttributeFn(key, value, el) : value}"]`);
  });
  else {
    const id = _safeRead(el, "id");
    if (id) out.push(`#${maskAttributeFn ? maskAttributeFn("id", id, el) : id}`);
    const className = _safeRead(el, "className");
    if (className && isString(className)) {
      const classes = (maskAttributeFn ? maskAttributeFn("class", className, el) : className).split(/\s+/);
      for (const c2 of classes) out.push(`.${c2}`);
    }
  }
  for (const k3 of [
    "aria-label",
    "type",
    "name",
    "title",
    "alt"
  ]) {
    const attr = _safeRead(el, "getAttribute", k3);
    if (attr) out.push(`[${k3}="${maskAttributeFn ? maskAttributeFn(k3, attr, el) : attr}"]`);
  }
  return out.join("");
}

// node_modules/@sentry/browser-utils/build/esm/web-vitals/utils.js
function addPageListener(type, listener, options) {
  if (WINDOW2.document) WINDOW2.addEventListener(type, listener, options);
}
function removePageListener(type, listener, options) {
  if (WINDOW2.document) WINDOW2.removeEventListener(type, listener, options);
}
var getNavigationEntry = (checkResponseStart = true) => {
  const navigationEntry = WINDOW2.performance?.getEntriesByType?.("navigation")[0];
  if (!checkResponseStart || navigationEntry && navigationEntry.responseStart > 0 && navigationEntry.responseStart < performance.now()) return navigationEntry;
};
var getActivationStart = () => {
  return getNavigationEntry()?.activationStart ?? 0;
};
var onHidden = (cb) => {
  const onHiddenCallback = (event) => {
    if (WINDOW2.document?.visibilityState === "hidden") cb(event);
  };
  addPageListener("visibilitychange", onHiddenCallback, { capture: true });
};
var firstHiddenTime = -1;
var onHiddenFunctions = /* @__PURE__ */ new Set();
var initHiddenTime = () => {
  return WINDOW2.document?.visibilityState === "hidden" && !WINDOW2.document?.prerendering ? 0 : Infinity;
};
var onVisibilityUpdate = (event) => {
  if (WINDOW2.document?.visibilityState === "hidden" && firstHiddenTime > -1) {
    if (event.type === "visibilitychange") for (const onHiddenFunction of onHiddenFunctions) onHiddenFunction();
    if (!isFinite(firstHiddenTime)) {
      firstHiddenTime = event.type === "visibilitychange" ? event.timeStamp : 0;
      removePageListener("prerenderingchange", onVisibilityUpdate, true);
    }
  }
};
var getVisibilityWatcher = () => {
  if (WINDOW2.document && firstHiddenTime < 0) {
    const activationStart = getActivationStart();
    firstHiddenTime = (!WINDOW2.document.prerendering ? globalThis.performance.getEntriesByType("visibility-state").filter((e3) => e3.name === "hidden" && e3.startTime > activationStart)[0]?.startTime : void 0) ?? initHiddenTime();
    addPageListener("visibilitychange", onVisibilityUpdate, true);
    addPageListener("prerenderingchange", onVisibilityUpdate, true);
  }
  return {
    get firstHiddenTime() {
      return firstHiddenTime;
    },
    onHidden(cb) {
      onHiddenFunctions.add(cb);
    }
  };
};
var whenIdleOrHidden = (cb) => {
  const rIC = WINDOW2.requestIdleCallback || WINDOW2.setTimeout;
  if (WINDOW2.document?.visibilityState === "hidden") cb();
  else {
    let called = false;
    const runOnce = () => {
      if (!called) {
        cb();
        called = true;
      }
    };
    addPageListener("visibilitychange", runOnce, {
      once: true,
      capture: true
    });
    rIC(() => {
      runOnce();
      removePageListener("visibilitychange", runOnce, { capture: true });
    });
  }
};

// node_modules/@sentry/browser-utils/build/esm/web-vitals/lcp.js
function isValidLcpMetric(lcpValue) {
  return lcpValue != null && lcpValue > 0 && lcpValue <= 6e4;
}
function getLcpSubpartAttributes(lcpValue, entry) {
  const navigationEntry = getNavigationEntry();
  if (!navigationEntry) return;
  const activationStart = navigationEntry.activationStart || 0;
  const ttfb = Math.max(navigationEntry.responseStart - activationStart, 0);
  if (ttfb > lcpValue) return;
  let requestStart = ttfb;
  let responseEnd = ttfb;
  if (/^https?:/.test(entry.url)) {
    const resourceEntry = WINDOW2.performance.getEntriesByType("resource").find((resource) => resource.name === entry.url);
    if (!resourceEntry) return;
    const resourceRequestStart = (resourceEntry.requestStart || resourceEntry.startTime) - activationStart;
    requestStart = Math.min(Math.max(resourceRequestStart, ttfb), lcpValue);
    responseEnd = Math.min(Math.max(resourceEntry.responseEnd - activationStart, requestStart), lcpValue);
  }
  return {
    [Oi]: requestStart - ttfb,
    [Ai]: responseEnd - requestStart,
    [ki]: lcpValue - responseEnd
  };
}

// node_modules/@sentry/browser-utils/build/esm/web-vitals/interactionCache.js
var MAX_ITEMS_TO_KEEP = 10;
function createInteractionCache({ match, merge: merge2, latency }) {
  let items = [];
  const get = (entry) => {
    for (let i3 = items.length - 1; i3 >= 0; i3--) if (match(items[i3], entry)) return items[i3];
  };
  return {
    get,
    add(entry, create) {
      const item = get(entry);
      if (item) {
        merge2(item, entry);
        return;
      }
      items.push(create());
      if (items.length > 20) {
        const longest = items.slice().sort((a2, b3) => latency(b3) - latency(a2)).slice(0, MAX_ITEMS_TO_KEEP);
        items = items.filter((cached, i3) => i3 >= items.length - MAX_ITEMS_TO_KEEP || longest.includes(cached));
      }
    }
  };
}

// node_modules/@sentry/browser-utils/build/esm/web-vitals/inp.js
var INTERACTIONS = createInteractionCache({
  match: (context, entry) => context.interactionId === entry.interactionId,
  merge: (context, entry) => {
    context.latency = Math.max(context.latency, entry.duration);
  },
  latency: (context) => context.latency
});
var FRAMES = createInteractionCache({
  match: (frame, entry) => Math.abs(entry.startTime + entry.duration - frame.renderTime) <= 8,
  merge: (frame, entry) => {
    frame.startTime = Math.min(frame.startTime, entry.startTime);
    frame.processingStart = Math.min(frame.processingStart, entry.processingStart);
    frame.processingEnd = Math.max(frame.processingEnd, entry.processingEnd);
  },
  latency: (frame) => frame.renderTime - frame.startTime
});
var INP_DURATION_THRESHOLD = 40;
var ELEMENT_NAME_TIMESTAMP_MAP = /* @__PURE__ */ new Map();
var INP_ENTRY_MAP = {
  click: "click",
  pointerdown: "click",
  pointerup: "click",
  mousedown: "click",
  mouseup: "click",
  touchstart: "click",
  touchend: "click",
  mouseover: "hover",
  mouseout: "hover",
  mouseenter: "hover",
  mouseleave: "hover",
  pointerover: "hover",
  pointerout: "hover",
  pointerenter: "hover",
  pointerleave: "hover",
  dragstart: "drag",
  dragend: "drag",
  drag: "drag",
  dragenter: "drag",
  dragleave: "drag",
  dragover: "drag",
  drop: "drag",
  keydown: "press",
  keyup: "press",
  keypress: "press",
  input: "press"
};
function getCachedInteractionContext(entry) {
  return entry?.interactionId ? INTERACTIONS.get(entry) : void 0;
}
function registerInpInteractionListener() {
  const interactionEvents = Object.keys(INP_ENTRY_MAP);
  if (isBrowser()) interactionEvents.forEach((eventType) => {
    WINDOW2.addEventListener(eventType, captureElementFromEvent, {
      capture: true,
      passive: true
    });
  });
  function captureElementFromEvent(event) {
    const target = event.target;
    if (!target) return;
    const elementName = htmlTreeAsString(target);
    const timestamp = Math.round(event.timeStamp);
    if (!elementName || elementName === "<unknown>") return;
    if (ELEMENT_NAME_TIMESTAMP_MAP.has(timestamp)) return;
    ELEMENT_NAME_TIMESTAMP_MAP.set(timestamp, elementName);
    if (ELEMENT_NAME_TIMESTAMP_MAP.size > 50) {
      const firstKey = ELEMENT_NAME_TIMESTAMP_MAP.keys().next().value;
      if (firstKey !== void 0) ELEMENT_NAME_TIMESTAMP_MAP.delete(firstKey);
    }
  }
  function resolveElementNameFromEntry(entry) {
    const timestamp = Math.round(entry.startTime);
    let elementName = ELEMENT_NAME_TIMESTAMP_MAP.get(timestamp);
    if (!elementName) for (let offset = -5; offset <= 5; offset++) {
      const nearbyName = ELEMENT_NAME_TIMESTAMP_MAP.get(timestamp + offset);
      if (nearbyName) {
        elementName = nearbyName;
        break;
      }
    }
    return elementName || "<unknown>";
  }
  const handleEntries = ({ entries }) => {
    const activeSpan = getActiveSpan();
    const activeRootSpan = activeSpan && getRootSpan(activeSpan);
    entries.forEach((entry) => {
      if (!isPerformanceEventTiming(entry)) return;
      if (entry.duration >= INP_DURATION_THRESHOLD) FRAMES.add(entry, () => ({
        startTime: entry.startTime,
        processingStart: entry.processingStart,
        processingEnd: entry.processingEnd,
        renderTime: entry.startTime + entry.duration
      }));
      const interactionId = entry.interactionId;
      if (!interactionId) return;
      INTERACTIONS.add(entry, () => ({
        span: activeRootSpan,
        elementName: entry.target ? htmlTreeAsString(entry.target) : resolveElementNameFromEntry(entry),
        interactionId,
        latency: entry.duration
      }));
    });
  };
  addPerformanceInstrumentationHandler("event", handleEntries);
  addPerformanceInstrumentationHandler("first-input", handleEntries);
}
function getInpSubpartAttributes(entry) {
  const frame = entry && FRAMES.get(entry);
  if (!frame) return;
  const processingStart = Math.max(frame.processingStart, entry.startTime);
  const nextPaintTime = Math.max(entry.startTime + entry.duration, processingStart);
  const processingEnd = Math.min(Math.max(frame.processingEnd, processingStart), nextPaintTime);
  return {
    [bi]: processingStart - entry.startTime,
    [_i]: processingEnd - processingStart,
    [yi]: nextPaintTime - processingEnd
  };
}

// node_modules/@sentry/browser-utils/build/esm/web-vitals/tracking.js
var _measurements = {};
var _lcpEntry;
var _clsEntry;
var _navigationType;
function startTrackingWebVitals({ trackCls, trackLcp }) {
  if (getBrowserPerformanceAPI() && browserPerformanceTimeOrigin()) {
    const lcpCleanupCallback = trackLcp ? _trackLCP() : void 0;
    const clsCleanupCallback = trackCls ? _trackCLS() : void 0;
    const ttfbCleanupCallback = _trackTtfb();
    const fcpCleanupCallback = _trackFcp();
    const fpCleanupCallback = _trackFp();
    return () => {
      ttfbCleanupCallback();
      fcpCleanupCallback();
      fpCleanupCallback();
      lcpCleanupCallback?.();
      clsCleanupCallback?.();
    };
  }
  return () => void 0;
}
function _trackCLS() {
  return addClsInstrumentationHandler(({ metric }) => {
    const entry = metric.entries[metric.entries.length - 1];
    if (!entry) return;
    _measurements["cls"] = {
      value: metric.value,
      unit: ""
    };
    _clsEntry = entry;
  }, true);
}
function _trackLCP() {
  return addLcpInstrumentationHandler(({ metric }) => {
    const entry = metric.entries[metric.entries.length - 1];
    if (!entry || !isValidLcpMetric(metric.value)) return;
    _measurements["lcp"] = {
      value: metric.value,
      unit: "millisecond"
    };
    _lcpEntry = entry;
  }, true);
}
function _trackTtfb() {
  return addTtfbInstrumentationHandler(({ metric }) => {
    _navigationType = metric.navigationType;
    if (!metric.entries[metric.entries.length - 1]) return;
    _measurements["ttfb"] = {
      value: metric.value,
      unit: "millisecond"
    };
  });
}
function _trackFcp() {
  return addFcpInstrumentationHandler(({ metric }) => {
    _navigationType = metric.navigationType;
    _measurements["fcp"] = {
      value: metric.value,
      unit: "millisecond"
    };
  });
}
function _trackFp() {
  return addPerformanceInstrumentationHandler("paint", ({ entries }) => {
    const firstHidden = getVisibilityWatcher();
    for (const entry of entries) if (entry.name === "first-paint" && entry.startTime < firstHidden.firstHiddenTime) _measurements["fp"] = {
      value: entry.startTime,
      unit: "millisecond"
    };
  });
}
function addWebVitalsToSpan(span, options) {
  const origin = browserPerformanceTimeOrigin();
  if (!getBrowserPerformanceAPI()?.getEntries || !origin) {
    resetWebVitalState();
    return;
  }
  const { spanStreamingEnabled, recordClsOnPageloadSpan, recordLcpOnPageloadSpan } = options;
  const timeOrigin = msToSec(origin);
  if (spanToJSON(span).attributes[Vb] === "pageload") {
    _addTtfbRequestTimeToMeasurements(_measurements);
    _rebaseFpAgainstActivationStart(_measurements);
    if (spanStreamingEnabled) {
      const setAttr = (shortWebVitalName, value, customAttrName) => {
        const attrKey = customAttrName ?? `browser.web_vital.${shortWebVitalName}.value`;
        span.setAttribute(attrKey, value);
        DEBUG_BUILD2 && debug.log("Setting web vital attribute", { [attrKey]: value }, "on pageload span");
      };
      [
        "ttfb",
        "fp",
        "fcp"
      ].forEach((measurementName) => {
        if (_measurements[measurementName]) setAttr(measurementName, _measurements[measurementName].value);
      });
      if (_measurements["ttfb.requestTime"]) setAttr("ttfb.requestTime", _measurements["ttfb.requestTime"].value, Ni);
    } else {
      if (!recordClsOnPageloadSpan) delete _measurements.cls;
      if (!recordLcpOnPageloadSpan) delete _measurements.lcp;
      Object.entries(_measurements).forEach(([measurementName, measurement]) => {
        setMeasurement(measurementName, measurement.value, measurement.unit, span);
      });
      _setWebVitalAttributes(span, options);
    }
    if (_navigationType) span.setAttribute($t, _navigationType);
    span.setAttribute(spanStreamingEnabled ? ii : Au, timeOrigin);
    span.setAttribute(spanStreamingEnabled ? ti : Ou, getActivationStart());
  }
  resetWebVitalState();
}
function resetWebVitalState() {
  _lcpEntry = void 0;
  _clsEntry = void 0;
  _navigationType = void 0;
  _measurements = {};
}
function _setWebVitalAttributes(span, options) {
  if (_lcpEntry && options.recordLcpOnPageloadSpan) {
    if (_lcpEntry.element) span.setAttribute(mp, htmlTreeAsString(_lcpEntry.element));
    if (_lcpEntry.id) span.setAttribute(bp, _lcpEntry.id);
    if (_lcpEntry.url) span.setAttribute(hp, filterCollectedUrl(_lcpEntry.url.trim()).slice(0, 200));
    if (_lcpEntry.loadTime != null) span.setAttribute(gp, _lcpEntry.loadTime);
    if (_lcpEntry.renderTime != null) span.setAttribute(yp, _lcpEntry.renderTime);
    span.setAttribute(_p, _lcpEntry.size);
  }
  if (_clsEntry?.sources && options.recordClsOnPageloadSpan) _clsEntry.sources.forEach((source, index) => span.setAttribute(`cls.source.${index + 1}`, htmlTreeAsString(source.node)));
}
function _rebaseFpAgainstActivationStart(measurements) {
  const fp = measurements["fp"];
  if (fp) fp.value = Math.max(fp.value - getActivationStart(), 0);
}
function _addTtfbRequestTimeToMeasurements(_measurements2) {
  const navEntry = getNavigationEntry(false);
  if (!navEntry) return;
  const { responseStart, requestStart } = navEntry;
  if (requestStart <= responseStart) _measurements2["ttfb.requestTime"] = {
    value: responseStart - requestStart,
    unit: "millisecond"
  };
}

// node_modules/@sentry/browser-utils/build/esm/isBotUserAgent.js
var BOT_USER_AGENT_RE = /Googlebot|Google-InspectionTool|Storebot-Google|Bingbot|Slurp|DuckDuckBot|Baiduspider|YandexBot|Facebot|facebookexternalhit|LinkedInBot|Twitterbot|Applebot/i;
function isBotUserAgent() {
  const nav = WINDOW2.navigator;
  if (!nav?.userAgent) return false;
  return BOT_USER_AGENT_RE.test(nav.userAgent);
}

// node_modules/@sentry/browser-utils/build/esm/component-name.js
function getComponentName(elem, maxTraverseHeight = 5) {
  if (!GLOBAL_OBJ.HTMLElement) return null;
  let currentElem = elem;
  for (let i3 = 0; i3 < maxTraverseHeight; i3++) {
    if (!currentElem) return null;
    if (currentElem instanceof HTMLElement) {
      if (currentElem.dataset["sentryComponent"]) return currentElem.dataset["sentryComponent"];
      if (currentElem.dataset["sentryElement"]) return currentElem.dataset["sentryElement"];
    }
    currentElem = currentElem.parentNode;
  }
  return null;
}

// node_modules/@sentry/browser-utils/build/esm/performance/longTasks.js
var INTEGRATION_NAME7 = "LongTasks";
var _longTasksIntegration = ((options = {}) => {
  const { enableLongTask = true, enableLongAnimationFrame = true } = options;
  return {
    name: INTEGRATION_NAME7,
    setup() {
      if (isBotUserAgent()) return;
      if (enableLongAnimationFrame && GLOBAL_OBJ.PerformanceObserver && PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) startTrackingLongAnimationFrames();
      else if (enableLongTask) startTrackingLongTasks();
    }
  };
});
var longTasksIntegration = defineIntegration(_longTasksIntegration);

// node_modules/@sentry/browser-utils/build/esm/performance/resources.js
var INTEGRATION_NAME8 = "Resources";
var _resourcesIntegration = ((options = {}) => {
  return {
    name: INTEGRATION_NAME8,
    setup(client) {
      if (isBotUserAgent()) return;
      client.on("beforeIdleSpanEnd", (span) => {
        const op = spanToJSON(span).attributes?.[Vb];
        if (op !== e && op !== E) return;
        addResourceSpans(span, {
          ignoreResourceSpans: options.ignoreResourceSpans,
          spanStreamingEnabled: hasSpanStreamingEnabled(client)
        });
      });
    }
  };
});
var resourcesIntegration = defineIntegration(_resourcesIntegration);

// node_modules/@sentry/browser-utils/build/esm/getLocationHref.js
function getLocationHref() {
  try {
    return WINDOW2.document?.location.href ?? "";
  } catch {
    return "";
  }
}

// node_modules/@sentry/browser-utils/build/esm/trustedTypes.js
var POLICY_NAME = "sentry-sdk";
function getCdnBaseUrl() {
  return getClient()?.getOptions()?.cdnBaseUrl || "https://browser.sentry-cdn.com";
}
function isReportDialogURL(input) {
  const dsn = getClient()?.getDsn();
  return !!dsn && input.startsWith(`${getReportDialogEndpoint(dsn, {}).split("?")[0]}?`);
}
function isCdnBundleURL(input) {
  const prefix = new URL(`/${SDK_VERSION}/`, getCdnBaseUrl()).toString();
  return input.startsWith(prefix) && /^[a-z-]+\.min\.js$/.test(input.slice(prefix.length));
}
function isBlobURL(input) {
  return input.startsWith(`blob:${WINDOW2.origin}/`);
}
function createScriptURL(input) {
  if (!isBlobURL(input) && !isReportDialogURL(input) && !isCdnBundleURL(input)) throw new TypeError(`Refusing to load ${input} as a Sentry SDK script`);
  return input;
}
function createPolicy() {
  try {
    const policy = WINDOW2.trustedTypes?.createPolicy(POLICY_NAME, { createScriptURL });
    if (policy) return policy;
  } catch (error2) {
    DEBUG_BUILD2 && debug.warn(`Could not create the "${POLICY_NAME}" Trusted Types policy. Add it to your \`trusted-types\` CSP directive (with \`'allow-duplicates'\` if the policy is created more than once, e.g. by different SDK versions on the same page).`, error2);
  }
  return { createScriptURL: (input) => input };
}
function getTrustedScriptURL(url) {
  return getGlobalSingleton("trustedTypesPolicy", createPolicy).createScriptURL(url);
}

// node_modules/@sentry/browser-utils/build/esm/routing.js
var CLIENT_ROUTE_PROVIDERS = /* @__PURE__ */ new WeakMap();
function setRouteProvider(provider, client = getClient()) {
  if (!client) {
    DEBUG_BUILD2 && debug.warn("Cannot set a route provider without a client.");
    return;
  }
  if (DEBUG_BUILD2 && getRouteProvider(client)) debug.warn("A route provider is already registered for this client and will be replaced. Routes only the previous provider knows about will no longer resolve.");
  CLIENT_ROUTE_PROVIDERS.set(client, provider);
}
function getRouteProvider(client = getClient()) {
  return client && CLIENT_ROUTE_PROVIDERS.get(client);
}

// node_modules/@sentry/browser-utils/build/esm/web-vitals/emitSpan.js
function _emitWebVitalSpan(options) {
  const { name, op, origin, metricName, value, attributes: passedAttributes, parentSpan, startTime, endTime, standalone, softNavigationId, navigationType } = options;
  const segmentSpan = parentSpan && getRootSpan(parentSpan);
  const segmentName = segmentSpan ? spanToJSON(segmentSpan).name : getCurrentScope().getScopeData().transactionName;
  const attributes = {
    [Wb]: origin,
    [Vb]: op,
    [_b]: 0,
    [`browser.web_vital.${metricName}.value`]: value,
    [Ng]: segmentName,
    [ug]: segmentName,
    [s_]: WINDOW2.navigator?.userAgent,
    ...passedAttributes
  };
  if (parentSpan && spanToJSON(parentSpan).attributes[Vb] === "pageload") attributes[Hb] = parentSpan.spanContext().spanId;
  if (softNavigationId != null) attributes[Zt] = softNavigationId;
  if (navigationType) attributes[$t] = navigationType;
  if (standalone) Object.assign(attributes, getReplayAttributes());
  const span = startInactiveSpan2({
    name,
    attributes,
    startTime,
    parentSpan,
    experimental: standalone ? { standalone: true } : void 0
  });
  if (span) span.end(endTime ?? startTime);
}
function getReplayAttributes() {
  const replay = getClient()?.getIntegrationByName("Replay");
  const replayId = replay?.getReplayId(true);
  if (!replayId) return {};
  return {
    [tg]: replayId,
    "sentry._internal.replay_is_buffering": replay?.getRecordingMode() === "buffer" ? true : void 0
  };
}

// node_modules/@sentry/browser-utils/build/esm/web-vitals/reportEvents.js
function listenForWebVitalReportEvents(client, collectorCallback) {
  let pageloadSpan;
  let collected = false;
  function _runCollectorCallbackOnce() {
    if (!collected && pageloadSpan) collectorCallback(pageloadSpan);
    collected = true;
  }
  onHidden(() => {
    _runCollectorCallbackOnce();
  });
  const unsubscribeStartNavigation = client.on("beforeStartNavigationSpan", (_3, options) => {
    if (!options?.isRedirect) {
      _runCollectorCallbackOnce();
      unsubscribeStartNavigation();
      unsubscribeAfterStartPageLoadSpan();
    }
  });
  const unsubscribeAfterStartPageLoadSpan = client.on("afterStartPageLoadSpan", (span) => {
    pageloadSpan = span;
    unsubscribeAfterStartPageLoadSpan();
  });
}

// node_modules/@sentry/browser-utils/build/esm/web-vitals/spans.js
var INTERACTION_TYPE_TO_SPAN_OP = {
  click: H,
  hover: Q2,
  drag: k,
  press: K
};
var INTERACTION_TYPE_TO_SPAN_NAME_FALLBACK = {
  click: UI_INTERACTION_CLICK_SPAN_NAME_FALLBACK,
  hover: UI_INTERACTION_HOVER_SPAN_NAME_FALLBACK,
  drag: UI_INTERACTION_DRAG_SPAN_NAME_FALLBACK,
  press: UI_INTERACTION_PRESS_SPAN_NAME_FALLBACK
};
function trackWebVitalPerNavigation(client, addInstrumentationHandler, send) {
  let pageloadSpan;
  client.on("afterStartPageLoadSpan", (span) => {
    pageloadSpan = span;
  });
  let bfcacheNavigationSpan;
  client.on("spanStart", (span) => {
    const attributes = spanToJSON(span).attributes;
    if (attributes?.[Vb] === E && attributes[$t] === "back-forward-cache") bfcacheNavigationSpan = span;
  });
  addInstrumentationHandler(({ metric }) => {
    const navigationSpan = getNavigationSpanForMetric(metric);
    if (metric.navigationType === "soft-navigation") {
      if (navigationSpan) send(metric, navigationSpan, metric.navigationId);
      else DEBUG_BUILD2 && debug.log(`[SoftNav] Dropping ${metric.name} for uncorrelated soft navigation ${metric.navigationId}`);
      return;
    }
    if (metric.navigationType === "back-forward-cache") {
      send(metric, bfcacheNavigationSpan, void 0);
      return;
    }
    send(metric, pageloadSpan, void 0);
  });
}
function trackLcpAsSpan(client, perNavigation = false) {
  if (!supportsWebVital("largest-contentful-paint")) return;
  if (perNavigation) {
    trackWebVitalPerNavigation(client, addLcpInstrumentationHandler, (metric, parentSpan, softNavigationId) => {
      const entry = metric.entries[metric.entries.length - 1];
      _sendLcpSpan(metric.value, entry, parentSpan, softNavigationId, metric.navigationType, metric.navigationStartTime);
    });
    return;
  }
  let lcpValue = 0;
  let lcpEntry;
  let lcpNavigationType;
  const cleanupLcpHandler = addLcpInstrumentationHandler(({ metric }) => {
    lcpNavigationType = metric.navigationType;
    const entry = metric.entries[metric.entries.length - 1];
    if (!entry || !isValidLcpMetric(metric.value)) return;
    lcpValue = metric.value;
    lcpEntry = entry;
  }, true);
  listenForWebVitalReportEvents(client, (pageloadSpan) => {
    _sendLcpSpan(lcpValue, lcpEntry, pageloadSpan, void 0, lcpNavigationType);
    cleanupLcpHandler();
  });
}
function _sendLcpSpan(lcpValue, entry, pageloadSpan, softNavigationId, navigationType, navigationStartTime) {
  if (!isValidLcpMetric(lcpValue)) return;
  DEBUG_BUILD2 && debug.log(`Sending LCP span (${lcpValue})`);
  const navigationStart = navigationStartTime || 0;
  const startTime = performanceTimeToSeconds(navigationStart) ?? msToSec(navigationStart);
  const endTime = entry ? performanceTimeToSeconds(entry.startTime, navigationStart) ?? msToSec(entry.startTime) : startTime + msToSec(lcpValue);
  const selector = entry ? htmlTreeAsString(entry.element) : void 0;
  const componentName = entry?.element ? getComponentName(entry.element) : null;
  const client = getClient();
  const name = !!client && hasSpanStreamingEnabled(client) ? componentName || UI_WEBVITAL_LCP_SPAN_NAME_FALLBACK : selector ?? UI_WEBVITAL_LCP_SPAN_NAME_FALLBACK;
  const attributes = {};
  if (selector) attributes[fi] = selector;
  if (componentName) attributes[Cy] = componentName;
  entry?.id && (attributes[Si] = entry.id);
  entry?.url && (attributes[xi] = filterCollectedUrl(entry.url, client));
  entry?.loadTime != null && (attributes[Ti] = entry.loadTime);
  entry?.renderTime != null && (attributes[Ei] = entry.renderTime);
  entry?.size != null && (attributes[wi] = entry.size);
  if (entry && navigationType !== "soft-navigation" && navigationType !== "back-forward-cache") Object.assign(attributes, getLcpSubpartAttributes(lcpValue, entry));
  _emitWebVitalSpan({
    name,
    op: j,
    origin: "auto.ui.browser.lcp",
    metricName: "lcp",
    value: lcpValue,
    attributes,
    parentSpan: pageloadSpan,
    startTime,
    endTime,
    softNavigationId,
    navigationType
  });
}
function trackClsAsSpan(client, perNavigation = false) {
  if (!supportsWebVital("layout-shift")) return;
  if (perNavigation) {
    trackWebVitalPerNavigation(client, addClsInstrumentationHandler, (metric, parentSpan, softNavigationId) => {
      const entry = metric.entries[metric.entries.length - 1];
      _sendClsSpan(metric.value, entry, parentSpan, softNavigationId, metric.navigationType, metric.navigationStartTime);
    });
    return;
  }
  let clsValue = 0;
  let clsEntry;
  let clsNavigationType;
  const cleanupClsHandler = addClsInstrumentationHandler(({ metric }) => {
    clsNavigationType = metric.navigationType;
    const entry = metric.entries[metric.entries.length - 1];
    if (!entry) return;
    clsValue = metric.value;
    clsEntry = entry;
  }, true);
  listenForWebVitalReportEvents(client, (pageloadSpan) => {
    _sendClsSpan(clsValue, clsEntry, pageloadSpan, void 0, clsNavigationType);
    cleanupClsHandler();
  });
}
function _sendClsSpan(clsValue, entry, pageloadSpan, softNavigationId, navigationType, navigationStartTime) {
  DEBUG_BUILD2 && debug.log(`Sending CLS span (${clsValue})`);
  const offset = entry?.startTime ?? navigationStartTime ?? 0;
  const startTime = performanceTimeToSeconds(offset) ?? timestampInSeconds();
  const firstSourceNode = entry?.sources[0]?.node;
  const selector = entry ? htmlTreeAsString(firstSourceNode) : void 0;
  const componentName = firstSourceNode ? getComponentName(firstSourceNode) : null;
  const client = getClient();
  const name = !!client && hasSpanStreamingEnabled(client) ? componentName || UI_WEBVITAL_CLS_SPAN_NAME_FALLBACK : selector ?? UI_WEBVITAL_CLS_SPAN_NAME_FALLBACK;
  const attributes = {};
  if (componentName) attributes[Cy] = componentName;
  if (entry?.sources) entry.sources.forEach((source, index) => {
    attributes[`browser.web_vital.cls.source.${index + 1}`] = htmlTreeAsString(source.node);
  });
  _emitWebVitalSpan({
    name,
    op: J,
    origin: "auto.ui.browser.cls",
    metricName: "cls",
    value: clsValue,
    attributes,
    parentSpan: pageloadSpan,
    startTime,
    softNavigationId,
    navigationType
  });
}
function trackInpAsSpan(client, perNavigation = false) {
  if (!getBrowserPerformanceAPI() || !browserPerformanceTimeOrigin()) return;
  const standalone = !hasSpanStreamingEnabled(client);
  if (perNavigation) {
    trackWebVitalPerNavigation(client, addInpInstrumentationHandler, (metric, parentSpan, softNavigationId) => {
      if (isPlausibleInp(metric)) _sendInpSpan(metric.value, findInpEntry(metric), standalone, parentSpan, softNavigationId, metric);
    });
    return;
  }
  const onInp = ({ metric }) => {
    if (isPlausibleInp(metric)) _sendInpSpan(metric.value, findInpEntry(metric), standalone, void 0, void 0, metric);
  };
  addInpInstrumentationHandler(onInp);
}
function isPlausibleInp(metric) {
  return metric.value != null && msToSec(metric.value) <= 60;
}
function findInpEntry(metric) {
  return metric.entries.find((e3) => e3.duration === metric.value && INP_ENTRY_MAP[e3.name]);
}
function _sendInpSpan(inpValue, entry, standalone = false, attributedSpan, softNavigationId, metric) {
  DEBUG_BUILD2 && debug.log(`Sending INP span (${inpValue})`);
  const startTime = performanceTimeToSeconds(entry?.startTime ?? metric?.navigationStartTime ?? 0);
  if (!startTime) return;
  const duration = msToSec(inpValue);
  const entryInteractionType = entry && INP_ENTRY_MAP[entry.name];
  const interactionType = entryInteractionType || "click";
  const cachedContext = getCachedInteractionContext(entry);
  const activeSpan = getActiveSpan();
  const rootSpan = activeSpan ? getRootSpan(activeSpan) : void 0;
  const spanToUse = attributedSpan || cachedContext?.span || rootSpan;
  const selector = cachedContext?.elementName || (entry ? htmlTreeAsString(entry.target) : void 0);
  const componentName = entry?.target ? getComponentName(entry.target) : null;
  const client = getClient();
  const hasSpanStreaming = !!client && hasSpanStreamingEnabled(client);
  const fallbackName = INTERACTION_TYPE_TO_SPAN_NAME_FALLBACK[interactionType];
  const name = hasSpanStreaming ? componentName || fallbackName : selector ?? "Interaction to next paint";
  const attributes = { [_b]: entry?.duration ?? inpValue };
  selector && selector !== "<unknown>" && (attributes[hi] = selector);
  entryInteractionType && (attributes[gi] = entryInteractionType);
  Object.assign(attributes, getInpSubpartAttributes(entry));
  if (componentName) attributes[Cy] = componentName;
  _emitWebVitalSpan({
    name,
    op: INTERACTION_TYPE_TO_SPAN_OP[interactionType],
    origin: "auto.ui.browser.inp",
    metricName: "inp",
    value: inpValue,
    attributes,
    startTime,
    endTime: startTime + duration,
    navigationType: metric?.navigationType,
    parentSpan: spanToUse,
    standalone,
    softNavigationId
  });
}

// node_modules/@sentry/browser-utils/build/esm/instrumentation/dom.js
var DEBOUNCE_DURATION = 1e3;
var debounceTimerID;
var lastCapturedEventType;
var lastCapturedEventTargetId;
function getCapture(options) {
  return typeof options === "boolean" ? options : !!options?.capture;
}
function addClickKeypressInstrumentationHandler(handler) {
  const type = "dom";
  addHandler(type, handler);
  maybeInstrument(type, instrumentDOM);
}
function instrumentDOM() {
  if (!WINDOW2.document) return;
  const triggerDOMHandler = triggerHandlers.bind(null, "dom");
  const globalDOMEventHandler = makeDOMEventHandler(triggerDOMHandler, true);
  WINDOW2.document.addEventListener("click", globalDOMEventHandler, false);
  WINDOW2.document.addEventListener("keypress", globalDOMEventHandler, false);
  ["EventTarget", "Node"].forEach((target) => {
    const proto = WINDOW2[target]?.prototype;
    if (!proto?.hasOwnProperty?.("addEventListener")) return;
    fill(proto, "addEventListener", function(originalAddEventListener) {
      return function(type, listener, options) {
        if ((type === "click" || type == "keypress") && listener) try {
          const handlers4 = this.__sentry_instrumentation_handlers__ = this.__sentry_instrumentation_handlers__ || {};
          const handlerForType = handlers4[type] = handlers4[type] || {
            captureListeners: /* @__PURE__ */ new WeakSet(),
            bubbleListeners: /* @__PURE__ */ new WeakSet(),
            listenerCount: 0
          };
          const capture = getCapture(options);
          if (!handlerForType.handler) {
            const handler = makeDOMEventHandler(triggerDOMHandler);
            handlerForType.handler = handler;
            handlerForType.capture = capture;
            originalAddEventListener.call(this, type, handler, handlerForType.capture);
          }
          const listeners = handlerForType[capture ? "captureListeners" : "bubbleListeners"];
          if (!listeners.has(listener)) {
            if (typeof options === "object" && (options?.once || options?.signal)) handlerForType.sticky = true;
            else {
              listeners.add(listener);
              handlerForType.listenerCount++;
            }
          }
        } catch {
        }
        return originalAddEventListener.call(this, type, listener, options);
      };
    });
    fill(proto, "removeEventListener", function(originalRemoveEventListener) {
      return function(type, listener, options) {
        if ((type === "click" || type == "keypress") && listener) try {
          const handlers4 = this.__sentry_instrumentation_handlers__ || {};
          const handlerForType = handlers4[type];
          if (handlerForType?.[getCapture(options) ? "captureListeners" : "bubbleListeners"].delete(listener)) {
            if (!--handlerForType.listenerCount && !handlerForType.sticky) {
              originalRemoveEventListener.call(this, type, handlerForType.handler, handlerForType.capture);
              handlerForType.handler = void 0;
              delete handlers4[type];
            }
            if (Object.keys(handlers4).length === 0) delete this.__sentry_instrumentation_handlers__;
          }
        } catch {
        }
        return originalRemoveEventListener.call(this, type, listener, options);
      };
    });
  });
}
function isSimilarToLastCapturedEvent(event) {
  if (event.type !== lastCapturedEventType) return false;
  try {
    if (!event.target || event.target._sentryId !== lastCapturedEventTargetId) return false;
  } catch {
  }
  return true;
}
function shouldSkipDOMEvent(eventType, target) {
  if (eventType !== "keypress") return false;
  if (!target?.tagName) return true;
  if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) return false;
  return true;
}
function makeDOMEventHandler(handler, globalListener = false) {
  return (event) => {
    if (!event || event["_sentryCaptured"]) return;
    const target = getEventTarget(event);
    if (shouldSkipDOMEvent(event.type, target)) return;
    addNonEnumerableProperty(event, "_sentryCaptured", true);
    if (target && !target._sentryId) addNonEnumerableProperty(target, "_sentryId", uuid4());
    const name = event.type === "keypress" ? "input" : event.type;
    if (!isSimilarToLastCapturedEvent(event)) {
      handler({
        event,
        name,
        global: globalListener
      });
      lastCapturedEventType = event.type;
      lastCapturedEventTargetId = target ? target._sentryId : void 0;
    }
    clearTimeout(debounceTimerID);
    debounceTimerID = WINDOW2.setTimeout(() => {
      lastCapturedEventTargetId = void 0;
      lastCapturedEventType = void 0;
    }, DEBOUNCE_DURATION);
  };
}
function getEventTarget(event) {
  try {
    return event.target;
  } catch {
    return null;
  }
}

// node_modules/@sentry/browser-utils/build/esm/instrumentation/history.js
var lastHref;
function supportsHistory() {
  return "history" in WINDOW2 && !!WINDOW2.history;
}
function addHistoryInstrumentationHandler(handler) {
  const type = "history";
  addHandler(type, handler);
  maybeInstrument(type, instrumentHistory);
}
function instrumentHistory() {
  WINDOW2.addEventListener("popstate", () => {
    const to = WINDOW2.location.href;
    const from = lastHref;
    lastHref = to;
    if (from === to) return;
    triggerHandlers("history", {
      from,
      to
    });
  });
  if (!supportsHistory()) return;
  function historyReplacementFunction(originalHistoryFunction) {
    return function(...args) {
      const url = args.length > 2 ? args[2] : void 0;
      if (url) {
        const from = lastHref;
        const to = getAbsoluteUrl(String(url));
        lastHref = to;
        if (from === to) return originalHistoryFunction.apply(this, args);
        triggerHandlers("history", {
          from,
          to
        });
      }
      return originalHistoryFunction.apply(this, args);
    };
  }
  fill(WINDOW2.history, "pushState", historyReplacementFunction);
  fill(WINDOW2.history, "replaceState", historyReplacementFunction);
}
function getAbsoluteUrl(urlOrPath) {
  try {
    return new URL(urlOrPath, WINDOW2.location.origin).toString();
  } catch {
    return urlOrPath;
  }
}

// node_modules/@sentry/browser-utils/build/esm/getNativeImplementation.js
var cachedImplementations = {};
function getNativeImplementation(name) {
  const cached = cachedImplementations[name];
  if (cached) return cached;
  let impl = WINDOW2[name];
  if (isNativeFunction(impl)) return cachedImplementations[name] = impl.bind(WINDOW2);
  const document2 = WINDOW2.document;
  if (document2 && typeof document2.createElement === "function") try {
    const sandbox = document2.createElement("iframe");
    sandbox.hidden = true;
    document2.head.appendChild(sandbox);
    const contentWindow = sandbox.contentWindow;
    if (contentWindow?.[name]) impl = contentWindow[name];
    document2.head.removeChild(sandbox);
  } catch (e3) {
    DEBUG_BUILD2 && debug.warn(`Could not create sandbox iframe for ${name} check, bailing to window.${name}: `, e3);
  }
  if (!impl) return impl;
  return cachedImplementations[name] = impl.bind(WINDOW2);
}
function clearCachedImplementation(name) {
  cachedImplementations[name] = void 0;
}
function setTimeout2(...rest) {
  try {
    return getNativeImplementation("setTimeout")(...rest);
  } catch (e3) {
    DEBUG_BUILD2 && debug.warn("Could not use native setTimeout implementation, falling back to window.setTimeout: ", e3);
    const fallback = WINDOW2.setTimeout.bind(WINDOW2);
    cachedImplementations.setTimeout = fallback;
    return fallback(...rest);
  }
}

// node_modules/@sentry/browser-utils/build/esm/instrumentation/xhr.js
var SENTRY_XHR_DATA_KEY = "__sentry_xhr_v3__";
function addXhrInstrumentationHandler(handler) {
  const type = "xhr";
  addHandler(type, handler);
  maybeInstrument(type, instrumentXHR);
}
function instrumentXHR() {
  if (!WINDOW2.XMLHttpRequest) return;
  const xhrproto = XMLHttpRequest.prototype;
  xhrproto.open = new Proxy(xhrproto.open, { apply(originalOpen, xhrOpenThisArg, xhrOpenArgArray) {
    let virtualError = /* @__PURE__ */ new Error();
    const startTimestamp = timestampInSeconds() * 1e3;
    const method = isString(xhrOpenArgArray[0]) ? xhrOpenArgArray[0].toUpperCase() : void 0;
    const url = parseXhrUrlArg(xhrOpenArgArray[1]);
    if (!method || url === void 0) return originalOpen.apply(xhrOpenThisArg, xhrOpenArgArray);
    xhrOpenThisArg[SENTRY_XHR_DATA_KEY] = {
      method,
      url,
      request_headers: {}
    };
    if (method === "POST" && url.match(/sentry_key/)) xhrOpenThisArg.__sentry_own_request__ = true;
    const onreadystatechangeHandler = () => {
      const xhrInfo = xhrOpenThisArg[SENTRY_XHR_DATA_KEY];
      if (!xhrInfo) return;
      if (xhrOpenThisArg.readyState === 4) {
        try {
          xhrInfo.status_code = xhrOpenThisArg.status;
        } catch {
        }
        const handlerData = {
          endTimestamp: timestampInSeconds() * 1e3,
          startTimestamp,
          xhr: xhrOpenThisArg,
          virtualError
        };
        triggerHandlers("xhr", handlerData);
        virtualError = void 0;
        xhrOpenThisArg.removeEventListener("readystatechange", onreadystatechangeHandler);
      }
    };
    if ("onreadystatechange" in xhrOpenThisArg && typeof xhrOpenThisArg.onreadystatechange === "function") xhrOpenThisArg.onreadystatechange = new Proxy(xhrOpenThisArg.onreadystatechange, { apply(originalOnreadystatechange, onreadystatechangeThisArg, onreadystatechangeArgArray) {
      onreadystatechangeHandler();
      return originalOnreadystatechange.apply(onreadystatechangeThisArg, onreadystatechangeArgArray);
    } });
    else xhrOpenThisArg.addEventListener("readystatechange", onreadystatechangeHandler);
    xhrOpenThisArg.setRequestHeader = new Proxy(xhrOpenThisArg.setRequestHeader, { apply(originalSetRequestHeader, setRequestHeaderThisArg, setRequestHeaderArgArray) {
      const [header, value] = setRequestHeaderArgArray;
      const xhrInfo = setRequestHeaderThisArg[SENTRY_XHR_DATA_KEY];
      if (xhrInfo && isString(header) && isString(value)) xhrInfo.request_headers[header.toLowerCase()] = value;
      return originalSetRequestHeader.apply(setRequestHeaderThisArg, setRequestHeaderArgArray);
    } });
    return originalOpen.apply(xhrOpenThisArg, xhrOpenArgArray);
  } });
  xhrproto.send = new Proxy(xhrproto.send, { apply(originalSend, sendThisArg, sendArgArray) {
    const sentryXhrData = sendThisArg[SENTRY_XHR_DATA_KEY];
    if (!sentryXhrData) return originalSend.apply(sendThisArg, sendArgArray);
    if (sendArgArray[0] !== void 0) sentryXhrData.body = sendArgArray[0];
    const handlerData = {
      startTimestamp: timestampInSeconds() * 1e3,
      xhr: sendThisArg
    };
    triggerHandlers("xhr", handlerData);
    return originalSend.apply(sendThisArg, sendArgArray);
  } });
}
function parseXhrUrlArg(url) {
  if (isString(url)) return url;
  try {
    return url.toString();
  } catch {
  }
}

// node_modules/@sentry/browser-utils/build/esm/networkUtils.js
var ORIGINAL_REQ_BODY = /* @__PURE__ */ Symbol.for("sentry__originalRequestBody");
function serializeFormData(formData) {
  return new URLSearchParams(formData).toString();
}
function getBodyString(body, _debug = debug) {
  try {
    if (typeof body === "string") return [body];
    if (body instanceof URLSearchParams) return [body.toString()];
    if (body instanceof FormData) return [serializeFormData(body)];
    if (!body) return [void 0];
  } catch (error2) {
    DEBUG_BUILD2 && _debug.error(error2, "Failed to serialize body", body);
    return [void 0, "BODY_PARSE_ERROR"];
  }
  DEBUG_BUILD2 && _debug.log("Skipping network body because of body type", body);
  return [void 0, "UNPARSEABLE_BODY_TYPE"];
}
function getFetchRequestArgBody(fetchArgs = []) {
  if (fetchArgs.length >= 2 && fetchArgs[1] && typeof fetchArgs[1] === "object" && "body" in fetchArgs[1]) return fetchArgs[1].body;
  if (fetchArgs.length >= 1 && fetchArgs[0] instanceof Request) {
    const originalBody = fetchArgs[0][ORIGINAL_REQ_BODY];
    if (originalBody !== void 0) return originalBody;
    return;
  }
}
function parseXhrResponseHeaders(xhr) {
  let headers;
  try {
    headers = xhr.getAllResponseHeaders();
  } catch (error2) {
    DEBUG_BUILD2 && debug.error(error2, "Failed to get xhr response headers", xhr);
    return {};
  }
  if (!headers) return {};
  return headers.split("\r\n").reduce((acc, line) => {
    const [key, value] = line.split(": ");
    if (value) acc[key.toLowerCase()] = value;
    return acc;
  }, {});
}

// node_modules/@sentry/browser-utils/build/esm/is.js
function isElement2(wat) {
  if (typeof Element === "undefined") return false;
  try {
    return wat instanceof Element;
  } catch {
    return false;
  }
}

// node_modules/@sentry/browser/build/npm/esm/prod/helpers.js
var WINDOW3 = GLOBAL_OBJ;
var ignoreOnError = 0;
var ignoredErrorReports = [];
function shouldIgnoreOnError(data) {
  if (ignoreOnError > 0) return true;
  const index = data ? ignoredErrorReports.findIndex((report) => isSameErrorReport(report, data)) : -1;
  if (index === -1) return false;
  ignoredErrorReports.splice(index, 1);
  return true;
}
function isSameErrorReport(a2, b3) {
  return a2.msg === b3.msg && a2.url === b3.url && a2.line === b3.line && a2.column === b3.column;
}
function ignoreNextOnError() {
  ignoreOnError++;
  setTimeout(() => {
    ignoreOnError--;
  });
}
function wrap(fn, options = {}) {
  function isFunction(fn2) {
    return typeof fn2 === "function";
  }
  if (!isFunction(fn)) return fn;
  try {
    if (Object.prototype.hasOwnProperty.call(fn, "__sentry_wrapped__")) {
      const wrapper = fn.__sentry_wrapped__;
      if (typeof wrapper === "function") return wrapper;
      else return fn;
    }
    if (getOriginalFunction(fn)) return fn;
  } catch {
    return fn;
  }
  const sentryWrapped = function(...args) {
    try {
      const wrappedArguments = args.map((arg) => wrap(arg, options));
      return fn.apply(this, wrappedArguments);
    } catch (ex) {
      const catchSite = /* @__PURE__ */ new Error();
      ignoreNextOnError();
      withScope2((scope) => {
        scope.addEventProcessor((event) => {
          if (options.mechanism) {
            addExceptionTypeValue(event, void 0, void 0);
            addExceptionMechanism(event, options.mechanism);
          }
          event.extra = {
            ...event.extra,
            arguments: args
          };
          return event;
        });
        captureException(ex, { sentryWrappedCatchSite: catchSite });
      });
      throw ex;
    }
  };
  try {
    for (const property in fn) if (Object.prototype.hasOwnProperty.call(fn, property)) sentryWrapped[property] = fn[property];
  } catch {
  }
  markFunctionWrapped(sentryWrapped, fn);
  addNonEnumerableProperty(fn, "__sentry_wrapped__", sentryWrapped);
  try {
    if (Object.getOwnPropertyDescriptor(sentryWrapped, "name").configurable) Object.defineProperty(sentryWrapped, "name", { get() {
      return fn.name;
    } });
  } catch {
  }
  return sentryWrapped;
}
function getHttpRequestData(client) {
  const url = getLocationHref();
  const { referrer } = WINDOW3.document || {};
  const { userAgent } = WINDOW3.navigator || {};
  return {
    url,
    headers: {
      ...referrer && { Referer: filterCollectedUrl(referrer, client) },
      ...userAgent && { "User-Agent": userAgent }
    }
  };
}

// node_modules/@sentry/replay/build/npm/esm/index.js
var tg2 = "sentry.replay_id";
var mg2 = "sentry.segment.name.source";
var WINDOW4 = GLOBAL_OBJ;
var REPLAY_SESSION_KEY = "sentryReplaySession";
var REPLAY_EVENT_NAME = "replay_event";
var UNABLE_TO_SEND_REPLAY = "Unable to send Replay";
var SESSION_IDLE_PAUSE_DURATION = 3e5;
var SESSION_IDLE_EXPIRE_DURATION = 9e5;
var DEFAULT_FLUSH_MIN_DELAY = 5e3;
var DEFAULT_FLUSH_MAX_DELAY = 5500;
var BUFFER_CHECKOUT_TIME = 6e4;
var RETRY_BASE_INTERVAL = 5e3;
var NETWORK_BODY_MAX_SIZE = 15e4;
var CONSOLE_ARG_MAX_SIZE = 5e3;
var SLOW_CLICK_THRESHOLD = 3e3;
var REPLAY_MAX_EVENT_BUFFER_SIZE = 2e7;
var MIN_REPLAY_DURATION = 4999;
var MIN_REPLAY_DURATION_LIMIT = 5e4;
var MAX_REPLAY_DURATION = 36e5;
var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, {
  enumerable: true,
  configurable: true,
  writable: true,
  value
}) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
var NodeType$1 = /* @__PURE__ */ ((NodeType2) => {
  NodeType2[NodeType2["Document"] = 0] = "Document";
  NodeType2[NodeType2["DocumentType"] = 1] = "DocumentType";
  NodeType2[NodeType2["Element"] = 2] = "Element";
  NodeType2[NodeType2["Text"] = 3] = "Text";
  NodeType2[NodeType2["CDATA"] = 4] = "CDATA";
  NodeType2[NodeType2["Comment"] = 5] = "Comment";
  return NodeType2;
})(NodeType$1 || {});
function isElement$1(n3) {
  return n3.nodeType === n3.ELEMENT_NODE;
}
function isShadowRoot(n3) {
  const host = n3?.host;
  return Boolean(host?.shadowRoot === n3);
}
function isNativeShadowDom(shadowRoot) {
  return Object.prototype.toString.call(shadowRoot) === "[object ShadowRoot]";
}
function fixBrowserCompatibilityIssuesInCSS(cssText) {
  if (cssText.includes(" background-clip: text;") && !cssText.includes(" -webkit-background-clip: text;")) cssText = cssText.replace(/\sbackground-clip:\s*text;/g, " -webkit-background-clip: text; background-clip: text;");
  return cssText;
}
function escapeImportStatement(rule) {
  const { cssText } = rule;
  if (cssText.split('"').length < 3) return cssText;
  const statement = ["@import", `url(${JSON.stringify(rule.href)})`];
  if (rule.layerName === "") statement.push(`layer`);
  else if (rule.layerName) statement.push(`layer(${rule.layerName})`);
  if (rule.supportsText) statement.push(`supports(${rule.supportsText})`);
  if (rule.media.length) statement.push(rule.media.mediaText);
  return statement.join(" ") + ";";
}
function stringifyStylesheet(s3) {
  try {
    const rules = s3.rules || s3.cssRules;
    return rules ? fixBrowserCompatibilityIssuesInCSS(Array.from(rules, stringifyRule).join("")) : null;
  } catch (error2) {
    return null;
  }
}
function fixAllCssProperty(rule) {
  let styles = "";
  for (let i3 = 0; i3 < rule.style.length; i3++) {
    const styleDeclaration = rule.style;
    const attribute = styleDeclaration[i3];
    const isImportant = styleDeclaration.getPropertyPriority(attribute);
    styles += `${attribute}:${styleDeclaration.getPropertyValue(attribute)}${isImportant ? ` !important` : ""};`;
  }
  return `${rule.selectorText} { ${styles} }`;
}
function stringifyRule(rule) {
  let importStringified;
  if (isCSSImportRule(rule)) try {
    importStringified = stringifyStylesheet(rule.styleSheet) || escapeImportStatement(rule);
  } catch (error2) {
  }
  else if (isCSSStyleRule(rule)) {
    let cssText = rule.cssText;
    const needsSafariColonFix = rule.selectorText.includes(":");
    const needsAllFix = typeof rule.style["all"] === "string" && rule.style["all"];
    if (needsAllFix) cssText = fixAllCssProperty(rule);
    if (needsSafariColonFix) cssText = fixSafariColons(cssText);
    if (needsSafariColonFix || needsAllFix) return cssText;
  }
  return importStringified || rule.cssText;
}
function fixSafariColons(cssStringified) {
  return cssStringified.replace(/(\[(?:[\w-]+)[^\\])(:(?:[\w-]+)\])/gm, "$1\\$2");
}
function isCSSImportRule(rule) {
  return "styleSheet" in rule;
}
function isCSSStyleRule(rule) {
  return "selectorText" in rule;
}
var Mirror = class {
  constructor() {
    __publicField(this, "idNodeMap", /* @__PURE__ */ new Map());
    __publicField(this, "nodeMetaMap", /* @__PURE__ */ new WeakMap());
  }
  getId(n3) {
    if (!n3) return -1;
    return this.getMeta(n3)?.id ?? -1;
  }
  getNode(id) {
    return this.idNodeMap.get(id) || null;
  }
  getIds() {
    return Array.from(this.idNodeMap.keys());
  }
  getMeta(n3) {
    return this.nodeMetaMap.get(n3) || null;
  }
  removeNodeFromMap(n3) {
    const id = this.getId(n3);
    this.idNodeMap.delete(id);
    if (n3.childNodes) n3.childNodes.forEach((childNode) => this.removeNodeFromMap(childNode));
    if (isElement$1(n3) && n3.shadowRoot) this.removeNodeFromMap(n3.shadowRoot);
  }
  has(id) {
    return this.idNodeMap.has(id);
  }
  hasNode(node) {
    return this.nodeMetaMap.has(node);
  }
  add(n3, meta) {
    const id = meta.id;
    this.idNodeMap.set(id, n3);
    this.nodeMetaMap.set(n3, meta);
  }
  replace(id, n3) {
    const oldNode = this.getNode(id);
    if (oldNode) {
      const meta = this.nodeMetaMap.get(oldNode);
      if (meta) this.nodeMetaMap.set(n3, meta);
    }
    this.idNodeMap.set(id, n3);
  }
  reset() {
    this.idNodeMap = /* @__PURE__ */ new Map();
    this.nodeMetaMap = /* @__PURE__ */ new WeakMap();
  }
};
function createMirror() {
  return new Mirror();
}
function shouldMaskInput({ maskInputOptions, tagName, type }) {
  if (tagName === "OPTION") tagName = "SELECT";
  return Boolean(maskInputOptions[tagName.toLowerCase()] || type && maskInputOptions[type] || type === "password" || tagName === "INPUT" && !type && maskInputOptions["text"]);
}
function maskInputValue({ isMasked, element, value, maskInputFn }) {
  let text = value || "";
  if (!isMasked) return text;
  if (maskInputFn) text = maskInputFn(text, element);
  return "*".repeat(text.length);
}
function toLowerCase(str) {
  return str.toLowerCase();
}
function toUpperCase(str) {
  return str.toUpperCase();
}
var ORIGINAL_ATTRIBUTE_NAME = "__rrweb_original__";
function is2DCanvasBlank(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return true;
  const chunkSize = 50;
  for (let x2 = 0; x2 < canvas.width; x2 += chunkSize) for (let y2 = 0; y2 < canvas.height; y2 += chunkSize) {
    const getImageData = ctx.getImageData;
    const originalGetImageData = ORIGINAL_ATTRIBUTE_NAME in getImageData ? getImageData[ORIGINAL_ATTRIBUTE_NAME] : getImageData;
    if (new Uint32Array(originalGetImageData.call(ctx, x2, y2, Math.min(chunkSize, canvas.width - x2), Math.min(chunkSize, canvas.height - y2)).data.buffer).some((pixel) => pixel !== 0)) return false;
  }
  return true;
}
function getInputType(element) {
  const type = element.type;
  return element.hasAttribute("data-rr-is-password") ? "password" : type ? toLowerCase(type) : null;
}
function getInputValue(el, tagName, type) {
  if (tagName === "INPUT" && (type === "radio" || type === "checkbox")) return el.getAttribute("value") || "";
  return el.value;
}
function extractFileExtension(path, baseURL) {
  let url;
  try {
    url = new URL(path, baseURL ?? window.location.href);
  } catch (err) {
    return null;
  }
  return url.pathname.match(/\.([0-9a-z]+)(?:$)/i)?.[1] ?? null;
}
var cachedImplementations$1 = {};
function getImplementation$1(name) {
  const cached = cachedImplementations$1[name];
  if (cached) return cached;
  const windowImpl = window[name].bind(window);
  let impl = windowImpl;
  const document2 = window.document;
  if (document2 && typeof document2.createElement === "function") try {
    const sandbox = document2.createElement("iframe");
    sandbox.hidden = true;
    document2.head.appendChild(sandbox);
    const contentWindow = sandbox.contentWindow;
    if (contentWindow && contentWindow[name]) {
      const sandboxImpl = contentWindow[name].bind(window);
      impl = (...args) => {
        try {
          return sandboxImpl(...args);
        } catch {
          cachedImplementations$1[name] = windowImpl;
          return windowImpl(...args);
        }
      };
    }
    document2.head.removeChild(sandbox);
  } catch (e3) {
  }
  return cachedImplementations$1[name] = impl;
}
function setTimeout$1(...rest) {
  return getImplementation$1("setTimeout")(...rest);
}
function clearTimeout$1(...rest) {
  return getImplementation$1("clearTimeout")(...rest);
}
function getIFrameContentDocument$1(iframe) {
  try {
    return iframe.contentDocument;
  } catch {
  }
}
function getIFrameContentWindow$1(iframe) {
  try {
    return iframe.contentWindow;
  } catch {
  }
}
var _id = 1;
var tagNameRegex = /* @__PURE__ */ new RegExp("[^a-z0-9-_:]");
function genId() {
  return _id++;
}
function getValidTagName(element) {
  if (element instanceof HTMLFormElement) return "form";
  const processedTagName = toLowerCase(element.tagName);
  if (tagNameRegex.test(processedTagName)) return "div";
  return processedTagName;
}
function extractOrigin(url) {
  let origin = "";
  if (url.indexOf("//") > -1) origin = url.split("/").slice(0, 3).join("/");
  else origin = url.split("/")[0];
  origin = origin.split("?")[0];
  return origin;
}
var canvasService;
var canvasCtx;
var URL_IN_CSS_REF = /url\((?:(')([^']*)'|(")(.*?)"|([^)]*))\)/gm;
var URL_PROTOCOL_MATCH = /^(?:[a-z+]+:)?\/\//i;
var URL_WWW_MATCH = /^www\..*/i;
var DATA_URI = /^(data:)([^,]*),(.*)/i;
function filterCSSPropertiesFromInlineStyle(cssText, ignoredProperties) {
  if (!cssText || ignoredProperties.size === 0) return cssText;
  try {
    const properties = cssText.split(";");
    const filteredProperties = [];
    for (let property of properties) {
      property = property.trim();
      if (!property) continue;
      const colonIndex = property.indexOf(":");
      if (colonIndex === -1) {
        filteredProperties.push(property);
        continue;
      }
      const propertyName = property.slice(0, colonIndex).trim();
      if (!ignoredProperties.has(propertyName)) filteredProperties.push(property);
    }
    return filteredProperties.join("; ") + (filteredProperties.length > 0 && cssText.endsWith(";") ? ";" : "");
  } catch (error2) {
    console.warn("Error filtering CSS properties:", error2);
    return cssText;
  }
}
function absoluteToStylesheet(cssText, href) {
  return (cssText || "").replace(URL_IN_CSS_REF, (origin, quote1, path1, quote2, path2, path3) => {
    const filePath = path1 || path2 || path3;
    const maybeQuote = quote1 || quote2 || "";
    if (!filePath) return origin;
    if (URL_PROTOCOL_MATCH.test(filePath) || URL_WWW_MATCH.test(filePath)) return `url(${maybeQuote}${filePath}${maybeQuote})`;
    if (DATA_URI.test(filePath)) return `url(${maybeQuote}${filePath}${maybeQuote})`;
    if (filePath[0] === "/") return `url(${maybeQuote}${extractOrigin(href) + filePath}${maybeQuote})`;
    const stack = href.split("/");
    const parts = filePath.split("/");
    stack.pop();
    for (const part of parts) if (part === ".") continue;
    else if (part === "..") stack.pop();
    else stack.push(part);
    return `url(${maybeQuote}${stack.join("/")}${maybeQuote})`;
  });
}
var SRCSET_NOT_SPACES = /^[^ \t\n\r\u000c]+/;
var SRCSET_COMMAS_OR_SPACES = /^[, \t\n\r\u000c]+/;
function getAbsoluteSrcsetString(doc, attributeValue) {
  if (attributeValue.trim() === "") return attributeValue;
  let pos = 0;
  function collectCharacters(regEx) {
    let chars2;
    const match = regEx.exec(attributeValue.substring(pos));
    if (match) {
      chars2 = match[0];
      pos += chars2.length;
      return chars2;
    }
    return "";
  }
  const output = [];
  while (true) {
    collectCharacters(SRCSET_COMMAS_OR_SPACES);
    if (pos >= attributeValue.length) break;
    let url = collectCharacters(SRCSET_NOT_SPACES);
    if (url.slice(-1) === ",") {
      url = absoluteToDoc(doc, url.substring(0, url.length - 1));
      output.push(url);
    } else {
      let descriptorsStr = "";
      url = absoluteToDoc(doc, url);
      let inParens = false;
      while (true) {
        const c2 = attributeValue.charAt(pos);
        if (c2 === "") {
          output.push((url + descriptorsStr).trim());
          break;
        } else if (!inParens) {
          if (c2 === ",") {
            pos += 1;
            output.push((url + descriptorsStr).trim());
            break;
          } else if (c2 === "(") inParens = true;
        } else if (c2 === ")") inParens = false;
        descriptorsStr += c2;
        pos += 1;
      }
    }
  }
  return output.join(", ");
}
var cachedDocument = /* @__PURE__ */ new WeakMap();
function absoluteToDoc(doc, attributeValue) {
  if (!attributeValue || attributeValue.trim() === "") return attributeValue;
  return getHref(doc, attributeValue);
}
function isSVGElement(el) {
  return Boolean(el.tagName === "svg" || el.ownerSVGElement);
}
function getHref(doc, customHref) {
  let a2 = cachedDocument.get(doc);
  if (!a2) {
    a2 = doc.createElement("a");
    cachedDocument.set(doc, a2);
  }
  if (!customHref) customHref = "";
  else if (customHref.startsWith("blob:") || customHref.startsWith("data:")) return customHref;
  a2.setAttribute("href", customHref);
  return a2.href;
}
function transformAttribute(doc, tagName, name, value, element, maskAttributeFn, ignoreCSSAttributes) {
  if (!value) return value;
  if (name === "src" || name === "href" && !(tagName === "use" && value[0] === "#")) return absoluteToDoc(doc, value);
  else if (name === "xlink:href" && value[0] !== "#") return absoluteToDoc(doc, value);
  else if (name === "background" && (tagName === "table" || tagName === "td" || tagName === "th")) return absoluteToDoc(doc, value);
  else if (name === "srcset") return getAbsoluteSrcsetString(doc, value);
  else if (name === "style") {
    let processedStyle = absoluteToStylesheet(value, getHref(doc));
    if (ignoreCSSAttributes && ignoreCSSAttributes.size > 0) processedStyle = filterCSSPropertiesFromInlineStyle(processedStyle, ignoreCSSAttributes);
    return processedStyle;
  } else if (tagName === "object" && name === "data") return absoluteToDoc(doc, value);
  if (typeof maskAttributeFn === "function") return maskAttributeFn(name, value, element);
  return value;
}
function ignoreAttribute(tagName, name, _value) {
  return (tagName === "video" || tagName === "audio") && name === "autoplay";
}
function _isBlockedElement(element, blockClass, blockSelector, unblockSelector) {
  try {
    if (unblockSelector && element.matches(unblockSelector)) return false;
    if (typeof blockClass === "string") {
      if (element.classList.contains(blockClass)) return true;
    } else for (let eIndex = element.classList.length; eIndex--; ) {
      const className = element.classList[eIndex];
      if (blockClass.test(className)) return true;
    }
    if (blockSelector) return element.matches(blockSelector);
  } catch (e3) {
  }
  return false;
}
function elementClassMatchesRegex(el, regex) {
  for (let eIndex = el.classList.length; eIndex--; ) {
    const className = el.classList[eIndex];
    if (regex.test(className)) return true;
  }
  return false;
}
function distanceToMatch(node, matchPredicate, limit = Infinity, distance = 0) {
  if (!node) return -1;
  if (isShadowRoot(node)) return distanceToMatch(node.host, matchPredicate, limit, distance + 1);
  if (node.nodeType !== node.ELEMENT_NODE) return -1;
  if (distance > limit) return -1;
  if (matchPredicate(node)) return distance;
  return distanceToMatch(node.parentNode, matchPredicate, limit, distance + 1);
}
function createMatchPredicate(className, selector) {
  return (node) => {
    const el = node;
    if (el === null) return false;
    try {
      if (className) {
        if (typeof className === "string") {
          if (el.matches(`.${className}`)) return true;
        } else if (elementClassMatchesRegex(el, className)) return true;
      }
      if (selector && el.matches(selector)) return true;
      return false;
    } catch {
      return false;
    }
  };
}
function needMaskingText(node, maskTextClass, maskTextSelector, unmaskTextClass, unmaskTextSelector, maskAllText) {
  try {
    const el = node.nodeType === node.ELEMENT_NODE ? node : node.parentElement;
    if (el === null) return false;
    if (el.tagName === "INPUT") {
      const autocomplete = el.getAttribute("autocomplete");
      if ([
        "current-password",
        "new-password",
        "cc-number",
        "cc-exp",
        "cc-exp-month",
        "cc-exp-year",
        "cc-csc"
      ].includes(autocomplete)) return true;
    }
    let maskDistance = -1;
    let unmaskDistance = -1;
    if (maskAllText) {
      unmaskDistance = distanceToMatch(el, createMatchPredicate(unmaskTextClass, unmaskTextSelector));
      if (unmaskDistance < 0) return true;
      maskDistance = distanceToMatch(el, createMatchPredicate(maskTextClass, maskTextSelector), unmaskDistance >= 0 ? unmaskDistance : Infinity);
    } else {
      maskDistance = distanceToMatch(el, createMatchPredicate(maskTextClass, maskTextSelector));
      if (maskDistance < 0) return false;
      unmaskDistance = distanceToMatch(el, createMatchPredicate(unmaskTextClass, unmaskTextSelector), maskDistance >= 0 ? maskDistance : Infinity);
    }
    return maskDistance >= 0 ? unmaskDistance >= 0 ? maskDistance <= unmaskDistance : true : unmaskDistance >= 0 ? false : !!maskAllText;
  } catch (e3) {
  }
  return !!maskAllText;
}
function onceIframeLoaded(iframeEl, listener, iframeLoadTimeout) {
  const win = getIFrameContentWindow$1(iframeEl);
  if (!win) return;
  let fired = false;
  let readyState;
  try {
    readyState = win.document.readyState;
  } catch (error2) {
    return;
  }
  if (readyState !== "complete") {
    const timer = setTimeout$1(() => {
      if (!fired) {
        listener();
        fired = true;
      }
    }, iframeLoadTimeout);
    iframeEl.addEventListener("load", () => {
      clearTimeout$1(timer);
      fired = true;
      listener();
    });
    return;
  }
  const blankUrl = "about:blank";
  if (win.location.href !== blankUrl || iframeEl.src === blankUrl || iframeEl.src === "") {
    setTimeout$1(listener, 0);
    return iframeEl.addEventListener("load", listener);
  }
  iframeEl.addEventListener("load", listener);
}
function onceStylesheetLoaded(link, listener, styleSheetLoadTimeout) {
  let fired = false;
  let styleSheetLoaded;
  try {
    styleSheetLoaded = link.sheet;
  } catch (error2) {
    styleSheetLoaded = null;
  }
  if (styleSheetLoaded) return;
  const timer = setTimeout$1(() => {
    if (!fired) {
      listener();
      fired = true;
    }
  }, styleSheetLoadTimeout);
  link.addEventListener("load", () => {
    clearTimeout$1(timer);
    fired = true;
    listener();
  });
}
function serializeNode(n3, options) {
  const { doc, mirror: mirror2, blockClass, blockSelector, unblockSelector, maskAllText, maskAttributeFn, maskTextClass, unmaskTextClass, maskTextSelector, unmaskTextSelector, inlineStylesheet, maskInputOptions = {}, maskTextFn, maskInputFn, dataURLOptions = {}, inlineImages, recordCanvas, keepIframeSrcFn, newlyAddedElement = false, ignoreCSSAttributes } = options;
  const rootId = getRootId(doc, mirror2);
  switch (n3.nodeType) {
    case n3.DOCUMENT_NODE:
      if (n3.compatMode !== "CSS1Compat") return {
        type: NodeType$1.Document,
        childNodes: [],
        compatMode: n3.compatMode
      };
      else return {
        type: NodeType$1.Document,
        childNodes: []
      };
    case n3.DOCUMENT_TYPE_NODE:
      return {
        type: NodeType$1.DocumentType,
        name: n3.name,
        publicId: n3.publicId,
        systemId: n3.systemId,
        rootId
      };
    case n3.ELEMENT_NODE:
      return serializeElementNode(n3, {
        doc,
        blockClass,
        blockSelector,
        unblockSelector,
        inlineStylesheet,
        maskAttributeFn,
        maskInputOptions,
        maskInputFn,
        dataURLOptions,
        inlineImages,
        recordCanvas,
        keepIframeSrcFn,
        newlyAddedElement,
        rootId,
        maskTextClass,
        unmaskTextClass,
        maskTextSelector,
        unmaskTextSelector,
        ignoreCSSAttributes
      });
    case n3.TEXT_NODE:
      return serializeTextNode(n3, {
        doc,
        maskAllText,
        maskTextClass,
        unmaskTextClass,
        maskTextSelector,
        unmaskTextSelector,
        maskTextFn,
        maskInputOptions,
        maskInputFn,
        rootId
      });
    case n3.CDATA_SECTION_NODE:
      return {
        type: NodeType$1.CDATA,
        textContent: "",
        rootId
      };
    case n3.COMMENT_NODE:
      return {
        type: NodeType$1.Comment,
        textContent: n3.textContent || "",
        rootId
      };
    default:
      return false;
  }
}
function getRootId(doc, mirror2) {
  if (!mirror2.hasNode(doc)) return void 0;
  const docId = mirror2.getId(doc);
  return docId === 1 ? void 0 : docId;
}
function serializeTextNode(n3, options) {
  const { maskAllText, maskTextClass, unmaskTextClass, maskTextSelector, unmaskTextSelector, maskTextFn, maskInputOptions, maskInputFn, rootId } = options;
  const parentTagName = n3.parentNode && n3.parentNode.tagName;
  let textContent = n3.textContent;
  const isStyle = parentTagName === "STYLE" ? true : void 0;
  const isScript = parentTagName === "SCRIPT" ? true : void 0;
  const isTextarea = parentTagName === "TEXTAREA" ? true : void 0;
  if (isStyle && textContent) {
    try {
      if (n3.nextSibling || n3.previousSibling) {
      } else if (n3.parentNode.sheet?.cssRules) textContent = stringifyStylesheet(n3.parentNode.sheet);
    } catch (err) {
      console.warn(`Cannot get CSS styles from text's parentNode. Error: ${err}`, n3);
    }
    textContent = absoluteToStylesheet(textContent, getHref(options.doc));
  }
  if (isScript) textContent = "SCRIPT_PLACEHOLDER";
  const forceMask = needMaskingText(n3, maskTextClass, maskTextSelector, unmaskTextClass, unmaskTextSelector, maskAllText);
  if (!isStyle && !isScript && !isTextarea && textContent && forceMask) textContent = maskTextFn ? maskTextFn(textContent, n3.parentElement) : textContent.replace(/[\S]/g, "*");
  if (isTextarea && textContent && (maskInputOptions.textarea || forceMask)) textContent = maskInputFn ? maskInputFn(textContent, n3.parentNode) : textContent.replace(/[\S]/g, "*");
  if (parentTagName === "OPTION" && textContent) textContent = maskInputValue({
    isMasked: needMaskingText(n3, maskTextClass, maskTextSelector, unmaskTextClass, unmaskTextSelector, shouldMaskInput({
      type: null,
      tagName: parentTagName,
      maskInputOptions
    })),
    element: n3,
    value: textContent,
    maskInputFn
  });
  return {
    type: NodeType$1.Text,
    textContent: textContent || "",
    isStyle,
    rootId
  };
}
var warnedTaintedCanvases = /* @__PURE__ */ new WeakSet();
function serializeElementNode(n3, options) {
  const { doc, blockClass, blockSelector, unblockSelector, inlineStylesheet, maskInputOptions = {}, maskAttributeFn, maskInputFn, dataURLOptions = {}, inlineImages, recordCanvas, keepIframeSrcFn, newlyAddedElement = false, rootId, maskTextClass, unmaskTextClass, maskTextSelector, unmaskTextSelector, ignoreCSSAttributes } = options;
  const needBlock = _isBlockedElement(n3, blockClass, blockSelector, unblockSelector);
  const tagName = getValidTagName(n3);
  let attributes = {};
  const len = n3.attributes.length;
  for (let i3 = 0; i3 < len; i3++) {
    const attr = n3.attributes[i3];
    if (attr.name && !ignoreAttribute(tagName, attr.name, attr.value)) attributes[attr.name] = transformAttribute(doc, tagName, toLowerCase(attr.name), attr.value, n3, maskAttributeFn, ignoreCSSAttributes);
  }
  if (tagName === "link" && inlineStylesheet) {
    const stylesheet = Array.from(doc.styleSheets).find((s3) => {
      return s3.href === n3.href;
    });
    let cssText = null;
    if (stylesheet) cssText = stringifyStylesheet(stylesheet);
    if (cssText) {
      attributes.rel = null;
      attributes.href = null;
      attributes.crossorigin = null;
      attributes._cssText = absoluteToStylesheet(cssText, stylesheet.href);
    }
  }
  if (tagName === "style" && n3.sheet && !(n3.innerText || n3.textContent || "").trim().length) {
    const cssText = stringifyStylesheet(n3.sheet);
    if (cssText) attributes._cssText = absoluteToStylesheet(cssText, getHref(doc));
  }
  if (tagName === "input" || tagName === "textarea" || tagName === "select" || tagName === "option") {
    const el = n3;
    const type = getInputType(el);
    const value = getInputValue(el, toUpperCase(tagName), type);
    const checked = el.checked;
    if (type !== "submit" && type !== "button" && (value || attributes.value)) {
      const forceMask = needMaskingText(el, maskTextClass, maskTextSelector, unmaskTextClass, unmaskTextSelector, shouldMaskInput({
        type,
        tagName: toUpperCase(tagName),
        maskInputOptions
      }));
      attributes.value = maskInputValue({
        isMasked: forceMask,
        element: el,
        value,
        maskInputFn
      });
    }
    if (checked) attributes.checked = checked;
  }
  if (tagName === "option") {
    if (n3.selected && !maskInputOptions["select"]) attributes.selected = true;
    else delete attributes.selected;
  }
  if (tagName === "canvas" && recordCanvas) try {
    if (n3.__context === "2d") {
      if (!is2DCanvasBlank(n3)) attributes.rr_dataURL = n3.toDataURL(dataURLOptions.type, dataURLOptions.quality);
    } else if (!("__context" in n3)) {
      const canvasDataURL = n3.toDataURL(dataURLOptions.type, dataURLOptions.quality);
      const blankCanvas = doc.createElement("canvas");
      blankCanvas.width = n3.width;
      blankCanvas.height = n3.height;
      if (canvasDataURL !== blankCanvas.toDataURL(dataURLOptions.type, dataURLOptions.quality)) attributes.rr_dataURL = canvasDataURL;
    }
  } catch (err) {
    if (!warnedTaintedCanvases.has(n3)) {
      warnedTaintedCanvases.add(n3);
      console.warn(`Cannot record canvas pixels! Error: ${err}`);
    }
  }
  if (tagName === "img" && inlineImages) {
    if (!canvasService) {
      canvasService = doc.createElement("canvas");
      canvasCtx = canvasService.getContext("2d");
    }
    const image = n3;
    const imageSrc = image.currentSrc || image.getAttribute("src") || "<unknown-src>";
    const priorCrossOrigin = image.crossOrigin;
    const recordInlineImage = () => {
      image.removeEventListener("load", recordInlineImage);
      try {
        canvasService.width = image.naturalWidth;
        canvasService.height = image.naturalHeight;
        canvasCtx.drawImage(image, 0, 0);
        attributes.rr_dataURL = canvasService.toDataURL(dataURLOptions.type, dataURLOptions.quality);
      } catch (err) {
        if (image.crossOrigin !== "anonymous") {
          image.crossOrigin = "anonymous";
          if (image.complete && image.naturalWidth !== 0) recordInlineImage();
          else image.addEventListener("load", recordInlineImage);
          return;
        } else console.warn(`Cannot inline img src=${imageSrc}! Error: ${err}`);
      }
      if (image.crossOrigin === "anonymous") priorCrossOrigin ? attributes.crossOrigin = priorCrossOrigin : image.removeAttribute("crossorigin");
    };
    if (image.complete && image.naturalWidth !== 0) recordInlineImage();
    else image.addEventListener("load", recordInlineImage);
  }
  if (tagName === "audio" || tagName === "video") {
    attributes.rr_mediaState = n3.paused ? "paused" : "played";
    attributes.rr_mediaCurrentTime = n3.currentTime;
  }
  if (!newlyAddedElement) {
    if (n3.scrollLeft) attributes.rr_scrollLeft = n3.scrollLeft;
    if (n3.scrollTop) attributes.rr_scrollTop = n3.scrollTop;
  }
  if (needBlock) {
    const { width, height } = n3.getBoundingClientRect();
    attributes = {
      class: attributes.class,
      rr_width: `${width}px`,
      rr_height: `${height}px`
    };
  }
  if (tagName === "iframe" && !keepIframeSrcFn(attributes.src)) {
    if (!needBlock && !getIFrameContentDocument$1(n3)) attributes.rr_src = attributes.src;
    delete attributes.src;
  }
  let isCustomElement;
  try {
    if (customElements.get(tagName)) isCustomElement = true;
  } catch (e3) {
  }
  return {
    type: NodeType$1.Element,
    tagName,
    attributes,
    childNodes: [],
    isSVG: isSVGElement(n3) || void 0,
    needBlock,
    rootId,
    isCustom: isCustomElement
  };
}
function lowerIfExists(maybeAttr) {
  if (maybeAttr === void 0 || maybeAttr === null) return "";
  else return maybeAttr.toLowerCase();
}
function slimDOMExcluded(sn, slimDOMOptions) {
  if (slimDOMOptions.comment && sn.type === NodeType$1.Comment) return true;
  else if (sn.type === NodeType$1.Element) {
    if (slimDOMOptions.script && (sn.tagName === "script" || sn.tagName === "link" && (sn.attributes.rel === "preload" || sn.attributes.rel === "modulepreload") || sn.tagName === "link" && sn.attributes.rel === "prefetch" && typeof sn.attributes.href === "string" && extractFileExtension(sn.attributes.href) === "js")) return true;
    else if (slimDOMOptions.headFavicon && (sn.tagName === "link" && sn.attributes.rel === "shortcut icon" || sn.tagName === "meta" && (lowerIfExists(sn.attributes.name).match(/^msapplication-tile(image|color)$/) || lowerIfExists(sn.attributes.name) === "application-name" || lowerIfExists(sn.attributes.rel) === "icon" || lowerIfExists(sn.attributes.rel) === "apple-touch-icon" || lowerIfExists(sn.attributes.rel) === "shortcut icon"))) return true;
    else if (sn.tagName === "meta") {
      if (slimDOMOptions.headMetaDescKeywords && lowerIfExists(sn.attributes.name).match(/^description|keywords$/)) return true;
      else if (slimDOMOptions.headMetaSocial && (lowerIfExists(sn.attributes.property).match(/^(og|twitter|fb):/) || lowerIfExists(sn.attributes.name).match(/^(og|twitter):/) || lowerIfExists(sn.attributes.name) === "pinterest")) return true;
      else if (slimDOMOptions.headMetaRobots && (lowerIfExists(sn.attributes.name) === "robots" || lowerIfExists(sn.attributes.name) === "googlebot" || lowerIfExists(sn.attributes.name) === "bingbot")) return true;
      else if (slimDOMOptions.headMetaHttpEquiv && sn.attributes["http-equiv"] !== void 0) return true;
      else if (slimDOMOptions.headMetaAuthorship && (lowerIfExists(sn.attributes.name) === "author" || lowerIfExists(sn.attributes.name) === "generator" || lowerIfExists(sn.attributes.name) === "framework" || lowerIfExists(sn.attributes.name) === "publisher" || lowerIfExists(sn.attributes.name) === "progid" || lowerIfExists(sn.attributes.property).match(/^article:/) || lowerIfExists(sn.attributes.property).match(/^product:/))) return true;
      else if (slimDOMOptions.headMetaVerification && (lowerIfExists(sn.attributes.name) === "google-site-verification" || lowerIfExists(sn.attributes.name) === "yandex-verification" || lowerIfExists(sn.attributes.name) === "csrf-token" || lowerIfExists(sn.attributes.name) === "p:domain_verify" || lowerIfExists(sn.attributes.name) === "verify-v1" || lowerIfExists(sn.attributes.name) === "verification" || lowerIfExists(sn.attributes.name) === "shopify-checkout-api-token")) return true;
    }
  }
  return false;
}
function serializeNodeWithId(n3, options) {
  const { doc, mirror: mirror2, blockClass, blockSelector, unblockSelector, maskAllText, maskTextClass, unmaskTextClass, maskTextSelector, unmaskTextSelector, skipChild = false, inlineStylesheet = true, maskInputOptions = {}, maskAttributeFn, maskTextFn, maskInputFn, slimDOMOptions, dataURLOptions = {}, inlineImages = false, recordCanvas = false, onSerialize, onIframeLoad, iframeLoadTimeout = 5e3, onBlockedImageLoad, onStylesheetLoad, stylesheetLoadTimeout = 5e3, keepIframeSrcFn = () => false, newlyAddedElement = false, ignoreCSSAttributes } = options;
  let { preserveWhiteSpace = true } = options;
  const _serializedNode = serializeNode(n3, {
    doc,
    mirror: mirror2,
    blockClass,
    blockSelector,
    maskAllText,
    unblockSelector,
    maskTextClass,
    unmaskTextClass,
    maskTextSelector,
    unmaskTextSelector,
    inlineStylesheet,
    maskInputOptions,
    maskAttributeFn,
    maskTextFn,
    maskInputFn,
    dataURLOptions,
    inlineImages,
    recordCanvas,
    keepIframeSrcFn,
    newlyAddedElement,
    ignoreCSSAttributes
  });
  if (!_serializedNode) {
    console.warn(n3, "not serialized");
    return null;
  }
  let id;
  if (mirror2.hasNode(n3)) id = mirror2.getId(n3);
  else if (slimDOMExcluded(_serializedNode, slimDOMOptions) || !preserveWhiteSpace && _serializedNode.type === NodeType$1.Text && !_serializedNode.isStyle && !_serializedNode.textContent.trim().length) id = -2;
  else id = genId();
  const serializedNode = Object.assign(_serializedNode, { id });
  mirror2.add(n3, serializedNode);
  if (id === -2) return null;
  if (onSerialize) onSerialize(n3);
  let recordChild = !skipChild;
  if (serializedNode.type === NodeType$1.Element) {
    recordChild = recordChild && !serializedNode.needBlock;
    const shadowRoot = n3.shadowRoot;
    if (shadowRoot && isNativeShadowDom(shadowRoot)) serializedNode.isShadowHost = true;
  }
  if ((serializedNode.type === NodeType$1.Document || serializedNode.type === NodeType$1.Element) && recordChild) {
    if (slimDOMOptions.headWhitespace && serializedNode.type === NodeType$1.Element && serializedNode.tagName === "head") preserveWhiteSpace = false;
    const bypassOptions = {
      doc,
      mirror: mirror2,
      blockClass,
      blockSelector,
      maskAllText,
      unblockSelector,
      maskTextClass,
      unmaskTextClass,
      maskTextSelector,
      unmaskTextSelector,
      skipChild,
      inlineStylesheet,
      maskInputOptions,
      maskAttributeFn,
      maskTextFn,
      maskInputFn,
      slimDOMOptions,
      dataURLOptions,
      inlineImages,
      recordCanvas,
      preserveWhiteSpace,
      onSerialize,
      onIframeLoad,
      iframeLoadTimeout,
      onBlockedImageLoad,
      onStylesheetLoad,
      stylesheetLoadTimeout,
      keepIframeSrcFn,
      ignoreCSSAttributes
    };
    const childNodes = n3.childNodes ? Array.from(n3.childNodes) : [];
    for (const childN of childNodes) {
      const serializedChildNode = serializeNodeWithId(childN, bypassOptions);
      if (serializedChildNode) serializedNode.childNodes.push(serializedChildNode);
    }
    if (isElement$1(n3) && n3.shadowRoot) for (const childN of Array.from(n3.shadowRoot.childNodes)) {
      const serializedChildNode = serializeNodeWithId(childN, bypassOptions);
      if (serializedChildNode) {
        isNativeShadowDom(n3.shadowRoot) && (serializedChildNode.isShadow = true);
        serializedNode.childNodes.push(serializedChildNode);
      }
    }
  }
  if (n3.parentNode && isShadowRoot(n3.parentNode) && isNativeShadowDom(n3.parentNode)) serializedNode.isShadow = true;
  if (serializedNode.type === NodeType$1.Element && serializedNode.tagName === "iframe" && !serializedNode.needBlock) onceIframeLoaded(n3, () => {
    const iframeDoc = getIFrameContentDocument$1(n3);
    if (iframeDoc && onIframeLoad) {
      const serializedIframeNode = serializeNodeWithId(iframeDoc, {
        doc: iframeDoc,
        mirror: mirror2,
        blockClass,
        blockSelector,
        unblockSelector,
        maskAllText,
        maskTextClass,
        unmaskTextClass,
        maskTextSelector,
        unmaskTextSelector,
        skipChild: false,
        inlineStylesheet,
        maskInputOptions,
        maskAttributeFn,
        maskTextFn,
        maskInputFn,
        slimDOMOptions,
        dataURLOptions,
        inlineImages,
        recordCanvas,
        preserveWhiteSpace,
        onSerialize,
        onIframeLoad,
        iframeLoadTimeout,
        onStylesheetLoad,
        stylesheetLoadTimeout,
        keepIframeSrcFn,
        ignoreCSSAttributes
      });
      if (serializedIframeNode) onIframeLoad(n3, serializedIframeNode);
    }
  }, iframeLoadTimeout);
  if (serializedNode.type === NodeType$1.Element && serializedNode.tagName === "img" && !n3.complete && serializedNode.needBlock) {
    const image = n3;
    const updateImageDimensions = () => {
      if (image.isConnected && !image.complete && onBlockedImageLoad) try {
        const rect = image.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) onBlockedImageLoad(image, serializedNode, rect);
      } catch (error2) {
      }
      image.removeEventListener("load", updateImageDimensions);
    };
    if (image.isConnected) image.addEventListener("load", updateImageDimensions);
  }
  if (serializedNode.type === NodeType$1.Element && serializedNode.tagName === "link" && typeof serializedNode.attributes.rel === "string" && (serializedNode.attributes.rel === "stylesheet" || serializedNode.attributes.rel === "preload" && typeof serializedNode.attributes.href === "string" && extractFileExtension(serializedNode.attributes.href) === "css")) onceStylesheetLoaded(n3, () => {
    if (onStylesheetLoad) {
      const serializedLinkNode = serializeNodeWithId(n3, {
        doc,
        mirror: mirror2,
        blockClass,
        blockSelector,
        unblockSelector,
        maskAllText,
        maskTextClass,
        unmaskTextClass,
        maskTextSelector,
        unmaskTextSelector,
        skipChild: false,
        inlineStylesheet,
        maskInputOptions,
        maskAttributeFn,
        maskTextFn,
        maskInputFn,
        slimDOMOptions,
        dataURLOptions,
        inlineImages,
        recordCanvas,
        preserveWhiteSpace,
        onSerialize,
        onIframeLoad,
        iframeLoadTimeout,
        onStylesheetLoad,
        stylesheetLoadTimeout,
        keepIframeSrcFn,
        ignoreCSSAttributes
      });
      if (serializedLinkNode) onStylesheetLoad(n3, serializedLinkNode);
    }
  }, stylesheetLoadTimeout);
  if (serializedNode.type === NodeType$1.Element) delete serializedNode.needBlock;
  return serializedNode;
}
function snapshot(n3, options) {
  const { mirror: mirror2 = new Mirror(), blockClass = "rr-block", blockSelector = null, unblockSelector = null, maskAllText = false, maskTextClass = "rr-mask", unmaskTextClass = null, maskTextSelector = null, unmaskTextSelector = null, inlineStylesheet = true, inlineImages = false, recordCanvas = false, maskAllInputs = false, maskAttributeFn, maskTextFn, maskInputFn, slimDOM = false, dataURLOptions, preserveWhiteSpace, onSerialize, onIframeLoad, iframeLoadTimeout, onBlockedImageLoad, onStylesheetLoad, stylesheetLoadTimeout, keepIframeSrcFn = () => false, ignoreCSSAttributes = /* @__PURE__ */ new Set([]) } = options || {};
  return serializeNodeWithId(n3, {
    doc: n3,
    mirror: mirror2,
    blockClass,
    blockSelector,
    unblockSelector,
    maskAllText,
    maskTextClass,
    unmaskTextClass,
    maskTextSelector,
    unmaskTextSelector,
    skipChild: false,
    inlineStylesheet,
    maskInputOptions: maskAllInputs === true ? {
      color: true,
      date: true,
      "datetime-local": true,
      email: true,
      month: true,
      number: true,
      range: true,
      search: true,
      tel: true,
      text: true,
      time: true,
      url: true,
      week: true,
      hidden: true,
      textarea: true,
      select: true
    } : maskAllInputs === false ? {} : maskAllInputs,
    maskAttributeFn,
    maskTextFn,
    maskInputFn,
    slimDOMOptions: slimDOM === true || slimDOM === "all" ? {
      script: true,
      comment: true,
      headFavicon: true,
      headWhitespace: true,
      headMetaDescKeywords: slimDOM === "all",
      headMetaSocial: true,
      headMetaRobots: true,
      headMetaHttpEquiv: true,
      headMetaAuthorship: true,
      headMetaVerification: true
    } : slimDOM === false ? {} : slimDOM,
    dataURLOptions,
    inlineImages,
    recordCanvas,
    preserveWhiteSpace,
    onSerialize,
    onIframeLoad,
    iframeLoadTimeout,
    onBlockedImageLoad,
    onStylesheetLoad,
    stylesheetLoadTimeout,
    keepIframeSrcFn,
    newlyAddedElement: false,
    ignoreCSSAttributes
  });
}
new RegExp(/(max|min)-device-(width|height)/.source, "g");
function on(type, fn, target = document) {
  const options = {
    capture: true,
    passive: true
  };
  target.addEventListener(type, fn, options);
  return () => target.removeEventListener(type, fn, options);
}
var DEPARTED_MIRROR_ACCESS_WARNING = "Please stop import mirror directly. Instead of that,\r\nnow you can use replayer.getMirror() to access the mirror instance of a replayer,\r\nor you can use record.mirror to access the mirror instance during recording.";
var _mirror = {
  map: {},
  getId() {
    console.error(DEPARTED_MIRROR_ACCESS_WARNING);
    return -1;
  },
  getNode() {
    console.error(DEPARTED_MIRROR_ACCESS_WARNING);
    return null;
  },
  removeNodeFromMap() {
    console.error(DEPARTED_MIRROR_ACCESS_WARNING);
  },
  has() {
    console.error(DEPARTED_MIRROR_ACCESS_WARNING);
    return false;
  },
  reset() {
    console.error(DEPARTED_MIRROR_ACCESS_WARNING);
  }
};
if (typeof window !== "undefined" && window.Proxy && window.Reflect) _mirror = new Proxy(_mirror, { get(target, prop, receiver) {
  if (prop === "map") console.error(DEPARTED_MIRROR_ACCESS_WARNING);
  return Reflect.get(target, prop, receiver);
} });
function throttle$1(func, wait, options = {}) {
  let timeout = null;
  let previous = 0;
  return function(...args) {
    const now = Date.now();
    if (!previous && options.leading === false) previous = now;
    const remaining = wait - (now - previous);
    const context = this;
    if (remaining <= 0 || remaining > wait) {
      if (timeout) {
        clearTimeout$2(timeout);
        timeout = null;
      }
      previous = now;
      func.apply(context, args);
    } else if (!timeout && options.trailing !== false) timeout = setTimeout$2(() => {
      previous = options.leading === false ? 0 : Date.now();
      timeout = null;
      func.apply(context, args);
    }, remaining);
  };
}
function hookSetter(target, key, d3, isRevoked, win = window) {
  const original = win.Object.getOwnPropertyDescriptor(target, key);
  win.Object.defineProperty(target, key, isRevoked ? d3 : { set(value) {
    setTimeout$2(() => {
      d3.set.call(this, value);
    }, 0);
    if (original && original.set) original.set.call(this, value);
  } });
  return () => hookSetter(target, key, original || {}, true);
}
function patch(source, name, replacement) {
  try {
    if (!(name in source)) return () => {
    };
    const original = source[name];
    const wrapped = replacement(original);
    if (typeof wrapped === "function") {
      wrapped.prototype = wrapped.prototype || {};
      Object.defineProperties(wrapped, { __rrweb_original__: {
        enumerable: false,
        value: original
      } });
    }
    source[name] = wrapped;
    return () => {
      source[name] = original;
    };
  } catch {
    return () => {
    };
  }
}
var nowTimestamp = Date.now;
if (!/* @__PURE__ */ /[1-9][0-9]{12}/.test(Date.now().toString())) nowTimestamp = () => (/* @__PURE__ */ new Date()).getTime();
function getWindowScroll(win) {
  const doc = win.document;
  return {
    left: doc.scrollingElement ? doc.scrollingElement.scrollLeft : win.pageXOffset !== void 0 ? win.pageXOffset : doc?.documentElement.scrollLeft || doc?.body?.parentElement?.scrollLeft || doc?.body?.scrollLeft || 0,
    top: doc.scrollingElement ? doc.scrollingElement.scrollTop : win.pageYOffset !== void 0 ? win.pageYOffset : doc?.documentElement.scrollTop || doc?.body?.parentElement?.scrollTop || doc?.body?.scrollTop || 0
  };
}
function getWindowHeight() {
  return window.innerHeight || document.documentElement && document.documentElement.clientHeight || document.body && document.body.clientHeight;
}
function getWindowWidth() {
  return window.innerWidth || document.documentElement && document.documentElement.clientWidth || document.body && document.body.clientWidth;
}
function closestElementOfNode$1(node) {
  if (!node) return null;
  try {
    return node.nodeType === node.ELEMENT_NODE ? node : node.parentElement;
  } catch (error2) {
    return null;
  }
}
function isBlocked(node, blockClass, blockSelector, unblockSelector, checkAncestors) {
  if (!node) return false;
  const el = closestElementOfNode$1(node);
  if (!el) return false;
  const blockedPredicate = createMatchPredicate(blockClass, blockSelector);
  if (!checkAncestors) {
    const isUnblocked = unblockSelector && el.matches(unblockSelector);
    return blockedPredicate(el) && !isUnblocked;
  }
  const blockDistance = distanceToMatch(el, blockedPredicate);
  let unblockDistance = -1;
  if (blockDistance < 0) return false;
  if (unblockSelector) unblockDistance = distanceToMatch(el, createMatchPredicate(null, unblockSelector));
  if (blockDistance > -1 && unblockDistance < 0) return true;
  return blockDistance < unblockDistance;
}
function isSerialized(n3, mirror2) {
  return mirror2.getId(n3) !== -1;
}
function isIgnored(n3, mirror2) {
  return mirror2.getId(n3) === -2;
}
function isAncestorRemoved(target, mirror2) {
  if (isShadowRoot(target)) return false;
  const id = mirror2.getId(target);
  if (!mirror2.has(id)) return true;
  if (target.parentNode && target.parentNode.nodeType === target.DOCUMENT_NODE) return false;
  if (!target.parentNode) return true;
  return isAncestorRemoved(target.parentNode, mirror2);
}
function legacy_isTouchEvent(event) {
  return Boolean(event.changedTouches);
}
function polyfill(win = window) {
  if ("NodeList" in win && !win.NodeList.prototype.forEach) win.NodeList.prototype.forEach = Array.prototype.forEach;
  if ("DOMTokenList" in win && !win.DOMTokenList.prototype.forEach) win.DOMTokenList.prototype.forEach = Array.prototype.forEach;
  if (!Node.prototype.contains) Node.prototype.contains = (...args) => {
    let node = args[0];
    if (!(0 in args)) throw new TypeError("1 argument is required");
    do
      if (this === node) return true;
    while (node = node && node.parentNode);
    return false;
  };
}
function isSerializedIframe(n3, mirror2) {
  return Boolean(n3.nodeName === "IFRAME" && mirror2.getMeta(n3));
}
function isSerializedStylesheet(n3, mirror2) {
  return Boolean(n3.nodeName === "LINK" && n3.nodeType === n3.ELEMENT_NODE && n3.getAttribute && n3.getAttribute("rel") === "stylesheet" && mirror2.getMeta(n3));
}
function hasShadowRoot(n3) {
  return Boolean(n3?.shadowRoot);
}
var StyleSheetMirror = class {
  constructor() {
    this.id = 1;
    this.styleIDMap = /* @__PURE__ */ new WeakMap();
    this.idStyleMap = /* @__PURE__ */ new Map();
  }
  getId(stylesheet) {
    return this.styleIDMap.get(stylesheet) ?? -1;
  }
  has(stylesheet) {
    return this.styleIDMap.has(stylesheet);
  }
  /**
  * @returns If the stylesheet is in the mirror, returns the id of the stylesheet. If not, return the new assigned id.
  */
  add(stylesheet, id) {
    if (this.has(stylesheet)) return this.getId(stylesheet);
    let newId;
    if (id === void 0) newId = this.id++;
    else newId = id;
    this.styleIDMap.set(stylesheet, newId);
    this.idStyleMap.set(newId, stylesheet);
    return newId;
  }
  getStyle(id) {
    return this.idStyleMap.get(id) || null;
  }
  reset() {
    this.styleIDMap = /* @__PURE__ */ new WeakMap();
    this.idStyleMap = /* @__PURE__ */ new Map();
    this.id = 1;
  }
  generateId() {
    return this.id++;
  }
};
function getShadowHost(n3) {
  let shadowHost = null;
  if (n3.getRootNode?.()?.nodeType === Node.DOCUMENT_FRAGMENT_NODE && n3.getRootNode().host) shadowHost = n3.getRootNode().host;
  return shadowHost;
}
function getRootShadowHost(n3) {
  let rootShadowHost = n3;
  let shadowHost;
  while (shadowHost = getShadowHost(rootShadowHost)) rootShadowHost = shadowHost;
  return rootShadowHost;
}
function shadowHostInDom(n3) {
  const doc = n3.ownerDocument;
  if (!doc) return false;
  const shadowHost = getRootShadowHost(n3);
  return doc.contains(shadowHost);
}
function inDom(n3) {
  const doc = n3.ownerDocument;
  if (!doc) return false;
  return doc.contains(n3) || shadowHostInDom(n3);
}
var cachedImplementations2 = {};
function getImplementation(name) {
  const cached = cachedImplementations2[name];
  if (cached) return cached;
  const windowImpl = window[name].bind(window);
  let impl = windowImpl;
  const document2 = window.document;
  if (document2 && typeof document2.createElement === "function") try {
    const sandbox = document2.createElement("iframe");
    sandbox.hidden = true;
    document2.head.appendChild(sandbox);
    const contentWindow = sandbox.contentWindow;
    if (contentWindow && contentWindow[name]) {
      const sandboxImpl = contentWindow[name].bind(window);
      impl = (...args) => {
        try {
          return sandboxImpl(...args);
        } catch {
          cachedImplementations2[name] = windowImpl;
          return windowImpl(...args);
        }
      };
    }
    document2.head.removeChild(sandbox);
  } catch (e3) {
  }
  return cachedImplementations2[name] = impl;
}
function onRequestAnimationFrame(...rest) {
  return getImplementation("requestAnimationFrame")(...rest);
}
function setTimeout$2(...rest) {
  return getImplementation("setTimeout")(...rest);
}
function clearTimeout$2(...rest) {
  return getImplementation("clearTimeout")(...rest);
}
function runAll(handlers4) {
  const errors = [];
  for (const handler of handlers4) try {
    handler();
  } catch (error2) {
    errors.push(error2);
  }
  return errors;
}
var EventType = /* @__PURE__ */ ((EventType2) => {
  EventType2[EventType2["DomContentLoaded"] = 0] = "DomContentLoaded";
  EventType2[EventType2["Load"] = 1] = "Load";
  EventType2[EventType2["FullSnapshot"] = 2] = "FullSnapshot";
  EventType2[EventType2["IncrementalSnapshot"] = 3] = "IncrementalSnapshot";
  EventType2[EventType2["Meta"] = 4] = "Meta";
  EventType2[EventType2["Custom"] = 5] = "Custom";
  EventType2[EventType2["Plugin"] = 6] = "Plugin";
  return EventType2;
})(EventType || {});
var IncrementalSource = /* @__PURE__ */ ((IncrementalSource2) => {
  IncrementalSource2[IncrementalSource2["Mutation"] = 0] = "Mutation";
  IncrementalSource2[IncrementalSource2["MouseMove"] = 1] = "MouseMove";
  IncrementalSource2[IncrementalSource2["MouseInteraction"] = 2] = "MouseInteraction";
  IncrementalSource2[IncrementalSource2["Scroll"] = 3] = "Scroll";
  IncrementalSource2[IncrementalSource2["ViewportResize"] = 4] = "ViewportResize";
  IncrementalSource2[IncrementalSource2["Input"] = 5] = "Input";
  IncrementalSource2[IncrementalSource2["TouchMove"] = 6] = "TouchMove";
  IncrementalSource2[IncrementalSource2["MediaInteraction"] = 7] = "MediaInteraction";
  IncrementalSource2[IncrementalSource2["StyleSheetRule"] = 8] = "StyleSheetRule";
  IncrementalSource2[IncrementalSource2["CanvasMutation"] = 9] = "CanvasMutation";
  IncrementalSource2[IncrementalSource2["Font"] = 10] = "Font";
  IncrementalSource2[IncrementalSource2["Log"] = 11] = "Log";
  IncrementalSource2[IncrementalSource2["Drag"] = 12] = "Drag";
  IncrementalSource2[IncrementalSource2["StyleDeclaration"] = 13] = "StyleDeclaration";
  IncrementalSource2[IncrementalSource2["Selection"] = 14] = "Selection";
  IncrementalSource2[IncrementalSource2["AdoptedStyleSheet"] = 15] = "AdoptedStyleSheet";
  IncrementalSource2[IncrementalSource2["CustomElement"] = 16] = "CustomElement";
  return IncrementalSource2;
})(IncrementalSource || {});
var MouseInteractions = /* @__PURE__ */ ((MouseInteractions2) => {
  MouseInteractions2[MouseInteractions2["MouseUp"] = 0] = "MouseUp";
  MouseInteractions2[MouseInteractions2["MouseDown"] = 1] = "MouseDown";
  MouseInteractions2[MouseInteractions2["Click"] = 2] = "Click";
  MouseInteractions2[MouseInteractions2["ContextMenu"] = 3] = "ContextMenu";
  MouseInteractions2[MouseInteractions2["DblClick"] = 4] = "DblClick";
  MouseInteractions2[MouseInteractions2["Focus"] = 5] = "Focus";
  MouseInteractions2[MouseInteractions2["Blur"] = 6] = "Blur";
  MouseInteractions2[MouseInteractions2["TouchStart"] = 7] = "TouchStart";
  MouseInteractions2[MouseInteractions2["TouchMove_Departed"] = 8] = "TouchMove_Departed";
  MouseInteractions2[MouseInteractions2["TouchEnd"] = 9] = "TouchEnd";
  MouseInteractions2[MouseInteractions2["TouchCancel"] = 10] = "TouchCancel";
  return MouseInteractions2;
})(MouseInteractions || {});
var PointerTypes = /* @__PURE__ */ ((PointerTypes2) => {
  PointerTypes2[PointerTypes2["Mouse"] = 0] = "Mouse";
  PointerTypes2[PointerTypes2["Pen"] = 1] = "Pen";
  PointerTypes2[PointerTypes2["Touch"] = 2] = "Touch";
  return PointerTypes2;
})(PointerTypes || {});
var MediaInteractions = /* @__PURE__ */ ((MediaInteractions2) => {
  MediaInteractions2[MediaInteractions2["Play"] = 0] = "Play";
  MediaInteractions2[MediaInteractions2["Pause"] = 1] = "Pause";
  MediaInteractions2[MediaInteractions2["Seeked"] = 2] = "Seeked";
  MediaInteractions2[MediaInteractions2["VolumeChange"] = 3] = "VolumeChange";
  MediaInteractions2[MediaInteractions2["RateChange"] = 4] = "RateChange";
  return MediaInteractions2;
})(MediaInteractions || {});
var errorHandler;
function registerErrorHandler(handler) {
  errorHandler = handler;
}
function unregisterErrorHandler() {
  errorHandler = void 0;
}
var callbackWrapper = (cb) => {
  if (!errorHandler) return cb;
  const rrwebWrapped = ((...rest) => {
    try {
      return cb(...rest);
    } catch (error2) {
      if (errorHandler && errorHandler(error2) === true) return () => {
      };
      throw error2;
    }
  });
  return rrwebWrapped;
};
var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
var lookup = typeof Uint8Array === "undefined" ? [] : /* @__PURE__ */ new Uint8Array(256);
for (i2 = 0; i2 < chars.length; i2++) lookup[chars.charCodeAt(i2)] = i2;
var i2;
var CanvasManagerNoop = class {
  reset() {
  }
  freeze() {
  }
  unfreeze() {
  }
  lock() {
  }
  unlock() {
  }
  snapshot() {
  }
  addWindow() {
  }
  addShadowRoot() {
  }
  resetShadowRoots() {
  }
};
function getIFrameContentDocument(iframe) {
  try {
    return iframe.contentDocument;
  } catch (e22) {
  }
}
function getIFrameContentWindow(iframe) {
  try {
    return iframe.contentWindow;
  } catch (e22) {
  }
}
var StyleDeclarationParser = class {
  constructor(doc) {
    this.doc = doc;
    this.unattachedDoc = null;
  }
  parse(styleText) {
    return this.parseWithConstructableStylesheet(styleText) || this.parseWithDetachedElement(styleText);
  }
  parseWithConstructableStylesheet(styleText) {
    if (typeof CSSStyleSheet === "undefined" || typeof CSSStyleSheet.prototype.replaceSync !== "function") return null;
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`x { ${styleText} }`);
      const rule = sheet.cssRules[0];
      if (!rule || rule.type !== CSSRule.STYLE_RULE) return null;
      return rule.style;
    } catch {
      return null;
    }
  }
  parseWithDetachedElement(styleText) {
    const old = this.getUnattachedDoc().createElement("span");
    old.setAttribute("style", styleText);
    return old.style;
  }
  getUnattachedDoc() {
    if (!this.unattachedDoc) try {
      this.unattachedDoc = document.implementation.createHTMLDocument();
    } catch {
      this.unattachedDoc = this.doc;
    }
    return this.unattachedDoc;
  }
};
function isNodeInLinkedList(n22) {
  return "__ln" in n22;
}
var DoubleLinkedList = class {
  constructor() {
    this.length = 0;
    this.head = null;
    this.tail = null;
  }
  get(position) {
    if (position >= this.length) throw new Error("Position outside of list range");
    let current = this.head;
    for (let index = 0; index < position; index++) current = current?.next || null;
    return current;
  }
  addNode(n22) {
    const node = {
      value: n22,
      previous: null,
      next: null
    };
    n22.__ln = node;
    if (n22.previousSibling && isNodeInLinkedList(n22.previousSibling)) {
      const current = n22.previousSibling.__ln.next;
      node.next = current;
      node.previous = n22.previousSibling.__ln;
      n22.previousSibling.__ln.next = node;
      if (current) current.previous = node;
    } else if (n22.nextSibling && isNodeInLinkedList(n22.nextSibling) && n22.nextSibling.__ln.previous) {
      const current = n22.nextSibling.__ln.previous;
      node.previous = current;
      node.next = n22.nextSibling.__ln;
      n22.nextSibling.__ln.previous = node;
      if (current) current.next = node;
    } else {
      if (this.head) this.head.previous = node;
      node.next = this.head;
      this.head = node;
    }
    if (node.next === null) this.tail = node;
    this.length++;
  }
  removeNode(n22) {
    const current = n22.__ln;
    if (!this.head) return;
    if (!current.previous) {
      this.head = current.next;
      if (this.head) this.head.previous = null;
      else this.tail = null;
    } else {
      current.previous.next = current.next;
      if (current.next) current.next.previous = current.previous;
      else this.tail = current.previous;
    }
    if (n22.__ln) delete n22.__ln;
    this.length--;
  }
};
var moveKey = (id, parentId) => `${id}@${parentId}`;
var MutationBuffer = class {
  constructor() {
    this.frozen = false;
    this.locked = false;
    this.texts = [];
    this.attributes = [];
    this.attributeMap = /* @__PURE__ */ new WeakMap();
    this.removes = [];
    this.mapRemoves = [];
    this.movedMap = {};
    this.addedSet = /* @__PURE__ */ new Set();
    this.movedSet = /* @__PURE__ */ new Set();
    this.droppedSet = /* @__PURE__ */ new Set();
    this.processMutations = (mutations) => {
      mutations.forEach(this.processMutation);
      this.emit();
    };
    this.emit = () => {
      if (this.frozen || this.locked) return;
      const adds = [];
      const addedIds = /* @__PURE__ */ new Set();
      const addList = new DoubleLinkedList();
      const getNextId = (n22) => {
        let ns = n22;
        let nextId = -2;
        while (nextId === -2) {
          ns = ns && ns.nextSibling;
          nextId = ns && this.mirror.getId(ns);
        }
        return nextId;
      };
      const pushAdd = (n22) => {
        if (!n22.parentNode || !inDom(n22)) return;
        const parentId = isShadowRoot(n22.parentNode) ? this.mirror.getId(getShadowHost(n22)) : this.mirror.getId(n22.parentNode);
        const nextId = getNextId(n22);
        if (parentId === -1 || nextId === -1) return addList.addNode(n22);
        const sn = serializeNodeWithId(n22, {
          doc: this.doc,
          mirror: this.mirror,
          blockClass: this.blockClass,
          blockSelector: this.blockSelector,
          maskAllText: this.maskAllText,
          unblockSelector: this.unblockSelector,
          maskTextClass: this.maskTextClass,
          unmaskTextClass: this.unmaskTextClass,
          maskTextSelector: this.maskTextSelector,
          unmaskTextSelector: this.unmaskTextSelector,
          skipChild: true,
          newlyAddedElement: true,
          inlineStylesheet: this.inlineStylesheet,
          maskInputOptions: this.maskInputOptions,
          maskAttributeFn: this.maskAttributeFn,
          maskTextFn: this.maskTextFn,
          maskInputFn: this.maskInputFn,
          slimDOMOptions: this.slimDOMOptions,
          dataURLOptions: this.dataURLOptions,
          recordCanvas: this.recordCanvas,
          inlineImages: this.inlineImages,
          onSerialize: (currentN) => {
            if (isSerializedIframe(currentN, this.mirror) && !isBlocked(currentN, this.blockClass, this.blockSelector, this.unblockSelector, false)) this.iframeManager.addIframe(currentN);
            if (isSerializedStylesheet(currentN, this.mirror)) this.stylesheetManager.trackLinkElement(currentN);
            if (hasShadowRoot(n22)) this.shadowDomManager.addShadowRoot(n22.shadowRoot, this.doc);
          },
          onIframeLoad: (iframe, childSn) => {
            if (isBlocked(iframe, this.blockClass, this.blockSelector, this.unblockSelector, false)) return;
            this.iframeManager.attachIframe(iframe, childSn);
            const contentWindow = getIFrameContentWindow(iframe);
            if (contentWindow) this.canvasManager.addWindow(contentWindow);
            this.shadowDomManager.observeAttachShadow(iframe);
          },
          onStylesheetLoad: (link, childSn) => {
            this.stylesheetManager.attachLinkElement(link, childSn);
          },
          onBlockedImageLoad: (_imageEl, serializedNode, { width, height }) => {
            this.mutationCb({
              adds: [],
              removes: [],
              texts: [],
              attributes: [{
                id: serializedNode.id,
                attributes: { style: {
                  width: `${width}px`,
                  height: `${height}px`
                } }
              }]
            });
          },
          ignoreCSSAttributes: this.ignoreCSSAttributes
        });
        if (sn) {
          adds.push({
            parentId,
            nextId,
            node: sn
          });
          addedIds.add(sn.id);
        }
      };
      while (this.mapRemoves.length) {
        const removedNode = this.mapRemoves.shift();
        this.mirror.removeNodeFromMap(removedNode);
        this.shadowDomManager.removeShadowRootsFor(removedNode);
      }
      for (const n22 of this.movedSet) {
        if (isParentRemoved(this.removes, n22, this.mirror) && !this.movedSet.has(n22.parentNode)) continue;
        pushAdd(n22);
      }
      for (const n22 of this.addedSet) if (!isAncestorInSet(this.droppedSet, n22) && !isParentRemoved(this.removes, n22, this.mirror)) pushAdd(n22);
      else if (isAncestorInSet(this.movedSet, n22)) pushAdd(n22);
      else this.droppedSet.add(n22);
      let candidate = null;
      while (addList.length) {
        let node = null;
        if (candidate) {
          const parentId = this.mirror.getId(candidate.value.parentNode);
          const nextId = getNextId(candidate.value);
          if (parentId !== -1 && nextId !== -1) node = candidate;
        }
        if (!node) {
          let tailNode = addList.tail;
          while (tailNode) {
            const _node = tailNode;
            tailNode = tailNode.previous;
            if (_node) {
              const parentId = this.mirror.getId(_node.value.parentNode);
              if (getNextId(_node.value) === -1) continue;
              else if (parentId !== -1) {
                node = _node;
                break;
              } else {
                const unhandledNode = _node.value;
                if (unhandledNode.parentNode && unhandledNode.parentNode.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
                  const shadowHost = unhandledNode.parentNode.host;
                  if (this.mirror.getId(shadowHost) !== -1) {
                    node = _node;
                    break;
                  }
                }
              }
            }
          }
        }
        if (!node) {
          while (addList.head) addList.removeNode(addList.head.value);
          break;
        }
        candidate = node.previous;
        addList.removeNode(node.value);
        pushAdd(node.value);
      }
      const payload = {
        texts: this.texts.map((text) => ({
          id: this.mirror.getId(text.node),
          value: text.value
        })).filter((text) => !addedIds.has(text.id)).filter((text) => this.mirror.has(text.id)),
        attributes: this.attributes.map((attribute) => {
          const { attributes } = attribute;
          if (typeof attributes.style === "string") {
            const diffAsStr = JSON.stringify(attribute.styleDiff);
            const unchangedAsStr = JSON.stringify(attribute._unchangedStyles);
            if (diffAsStr.length < attributes.style.length) {
              if ((diffAsStr + unchangedAsStr).split("var(").length === attributes.style.split("var(").length) attributes.style = attribute.styleDiff;
            }
          }
          return {
            id: this.mirror.getId(attribute.node),
            attributes
          };
        }).filter((attribute) => !addedIds.has(attribute.id)).filter((attribute) => this.mirror.has(attribute.id)),
        removes: this.removes,
        adds
      };
      if (!payload.texts.length && !payload.attributes.length && !payload.removes.length && !payload.adds.length) return;
      this.texts = [];
      this.attributes = [];
      this.attributeMap = /* @__PURE__ */ new WeakMap();
      this.removes = [];
      this.addedSet = /* @__PURE__ */ new Set();
      this.movedSet = /* @__PURE__ */ new Set();
      this.droppedSet = /* @__PURE__ */ new Set();
      this.movedMap = {};
      this.mutationCb(payload);
    };
    this.processMutation = (m3) => {
      if (isIgnored(m3.target, this.mirror)) return;
      switch (m3.type) {
        case "characterData": {
          const value = m3.target.textContent;
          if (!isBlocked(m3.target, this.blockClass, this.blockSelector, this.unblockSelector, false) && value !== m3.oldValue) this.texts.push({
            value: needMaskingText(m3.target, this.maskTextClass, this.maskTextSelector, this.unmaskTextClass, this.unmaskTextSelector, this.maskAllText) && value ? this.maskTextFn ? this.maskTextFn(value, closestElementOfNode$1(m3.target)) : value.replace(/[\S]/g, "*") : value,
            node: m3.target
          });
          break;
        }
        case "attributes": {
          const target = m3.target;
          let attributeName = m3.attributeName;
          let value = m3.target.getAttribute(attributeName);
          if (attributeName === "value") {
            const type = getInputType(target);
            const tagName = target.tagName;
            value = getInputValue(target, tagName, type);
            const isInputMasked = shouldMaskInput({
              maskInputOptions: this.maskInputOptions,
              tagName,
              type
            });
            value = maskInputValue({
              isMasked: needMaskingText(m3.target, this.maskTextClass, this.maskTextSelector, this.unmaskTextClass, this.unmaskTextSelector, isInputMasked),
              element: target,
              value,
              maskInputFn: this.maskInputFn
            });
          }
          if (isBlocked(m3.target, this.blockClass, this.blockSelector, this.unblockSelector, false) || value === m3.oldValue) return;
          let item = this.attributeMap.get(m3.target);
          if (target.tagName === "IFRAME" && attributeName === "src" && !this.keepIframeSrcFn(value)) {
            if (!getIFrameContentDocument(target)) attributeName = "rr_src";
            else return;
          }
          if (!item) {
            item = {
              node: m3.target,
              attributes: {},
              styleDiff: {},
              _unchangedStyles: {}
            };
            this.attributes.push(item);
            this.attributeMap.set(m3.target, item);
          }
          if (attributeName === "type" && target.tagName === "INPUT" && (m3.oldValue || "").toLowerCase() === "password") target.setAttribute("data-rr-is-password", "true");
          if (!ignoreAttribute(target.tagName, attributeName)) {
            item.attributes[attributeName] = transformAttribute(this.doc, toLowerCase(target.tagName), toLowerCase(attributeName), value, target, this.maskAttributeFn);
            if (attributeName === "style") {
              const oldStyle = m3.oldValue ? this.styleDeclarationParser.parse(m3.oldValue) : null;
              for (const pname of Array.from(target.style)) {
                const newValue = target.style.getPropertyValue(pname);
                const newPriority = target.style.getPropertyPriority(pname);
                if (newValue !== (oldStyle?.getPropertyValue(pname) || "") || newPriority !== (oldStyle?.getPropertyPriority(pname) || "")) {
                  if (newPriority === "") item.styleDiff[pname] = newValue;
                  else item.styleDiff[pname] = [newValue, newPriority];
                } else item._unchangedStyles[pname] = [newValue, newPriority];
              }
              if (oldStyle) {
                for (const pname of Array.from(oldStyle)) if (target.style.getPropertyValue(pname) === "") item.styleDiff[pname] = false;
              }
            }
          }
          break;
        }
        case "childList":
          if (isBlocked(m3.target, this.blockClass, this.blockSelector, this.unblockSelector, true)) return;
          m3.addedNodes.forEach((n22) => this.genAdds(n22, m3.target));
          m3.removedNodes.forEach((n22) => {
            const nodeId = this.mirror.getId(n22);
            const parentId = isShadowRoot(m3.target) ? this.mirror.getId(m3.target.host) : this.mirror.getId(m3.target);
            if (isBlocked(m3.target, this.blockClass, this.blockSelector, this.unblockSelector, false) || isIgnored(n22, this.mirror) || !isSerialized(n22, this.mirror)) return;
            if (this.addedSet.has(n22)) {
              deepDelete(this.addedSet, n22);
              this.droppedSet.add(n22);
            } else if (this.addedSet.has(m3.target) && nodeId === -1) ;
            else if (isAncestorRemoved(m3.target, this.mirror)) ;
            else if (this.movedSet.has(n22) && this.movedMap[moveKey(nodeId, parentId)]) deepDelete(this.movedSet, n22);
            else this.removes.push({
              parentId,
              id: nodeId,
              isShadow: isShadowRoot(m3.target) && isNativeShadowDom(m3.target) ? true : void 0
            });
            this.mapRemoves.push(n22);
          });
      }
    };
    this.genAdds = (n22, target) => {
      if (this.processedNodeManager.inOtherBuffer(n22, this)) return;
      if (this.addedSet.has(n22) || this.movedSet.has(n22)) return;
      if (this.mirror.hasNode(n22)) {
        if (isIgnored(n22, this.mirror)) return;
        this.movedSet.add(n22);
        let targetId = null;
        if (target && this.mirror.hasNode(target)) targetId = this.mirror.getId(target);
        if (targetId && targetId !== -1) this.movedMap[moveKey(this.mirror.getId(n22), targetId)] = true;
      } else {
        this.addedSet.add(n22);
        this.droppedSet.delete(n22);
      }
      if (!isBlocked(n22, this.blockClass, this.blockSelector, this.unblockSelector, false)) {
        if (n22.childNodes) n22.childNodes.forEach((childN) => this.genAdds(childN));
        if (hasShadowRoot(n22)) n22.shadowRoot.childNodes.forEach((childN) => {
          this.processedNodeManager.add(childN, this);
          this.genAdds(childN, n22);
        });
      }
    };
  }
  init(options) {
    [
      "mutationCb",
      "blockClass",
      "blockSelector",
      "unblockSelector",
      "maskAllText",
      "maskTextClass",
      "unmaskTextClass",
      "maskTextSelector",
      "unmaskTextSelector",
      "inlineStylesheet",
      "maskInputOptions",
      "maskAttributeFn",
      "maskTextFn",
      "maskInputFn",
      "keepIframeSrcFn",
      "recordCanvas",
      "inlineImages",
      "slimDOMOptions",
      "dataURLOptions",
      "doc",
      "mirror",
      "iframeManager",
      "stylesheetManager",
      "shadowDomManager",
      "canvasManager",
      "processedNodeManager",
      "ignoreCSSAttributes"
    ].forEach((key) => {
      this[key] = options[key];
    });
    this.styleDeclarationParser = new StyleDeclarationParser(this.doc);
  }
  freeze() {
    this.frozen = true;
    this.canvasManager.freeze();
  }
  unfreeze() {
    this.frozen = false;
    this.canvasManager.unfreeze();
    this.emit();
  }
  isFrozen() {
    return this.frozen;
  }
  lock() {
    this.locked = true;
    this.canvasManager.lock();
  }
  unlock() {
    this.locked = false;
    this.canvasManager.unlock();
    this.emit();
  }
  reset() {
    this.shadowDomManager.reset();
    this.canvasManager.reset();
  }
  /**
  * Drops mirror entries for removals this buffer has not emitted yet,
  * without emitting anything. Used when the buffer's root is torn down.
  */
  release(pending) {
    pending.forEach((m3) => {
      if (m3.type === "childList") m3.removedNodes.forEach((n22) => this.mapRemoves.push(n22));
    });
    while (this.mapRemoves.length) {
      const removedNode = this.mapRemoves.shift();
      if (inDom(removedNode)) continue;
      this.mirror.removeNodeFromMap(removedNode);
      this.shadowDomManager.removeShadowRootsFor(removedNode);
    }
  }
};
function deepDelete(addsSet, n22) {
  addsSet.delete(n22);
  n22.childNodes?.forEach((childN) => deepDelete(addsSet, childN));
}
function isParentRemoved(removes, n22, mirror2) {
  if (removes.length === 0) return false;
  return _isParentRemoved(removes, n22, mirror2);
}
function _isParentRemoved(removes, n22, mirror2) {
  let node = n22.parentNode;
  while (node) {
    const parentId = mirror2.getId(node);
    if (removes.some((r2) => r2.id === parentId)) return true;
    node = node.parentNode;
  }
  return false;
}
function isAncestorInSet(set, n22) {
  if (set.size === 0) return false;
  return _isAncestorInSet(set, n22);
}
function _isAncestorInSet(set, n22) {
  const { parentNode } = n22;
  if (!parentNode) return false;
  if (set.has(parentNode)) return true;
  return _isAncestorInSet(set, parentNode);
}
var mutationBuffers = [];
function forEachMutationBuffer(cb) {
  [...mutationBuffers].forEach(cb);
}
var observerBuffers = /* @__PURE__ */ new WeakMap();
function getEventTarget2(event) {
  try {
    if ("composedPath" in event) {
      const path = event.composedPath();
      if (path.length) return path[0];
    } else if ("path" in event && event.path.length) return event.path[0];
  } catch {
  }
  return event && event.target;
}
function initMutationObserver(options, rootEl) {
  const mutationBuffer = new MutationBuffer();
  mutationBuffers.push(mutationBuffer);
  mutationBuffer.init(options);
  let mutationObserverCtor = window.MutationObserver || window.__rrMutationObserver;
  const angularZoneSymbol = window?.Zone?.__symbol__?.("MutationObserver");
  if (angularZoneSymbol && window[angularZoneSymbol]) mutationObserverCtor = window[angularZoneSymbol];
  const { onMutation, blockClass, blockSelector, unblockSelector } = options;
  const onMutationHelpers = { isBlocked: (node) => isBlocked(node, blockClass, blockSelector, unblockSelector, true) };
  const observer = new mutationObserverCtor(callbackWrapper((mutations) => {
    let toProcess = mutations;
    if (onMutation) {
      const result = onMutation(mutations, onMutationHelpers);
      if (result === false) return;
      if (Array.isArray(result)) toProcess = result;
    }
    mutationBuffer.processMutations(toProcess);
  }));
  observer.observe(rootEl, {
    attributes: true,
    attributeOldValue: true,
    characterData: true,
    characterDataOldValue: true,
    childList: true,
    subtree: true
  });
  observerBuffers.set(observer, mutationBuffer);
  return observer;
}
function removeMutationBuffer(observer) {
  const pending = observer.takeRecords();
  observer.disconnect();
  const buffer = observerBuffers.get(observer);
  if (buffer) {
    buffer.release(pending);
    const index = mutationBuffers.indexOf(buffer);
    if (index !== -1) mutationBuffers.splice(index, 1);
    observerBuffers.delete(observer);
  }
}
function initMoveObserver({ mousemoveCb, sampling, doc, mirror: mirror2 }) {
  if (sampling.mousemove === false) return () => {
  };
  const threshold = typeof sampling.mousemove === "number" ? sampling.mousemove : 50;
  const callbackThreshold = typeof sampling.mousemoveCallback === "number" ? sampling.mousemoveCallback : 500;
  let positions = [];
  let timeBaseline;
  const wrappedCb = throttle$1(callbackWrapper((source) => {
    const totalOffset = Date.now() - timeBaseline;
    mousemoveCb(positions.map((p3) => {
      p3.timeOffset -= totalOffset;
      return p3;
    }), source);
    positions = [];
    timeBaseline = null;
  }), callbackThreshold);
  const updatePosition = callbackWrapper(throttle$1(callbackWrapper((evt) => {
    const target = getEventTarget2(evt);
    const { clientX, clientY } = legacy_isTouchEvent(evt) ? evt.changedTouches[0] : evt;
    if (!timeBaseline) timeBaseline = nowTimestamp();
    positions.push({
      x: clientX,
      y: clientY,
      id: mirror2.getId(target),
      timeOffset: nowTimestamp() - timeBaseline
    });
    wrappedCb(typeof DragEvent !== "undefined" && evt instanceof DragEvent ? IncrementalSource.Drag : evt instanceof MouseEvent ? IncrementalSource.MouseMove : IncrementalSource.TouchMove);
  }), threshold, { trailing: false }));
  const handlers4 = [
    on("mousemove", updatePosition, doc),
    on("touchmove", updatePosition, doc),
    on("drag", updatePosition, doc)
  ];
  return callbackWrapper(() => {
    handlers4.forEach((h3) => h3());
  });
}
function initMouseInteractionObserver({ mouseInteractionCb, doc, mirror: mirror2, blockClass, blockSelector, unblockSelector, sampling }) {
  if (sampling.mouseInteraction === false) return () => {
  };
  const disableMap = sampling.mouseInteraction === true || sampling.mouseInteraction === void 0 ? {} : sampling.mouseInteraction;
  const handlers4 = [];
  let currentPointerType = null;
  const getHandler = (eventKey) => {
    return (event) => {
      const target = getEventTarget2(event);
      if (isBlocked(target, blockClass, blockSelector, unblockSelector, true)) return;
      let pointerType = null;
      let thisEventKey = eventKey;
      if ("pointerType" in event) {
        switch (event.pointerType) {
          case "mouse":
            pointerType = PointerTypes.Mouse;
            break;
          case "touch":
            pointerType = PointerTypes.Touch;
            break;
          case "pen":
            pointerType = PointerTypes.Pen;
        }
        if (pointerType === PointerTypes.Touch) {
          if (MouseInteractions[eventKey] === MouseInteractions.MouseDown) thisEventKey = "TouchStart";
          else if (MouseInteractions[eventKey] === MouseInteractions.MouseUp) thisEventKey = "TouchEnd";
        } else if (pointerType === PointerTypes.Pen) ;
      } else if (legacy_isTouchEvent(event)) pointerType = PointerTypes.Touch;
      if (pointerType !== null) {
        currentPointerType = pointerType;
        if (thisEventKey.startsWith("Touch") && pointerType === PointerTypes.Touch || thisEventKey.startsWith("Mouse") && pointerType === PointerTypes.Mouse) pointerType = null;
      } else if (MouseInteractions[eventKey] === MouseInteractions.Click) {
        pointerType = currentPointerType;
        currentPointerType = null;
      }
      const e22 = legacy_isTouchEvent(event) ? event.changedTouches[0] : event;
      if (!e22) return;
      const id = mirror2.getId(target);
      const { clientX, clientY } = e22;
      callbackWrapper(mouseInteractionCb)({
        type: MouseInteractions[thisEventKey],
        id,
        x: clientX,
        y: clientY,
        ...pointerType !== null && { pointerType }
      });
    };
  };
  Object.keys(MouseInteractions).filter((key) => Number.isNaN(Number(key)) && !key.endsWith("_Departed") && disableMap[key] !== false).forEach((eventKey) => {
    let eventName = toLowerCase(eventKey);
    const handler = getHandler(eventKey);
    if (window.PointerEvent) switch (MouseInteractions[eventKey]) {
      case MouseInteractions.MouseDown:
      case MouseInteractions.MouseUp:
        eventName = eventName.replace("mouse", "pointer");
        break;
      case MouseInteractions.TouchStart:
      case MouseInteractions.TouchEnd:
        return;
    }
    handlers4.push(on(eventName, handler, doc));
  });
  return callbackWrapper(() => {
    handlers4.forEach((h3) => h3());
  });
}
function initScrollObserver({ scrollCb, doc, mirror: mirror2, blockClass, blockSelector, unblockSelector, sampling }) {
  return on("scroll", callbackWrapper(throttle$1(callbackWrapper((evt) => {
    const target = getEventTarget2(evt);
    if (!target || isBlocked(target, blockClass, blockSelector, unblockSelector, true)) return;
    const id = mirror2.getId(target);
    if (target === doc && doc.defaultView) {
      const scrollLeftTop = getWindowScroll(doc.defaultView);
      scrollCb({
        id,
        x: scrollLeftTop.left,
        y: scrollLeftTop.top
      });
    } else scrollCb({
      id,
      x: target.scrollLeft,
      y: target.scrollTop
    });
  }), sampling.scroll || 100)), doc);
}
function initViewportResizeObserver({ viewportResizeCb }, { win }) {
  let lastH = -1;
  let lastW = -1;
  return on("resize", callbackWrapper(throttle$1(callbackWrapper(() => {
    const height = getWindowHeight();
    const width = getWindowWidth();
    if (lastH !== height || lastW !== width) {
      viewportResizeCb({
        width: Number(width),
        height: Number(height)
      });
      lastH = height;
      lastW = width;
    }
  }), 200)), win);
}
var INPUT_TAGS = [
  "INPUT",
  "TEXTAREA",
  "SELECT"
];
var lastInputValueMap = /* @__PURE__ */ new WeakMap();
function initInputObserver({ inputCb, doc, mirror: mirror2, blockClass, blockSelector, unblockSelector, ignoreClass, ignoreSelector, maskInputOptions, maskInputFn, sampling, userTriggeredOnInput, maskTextClass, unmaskTextClass, maskTextSelector, unmaskTextSelector }) {
  function eventHandler(event) {
    let target = getEventTarget2(event);
    const userTriggered = event.isTrusted;
    const tagName = target && toUpperCase(target.tagName);
    if (tagName === "OPTION") target = target.parentElement;
    if (!target || !tagName || INPUT_TAGS.indexOf(tagName) < 0 || isBlocked(target, blockClass, blockSelector, unblockSelector, true)) return;
    const el = target;
    if (el.classList.contains(ignoreClass) || ignoreSelector && el.matches(ignoreSelector)) return;
    const type = getInputType(target);
    let text = getInputValue(el, tagName, type);
    let isChecked = false;
    const isInputMasked = shouldMaskInput({
      maskInputOptions,
      tagName,
      type
    });
    const forceMask = needMaskingText(target, maskTextClass, maskTextSelector, unmaskTextClass, unmaskTextSelector, isInputMasked);
    if (type === "radio" || type === "checkbox") isChecked = target.checked;
    text = maskInputValue({
      isMasked: forceMask,
      element: target,
      value: text,
      maskInputFn
    });
    cbWithDedup(target, userTriggeredOnInput ? {
      text,
      isChecked,
      userTriggered
    } : {
      text,
      isChecked
    });
    const name = target.name;
    if (type === "radio" && name && isChecked) doc.querySelectorAll(`input[type="radio"][name="${name}"]`).forEach((el2) => {
      if (el2 !== target) {
        const text2 = maskInputValue({
          isMasked: forceMask,
          element: el2,
          value: getInputValue(el2, tagName, type),
          maskInputFn
        });
        cbWithDedup(el2, userTriggeredOnInput ? {
          text: text2,
          isChecked: !isChecked,
          userTriggered: false
        } : {
          text: text2,
          isChecked: !isChecked
        });
      }
    });
  }
  function cbWithDedup(target, v2) {
    const lastInputValue = lastInputValueMap.get(target);
    if (!lastInputValue || lastInputValue.text !== v2.text || lastInputValue.isChecked !== v2.isChecked) {
      lastInputValueMap.set(target, v2);
      const id = mirror2.getId(target);
      callbackWrapper(inputCb)({
        ...v2,
        id
      });
    }
  }
  const handlers4 = (sampling.input === "last" ? ["change"] : ["input", "change"]).map((eventName) => on(eventName, callbackWrapper(eventHandler), doc));
  const currentWindow = doc.defaultView;
  if (!currentWindow) return () => {
    handlers4.forEach((h3) => h3());
  };
  const propertyDescriptor = currentWindow.Object.getOwnPropertyDescriptor(currentWindow.HTMLInputElement.prototype, "value");
  const hookProperties = [
    [currentWindow.HTMLInputElement.prototype, "value"],
    [currentWindow.HTMLInputElement.prototype, "checked"],
    [currentWindow.HTMLSelectElement.prototype, "value"],
    [currentWindow.HTMLTextAreaElement.prototype, "value"],
    [currentWindow.HTMLSelectElement.prototype, "selectedIndex"],
    [currentWindow.HTMLOptionElement.prototype, "selected"]
  ];
  if (propertyDescriptor && propertyDescriptor.set) handlers4.push(...hookProperties.map((p3) => hookSetter(p3[0], p3[1], { set() {
    callbackWrapper(eventHandler)({
      target: this,
      isTrusted: false
    });
  } }, false, currentWindow)));
  return callbackWrapper(() => {
    handlers4.forEach((h3) => h3());
  });
}
function getNestedCSSRulePositions(rule) {
  const positions = [];
  function recurse(childRule, pos) {
    if (hasNestedCSSRule("CSSGroupingRule") && childRule.parentRule instanceof CSSGroupingRule || hasNestedCSSRule("CSSMediaRule") && childRule.parentRule instanceof CSSMediaRule || hasNestedCSSRule("CSSSupportsRule") && childRule.parentRule instanceof CSSSupportsRule || hasNestedCSSRule("CSSConditionRule") && childRule.parentRule instanceof CSSConditionRule) {
      const index = Array.from(childRule.parentRule.cssRules).indexOf(childRule);
      pos.unshift(index);
    } else if (childRule.parentStyleSheet) {
      const index = Array.from(childRule.parentStyleSheet.cssRules).indexOf(childRule);
      pos.unshift(index);
    }
    return pos;
  }
  return recurse(rule, positions);
}
function getIdAndStyleId(sheet, mirror2, styleMirror) {
  let id, styleId;
  if (!sheet) return {};
  if (sheet.ownerNode) id = mirror2.getId(sheet.ownerNode);
  else styleId = styleMirror.getId(sheet);
  return {
    styleId,
    id
  };
}
function initStyleSheetObserver({ styleSheetRuleCb, mirror: mirror2, stylesheetManager }, { win }) {
  if (!win.CSSStyleSheet || !win.CSSStyleSheet.prototype) return () => {
  };
  const insertRule = win.CSSStyleSheet.prototype.insertRule;
  win.CSSStyleSheet.prototype.insertRule = new Proxy(insertRule, { apply: callbackWrapper((target, thisArg, argumentsList) => {
    const [rule, index] = argumentsList;
    const { id, styleId } = getIdAndStyleId(thisArg, mirror2, stylesheetManager.styleMirror);
    if (id && id !== -1 || styleId && styleId !== -1) styleSheetRuleCb({
      id,
      styleId,
      adds: [{
        rule,
        index
      }]
    });
    return target.apply(thisArg, argumentsList);
  }) });
  const deleteRule = win.CSSStyleSheet.prototype.deleteRule;
  win.CSSStyleSheet.prototype.deleteRule = new Proxy(deleteRule, { apply: callbackWrapper((target, thisArg, argumentsList) => {
    const [index] = argumentsList;
    const { id, styleId } = getIdAndStyleId(thisArg, mirror2, stylesheetManager.styleMirror);
    if (id && id !== -1 || styleId && styleId !== -1) styleSheetRuleCb({
      id,
      styleId,
      removes: [{ index }]
    });
    return target.apply(thisArg, argumentsList);
  }) });
  let replace;
  if (win.CSSStyleSheet.prototype.replace) {
    replace = win.CSSStyleSheet.prototype.replace;
    win.CSSStyleSheet.prototype.replace = new Proxy(replace, { apply: callbackWrapper((target, thisArg, argumentsList) => {
      const [text] = argumentsList;
      const { id, styleId } = getIdAndStyleId(thisArg, mirror2, stylesheetManager.styleMirror);
      if (id && id !== -1 || styleId && styleId !== -1) styleSheetRuleCb({
        id,
        styleId,
        replace: text
      });
      return target.apply(thisArg, argumentsList);
    }) });
  }
  let replaceSync;
  if (win.CSSStyleSheet.prototype.replaceSync) {
    replaceSync = win.CSSStyleSheet.prototype.replaceSync;
    win.CSSStyleSheet.prototype.replaceSync = new Proxy(replaceSync, { apply: callbackWrapper((target, thisArg, argumentsList) => {
      const [text] = argumentsList;
      const { id, styleId } = getIdAndStyleId(thisArg, mirror2, stylesheetManager.styleMirror);
      if (id && id !== -1 || styleId && styleId !== -1) styleSheetRuleCb({
        id,
        styleId,
        replaceSync: text
      });
      return target.apply(thisArg, argumentsList);
    }) });
  }
  const supportedNestedCSSRuleTypes = {};
  if (canMonkeyPatchNestedCSSRule("CSSGroupingRule")) supportedNestedCSSRuleTypes.CSSGroupingRule = win.CSSGroupingRule;
  else {
    if (canMonkeyPatchNestedCSSRule("CSSMediaRule")) supportedNestedCSSRuleTypes.CSSMediaRule = win.CSSMediaRule;
    if (canMonkeyPatchNestedCSSRule("CSSConditionRule")) supportedNestedCSSRuleTypes.CSSConditionRule = win.CSSConditionRule;
    if (canMonkeyPatchNestedCSSRule("CSSSupportsRule")) supportedNestedCSSRuleTypes.CSSSupportsRule = win.CSSSupportsRule;
  }
  const unmodifiedFunctions = {};
  Object.entries(supportedNestedCSSRuleTypes).forEach(([typeKey, type]) => {
    unmodifiedFunctions[typeKey] = {
      insertRule: type.prototype.insertRule,
      deleteRule: type.prototype.deleteRule
    };
    type.prototype.insertRule = new Proxy(unmodifiedFunctions[typeKey].insertRule, { apply: callbackWrapper((target, thisArg, argumentsList) => {
      const [rule, index] = argumentsList;
      const { id, styleId } = getIdAndStyleId(thisArg.parentStyleSheet, mirror2, stylesheetManager.styleMirror);
      if (id && id !== -1 || styleId && styleId !== -1) styleSheetRuleCb({
        id,
        styleId,
        adds: [{
          rule,
          index: [...getNestedCSSRulePositions(thisArg), index || 0]
        }]
      });
      return target.apply(thisArg, argumentsList);
    }) });
    type.prototype.deleteRule = new Proxy(unmodifiedFunctions[typeKey].deleteRule, { apply: callbackWrapper((target, thisArg, argumentsList) => {
      const [index] = argumentsList;
      const { id, styleId } = getIdAndStyleId(thisArg.parentStyleSheet, mirror2, stylesheetManager.styleMirror);
      if (id && id !== -1 || styleId && styleId !== -1) styleSheetRuleCb({
        id,
        styleId,
        removes: [{ index: [...getNestedCSSRulePositions(thisArg), index] }]
      });
      return target.apply(thisArg, argumentsList);
    }) });
  });
  return callbackWrapper(() => {
    win.CSSStyleSheet.prototype.insertRule = insertRule;
    win.CSSStyleSheet.prototype.deleteRule = deleteRule;
    replace && (win.CSSStyleSheet.prototype.replace = replace);
    replaceSync && (win.CSSStyleSheet.prototype.replaceSync = replaceSync);
    Object.entries(supportedNestedCSSRuleTypes).forEach(([typeKey, type]) => {
      type.prototype.insertRule = unmodifiedFunctions[typeKey].insertRule;
      type.prototype.deleteRule = unmodifiedFunctions[typeKey].deleteRule;
    });
  });
}
function initAdoptedStyleSheetObserver({ mirror: mirror2, stylesheetManager }, host) {
  let hostId = null;
  if (host.nodeName === "#document") hostId = mirror2.getId(host);
  else hostId = mirror2.getId(host.host);
  const patchTarget = host.nodeName === "#document" ? host.defaultView?.Document : host.ownerDocument?.defaultView?.ShadowRoot;
  const originalPropertyDescriptor = patchTarget?.prototype ? Object.getOwnPropertyDescriptor(patchTarget?.prototype, "adoptedStyleSheets") : void 0;
  const previousAdoptedStyleSheetsDescriptor = Object.getOwnPropertyDescriptor(host, "adoptedStyleSheets");
  if (hostId === null || hostId === -1 || !patchTarget || !originalPropertyDescriptor || previousAdoptedStyleSheetsDescriptor?.configurable === false || !Object.isExtensible(host)) return () => {
  };
  let adoptedStyleSheetsOverrideIsActive = true;
  const adoptedStyleSheetsSetter = function(sheets) {
    originalPropertyDescriptor.set?.call(this, sheets);
    if (adoptedStyleSheetsOverrideIsActive && hostId !== null && hostId !== -1) try {
      stylesheetManager.adoptStyleSheets(sheets, hostId);
    } catch (e22) {
    }
  };
  Object.defineProperty(host, "adoptedStyleSheets", {
    configurable: true,
    enumerable: originalPropertyDescriptor.enumerable,
    get() {
      return originalPropertyDescriptor.get?.call(this);
    },
    set: adoptedStyleSheetsSetter
  });
  return callbackWrapper(() => {
    adoptedStyleSheetsOverrideIsActive = false;
    if (Object.getOwnPropertyDescriptor(host, "adoptedStyleSheets")?.set !== adoptedStyleSheetsSetter) return;
    if (previousAdoptedStyleSheetsDescriptor) Reflect.defineProperty(host, "adoptedStyleSheets", previousAdoptedStyleSheetsDescriptor);
    else Reflect.deleteProperty(host, "adoptedStyleSheets");
  });
}
function initStyleDeclarationObserver({ styleDeclarationCb, mirror: mirror2, ignoreCSSAttributes, stylesheetManager }, { win }) {
  const setProperty = win.CSSStyleDeclaration.prototype.setProperty;
  win.CSSStyleDeclaration.prototype.setProperty = new Proxy(setProperty, { apply: callbackWrapper((target, thisArg, argumentsList) => {
    const [property, value, priority] = argumentsList;
    if (ignoreCSSAttributes.has(property)) return setProperty.apply(thisArg, [
      property,
      value,
      priority
    ]);
    const { id, styleId } = getIdAndStyleId(thisArg.parentRule?.parentStyleSheet, mirror2, stylesheetManager.styleMirror);
    if (id && id !== -1 || styleId && styleId !== -1) styleDeclarationCb({
      id,
      styleId,
      set: {
        property,
        value,
        priority
      },
      index: getNestedCSSRulePositions(thisArg.parentRule)
    });
    return target.apply(thisArg, argumentsList);
  }) });
  const removeProperty = win.CSSStyleDeclaration.prototype.removeProperty;
  win.CSSStyleDeclaration.prototype.removeProperty = new Proxy(removeProperty, { apply: callbackWrapper((target, thisArg, argumentsList) => {
    const [property] = argumentsList;
    if (ignoreCSSAttributes.has(property)) return removeProperty.apply(thisArg, [property]);
    const { id, styleId } = getIdAndStyleId(thisArg.parentRule?.parentStyleSheet, mirror2, stylesheetManager.styleMirror);
    if (id && id !== -1 || styleId && styleId !== -1) styleDeclarationCb({
      id,
      styleId,
      remove: { property },
      index: getNestedCSSRulePositions(thisArg.parentRule)
    });
    return target.apply(thisArg, argumentsList);
  }) });
  return callbackWrapper(() => {
    win.CSSStyleDeclaration.prototype.setProperty = setProperty;
    win.CSSStyleDeclaration.prototype.removeProperty = removeProperty;
  });
}
function initMediaInteractionObserver({ mediaInteractionCb, blockClass, blockSelector, unblockSelector, mirror: mirror2, sampling, doc }) {
  const handler = callbackWrapper((type) => throttle$1(callbackWrapper((event) => {
    const target = getEventTarget2(event);
    if (!target || isBlocked(target, blockClass, blockSelector, unblockSelector, true)) return;
    const { currentTime, volume, muted, playbackRate } = target;
    mediaInteractionCb({
      type,
      id: mirror2.getId(target),
      currentTime,
      volume,
      muted,
      playbackRate
    });
  }), sampling.media || 500));
  const handlers4 = [
    on("play", handler(MediaInteractions.Play), doc),
    on("pause", handler(MediaInteractions.Pause), doc),
    on("seeked", handler(MediaInteractions.Seeked), doc),
    on("volumechange", handler(MediaInteractions.VolumeChange), doc),
    on("ratechange", handler(MediaInteractions.RateChange), doc)
  ];
  return callbackWrapper(() => {
    handlers4.forEach((h3) => h3());
  });
}
function initFontObserver({ fontCb, doc }) {
  const win = doc.defaultView;
  if (!win) return () => {
  };
  const handlers4 = [];
  const fontMap = /* @__PURE__ */ new WeakMap();
  const originalFontFace = win.FontFace;
  win.FontFace = function FontFace2(family, source, descriptors) {
    const fontFace = new originalFontFace(family, source, descriptors);
    fontMap.set(fontFace, {
      family,
      buffer: typeof source !== "string",
      descriptors,
      fontSource: typeof source === "string" ? source : JSON.stringify(Array.from(new Uint8Array(source)))
    });
    return fontFace;
  };
  const restoreHandler = patch(doc.fonts, "add", function(original) {
    return function(fontFace) {
      setTimeout$2(callbackWrapper(() => {
        const p3 = fontMap.get(fontFace);
        if (p3) {
          fontCb(p3);
          fontMap.delete(fontFace);
        }
      }), 0);
      return original.apply(this, [fontFace]);
    };
  });
  handlers4.push(() => {
    win.FontFace = originalFontFace;
  });
  handlers4.push(restoreHandler);
  return callbackWrapper(() => {
    handlers4.forEach((h3) => h3());
  });
}
function initSelectionObserver(param) {
  const { doc, mirror: mirror2, blockClass, blockSelector, unblockSelector, selectionCb } = param;
  let collapsed = true;
  const updateSelection = callbackWrapper(() => {
    const selection = doc.getSelection();
    if (!selection || collapsed && selection?.isCollapsed) return;
    collapsed = selection.isCollapsed || false;
    const ranges = [];
    const count = selection.rangeCount || 0;
    for (let i22 = 0; i22 < count; i22++) {
      const { startContainer, startOffset, endContainer, endOffset } = selection.getRangeAt(i22);
      if (isBlocked(startContainer, blockClass, blockSelector, unblockSelector, true) || isBlocked(endContainer, blockClass, blockSelector, unblockSelector, true)) continue;
      ranges.push({
        start: mirror2.getId(startContainer),
        startOffset,
        end: mirror2.getId(endContainer),
        endOffset
      });
    }
    selectionCb({ ranges });
  });
  updateSelection();
  return on("selectionchange", updateSelection);
}
function initCustomElementObserver({ doc, customElementCb }) {
  const win = doc.defaultView;
  if (!win || !win.customElements) return () => {
  };
  return patch(win.customElements, "define", function(original) {
    return function(name, constructor, options) {
      try {
        customElementCb({ define: { name } });
      } catch (e22) {
      }
      return original.apply(this, [
        name,
        constructor,
        options
      ]);
    };
  });
}
function initObservers(o2, _hooks = {}) {
  const currentWindow = o2.doc.defaultView;
  if (!currentWindow) return () => {
  };
  let mutationObserver;
  if (o2.recordDOM) mutationObserver = initMutationObserver(o2, o2.doc);
  const mousemoveHandler = initMoveObserver(o2);
  const mouseInteractionHandler = initMouseInteractionObserver(o2);
  const scrollHandler = initScrollObserver(o2);
  const viewportResizeHandler = initViewportResizeObserver(o2, { win: currentWindow });
  const inputHandler = initInputObserver(o2);
  const mediaInteractionHandler = initMediaInteractionObserver(o2);
  let styleSheetObserver = () => {
  };
  let adoptedStyleSheetObserver = () => {
  };
  let styleDeclarationObserver = () => {
  };
  let fontObserver = () => {
  };
  if (o2.recordDOM) {
    styleSheetObserver = initStyleSheetObserver(o2, { win: currentWindow });
    adoptedStyleSheetObserver = initAdoptedStyleSheetObserver(o2, o2.doc);
    styleDeclarationObserver = initStyleDeclarationObserver(o2, { win: currentWindow });
    if (o2.collectFonts) fontObserver = initFontObserver(o2);
  }
  const selectionObserver = initSelectionObserver(o2);
  const customElementObserver = initCustomElementObserver(o2);
  const pluginHandlers = [];
  for (const plugin of o2.plugins) pluginHandlers.push(plugin.observer(plugin.callback, currentWindow, plugin.options));
  return callbackWrapper(() => {
    const errors = runAll([
      () => forEachMutationBuffer((b3) => b3.reset()),
      () => mutationObserver?.disconnect(),
      mousemoveHandler,
      mouseInteractionHandler,
      scrollHandler,
      viewportResizeHandler,
      inputHandler,
      mediaInteractionHandler,
      styleSheetObserver,
      adoptedStyleSheetObserver,
      styleDeclarationObserver,
      fontObserver,
      selectionObserver,
      customElementObserver,
      ...pluginHandlers
    ]);
    if (errors.length > 0) throw errors[0];
  });
}
function hasNestedCSSRule(prop) {
  return typeof window[prop] !== "undefined";
}
function canMonkeyPatchNestedCSSRule(prop) {
  return Boolean(typeof window[prop] !== "undefined" && window[prop].prototype && "insertRule" in window[prop].prototype && "deleteRule" in window[prop].prototype);
}
var CrossOriginIframeMirror = class {
  constructor(generateIdFn) {
    this.generateIdFn = generateIdFn;
    this.iframeIdToRemoteIdMap = /* @__PURE__ */ new WeakMap();
    this.iframeRemoteIdToIdMap = /* @__PURE__ */ new WeakMap();
  }
  getId(iframe, remoteId, idToRemoteMap, remoteToIdMap) {
    const idToRemoteIdMap = idToRemoteMap || this.getIdToRemoteIdMap(iframe);
    const remoteIdToIdMap = remoteToIdMap || this.getRemoteIdToIdMap(iframe);
    let id = idToRemoteIdMap.get(remoteId);
    if (!id) {
      id = this.generateIdFn();
      idToRemoteIdMap.set(remoteId, id);
      remoteIdToIdMap.set(id, remoteId);
    }
    return id;
  }
  getIds(iframe, remoteId) {
    const idToRemoteIdMap = this.getIdToRemoteIdMap(iframe);
    const remoteIdToIdMap = this.getRemoteIdToIdMap(iframe);
    return remoteId.map((id) => this.getId(iframe, id, idToRemoteIdMap, remoteIdToIdMap));
  }
  getRemoteId(iframe, id, map) {
    const remoteIdToIdMap = map || this.getRemoteIdToIdMap(iframe);
    if (typeof id !== "number") return id;
    const remoteId = remoteIdToIdMap.get(id);
    if (!remoteId) return -1;
    return remoteId;
  }
  getRemoteIds(iframe, ids) {
    const remoteIdToIdMap = this.getRemoteIdToIdMap(iframe);
    return ids.map((id) => this.getRemoteId(iframe, id, remoteIdToIdMap));
  }
  reset(iframe) {
    if (!iframe) {
      this.iframeIdToRemoteIdMap = /* @__PURE__ */ new WeakMap();
      this.iframeRemoteIdToIdMap = /* @__PURE__ */ new WeakMap();
      return;
    }
    this.iframeIdToRemoteIdMap.delete(iframe);
    this.iframeRemoteIdToIdMap.delete(iframe);
  }
  getIdToRemoteIdMap(iframe) {
    let idToRemoteIdMap = this.iframeIdToRemoteIdMap.get(iframe);
    if (!idToRemoteIdMap) {
      idToRemoteIdMap = /* @__PURE__ */ new Map();
      this.iframeIdToRemoteIdMap.set(iframe, idToRemoteIdMap);
    }
    return idToRemoteIdMap;
  }
  getRemoteIdToIdMap(iframe) {
    let remoteIdToIdMap = this.iframeRemoteIdToIdMap.get(iframe);
    if (!remoteIdToIdMap) {
      remoteIdToIdMap = /* @__PURE__ */ new Map();
      this.iframeRemoteIdToIdMap.set(iframe, remoteIdToIdMap);
    }
    return remoteIdToIdMap;
  }
};
var IframeManagerNoop = class {
  constructor() {
    this.crossOriginIframeMirror = new CrossOriginIframeMirror(genId);
    this.crossOriginIframeRootIdMap = /* @__PURE__ */ new WeakMap();
  }
  addIframe() {
  }
  addLoadListener() {
  }
  attachIframe() {
  }
};
var IframeManager = class {
  constructor(options) {
    this.iframes = /* @__PURE__ */ new WeakMap();
    this.crossOriginIframeMap = /* @__PURE__ */ new WeakMap();
    this.crossOriginIframeMirror = new CrossOriginIframeMirror(genId);
    this.crossOriginIframeRootIdMap = /* @__PURE__ */ new WeakMap();
    this.mutationCb = options.mutationCb;
    this.wrappedEmit = options.wrappedEmit;
    this.stylesheetManager = options.stylesheetManager;
    this.recordCrossOriginIframes = options.recordCrossOriginIframes;
    this.crossOriginIframeStyleMirror = new CrossOriginIframeMirror(this.stylesheetManager.styleMirror.generateId.bind(this.stylesheetManager.styleMirror));
    this.mirror = options.mirror;
    if (this.recordCrossOriginIframes) window.addEventListener("message", this.handleMessage.bind(this));
  }
  addIframe(iframeEl) {
    this.iframes.set(iframeEl, true);
    const contentWindow = getIFrameContentWindow(iframeEl);
    if (contentWindow) this.crossOriginIframeMap.set(contentWindow, iframeEl);
  }
  addLoadListener(cb) {
    this.loadListener = cb;
  }
  attachIframe(iframeEl, childSn) {
    this.mutationCb({
      adds: [{
        parentId: this.mirror.getId(iframeEl),
        nextId: null,
        node: childSn
      }],
      removes: [],
      texts: [],
      attributes: [],
      isAttachIframe: true
    });
    if (this.recordCrossOriginIframes) getIFrameContentWindow(iframeEl)?.addEventListener("message", this.handleMessage.bind(this));
    this.loadListener?.(iframeEl);
    const iframeDoc = getIFrameContentDocument(iframeEl);
    if (iframeDoc && iframeDoc.adoptedStyleSheets && iframeDoc.adoptedStyleSheets.length > 0) this.stylesheetManager.adoptStyleSheets(iframeDoc.adoptedStyleSheets, this.mirror.getId(iframeDoc));
  }
  handleMessage(message) {
    const crossOriginMessageEvent = message;
    if (crossOriginMessageEvent.data.type !== "rrweb" || crossOriginMessageEvent.origin !== crossOriginMessageEvent.data.origin) return;
    if (!message.source) return;
    const iframeEl = this.crossOriginIframeMap.get(message.source);
    if (!iframeEl) return;
    const transformedEvent = this.transformCrossOriginEvent(iframeEl, crossOriginMessageEvent.data.event);
    if (transformedEvent) this.wrappedEmit(transformedEvent, crossOriginMessageEvent.data.isCheckout);
  }
  transformCrossOriginEvent(iframeEl, e22) {
    switch (e22.type) {
      case EventType.FullSnapshot: {
        this.crossOriginIframeMirror.reset(iframeEl);
        this.crossOriginIframeStyleMirror.reset(iframeEl);
        this.replaceIdOnNode(e22.data.node, iframeEl);
        const rootId = e22.data.node.id;
        this.crossOriginIframeRootIdMap.set(iframeEl, rootId);
        this.patchRootIdOnNode(e22.data.node, rootId);
        return {
          timestamp: e22.timestamp,
          type: EventType.IncrementalSnapshot,
          data: {
            source: IncrementalSource.Mutation,
            adds: [{
              parentId: this.mirror.getId(iframeEl),
              nextId: null,
              node: e22.data.node
            }],
            removes: [],
            texts: [],
            attributes: [],
            isAttachIframe: true
          }
        };
      }
      case EventType.Meta:
      case EventType.Load:
      case EventType.DomContentLoaded:
        return false;
      case EventType.Plugin:
        return e22;
      case EventType.Custom:
        this.replaceIds(e22.data.payload, iframeEl, [
          "id",
          "parentId",
          "previousId",
          "nextId"
        ]);
        return e22;
      case EventType.IncrementalSnapshot:
        switch (e22.data.source) {
          case IncrementalSource.Mutation:
            e22.data.adds.forEach((n22) => {
              this.replaceIds(n22, iframeEl, [
                "parentId",
                "nextId",
                "previousId"
              ]);
              this.replaceIdOnNode(n22.node, iframeEl);
              const rootId = this.crossOriginIframeRootIdMap.get(iframeEl);
              rootId && this.patchRootIdOnNode(n22.node, rootId);
            });
            e22.data.removes.forEach((n22) => {
              this.replaceIds(n22, iframeEl, ["parentId", "id"]);
            });
            e22.data.attributes.forEach((n22) => {
              this.replaceIds(n22, iframeEl, ["id"]);
            });
            e22.data.texts.forEach((n22) => {
              this.replaceIds(n22, iframeEl, ["id"]);
            });
            return e22;
          case IncrementalSource.Drag:
          case IncrementalSource.TouchMove:
          case IncrementalSource.MouseMove:
            e22.data.positions.forEach((p3) => {
              this.replaceIds(p3, iframeEl, ["id"]);
            });
            return e22;
          case IncrementalSource.ViewportResize:
            return false;
          case IncrementalSource.MediaInteraction:
          case IncrementalSource.MouseInteraction:
          case IncrementalSource.Scroll:
          case IncrementalSource.CanvasMutation:
          case IncrementalSource.Input:
            this.replaceIds(e22.data, iframeEl, ["id"]);
            return e22;
          case IncrementalSource.StyleSheetRule:
          case IncrementalSource.StyleDeclaration:
            this.replaceIds(e22.data, iframeEl, ["id"]);
            this.replaceStyleIds(e22.data, iframeEl, ["styleId"]);
            return e22;
          case IncrementalSource.Font:
            return e22;
          case IncrementalSource.Selection:
            e22.data.ranges.forEach((range) => {
              this.replaceIds(range, iframeEl, ["start", "end"]);
            });
            return e22;
          case IncrementalSource.AdoptedStyleSheet:
            this.replaceIds(e22.data, iframeEl, ["id"]);
            this.replaceStyleIds(e22.data, iframeEl, ["styleIds"]);
            e22.data.styles?.forEach((style) => {
              this.replaceStyleIds(style, iframeEl, ["styleId"]);
            });
            return e22;
        }
    }
    return false;
  }
  replace(iframeMirror, obj, iframeEl, keys) {
    for (const key of keys) {
      if (!Array.isArray(obj[key]) && typeof obj[key] !== "number") continue;
      if (Array.isArray(obj[key])) obj[key] = iframeMirror.getIds(iframeEl, obj[key]);
      else obj[key] = iframeMirror.getId(iframeEl, obj[key]);
    }
    return obj;
  }
  replaceIds(obj, iframeEl, keys) {
    return this.replace(this.crossOriginIframeMirror, obj, iframeEl, keys);
  }
  replaceStyleIds(obj, iframeEl, keys) {
    return this.replace(this.crossOriginIframeStyleMirror, obj, iframeEl, keys);
  }
  replaceIdOnNode(node, iframeEl) {
    this.replaceIds(node, iframeEl, ["id", "rootId"]);
    if ("childNodes" in node) node.childNodes.forEach((child) => {
      this.replaceIdOnNode(child, iframeEl);
    });
  }
  patchRootIdOnNode(node, rootId) {
    if (node.type !== NodeType$1.Document && !node.rootId) node.rootId = rootId;
    if ("childNodes" in node) node.childNodes.forEach((child) => {
      this.patchRootIdOnNode(child, rootId);
    });
  }
};
var ShadowDomManagerNoop = class {
  init() {
  }
  addShadowRoot() {
  }
  observeAttachShadow() {
  }
  removeShadowRootsFor() {
  }
  reset() {
  }
};
var ShadowDomManager = class {
  constructor(options) {
    this.shadowDoms = /* @__PURE__ */ new WeakSet();
    this.shadowRootTeardowns = /* @__PURE__ */ new Map();
    this.restoreHandlers = [];
    this.mutationCb = options.mutationCb;
    this.scrollCb = options.scrollCb;
    this.bypassOptions = options.bypassOptions;
    this.mirror = options.mirror;
    this.init();
  }
  init() {
    this.reset();
    this.patchAttachShadow(Element, document);
  }
  addShadowRoot(shadowRoot, doc) {
    if (!isNativeShadowDom(shadowRoot)) return;
    if (this.shadowDoms.has(shadowRoot)) return;
    this.shadowDoms.add(shadowRoot);
    const teardowns = [];
    this.shadowRootTeardowns.set(shadowRoot, teardowns);
    this.bypassOptions.canvasManager.addShadowRoot(shadowRoot);
    const observer = initMutationObserver({
      ...this.bypassOptions,
      doc,
      mutationCb: this.mutationCb,
      mirror: this.mirror,
      shadowDomManager: this
    }, shadowRoot);
    teardowns.push(() => removeMutationBuffer(observer));
    teardowns.push(initScrollObserver({
      ...this.bypassOptions,
      scrollCb: this.scrollCb,
      doc: shadowRoot,
      mirror: this.mirror
    }));
    setTimeout$2(() => {
      if (this.shadowRootTeardowns.get(shadowRoot) !== teardowns) return;
      if (shadowRoot.adoptedStyleSheets && shadowRoot.adoptedStyleSheets.length > 0) this.bypassOptions.stylesheetManager.adoptStyleSheets(shadowRoot.adoptedStyleSheets, this.mirror.getId(shadowRoot.host));
      teardowns.push(initAdoptedStyleSheetObserver({
        mirror: this.mirror,
        stylesheetManager: this.bypassOptions.stylesheetManager
      }, shadowRoot));
    }, 0);
  }
  /** Disconnects one shadow root and forgets it. */
  removeShadowRoot(shadowRoot) {
    const teardowns = this.shadowRootTeardowns.get(shadowRoot);
    if (teardowns) {
      teardowns.forEach((teardown) => {
        try {
          teardown();
        } catch (e22) {
        }
      });
      this.shadowRootTeardowns.delete(shadowRoot);
    }
    this.shadowDoms.delete(shadowRoot);
  }
  removeShadowRootsFor(node) {
    if (this.shadowRootTeardowns.size === 0) return;
    if (hasShadowRoot(node)) {
      const shadowRoot = node.shadowRoot;
      if (this.shadowDoms.has(shadowRoot) && !inDom(node)) this.removeShadowRoot(shadowRoot);
      this.removeShadowRootsFor(shadowRoot);
    }
    node.childNodes?.forEach((child) => this.removeShadowRootsFor(child));
  }
  /**
  * Monkey patch 'attachShadow' of an IFrameElement to observe newly added shadow doms.
  */
  observeAttachShadow(iframeElement) {
    const iframeDoc = getIFrameContentDocument(iframeElement);
    const iframeWindow = getIFrameContentWindow(iframeElement);
    if (!iframeDoc || !iframeWindow) return;
    let iframeElementConstructor;
    try {
      iframeElementConstructor = iframeWindow.Element;
    } catch (e22) {
      return;
    }
    if (!iframeElementConstructor) return;
    this.patchAttachShadow(iframeElementConstructor, iframeDoc);
  }
  /**
  * Patch 'attachShadow' to observe newly added shadow doms.
  */
  patchAttachShadow(element, doc) {
    const manager = this;
    this.restoreHandlers.push(patch(element.prototype, "attachShadow", function(original) {
      return function(option) {
        const shadowRoot = original.call(this, option);
        if (this.shadowRoot && inDom(this)) manager.addShadowRoot(this.shadowRoot, doc);
        return shadowRoot;
      };
    }));
  }
  reset() {
    this.restoreHandlers.forEach((handler) => {
      try {
        handler();
      } catch (e22) {
      }
    });
    this.restoreHandlers = [];
    this.shadowRootTeardowns.forEach((teardowns) => {
      teardowns.forEach((teardown) => {
        try {
          teardown();
        } catch (e22) {
        }
      });
    });
    this.shadowRootTeardowns = /* @__PURE__ */ new Map();
    this.shadowDoms = /* @__PURE__ */ new WeakSet();
    this.bypassOptions.canvasManager.resetShadowRoots();
  }
};
var StylesheetManager = class {
  constructor(options) {
    this.trackedLinkElements = /* @__PURE__ */ new WeakSet();
    this.styleMirror = new StyleSheetMirror();
    this.mutationCb = options.mutationCb;
    this.adoptedStyleSheetCb = options.adoptedStyleSheetCb;
  }
  attachLinkElement(linkEl, childSn) {
    if ("_cssText" in childSn.attributes) this.mutationCb({
      adds: [],
      removes: [],
      texts: [],
      attributes: [{
        id: childSn.id,
        attributes: childSn.attributes
      }]
    });
    this.trackLinkElement(linkEl);
  }
  trackLinkElement(linkEl) {
    if (this.trackedLinkElements.has(linkEl)) return;
    this.trackedLinkElements.add(linkEl);
    this.trackStylesheetInLinkElement(linkEl);
  }
  adoptStyleSheets(sheets, hostId) {
    if (sheets.length === 0) return;
    const adoptedStyleSheetData = {
      id: hostId,
      styleIds: []
    };
    const styles = [];
    for (const sheet of sheets) {
      let styleId;
      if (!this.styleMirror.has(sheet)) {
        styleId = this.styleMirror.add(sheet);
        styles.push({
          styleId,
          rules: Array.from(sheet.rules || CSSRule, (r2, index) => ({
            rule: stringifyRule(r2),
            index
          }))
        });
      } else styleId = this.styleMirror.getId(sheet);
      adoptedStyleSheetData.styleIds.push(styleId);
    }
    if (styles.length > 0) adoptedStyleSheetData.styles = styles;
    this.adoptedStyleSheetCb(adoptedStyleSheetData);
  }
  reset() {
    this.styleMirror.reset();
    this.trackedLinkElements = /* @__PURE__ */ new WeakSet();
  }
  trackStylesheetInLinkElement(_linkEl) {
  }
};
var ProcessedNodeManager = class {
  constructor() {
    this.nodeMap = /* @__PURE__ */ new WeakMap();
    this.active = false;
  }
  inOtherBuffer(node, thisBuffer) {
    const buffers = this.nodeMap.get(node);
    return buffers && Array.from(buffers).some((buffer) => buffer !== thisBuffer);
  }
  add(node, buffer) {
    if (!this.active) {
      this.active = true;
      onRequestAnimationFrame(() => {
        this.nodeMap = /* @__PURE__ */ new WeakMap();
        this.active = false;
      });
    }
    this.nodeMap.set(node, (this.nodeMap.get(node) || /* @__PURE__ */ new Set()).add(buffer));
  }
  destroy() {
  }
};
var wrappedEmit;
var _takeFullSnapshot;
try {
  if (Array.from([1], (x2) => x2 * 2)[0] !== 2) {
    const cleanFrame = document.createElement("iframe");
    document.body.appendChild(cleanFrame);
    Array.from = cleanFrame.contentWindow?.Array.from || Array.from;
    document.body.removeChild(cleanFrame);
  }
} catch (err) {
  console.debug("Unable to override Array.from", err);
}
var mirror = createMirror();
function record(options = {}) {
  const { emit, checkoutEveryNms, checkoutEveryNth, blockClass = "rr-block", blockSelector = null, unblockSelector = null, ignoreClass = "rr-ignore", ignoreSelector = null, maskAllText = false, maskTextClass = "rr-mask", unmaskTextClass = null, maskTextSelector = null, unmaskTextSelector = null, inlineStylesheet = true, maskAllInputs, maskInputOptions: _maskInputOptions, slimDOMOptions: _slimDOMOptions, maskAttributeFn, maskInputFn, maskTextFn, maxCanvasSize = null, packFn, sampling = {}, dataURLOptions = {}, mousemoveWait, recordDOM = true, recordCanvas = false, recordCrossOriginIframes = false, recordAfter = options.recordAfter === "DOMContentLoaded" ? options.recordAfter : "load", userTriggeredOnInput = false, collectFonts = false, inlineImages = false, plugins, keepIframeSrcFn = () => false, ignoreCSSAttributes = /* @__PURE__ */ new Set([]), errorHandler: errorHandler2, onMutation, getCanvasManager } = options;
  registerErrorHandler(errorHandler2);
  const inEmittingFrame = recordCrossOriginIframes ? window.parent === window : true;
  let passEmitsToParent = false;
  if (!inEmittingFrame) try {
    if (window.parent.document) passEmitsToParent = false;
  } catch (e22) {
    passEmitsToParent = true;
  }
  if (inEmittingFrame && !emit) throw new Error("emit function is required");
  if (!inEmittingFrame && !passEmitsToParent) return () => {
  };
  if (mousemoveWait !== void 0 && sampling.mousemove === void 0) sampling.mousemove = mousemoveWait;
  mirror.reset();
  const maskInputOptions = maskAllInputs === true ? {
    color: true,
    date: true,
    "datetime-local": true,
    email: true,
    month: true,
    number: true,
    range: true,
    search: true,
    tel: true,
    text: true,
    time: true,
    url: true,
    week: true,
    hidden: true,
    textarea: true,
    select: true,
    radio: true,
    checkbox: true
  } : _maskInputOptions !== void 0 ? _maskInputOptions : {};
  const slimDOMOptions = _slimDOMOptions === true || _slimDOMOptions === "all" ? {
    script: true,
    comment: true,
    headFavicon: true,
    headWhitespace: true,
    headMetaSocial: true,
    headMetaRobots: true,
    headMetaHttpEquiv: true,
    headMetaVerification: true,
    headMetaAuthorship: _slimDOMOptions === "all",
    headMetaDescKeywords: _slimDOMOptions === "all"
  } : _slimDOMOptions ? _slimDOMOptions : {};
  polyfill();
  let lastFullSnapshotTimestamp = 0;
  let incrementalSnapshotCount = 0;
  let failedSnapshotCount = 0;
  const eventProcessor = (e22) => {
    for (const plugin of plugins || []) if (plugin.eventProcessor) e22 = plugin.eventProcessor(e22);
    if (packFn && !passEmitsToParent) e22 = packFn(e22);
    return e22;
  };
  wrappedEmit = (r2, isCheckout) => {
    const e22 = r2;
    e22.timestamp = nowTimestamp();
    if (mutationBuffers[0]?.isFrozen() && e22.type !== EventType.FullSnapshot && !(e22.type === EventType.IncrementalSnapshot && e22.data.source === IncrementalSource.Mutation)) forEachMutationBuffer((buf) => buf.unfreeze());
    if (inEmittingFrame) emit?.(eventProcessor(e22), isCheckout);
    else if (passEmitsToParent) {
      const message = {
        type: "rrweb",
        event: eventProcessor(e22),
        origin: window.location.origin,
        isCheckout
      };
      window.parent.postMessage(message, "*");
    }
    if (e22.type === EventType.FullSnapshot) {
      lastFullSnapshotTimestamp = e22.timestamp;
      incrementalSnapshotCount = 0;
      failedSnapshotCount = 0;
    } else if (e22.type === EventType.IncrementalSnapshot) {
      if (e22.data.source === IncrementalSource.Mutation && e22.data.isAttachIframe) return;
      incrementalSnapshotCount++;
      const exceedCount = checkoutEveryNth && incrementalSnapshotCount >= checkoutEveryNth;
      const exceedTime = checkoutEveryNms && lastFullSnapshotTimestamp && e22.timestamp - lastFullSnapshotTimestamp > checkoutEveryNms;
      if (exceedCount || exceedTime) takeFullSnapshot2(true);
    }
  };
  const wrappedMutationEmit = (m3) => {
    wrappedEmit({
      type: EventType.IncrementalSnapshot,
      data: {
        source: IncrementalSource.Mutation,
        ...m3
      }
    });
  };
  const wrappedScrollEmit = (p3) => wrappedEmit({
    type: EventType.IncrementalSnapshot,
    data: {
      source: IncrementalSource.Scroll,
      ...p3
    }
  });
  const wrappedCanvasMutationEmit = (p3) => wrappedEmit({
    type: EventType.IncrementalSnapshot,
    data: {
      source: IncrementalSource.CanvasMutation,
      ...p3
    }
  });
  const wrappedAdoptedStyleSheetEmit = (a2) => wrappedEmit({
    type: EventType.IncrementalSnapshot,
    data: {
      source: IncrementalSource.AdoptedStyleSheet,
      ...a2
    }
  });
  const stylesheetManager = new StylesheetManager({
    mutationCb: wrappedMutationEmit,
    adoptedStyleSheetCb: wrappedAdoptedStyleSheetEmit
  });
  const iframeManager = typeof __RRWEB_EXCLUDE_IFRAME__ === "boolean" && __RRWEB_EXCLUDE_IFRAME__ ? new IframeManagerNoop() : new IframeManager({
    mirror,
    mutationCb: wrappedMutationEmit,
    stylesheetManager,
    recordCrossOriginIframes,
    wrappedEmit
  });
  for (const plugin of plugins || []) if (plugin.getMirror) plugin.getMirror({
    nodeMirror: mirror,
    crossOriginIframeMirror: iframeManager.crossOriginIframeMirror,
    crossOriginIframeStyleMirror: iframeManager.crossOriginIframeStyleMirror
  });
  const processedNodeManager = new ProcessedNodeManager();
  const canvasManager = _getCanvasManager(getCanvasManager, {
    mirror,
    win: window,
    mutationCb: (p3) => wrappedEmit({
      type: EventType.IncrementalSnapshot,
      data: {
        source: IncrementalSource.CanvasMutation,
        ...p3
      }
    }),
    recordCanvas,
    blockClass,
    blockSelector,
    unblockSelector,
    maxCanvasSize,
    sampling: sampling["canvas"],
    dataURLOptions,
    errorHandler: errorHandler2
  });
  const shadowDomManager = typeof __RRWEB_EXCLUDE_SHADOW_DOM__ === "boolean" && __RRWEB_EXCLUDE_SHADOW_DOM__ ? new ShadowDomManagerNoop() : new ShadowDomManager({
    mutationCb: wrappedMutationEmit,
    scrollCb: wrappedScrollEmit,
    bypassOptions: {
      onMutation,
      blockClass,
      blockSelector,
      unblockSelector,
      maskAllText,
      maskTextClass,
      unmaskTextClass,
      maskTextSelector,
      unmaskTextSelector,
      inlineStylesheet,
      maskInputOptions,
      dataURLOptions,
      maskAttributeFn,
      maskTextFn,
      maskInputFn,
      recordCanvas,
      inlineImages,
      sampling,
      slimDOMOptions,
      iframeManager,
      stylesheetManager,
      canvasManager,
      keepIframeSrcFn,
      processedNodeManager,
      ignoreCSSAttributes
    },
    mirror
  });
  const takeFullSnapshot2 = (isCheckout = false) => {
    if (!recordDOM) return;
    wrappedEmit({
      type: EventType.Meta,
      data: {
        href: window.location.href,
        width: getWindowWidth(),
        height: getWindowHeight()
      }
    }, isCheckout);
    stylesheetManager.reset();
    shadowDomManager.init();
    forEachMutationBuffer((buf) => buf.lock());
    let snapshotEmitted = false;
    try {
      const node = snapshot(document, {
        mirror,
        blockClass,
        blockSelector,
        unblockSelector,
        maskAllText,
        maskTextClass,
        unmaskTextClass,
        maskTextSelector,
        unmaskTextSelector,
        inlineStylesheet,
        maskAllInputs: maskInputOptions,
        maskAttributeFn,
        maskInputFn,
        maskTextFn,
        slimDOM: slimDOMOptions,
        dataURLOptions,
        recordCanvas,
        inlineImages,
        onSerialize: (n22) => {
          if (isSerializedIframe(n22, mirror)) iframeManager.addIframe(n22);
          if (isSerializedStylesheet(n22, mirror)) stylesheetManager.trackLinkElement(n22);
          if (hasShadowRoot(n22)) shadowDomManager.addShadowRoot(n22.shadowRoot, document);
        },
        onIframeLoad: (iframe, childSn) => {
          iframeManager.attachIframe(iframe, childSn);
          const contentWindow = getIFrameContentWindow(iframe);
          if (contentWindow) canvasManager.addWindow(contentWindow);
          shadowDomManager.observeAttachShadow(iframe);
        },
        onStylesheetLoad: (linkEl, childSn) => {
          stylesheetManager.attachLinkElement(linkEl, childSn);
        },
        onBlockedImageLoad: (_imageEl, serializedNode, { width, height }) => {
          wrappedMutationEmit({
            adds: [],
            removes: [],
            texts: [],
            attributes: [{
              id: serializedNode.id,
              attributes: { style: {
                width: `${width}px`,
                height: `${height}px`
              } }
            }]
          });
        },
        keepIframeSrcFn,
        ignoreCSSAttributes
      });
      if (!node) return console.warn("Failed to snapshot the document");
      wrappedEmit({
        type: EventType.FullSnapshot,
        data: {
          node,
          initialOffset: getWindowScroll(window)
        }
      });
      snapshotEmitted = true;
    } finally {
      if (!snapshotEmitted) {
        failedSnapshotCount++;
        if (checkoutEveryNms) {
          const retryDelay = Math.min(1e3 * 2 ** (failedSnapshotCount - 1), checkoutEveryNms);
          lastFullSnapshotTimestamp = nowTimestamp() - checkoutEveryNms + retryDelay;
        }
        incrementalSnapshotCount = 0;
      }
      forEachMutationBuffer((buf) => buf.unlock());
    }
    if (document.adoptedStyleSheets && document.adoptedStyleSheets.length > 0) stylesheetManager.adoptStyleSheets(document.adoptedStyleSheets, mirror.getId(document));
  };
  _takeFullSnapshot = takeFullSnapshot2;
  try {
    const handlers4 = [];
    const observe = (doc) => {
      return callbackWrapper(initObservers)({
        onMutation,
        mutationCb: wrappedMutationEmit,
        mousemoveCb: (positions, source) => wrappedEmit({
          type: EventType.IncrementalSnapshot,
          data: {
            source,
            positions
          }
        }),
        mouseInteractionCb: (d3) => wrappedEmit({
          type: EventType.IncrementalSnapshot,
          data: {
            source: IncrementalSource.MouseInteraction,
            ...d3
          }
        }),
        scrollCb: wrappedScrollEmit,
        viewportResizeCb: (d3) => wrappedEmit({
          type: EventType.IncrementalSnapshot,
          data: {
            source: IncrementalSource.ViewportResize,
            ...d3
          }
        }),
        inputCb: (v2) => wrappedEmit({
          type: EventType.IncrementalSnapshot,
          data: {
            source: IncrementalSource.Input,
            ...v2
          }
        }),
        mediaInteractionCb: (p3) => wrappedEmit({
          type: EventType.IncrementalSnapshot,
          data: {
            source: IncrementalSource.MediaInteraction,
            ...p3
          }
        }),
        styleSheetRuleCb: (r2) => wrappedEmit({
          type: EventType.IncrementalSnapshot,
          data: {
            source: IncrementalSource.StyleSheetRule,
            ...r2
          }
        }),
        styleDeclarationCb: (r2) => wrappedEmit({
          type: EventType.IncrementalSnapshot,
          data: {
            source: IncrementalSource.StyleDeclaration,
            ...r2
          }
        }),
        canvasMutationCb: wrappedCanvasMutationEmit,
        fontCb: (p3) => wrappedEmit({
          type: EventType.IncrementalSnapshot,
          data: {
            source: IncrementalSource.Font,
            ...p3
          }
        }),
        selectionCb: (p3) => {
          wrappedEmit({
            type: EventType.IncrementalSnapshot,
            data: {
              source: IncrementalSource.Selection,
              ...p3
            }
          });
        },
        customElementCb: (c2) => {
          wrappedEmit({
            type: EventType.IncrementalSnapshot,
            data: {
              source: IncrementalSource.CustomElement,
              ...c2
            }
          });
        },
        blockClass,
        ignoreClass,
        ignoreSelector,
        maskAllText,
        maskTextClass,
        unmaskTextClass,
        maskTextSelector,
        unmaskTextSelector,
        maskInputOptions,
        inlineStylesheet,
        sampling,
        recordDOM,
        recordCanvas,
        inlineImages,
        userTriggeredOnInput,
        collectFonts,
        doc,
        maskAttributeFn,
        maskInputFn,
        maskTextFn,
        keepIframeSrcFn,
        blockSelector,
        unblockSelector,
        slimDOMOptions,
        dataURLOptions,
        mirror,
        iframeManager,
        stylesheetManager,
        shadowDomManager,
        processedNodeManager,
        canvasManager,
        ignoreCSSAttributes,
        plugins: plugins?.filter((p3) => p3.observer)?.map((p3) => ({
          observer: p3.observer,
          options: p3.options,
          callback: (payload) => wrappedEmit({
            type: EventType.Plugin,
            data: {
              plugin: p3.name,
              payload
            }
          })
        })) || []
      }, {});
    };
    iframeManager.addLoadListener((iframeEl) => {
      try {
        handlers4.push(observe(iframeEl.contentDocument));
      } catch (error2) {
        console.warn(error2);
      }
    });
    const init2 = () => {
      takeFullSnapshot2();
      handlers4.push(observe(document));
    };
    if (document.readyState === "interactive" || document.readyState === "complete") init2();
    else {
      handlers4.push(on("DOMContentLoaded", () => {
        wrappedEmit({
          type: EventType.DomContentLoaded,
          data: {}
        });
        if (recordAfter === "DOMContentLoaded") init2();
      }));
      handlers4.push(on("load", () => {
        wrappedEmit({
          type: EventType.Load,
          data: {}
        });
        if (recordAfter === "load") init2();
      }, window));
    }
    return () => {
      const errors = runAll([
        ...handlers4,
        () => processedNodeManager.destroy(),
        () => {
          _takeFullSnapshot = void 0;
        },
        unregisterErrorHandler
      ]);
      if (errors.length > 0) throw errors[0];
    };
  } catch (error2) {
    console.warn(error2);
  }
}
function takeFullSnapshot(isCheckout) {
  if (!_takeFullSnapshot) throw new Error("please take full snapshot after start recording");
  _takeFullSnapshot(isCheckout);
}
record.mirror = mirror;
record.takeFullSnapshot = takeFullSnapshot;
function _getCanvasManager(getCanvasManagerFn, options) {
  try {
    return getCanvasManagerFn ? getCanvasManagerFn(options) : new CanvasManagerNoop();
  } catch {
    console.warn("Unable to initialize CanvasManager");
    return new CanvasManagerNoop();
  }
}
var n2;
(function(t22) {
  t22[t22.NotStarted = 0] = "NotStarted", t22[t22.Running = 1] = "Running", t22[t22.Stopped = 2] = "Stopped";
})(n2 || (n2 = {}));
function timestampToMs(timestamp) {
  return timestamp > 9999999999 ? timestamp : timestamp * 1e3;
}
function timestampToS(timestamp) {
  return timestamp > 9999999999 ? timestamp / 1e3 : timestamp;
}
function addBreadcrumbEvent(replay, breadcrumb) {
  if (breadcrumb.category === "sentry.transaction") return;
  if (["ui.click", "ui.input"].includes(breadcrumb.category)) replay.triggerUserActivity();
  else replay.checkAndHandleExpiredSession();
  replay.addUpdate(() => {
    replay.throttledAddEvent({
      type: EventType.Custom,
      timestamp: (breadcrumb.timestamp || 0) * 1e3,
      data: {
        tag: "breadcrumb",
        payload: normalize(breadcrumb, 10, 1e3)
      }
    });
    return breadcrumb.category === "console";
  });
}
var INTERACTIVE_SELECTOR = "button,a";
function getClosestInteractive(element) {
  return element.closest(INTERACTIVE_SELECTOR) || element;
}
function getClickTargetNode(event) {
  const target = getTargetNode(event);
  if (!target || !(target instanceof Element)) return target;
  return getClosestInteractive(target);
}
function getTargetNode(event) {
  if (isEventWithTarget(event)) return event.target;
  return event;
}
function isEventWithTarget(event) {
  return isObjectLike(event) && "target" in event;
}
var handlers3;
function onWindowOpen(cb) {
  if (!handlers3) {
    handlers3 = [];
    monkeyPatchWindowOpen();
  }
  handlers3.push(cb);
  return () => {
    const pos = handlers3 ? handlers3.indexOf(cb) : -1;
    if (pos > -1) handlers3.splice(pos, 1);
  };
}
function monkeyPatchWindowOpen() {
  fill(WINDOW4, "open", function(originalWindowOpen) {
    return function(...args) {
      if (handlers3) try {
        handlers3.forEach((handler) => handler());
      } catch {
      }
      return originalWindowOpen.apply(WINDOW4, args);
    };
  });
}
var IncrementalMutationSources = /* @__PURE__ */ new Set([
  IncrementalSource.Mutation,
  IncrementalSource.StyleSheetRule,
  IncrementalSource.StyleDeclaration,
  IncrementalSource.AdoptedStyleSheet,
  IncrementalSource.CanvasMutation,
  IncrementalSource.Selection,
  IncrementalSource.MediaInteraction
]);
function handleClick(clickDetector, clickBreadcrumb, node) {
  clickDetector.handleClick(clickBreadcrumb, node);
}
var ClickDetector = class {
  constructor(replay, slowClickConfig, _addBreadcrumbEvent = addBreadcrumbEvent) {
    this._lastMutation = 0;
    this._lastScroll = 0;
    this._clicks = [];
    this._timeout = slowClickConfig.timeout / 1e3;
    this._threshold = slowClickConfig.threshold / 1e3;
    this._scrollTimeout = slowClickConfig.scrollTimeout / 1e3;
    this._replay = replay;
    this._ignoreSelector = slowClickConfig.ignoreSelector;
    this._addBreadcrumbEvent = _addBreadcrumbEvent;
  }
  /** Register click detection handlers on mutation or scroll. */
  addListeners() {
    const cleanupWindowOpen = onWindowOpen(() => {
      this._lastMutation = nowInSeconds();
    });
    const onPageHide = () => {
      this._clicks = [];
      if (this._checkClickTimeout) clearTimeout(this._checkClickTimeout);
    };
    WINDOW4.addEventListener("pagehide", onPageHide);
    this._teardown = () => {
      cleanupWindowOpen();
      WINDOW4.removeEventListener("pagehide", onPageHide);
      this._clicks = [];
      this._lastMutation = 0;
      this._lastScroll = 0;
    };
  }
  /** Clean up listeners. */
  removeListeners() {
    if (this._teardown) this._teardown();
    if (this._checkClickTimeout) clearTimeout(this._checkClickTimeout);
  }
  /** @inheritDoc */
  handleClick(breadcrumb, node) {
    if (ignoreElement(node, this._ignoreSelector) || !isClickBreadcrumb(breadcrumb)) return;
    const newClick = {
      timestamp: timestampToS(breadcrumb.timestamp),
      clickBreadcrumb: breadcrumb,
      clickCount: 0,
      node
    };
    if (this._clicks.some((click) => click.node === newClick.node && Math.abs(click.timestamp - newClick.timestamp) < 1)) return;
    this._clicks.push(newClick);
    if (this._clicks.length === 1) this._scheduleCheckClicks();
  }
  /** @inheritDoc */
  registerMutation(timestamp = Date.now()) {
    this._lastMutation = timestampToS(timestamp);
  }
  /** @inheritDoc */
  registerScroll(timestamp = Date.now()) {
    this._lastScroll = timestampToS(timestamp);
  }
  /** @inheritDoc */
  registerClick(element) {
    const node = getClosestInteractive(element);
    this._handleMultiClick(node);
  }
  /** Count multiple clicks on elements. */
  _handleMultiClick(node) {
    this._getClicks(node).forEach((click) => {
      click.clickCount++;
    });
  }
  /** Get all pending clicks for a given node. */
  _getClicks(node) {
    return this._clicks.filter((click) => click.node === node);
  }
  /** Check the clicks that happened. */
  _checkClicks() {
    const timedOutClicks = [];
    const now = nowInSeconds();
    this._clicks.forEach((click) => {
      if (click.mutationAfter === void 0 && this._lastMutation) click.mutationAfter = click.timestamp <= this._lastMutation ? this._lastMutation - click.timestamp : void 0;
      if (click.scrollAfter === void 0 && this._lastScroll) click.scrollAfter = click.timestamp <= this._lastScroll ? this._lastScroll - click.timestamp : void 0;
      if (click.timestamp + this._timeout <= now) timedOutClicks.push(click);
    });
    for (const click of timedOutClicks) {
      const pos = this._clicks.indexOf(click);
      if (pos > -1) {
        this._generateBreadcrumbs(click);
        this._clicks.splice(pos, 1);
      }
    }
    if (this._clicks.length) this._scheduleCheckClicks();
  }
  /** Generate matching breadcrumb(s) for the click. */
  _generateBreadcrumbs(click) {
    const replay = this._replay;
    const hadScroll = click.scrollAfter !== void 0 && click.scrollAfter <= this._scrollTimeout;
    const hadMutation = click.mutationAfter !== void 0 && click.mutationAfter <= this._threshold;
    const isSlowClick = !hadScroll && !hadMutation;
    const { clickCount, clickBreadcrumb } = click;
    if (isSlowClick) {
      const timeAfterClickMs = Math.min(click.mutationAfter || this._timeout, this._timeout) * 1e3;
      const endReason = timeAfterClickMs < this._timeout * 1e3 ? "mutation" : "timeout";
      const breadcrumb = {
        type: "default",
        message: clickBreadcrumb.message,
        timestamp: clickBreadcrumb.timestamp,
        category: "ui.slowClickDetected",
        data: {
          ...clickBreadcrumb.data,
          url: WINDOW4.location.href,
          route: replay.getCurrentRoute(),
          timeAfterClickMs,
          endReason,
          clickCount: clickCount || 1
        }
      };
      this._addBreadcrumbEvent(replay, breadcrumb);
      return;
    }
    if (clickCount > 1) {
      const breadcrumb = {
        type: "default",
        message: clickBreadcrumb.message,
        timestamp: clickBreadcrumb.timestamp,
        category: "ui.multiClick",
        data: {
          ...clickBreadcrumb.data,
          url: WINDOW4.location.href,
          route: replay.getCurrentRoute(),
          clickCount,
          metric: true
        }
      };
      this._addBreadcrumbEvent(replay, breadcrumb);
    }
  }
  /** Schedule to check current clicks. */
  _scheduleCheckClicks() {
    if (this._checkClickTimeout) clearTimeout(this._checkClickTimeout);
    this._checkClickTimeout = setTimeout2(() => this._checkClicks(), 1e3);
  }
};
var SLOW_CLICK_TAGS = [
  "A",
  "BUTTON",
  "INPUT"
];
function ignoreElement(node, ignoreSelector) {
  if (!SLOW_CLICK_TAGS.includes(node.tagName)) return true;
  if (node.tagName === "INPUT" && !["submit", "button"].includes(node.getAttribute("type") || "")) return true;
  if (node.tagName === "A" && (node.hasAttribute("download") || node.hasAttribute("target") && node.getAttribute("target") !== "_self")) return true;
  if (ignoreSelector && node.matches(ignoreSelector)) return true;
  return false;
}
function isClickBreadcrumb(breadcrumb) {
  return !!(breadcrumb.data && typeof breadcrumb.data.nodeId === "number" && breadcrumb.timestamp);
}
function nowInSeconds() {
  return Date.now() / 1e3;
}
function updateClickDetectorForRecordingEvent(clickDetector, event) {
  try {
    if (!isIncrementalEvent(event)) return;
    const { source } = event.data;
    if (IncrementalMutationSources.has(source)) clickDetector.registerMutation(event.timestamp);
    if (source === IncrementalSource.Scroll) clickDetector.registerScroll(event.timestamp);
    if (isIncrementalMouseInteraction(event)) {
      const { type, id } = event.data;
      const node = record.mirror.getNode(id);
      if (node instanceof HTMLElement && type === MouseInteractions.Click) clickDetector.registerClick(node);
    }
  } catch {
  }
}
function isIncrementalEvent(event) {
  return event.type === 3;
}
function isIncrementalMouseInteraction(event) {
  return event.data.source === IncrementalSource.MouseInteraction;
}
function createBreadcrumb(breadcrumb) {
  return {
    timestamp: Date.now() / 1e3,
    type: "default",
    ...breadcrumb
  };
}
var NodeType = /* @__PURE__ */ ((NodeType2) => {
  NodeType2[NodeType2["Document"] = 0] = "Document";
  NodeType2[NodeType2["DocumentType"] = 1] = "DocumentType";
  NodeType2[NodeType2["Element"] = 2] = "Element";
  NodeType2[NodeType2["Text"] = 3] = "Text";
  NodeType2[NodeType2["CDATA"] = 4] = "CDATA";
  NodeType2[NodeType2["Comment"] = 5] = "Comment";
  return NodeType2;
})(NodeType || {});
new RegExp(/(max|min)-device-(width|height)/.source, "g");
var ATTRIBUTES_TO_RECORD = /* @__PURE__ */ new Set([
  "id",
  "class",
  "aria-label",
  "role",
  "name",
  "alt",
  "title",
  "data-test-id",
  "data-testid",
  "disabled",
  "aria-disabled",
  "data-sentry-component"
]);
var BREADCRUMB_RELEVANT_ATTRIBUTES = /* @__PURE__ */ new Set([...ATTRIBUTES_TO_RECORD, "data-sentry-element"]);
function getAttributesToRecord(attributes) {
  const obj = {};
  for (const key in attributes) if (ATTRIBUTES_TO_RECORD.has(key)) {
    let normalizedKey = key;
    if (key === "data-testid" || key === "data-test-id") normalizedKey = "testId";
    obj[normalizedKey] = attributes[key];
  }
  if (!obj["data-sentry-component"] && attributes["data-sentry-element"]) obj["data-sentry-component"] = attributes["data-sentry-element"];
  return obj;
}
var handleDomListener = (replay) => {
  return (handlerData) => {
    if (!replay.isEnabled()) return;
    const result = handleDom(handlerData, replay.getMaskAttributeFn());
    if (!result) return;
    const isClick = handlerData.name === "click";
    const event = isClick ? handlerData.event : void 0;
    if (isClick && replay.clickDetector && event?.target && !event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) handleClick(replay.clickDetector, result, getClickTargetNode(handlerData.event));
    addBreadcrumbEvent(replay, result);
  };
};
function getBaseDomBreadcrumb(target, message) {
  const nodeId = record.mirror.getId(target);
  const node = nodeId && record.mirror.getNode(nodeId);
  const meta = node && record.mirror.getMeta(node);
  const element = meta && isElement3(meta) ? meta : null;
  return {
    message,
    data: element ? {
      nodeId,
      node: {
        id: nodeId,
        tagName: element.tagName,
        textContent: Array.from(element.childNodes).map((node2) => node2.type === NodeType.Text && node2.textContent).filter(Boolean).map((text) => text.trim()).join(""),
        attributes: getAttributesToRecord(element.attributes)
      }
    } : {}
  };
}
function handleDom(handlerData, maskAttributeFn) {
  const { target, message } = getDomTarget(handlerData, maskAttributeFn);
  return createBreadcrumb({
    category: `ui.${handlerData.name}`,
    ...getBaseDomBreadcrumb(target, message)
  });
}
function getDomTarget(handlerData, maskAttributeFn) {
  const isClick = handlerData.name === "click";
  let message;
  let target = null;
  try {
    target = isClick ? getClickTargetNode(handlerData.event) : getTargetNode(handlerData.event);
    message = htmlTreeAsString(target, {
      maxStringLength: 200,
      maskAttributeFn
    }) || "<unknown>";
  } catch {
    message = "<unknown>";
  }
  return {
    target,
    message
  };
}
function isElement3(node) {
  return node.type === NodeType.Element;
}
function handleKeyboardEvent(replay, event) {
  if (!replay.isEnabled()) return;
  replay.updateUserActivity();
  const breadcrumb = getKeyboardBreadcrumb(event, replay.getMaskAttributeFn());
  if (!breadcrumb) return;
  addBreadcrumbEvent(replay, breadcrumb);
}
function getKeyboardBreadcrumb(event, maskAttributeFn) {
  const { metaKey, shiftKey, ctrlKey, altKey, key, target } = event;
  if (!target || isInputElement(target) || !key) return null;
  const hasModifierKey = metaKey || ctrlKey || altKey;
  const isCharacterKey = key.length === 1;
  if (!hasModifierKey && isCharacterKey) return null;
  const message = htmlTreeAsString(target, {
    maxStringLength: 200,
    maskAttributeFn
  }) || "<unknown>";
  return createBreadcrumb({
    category: "ui.keyDown",
    message,
    data: {
      ...getBaseDomBreadcrumb(target, message).data,
      metaKey,
      shiftKey,
      ctrlKey,
      altKey,
      key
    }
  });
}
function isInputElement(target) {
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
}
var ENTRY_TYPES = {
  resource: createResourceEntry,
  paint: createPaintEntry,
  navigation: createNavigationEntry
};
function webVitalHandler(getter, replay) {
  return ({ metric }) => void replay.replayPerformanceEntries.push(getter(metric));
}
function createPerformanceEntries(entries) {
  return entries.map(createPerformanceEntry).filter(Boolean);
}
function createPerformanceEntry(entry) {
  const entryType = ENTRY_TYPES[entry.entryType];
  if (!entryType) return null;
  return entryType(entry);
}
function getAbsoluteTime(time, entryStartTime = time) {
  return performanceTimeToSeconds(time, entryStartTime);
}
function createPaintEntry(entry) {
  const { duration, entryType, name, startTime } = entry;
  const start = getAbsoluteTime(startTime);
  return {
    type: entryType,
    name,
    start,
    end: start + duration,
    data: void 0
  };
}
function createNavigationEntry(entry) {
  const { entryType, name, decodedBodySize, duration, domComplete, encodedBodySize, domContentLoadedEventStart, domContentLoadedEventEnd, domInteractive, loadEventStart, loadEventEnd, redirectCount, startTime, transferSize, type } = entry;
  if (duration === 0) return null;
  return {
    type: `${entryType}.${type}`,
    start: getAbsoluteTime(startTime),
    end: getAbsoluteTime(domComplete, startTime),
    name,
    data: {
      size: transferSize,
      decodedBodySize,
      encodedBodySize,
      duration,
      domInteractive,
      domContentLoadedEventStart,
      domContentLoadedEventEnd,
      loadEventStart,
      loadEventEnd,
      domComplete,
      redirectCount
    }
  };
}
function createResourceEntry(entry) {
  const { entryType, initiatorType, name, responseEnd, startTime, decodedBodySize, encodedBodySize, responseStatus, transferSize } = entry;
  if (["fetch", "xmlhttprequest"].includes(initiatorType)) return null;
  return {
    type: `${entryType}.${initiatorType}`,
    start: getAbsoluteTime(startTime),
    end: getAbsoluteTime(responseEnd, startTime),
    name,
    data: {
      size: transferSize,
      statusCode: responseStatus,
      decodedBodySize,
      encodedBodySize
    }
  };
}
function getLargestContentfulPaint(metric) {
  const lastEntry = metric.entries[metric.entries.length - 1];
  return getWebVital(metric, "largest-contentful-paint", lastEntry?.element ? [lastEntry.element] : void 0);
}
function isLayoutShift(entry) {
  return entry.sources !== void 0;
}
function getCumulativeLayoutShift(metric) {
  const layoutShifts = [];
  const nodes = [];
  for (const entry of metric.entries) if (isLayoutShift(entry)) {
    const nodeIds = [];
    for (const source of entry.sources) if (source.node) {
      nodes.push(source.node);
      const nodeId = record.mirror.getId(source.node);
      if (nodeId) nodeIds.push(nodeId);
    }
    layoutShifts.push({
      value: entry.value,
      nodeIds: nodeIds.length ? nodeIds : void 0
    });
  }
  return getWebVital(metric, "cumulative-layout-shift", nodes, layoutShifts);
}
function getInteractionToNextPaint(metric) {
  const lastEntry = metric.entries[metric.entries.length - 1];
  return getWebVital(metric, "interaction-to-next-paint", lastEntry?.target ? [lastEntry.target] : void 0);
}
function getWebVital(metric, name, nodes, attributions) {
  const value = metric.value;
  const rating = metric.rating;
  const end = getAbsoluteTime(metric.entries[metric.entries.length - 1]?.startTime ?? (metric.navigationStartTime ?? 0) + value);
  return {
    type: "web-vital",
    name,
    start: end,
    end,
    data: {
      value,
      size: value,
      rating,
      nodeIds: nodes ? nodes.map((node) => record.mirror.getId(node)) : void 0,
      attributions
    }
  };
}
function setupPerformanceObserver(replay) {
  function addPerformanceEntry(entry) {
    if (!replay.performanceEntries.includes(entry)) replay.performanceEntries.push(entry);
  }
  function onEntries({ entries }) {
    entries.forEach(addPerformanceEntry);
  }
  const clearCallbacks = [];
  [
    "navigation",
    "paint",
    "resource"
  ].forEach((type) => {
    clearCallbacks.push(addPerformanceInstrumentationHandler(type, onEntries));
  });
  clearCallbacks.push(addLcpInstrumentationHandler(webVitalHandler(getLargestContentfulPaint, replay)), addClsInstrumentationHandler(webVitalHandler(getCumulativeLayoutShift, replay)), addInpInstrumentationHandler(webVitalHandler(getInteractionToNextPaint, replay)));
  return () => {
    clearCallbacks.forEach((clearCallback) => clearCallback());
  };
}
var DEBUG_BUILD3 = typeof __SENTRY_DEBUG__ === "undefined" || __SENTRY_DEBUG__;
var worker_default = "var e=Uint8Array,t=Uint16Array,n=Int32Array,r=new e([0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0,0,0,0]),i=new e([0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13,0,0]),a=new e([16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15]),o=function(e,r){for(var i=new t(31),a=0;a<31;++a)i[a]=r+=1<<e[a-1];for(var o=new n(i[30]),a=1;a<30;++a)for(var s=i[a];s<i[a+1];++s)o[s]=s-i[a]<<5|a;return{b:i,r:o}},s=o(r,2),c=s.b,l=s.r;c[28]=258,l[258]=28;for(var u=o(i,0).r,d=new t(32768),f=0;f<32768;++f){var p=(f&43690)>>1|(f&21845)<<1;p=(p&52428)>>2|(p&13107)<<2,p=(p&61680)>>4|(p&3855)<<4,d[f]=((p&65280)>>8|(p&255)<<8)>>1}for(var m=(function(e,n,r){for(var i=e.length,a=0,o=new t(n);a<i;++a)e[a]&&++o[e[a]-1];var s=new t(n);for(a=1;a<n;++a)s[a]=s[a-1]+o[a-1]<<1;var c;if(r){c=new t(1<<n);var l=15-n;for(a=0;a<i;++a)if(e[a])for(var u=a<<4|e[a],f=n-e[a],p=s[e[a]-1]++<<f,m=p|(1<<f)-1;p<=m;++p)c[d[p]>>l]=u}else for(c=new t(i),a=0;a<i;++a)e[a]&&(c[a]=d[s[e[a]-1]++]>>15-e[a]);return c}),h=new e(288),f=0;f<144;++f)h[f]=8;for(var f=144;f<256;++f)h[f]=9;for(var f=256;f<280;++f)h[f]=7;for(var f=280;f<288;++f)h[f]=8;for(var g=new e(32),f=0;f<32;++f)g[f]=5;var _=m(h,9,0),v=m(g,5,0),y=function(e){return(e+7)/8|0},b=function(t,n,r){return(n==null||n<0)&&(n=0),(r==null||r>t.length)&&(r=t.length),new e(t.subarray(n,r))},x=[`unexpected EOF`,`invalid block type`,`invalid length/literal`,`invalid distance`,`stream finished`,`no stream handler`,,`no callback`,`invalid UTF-8 data`,`extra field too long`,`date not in range 1980-2099`,`filename too long`,`stream finishing`,`invalid zip data`],S=function(e,t,n){var r=Error(t||x[e]);if(r.code=e,Error.captureStackTrace&&Error.captureStackTrace(r,S),!n)throw r;return r},C=function(e,t,n){n<<=t&7;var r=t/8|0;e[r]|=n,e[r+1]|=n>>8},w=function(e,t,n){n<<=t&7;var r=t/8|0;e[r]|=n,e[r+1]|=n>>8,e[r+2]|=n>>16},T=function(n,r){for(var i=[],a=0;a<n.length;++a)n[a]&&i.push({s:a,f:n[a]});var o=i.length,s=i.slice();if(!o)return{t:k,l:0};if(o==1){var c=new e(i[0].s+1);return c[i[0].s]=1,{t:c,l:1}}i.sort(function(e,t){return e.f-t.f}),i.push({s:-1,f:25001});var l=i[0],u=i[1],d=0,f=1,p=2;for(i[0]={s:-1,f:l.f+u.f,l,r:u};f!=o-1;)l=i[i[d].f<i[p].f?d++:p++],u=i[d!=f&&i[d].f<i[p].f?d++:p++],i[f++]={s:-1,f:l.f+u.f,l,r:u};for(var m=s[0].s,a=1;a<o;++a)s[a].s>m&&(m=s[a].s);var h=new t(m+1),g=E(i[f-1],h,0);if(g>r){var a=0,_=0,v=g-r,y=1<<v;for(s.sort(function(e,t){return h[t.s]-h[e.s]||e.f-t.f});a<o;++a){var b=s[a].s;if(h[b]>r)_+=y-(1<<g-h[b]),h[b]=r;else break}for(_>>=v;_>0;){var x=s[a].s;h[x]<r?_-=1<<r-h[x]++-1:++a}for(;a>=0&&_;--a){var S=s[a].s;h[S]==r&&(--h[S],++_)}g=r}return{t:new e(h),l:g}},E=function(e,t,n){return e.s==-1?Math.max(E(e.l,t,n+1),E(e.r,t,n+1)):t[e.s]=n},ee=function(e){for(var n=e.length;n&&!e[--n];);for(var r=new t(++n),i=0,a=e[0],o=1,s=function(e){r[i++]=e},c=1;c<=n;++c)if(e[c]==a&&c!=n)++o;else{if(!a&&o>2){for(;o>138;o-=138)s(32754);o>2&&(s(o>10?o-11<<5|28690:o-3<<5|12305),o=0)}else if(o>3){for(s(a),--o;o>6;o-=6)s(8304);o>2&&(s(o-3<<5|8208),o=0)}for(;o--;)s(a);o=1,a=e[c]}return{c:r.subarray(0,i),n}},D=function(e,t){for(var n=0,r=0;r<t.length;++r)n+=e[r]*t[r];return n},te=function(e,t,n){var r=n.length,i=y(t+2);e[i]=r&255,e[i+1]=r>>8,e[i+2]=e[i]^255,e[i+3]=e[i+1]^255;for(var a=0;a<r;++a)e[i+a+4]=n[a];return(i+4+r)*8},O=function(e,n,o,s,c,l,u,d,f,p,y){C(n,y++,o),++c[256];for(var b=T(c,15),x=b.t,S=b.l,E=T(l,15),O=E.t,ne=E.l,k=ee(x),A=k.c,j=k.n,M=ee(O),N=M.c,P=M.n,F=new t(19),I=0;I<A.length;++I)++F[A[I]&31];for(var I=0;I<N.length;++I)++F[N[I]&31];for(var L=T(F,7),R=L.t,z=L.l,B=19;B>4&&!R[a[B-1]];--B);var V=p+5<<3,H=D(c,h)+D(l,g)+u,U=D(c,x)+D(l,O)+u+14+3*B+D(F,R)+2*F[16]+3*F[17]+7*F[18];if(f>=0&&V<=H&&V<=U)return te(n,y,e.subarray(f,f+p));var W,G,K,q;if(C(n,y,1+(U<H)),y+=2,U<H){W=m(x,S,0),G=x,K=m(O,ne,0),q=O;var re=m(R,z,0);C(n,y,j-257),C(n,y+5,P-1),C(n,y+10,B-4),y+=14;for(var I=0;I<B;++I)C(n,y+3*I,R[a[I]]);y+=3*B;for(var J=[A,N],Y=0;Y<2;++Y)for(var X=J[Y],I=0;I<X.length;++I){var Z=X[I]&31;C(n,y,re[Z]),y+=R[Z],Z>15&&(C(n,y,X[I]>>5&127),y+=X[I]>>12)}}else W=_,G=h,K=v,q=g;for(var I=0;I<d;++I){var Q=s[I];if(Q>255){var Z=Q>>18&31;w(n,y,W[Z+257]),y+=G[Z+257],Z>7&&(C(n,y,Q>>23&31),y+=r[Z]);var $=Q&31;w(n,y,K[$]),y+=q[$],$>3&&(w(n,y,Q>>5&8191),y+=i[$])}else w(n,y,W[Q]),y+=G[Q]}return w(n,y,W[256]),y+G[256]},ne=new n([65540,131080,131088,131104,262176,1048704,1048832,2114560,2117632]),k=new e(0),A=function(a,o,s,c,d,f){var p=f.z||a.length,m=new e(c+p+5*(1+Math.ceil(p/7e3))+d),h=m.subarray(c,m.length-d),g=f.l,_=(f.r||0)&7;if(o){_&&(h[0]=f.r>>3);for(var v=ne[o-1],x=v>>13,S=v&8191,C=(1<<s)-1,w=f.p||new t(32768),T=f.h||new t(C+1),E=Math.ceil(s/3),ee=2*E,D=function(e){return(a[e]^a[e+1]<<E^a[e+2]<<ee)&C},k=new n(25e3),A=new t(288),j=new t(32),M=0,N=0,P=f.i||0,F=0,I=f.w||0,L=0;P+2<p;++P){var R=D(P),z=P&32767,B=T[R];if(w[z]=B,T[R]=z,I<=P){var V=p-P;if((M>7e3||F>24576)&&(V>423||!g)){_=O(a,h,0,k,A,j,N,F,L,P-L,_),F=M=N=0,L=P;for(var H=0;H<286;++H)A[H]=0;for(var H=0;H<30;++H)j[H]=0}var U=2,W=0,G=S,K=z-B&32767;if(V>2&&R==D(P-K))for(var q=Math.min(x,V)-1,re=Math.min(32767,P),J=Math.min(258,V);K<=re&&--G&&z!=B;){if(a[P+U]==a[P+U-K]){for(var Y=0;Y<J&&a[P+Y]==a[P+Y-K];++Y);if(Y>U){if(U=Y,W=K,Y>q)break;for(var X=Math.min(K,Y-2),Z=0,H=0;H<X;++H){var Q=P-K+H&32767,$=Q-w[Q]&32767;$>Z&&(Z=$,B=Q)}}}z=B,B=w[z],K+=z-B&32767}if(W){k[F++]=268435456|l[U]<<18|u[W];var ie=l[U]&31,ae=u[W]&31;N+=r[ie]+i[ae],++A[257+ie],++j[ae],I=P+U,++M}else k[F++]=a[P],++A[a[P]]}}for(P=Math.max(P,I);P<p;++P)k[F++]=a[P],++A[a[P]];_=O(a,h,g,k,A,j,N,F,L,P-L,_),g||(f.r=_&7|h[_/8|0]<<3,_-=7,f.h=T,f.p=w,f.i=P,f.w=I)}else{for(var P=f.w||0;P<p+g;P+=65535){var oe=P+65535;oe>=p&&(h[_/8|0]=g,oe=p),_=te(h,_+1,a.subarray(P,oe))}f.i=p}return b(m,0,c+y(_)+d)},j=(function(){for(var e=new Int32Array(256),t=0;t<256;++t){for(var n=t,r=9;--r;)n=(n&1&&-306674912)^n>>>1;e[t]=n}return e})(),M=function(){var e=-1;return{p:function(t){for(var n=e,r=0;r<t.length;++r)n=j[n&255^t[r]]^n>>>8;e=n},d:function(){return~e}}},N=function(){var e=1,t=0;return{p:function(n){for(var r=e,i=t,a=n.length|0,o=0;o!=a;){for(var s=Math.min(o+2655,a);o<s;++o)i+=r+=n[o];r=(r&65535)+15*(r>>16),i=(i&65535)+15*(i>>16)}e=r,t=i},d:function(){return e%=65521,t%=65521,(e&255)<<24|(e&65280)<<8|(t&255)<<8|t>>8}}},P=function(t,n,r,i,a){if(!a&&(a={l:1},n.dictionary)){var o=n.dictionary.subarray(-32768),s=new e(o.length+t.length);s.set(o),s.set(t,o.length),t=s,a.w=o.length}return A(t,n.level==null?6:n.level,n.mem==null?a.l?Math.ceil(Math.max(8,Math.min(13,Math.log(t.length)))*1.5):20:12+n.mem,r,i,a)},F=function(e,t,n){for(;n;++t)e[t]=n,n>>>=8},I=function(e,t){var n=t.filename;if(e[0]=31,e[1]=139,e[2]=8,e[8]=t.level<2?4:t.level==9?2:0,e[9]=3,t.mtime!=0&&F(e,4,Math.floor(new Date(t.mtime||Date.now())/1e3)),n){e[3]=8;for(var r=0;r<=n.length;++r)e[r+10]=n.charCodeAt(r)}},L=function(e){return 10+(e.filename?e.filename.length+1:0)},R=function(e,t){var n=t.level,r=n==0?0:n<6?1:n==9?3:2;if(e[0]=120,e[1]=r<<6|(t.dictionary&&32),e[1]|=31-(e[0]<<8|e[1])%31,t.dictionary){var i=N();i.p(t.dictionary),F(e,2,i.d())}},z=function(){function t(t,n){if(typeof t==`function`&&(n=t,t={}),this.ondata=n,this.o=t||{},this.s={l:0,i:32768,w:32768,z:32768},this.b=new e(98304),this.o.dictionary){var r=this.o.dictionary.subarray(-32768);this.b.set(r,32768-r.length),this.s.i=32768-r.length}}return t.prototype.p=function(e,t){this.ondata(P(e,this.o,0,0,this.s),t)},t.prototype.push=function(t,n){this.ondata||S(5),this.s.l&&S(4);var r=t.length+this.s.z;if(r>this.b.length){if(r>2*this.b.length-32768){var i=new e(r&-32768);i.set(this.b.subarray(0,this.s.z)),this.b=i}var a=this.b.length-this.s.z;this.b.set(t.subarray(0,a),this.s.z),this.s.z=this.b.length,this.p(this.b,!1),this.b.set(this.b.subarray(-32768)),this.b.set(t.subarray(a),32768),this.s.z=t.length-a+32768,this.s.i=32766,this.s.w=32768}else this.b.set(t,this.s.z),this.s.z+=t.length;this.s.l=n&1,(this.s.z>this.s.w+8191||n)&&(this.p(this.b,n||!1),this.s.w=this.s.i,this.s.i-=2),n&&(this.s=this.o={},this.b=k)},t.prototype.flush=function(t){if(this.ondata||S(5),this.s.l&&S(4),this.p(this.b,!1),this.s.w=this.s.i,this.s.i-=2,t){var n=new e(6);n[0]=this.s.r>>3;var r=te(n,this.s.r,k);this.s.r=0,this.ondata(n.subarray(0,r>>3),!1)}},t}();function B(e,t){t||(t={});var n=M(),r=e.length;n.p(e);var i=P(e,t,L(t),8),a=i.length;return I(i,t),F(i,a-8,n.d()),F(i,a-4,r),i}var V=function(){function e(e,t){this.c=N(),this.v=1,z.call(this,e,t)}return e.prototype.push=function(e,t){this.c.p(e),z.prototype.push.call(this,e,t)},e.prototype.p=function(e,t){var n=P(e,this.o,this.v&&(this.o.dictionary?6:2),t&&4,this.s);this.v&&(R(n,this.o),this.v=0),t&&F(n,n.length-4,this.c.d()),this.ondata(n,t)},e.prototype.flush=function(e){z.prototype.flush.call(this,e)},e}(),H=typeof TextEncoder<`u`&&new TextEncoder,U=typeof TextDecoder<`u`&&new TextDecoder;try{U.decode(k,{stream:!0})}catch{}var W=function(){function e(e){this.ondata=e}return e.prototype.push=function(e,t){this.ondata||S(5),this.d&&S(4),this.ondata(G(e),this.d=t||!1)},e}();function G(t,n){if(n){for(var r=new e(t.length),i=0;i<t.length;++i)r[i]=t.charCodeAt(i);return r}if(H)return H.encode(t);for(var a=t.length,o=new e(t.length+(t.length>>1)),s=0,c=function(e){o[s++]=e},i=0;i<a;++i){if(s+5>o.length){var l=new e(s+8+(a-i<<1));l.set(o),o=l}var u=t.charCodeAt(i);u<128||n?c(u):u<2048?(c(192|u>>6),c(128|u&63)):u>55295&&u<57344?(u=65536+(u&0xffc00)|t.charCodeAt(++i)&1023,c(240|u>>18),c(128|u>>12&63),c(128|u>>6&63),c(128|u&63)):(c(224|u>>12),c(128|u>>6&63),c(128|u&63))}return b(o,0,s)}var K=class{constructor(){this._init()}clear(){this._init()}addEvent(e){if(!e)throw Error(`Adding invalid event`);let t=this._hasEvents?`,`:``;this.stream.push(t+e),this._hasEvents=!0}finish(){this.stream.push(`]`,!0);let e=re(this._deflatedData);return this._init(),e}_init(){this._hasEvents=!1,this._deflatedData=[],this.deflate=new V,this.deflate.ondata=(e,t)=>{this._deflatedData.push(e)},this.stream=new W((e,t)=>{this.deflate.push(e,t)}),this.stream.push(`[`)}};function q(e){return B(G(e))}function re(e){let t=0;for(let n of e)t+=n.length;let n=new Uint8Array(t);for(let t=0,r=0,i=e.length;t<i;t++){let i=e[t];n.set(i,r),r+=i.length}return n}const J=new K,Y={clear:()=>{J.clear()},addEvent:e=>J.addEvent(e),finish:()=>J.finish(),compress:e=>q(e)};function X(e){let t=e.data.method,n=e.data.id,r=e.data.arg;if(t in Y&&typeof Y[t]==`function`)try{let e=Y[t](r);postMessage({id:n,method:t,success:!0,response:e})}catch(e){postMessage({id:n,method:t,success:!1,response:e.message}),console.error(e)}}addEventListener(`message`,X),postMessage({id:void 0,method:`init`,success:!0,response:void 0});";
function t2() {
  let t3 = new Blob([worker_default], { type: `text/javascript` });
  return URL.createObjectURL(t3);
}
var CONSOLE_LEVELS2 = [
  "log",
  "warn",
  "error"
];
var PREFIX2 = "[Replay] ";
function _addBreadcrumb(message, level = "info") {
  addBreadcrumb({
    category: "console",
    data: { logger: "replay" },
    level,
    message: `${PREFIX2}${message}`
  }, { level });
}
function makeReplayDebugLogger() {
  let _capture = false;
  let _trace = false;
  const _debug = {
    exception: () => void 0,
    infoTick: () => void 0,
    setConfig: (opts) => {
      _capture = !!opts.captureExceptions;
      _trace = !!opts.traceInternals;
    }
  };
  if (DEBUG_BUILD3) {
    CONSOLE_LEVELS2.forEach((name) => {
      _debug[name] = (...args) => {
        debug[name](PREFIX2, ...args);
        if (_trace) _addBreadcrumb(args.join(""), severityLevelFromString(name));
      };
    });
    _debug.exception = (error2, ...message) => {
      if (message.length && _debug.error) _debug.error(...message);
      debug.error(PREFIX2, error2);
      if (_capture) captureException(error2, { mechanism: {
        handled: true,
        type: "auto.function.replay.debug"
      } });
      else if (_trace) _addBreadcrumb(error2, "error");
    };
    _debug.infoTick = (...args) => {
      debug.log(PREFIX2, ...args);
      if (_trace) setTimeout(() => _addBreadcrumb(args[0]), 0);
    };
  } else CONSOLE_LEVELS2.forEach((name) => {
    _debug[name] = () => void 0;
  });
  return _debug;
}
var debug2 = makeReplayDebugLogger();
var EventBufferSizeExceededError = class extends Error {
  constructor() {
    super(`Event buffer exceeded maximum size of ${REPLAY_MAX_EVENT_BUFFER_SIZE}.`);
  }
};
var WorkerDestroyedError = class extends Error {
  constructor() {
    super("Worker destroyed");
  }
};
var EventBufferArray = class {
  constructor() {
    this.events = [];
    this._totalSize = 0;
    this.hasCheckout = false;
    this.waitForCheckout = false;
  }
  /** @inheritdoc */
  get hasEvents() {
    return this.events.length > 0;
  }
  /** @inheritdoc */
  get type() {
    return "sync";
  }
  /** @inheritdoc */
  destroy() {
    this.events = [];
  }
  /** @inheritdoc */
  async addEvent(event) {
    const eventSize = JSON.stringify(event).length;
    this._totalSize += eventSize;
    if (this._totalSize > 2e7) throw new EventBufferSizeExceededError();
    this.events.push(event);
  }
  /** @inheritdoc */
  finish() {
    return new Promise((resolve) => {
      const eventsRet = this.events;
      this.clear();
      resolve(JSON.stringify(eventsRet));
    });
  }
  /** @inheritdoc */
  clear() {
    this.events = [];
    this._totalSize = 0;
    this.hasCheckout = false;
  }
  /** @inheritdoc */
  getEarliestTimestamp() {
    let ts = null;
    for (const { timestamp } of this.events) if (ts === null || timestamp < ts) ts = timestamp;
    return ts === null ? ts : timestampToMs(ts);
  }
};
var WorkerHandler = class {
  constructor(worker) {
    this._onMessage = ({ data }) => {
      const response = data;
      if (typeof response.id !== "number") return;
      const pending = this._pending.get(response.id);
      if (!pending || pending.method !== response.method) return;
      this._pending.delete(response.id);
      if (!response.success) {
        DEBUG_BUILD3 && debug2.error("Error in compression worker: ", response.response);
        pending.reject(/* @__PURE__ */ new Error("Error in compression worker"));
        return;
      }
      pending.resolve(response.response);
    };
    this._worker = worker;
    this._id = 0;
    this._pending = /* @__PURE__ */ new Map();
    this._worker.addEventListener("message", this._onMessage);
  }
  /**
  * Ensure the worker is ready (or not).
  * This will either resolve when the worker is ready, or reject if an error occurred.
  */
  ensureReady() {
    if (this._ensureReadyPromise) return this._ensureReadyPromise;
    this._ensureReadyPromise = new Promise((resolve, reject) => {
      this._worker.addEventListener("message", ({ data }) => {
        if (data.success) resolve();
        else {
          DEBUG_BUILD3 && debug2.warn("Received worker message with unsuccessful status", data);
          reject(/* @__PURE__ */ new Error("Received worker message with unsuccessful status"));
        }
      }, { once: true });
      this._worker.addEventListener("error", (error2) => {
        DEBUG_BUILD3 && debug2.warn("Failed to load Replay compression worker", error2);
        reject(/* @__PURE__ */ new Error(`Failed to load Replay compression worker: ${error2 instanceof ErrorEvent && error2.message ? error2.message : "Unknown error. This can happen due to CSP policy restrictions, network issues, or the worker script failing to load."}`));
      }, { once: true });
    });
    return this._ensureReadyPromise;
  }
  /**
  * Destroy the worker.
  */
  destroy() {
    DEBUG_BUILD3 && debug2.log("Destroying compression worker");
    this._worker.removeEventListener("message", this._onMessage);
    this._pending.forEach((pending) => pending.reject(new WorkerDestroyedError()));
    this._pending.clear();
    this._worker.terminate();
  }
  /**
  * Post message to worker and wait for response before resolving promise.
  */
  postMessage(method, arg) {
    const id = this._getAndIncrementId();
    return new Promise((resolve, reject) => {
      this._pending.set(id, {
        method,
        resolve,
        reject
      });
      try {
        this._worker.postMessage({
          id,
          method,
          arg
        });
      } catch (error2) {
        this._pending.delete(id);
        reject(error2);
      }
    });
  }
  /** Get the current ID and increment it for the next call. */
  _getAndIncrementId() {
    return this._id++;
  }
};
var EventBufferCompressionWorker = class {
  constructor(worker) {
    this._worker = new WorkerHandler(worker);
    this._earliestTimestamp = null;
    this._totalSize = 0;
    this.hasCheckout = false;
    this.waitForCheckout = false;
  }
  /** @inheritdoc */
  get hasEvents() {
    return !!this._earliestTimestamp;
  }
  /** @inheritdoc */
  get type() {
    return "worker";
  }
  /**
  * Ensure the worker is ready (or not).
  * This will either resolve when the worker is ready, or reject if an error occurred.
  */
  ensureReady() {
    return this._worker.ensureReady();
  }
  /**
  * Destroy the event buffer.
  */
  destroy() {
    this._worker.destroy();
  }
  /**
  * Add an event to the event buffer.
  *
  * Returns true if event was successfully received and processed by worker.
  */
  addEvent(event) {
    const timestamp = timestampToMs(event.timestamp);
    if (!this._earliestTimestamp || timestamp < this._earliestTimestamp) this._earliestTimestamp = timestamp;
    const data = JSON.stringify(event);
    this._totalSize += data.length;
    if (this._totalSize > 2e7) return Promise.reject(new EventBufferSizeExceededError());
    return this._sendEventToWorker(data);
  }
  /**
  * Finish the event buffer and return the compressed data.
  */
  finish() {
    return this._finishRequest();
  }
  /** @inheritdoc */
  clear() {
    this._earliestTimestamp = null;
    this._totalSize = 0;
    this.hasCheckout = false;
    this._worker.postMessage("clear").then(null, (e3) => {
      DEBUG_BUILD3 && debug2.exception(e3, 'Sending "clear" message to worker failed', e3);
    });
  }
  /** @inheritdoc */
  getEarliestTimestamp() {
    return this._earliestTimestamp;
  }
  /**
  * Send the event to the worker.
  */
  _sendEventToWorker(data) {
    return this._worker.postMessage("addEvent", data);
  }
  /**
  * Finish the request and return the compressed data from the worker.
  */
  async _finishRequest() {
    const response = await this._worker.postMessage("finish");
    this._earliestTimestamp = null;
    this._totalSize = 0;
    return response;
  }
};
var EventBufferProxy = class {
  constructor(worker) {
    this._fallback = new EventBufferArray();
    this._compression = new EventBufferCompressionWorker(worker);
    this._used = this._fallback;
    this._ensureWorkerIsLoadedPromise = this._ensureWorkerIsLoaded();
  }
  /** @inheritdoc */
  get waitForCheckout() {
    return this._used.waitForCheckout;
  }
  /** @inheritdoc */
  get type() {
    return this._used.type;
  }
  /** @inheritDoc */
  get hasEvents() {
    return this._used.hasEvents;
  }
  /** @inheritdoc */
  get hasCheckout() {
    return this._used.hasCheckout;
  }
  /** @inheritdoc */
  set hasCheckout(value) {
    this._used.hasCheckout = value;
  }
  /** @inheritdoc */
  set waitForCheckout(value) {
    this._used.waitForCheckout = value;
  }
  /** @inheritDoc */
  destroy() {
    this._fallback.destroy();
    this._compression.destroy();
  }
  /** @inheritdoc */
  clear() {
    return this._used.clear();
  }
  /** @inheritdoc */
  getEarliestTimestamp() {
    return this._used.getEarliestTimestamp();
  }
  /**
  * Add an event to the event buffer.
  *
  * Returns true if event was successfully added.
  */
  addEvent(event) {
    return this._used.addEvent(event);
  }
  /** @inheritDoc */
  async finish() {
    await this.ensureWorkerIsLoaded();
    return this._used.finish();
  }
  /** Ensure the worker has loaded. */
  ensureWorkerIsLoaded() {
    return this._ensureWorkerIsLoadedPromise;
  }
  /** Actually check if the worker has been loaded. */
  async _ensureWorkerIsLoaded() {
    try {
      await this._compression.ensureReady();
    } catch (error2) {
      DEBUG_BUILD3 && debug2.exception(error2, "Failed to load the compression worker, falling back to simple buffer");
      return;
    }
    await this._switchToCompressionWorker();
  }
  /** Switch the used buffer to the compression worker. */
  async _switchToCompressionWorker() {
    const { events, hasCheckout, waitForCheckout } = this._fallback;
    const addEventPromises = [];
    for (const event of events) addEventPromises.push(this._compression.addEvent(event));
    this._compression.hasCheckout = hasCheckout;
    this._compression.waitForCheckout = waitForCheckout;
    this._used = this._compression;
    try {
      await Promise.all(addEventPromises);
      this._fallback.clear();
    } catch (error2) {
      if (error2 instanceof WorkerDestroyedError) return;
      DEBUG_BUILD3 && debug2.exception(error2, "Failed to add events when switching buffers.");
    }
  }
};
function createEventBuffer({ useCompression, workerUrl: customWorkerUrl }) {
  if (useCompression && window.Worker) {
    const worker = _loadWorker(customWorkerUrl);
    if (worker) return worker;
  }
  DEBUG_BUILD3 && debug2.log("Using simple buffer");
  return new EventBufferArray();
}
function _loadWorker(customWorkerUrl) {
  try {
    const workerUrl = customWorkerUrl || _getWorkerUrl();
    if (!workerUrl) return;
    DEBUG_BUILD3 && debug2.log(`Using compression worker${customWorkerUrl ? ` from ${customWorkerUrl}` : ""}`);
    return new EventBufferProxy(new Worker(workerUrl));
  } catch (error2) {
    DEBUG_BUILD3 && debug2.exception(error2, "Failed to create compression worker");
  }
}
function _getWorkerUrl() {
  if (typeof __SENTRY_EXCLUDE_REPLAY_WORKER__ === "undefined" || !__SENTRY_EXCLUDE_REPLAY_WORKER__) return getTrustedScriptURL(t2());
  return "";
}
function hasSessionStorage() {
  try {
    return "sessionStorage" in WINDOW4 && !!WINDOW4.sessionStorage;
  } catch {
    return false;
  }
}
function clearSession(replay) {
  deleteSession();
  replay.session = void 0;
}
function deleteSession() {
  if (!hasSessionStorage()) return;
  try {
    WINDOW4.sessionStorage.removeItem(REPLAY_SESSION_KEY);
  } catch {
  }
}
function isSampled(sampleRate) {
  if (sampleRate === void 0) return false;
  return Math.random() < sampleRate;
}
function saveSession(session) {
  if (!hasSessionStorage()) return;
  try {
    WINDOW4.sessionStorage.setItem(REPLAY_SESSION_KEY, JSON.stringify(session));
  } catch {
  }
}
function makeSession2(session) {
  const now = Date.now();
  return {
    id: session.id || uuid4(),
    started: session.started || now,
    lastActivity: session.lastActivity || now,
    segmentId: session.segmentId || 0,
    sampled: session.sampled,
    previousSessionId: session.previousSessionId,
    dirty: session.dirty || false
  };
}
function getSessionSampleType(sessionSampleRate, allowBuffering) {
  return isSampled(sessionSampleRate) ? "session" : allowBuffering ? "buffer" : false;
}
function createSession({ sessionSampleRate, allowBuffering, stickySession = false }, { previousSessionId } = {}) {
  const session = makeSession2({
    sampled: getSessionSampleType(sessionSampleRate, allowBuffering),
    previousSessionId
  });
  if (stickySession) saveSession(session);
  return session;
}
function fetchSession() {
  if (!hasSessionStorage()) return null;
  try {
    const sessionStringFromStorage = WINDOW4.sessionStorage.getItem(REPLAY_SESSION_KEY);
    if (!sessionStringFromStorage) return null;
    const sessionObj = JSON.parse(sessionStringFromStorage);
    DEBUG_BUILD3 && debug2.infoTick("Loading existing session");
    return makeSession2(sessionObj);
  } catch {
    return null;
  }
}
function isExpired(initialTime, expiry, targetTime = +/* @__PURE__ */ new Date()) {
  if (initialTime === null || expiry === void 0 || expiry < 0) return true;
  if (expiry === 0) return false;
  return initialTime + expiry <= targetTime;
}
function isSessionExpired(session, { maxReplayDuration, sessionIdleExpire, targetTime = Date.now() }) {
  return isExpired(session.started, maxReplayDuration, targetTime) || isExpired(session.lastActivity, sessionIdleExpire, targetTime);
}
function shouldRefreshSession(session, { sessionIdleExpire, maxReplayDuration }) {
  if (!isSessionExpired(session, {
    sessionIdleExpire,
    maxReplayDuration
  })) return false;
  if (session.sampled === "buffer" && session.segmentId === 0) return false;
  return true;
}
function loadOrCreateSession({ sessionIdleExpire, maxReplayDuration, previousSessionId }, sessionOptions) {
  const existingSession = sessionOptions.stickySession && fetchSession();
  if (!existingSession) {
    DEBUG_BUILD3 && debug2.infoTick("Creating new session");
    return createSession(sessionOptions, { previousSessionId });
  }
  if (!shouldRefreshSession(existingSession, {
    sessionIdleExpire,
    maxReplayDuration
  })) return existingSession;
  DEBUG_BUILD3 && debug2.infoTick("Session in sessionStorage is expired, creating new one...");
  return createSession(sessionOptions, { previousSessionId: existingSession.id });
}
function isCustomEvent(event) {
  return event.type === EventType.Custom;
}
function addEventSync(replay, event, isCheckout) {
  if (!shouldAddEvent(replay, event)) return false;
  _addEvent(replay, event, isCheckout);
  return true;
}
function addEvent(replay, event, isCheckout) {
  if (!shouldAddEvent(replay, event)) return Promise.resolve(null);
  return _addEvent(replay, event, isCheckout);
}
async function _addEvent(replay, event, isCheckout) {
  const { eventBuffer } = replay;
  if (!eventBuffer || eventBuffer.waitForCheckout && !isCheckout) return null;
  const isBufferMode = replay.recordingMode === "buffer";
  try {
    if (isCheckout && isBufferMode) eventBuffer.clear();
    if (isCheckout) {
      eventBuffer.hasCheckout = true;
      eventBuffer.waitForCheckout = false;
    }
    const eventAfterPossibleCallback = maybeApplyCallback(event, replay.getOptions().beforeAddRecordingEvent);
    if (!eventAfterPossibleCallback) return;
    return await eventBuffer.addEvent(eventAfterPossibleCallback);
  } catch (error2) {
    if (!replay.isEnabled()) {
      replay.handleException(error2);
      return null;
    }
    const isExceeded = error2 && error2 instanceof EventBufferSizeExceededError;
    const reason = isExceeded ? "eventBufferOverflow" : "eventBufferError";
    const client = getClient();
    if (client) {
      const dropReason = isExceeded ? "buffer_overflow" : "internal_sdk_error";
      client.recordDroppedEvent(dropReason, "replay");
    }
    if (isExceeded && isBufferMode) {
      eventBuffer.clear();
      eventBuffer.waitForCheckout = true;
      return null;
    }
    replay.handleException(error2);
    await replay.stop({ reason });
  }
}
function shouldAddEvent(replay, event) {
  if (!replay.eventBuffer || replay.isPaused() || !replay.isEnabled()) return false;
  const timestampInMs = timestampToMs(event.timestamp);
  if (timestampInMs + replay.timeouts.sessionIdlePause < Date.now()) return false;
  if (timestampInMs > replay.getContext().initialTimestamp + replay.getOptions().maxReplayDuration) {
    DEBUG_BUILD3 && debug2.infoTick(`Skipping event with timestamp ${timestampInMs} because it is after maxReplayDuration`);
    return false;
  }
  return true;
}
function maybeApplyCallback(event, callback) {
  try {
    if (typeof callback === "function" && isCustomEvent(event)) return callback(event);
  } catch (error2) {
    DEBUG_BUILD3 && debug2.exception(error2, "An error occurred in the `beforeAddRecordingEvent` callback, skipping the event...");
    return null;
  }
  return event;
}
var MAX_CONTEXT_VALUES = 100;
function addSegmentDetailsToContext(replay, traceId, segmentName) {
  const replayContext = replay.getContext();
  if (traceId && replayContext.traceIds.size < MAX_CONTEXT_VALUES) replayContext.traceIds.add(traceId);
  if (segmentName && replayContext.segmentNames.size < MAX_CONTEXT_VALUES) replayContext.segmentNames.add(segmentName);
}
function handleProcessSegmentSpan(replay) {
  return (spanJSON) => {
    if (!replay.isEnabled()) return;
    addSegmentDetailsToContext(replay, spanJSON.trace_id, spanJSON.name || void 0);
  };
}
function isErrorEvent3(event) {
  return !event.type;
}
function isTransactionEvent2(event) {
  return event.type === "transaction";
}
function isReplayEvent(event) {
  return event.type === "replay_event";
}
function isFeedbackEvent(event) {
  return event.type === "feedback";
}
function handleAfterSendEvent(replay) {
  return (event, sendResponse) => {
    if (!replay.isEnabled() || !isErrorEvent3(event) && !isTransactionEvent2(event)) return;
    const statusCode = sendResponse.statusCode;
    if (!statusCode || statusCode < 200 || statusCode >= 300) return;
    if (isTransactionEvent2(event)) {
      handleTransactionEvent(replay, event);
      return;
    }
    handleErrorEvent(replay, event);
  };
}
function handleTransactionEvent(replay, event) {
  addSegmentDetailsToContext(replay, event.contexts?.trace?.trace_id, event.transaction);
}
function handleErrorEvent(replay, event) {
  const replayContext = replay.getContext();
  if (event.event_id && replayContext.errorIds.size < 100) replayContext.errorIds.add(event.event_id);
  if (replay.recordingMode !== "buffer" || !event.tags?.replayId) return;
  const { beforeErrorSampling } = replay.getOptions();
  if (typeof beforeErrorSampling === "function" && !beforeErrorSampling(event)) return;
  setTimeout2(async () => {
    try {
      await replay.sendBufferedReplayOrFlush();
    } catch (err) {
      replay.handleException(err);
    }
  });
}
function handleBeforeSendEvent(replay) {
  return (event) => {
    if (!replay.isEnabled() || !isErrorEvent3(event)) return;
    handleHydrationError(replay, event);
  };
}
function handleHydrationError(replay, event) {
  const exceptionValue = event.exception?.values?.[0]?.value;
  if (typeof exceptionValue !== "string") return;
  if (exceptionValue.match(/(reactjs\.org\/docs\/error-decoder\.html\?invariant=|react\.dev\/errors\/)(418|419|422|423|425)/) || exceptionValue.match(/(does not match server-rendered HTML|Hydration failed because)/i)) addBreadcrumbEvent(replay, createBreadcrumb({
    category: "replay.hydrate-error",
    data: { url: getLocationHref() }
  }));
}
function handleBreadcrumbs(replay) {
  const client = getClient();
  if (!client) return;
  client.on("beforeAddBreadcrumb", (breadcrumb) => beforeAddBreadcrumb(replay, breadcrumb));
}
function beforeAddBreadcrumb(replay, breadcrumb) {
  if (!replay.isEnabled() || !isBreadcrumbWithCategory(breadcrumb)) return;
  const result = normalizeBreadcrumb(breadcrumb);
  if (result) addBreadcrumbEvent(replay, result);
}
function normalizeBreadcrumb(breadcrumb) {
  if (!isBreadcrumbWithCategory(breadcrumb) || [
    "fetch",
    "xhr",
    "sentry.event",
    "sentry.transaction"
  ].includes(breadcrumb.category) || breadcrumb.category.startsWith("ui.")) return null;
  if (breadcrumb.category === "console") return normalizeConsoleBreadcrumb(breadcrumb);
  return createBreadcrumb(breadcrumb);
}
function normalizeConsoleBreadcrumb(breadcrumb) {
  const args = breadcrumb.data?.arguments;
  if (!Array.isArray(args) || args.length === 0) return createBreadcrumb(breadcrumb);
  let isTruncated = false;
  const normalizedArgs = args.map((arg) => {
    if (!arg) return arg;
    if (typeof arg === "string") {
      if (arg.length > 5e3) {
        isTruncated = true;
        return `${arg.slice(0, CONSOLE_ARG_MAX_SIZE)}\u2026`;
      }
      return arg;
    }
    if (typeof arg === "object") try {
      const normalizedArg = normalize(arg, 7);
      if (JSON.stringify(normalizedArg).length > 5e3) {
        isTruncated = true;
        return `${JSON.stringify(normalizedArg, null, 2).slice(0, CONSOLE_ARG_MAX_SIZE)}\u2026`;
      }
      return normalizedArg;
    } catch {
    }
    return arg;
  });
  return createBreadcrumb({
    ...breadcrumb,
    data: {
      ...breadcrumb.data,
      arguments: normalizedArgs,
      ...isTruncated ? { _meta: { warnings: ["CONSOLE_ARG_TRUNCATED"] } } : {}
    }
  });
}
function isBreadcrumbWithCategory(breadcrumb) {
  return !!breadcrumb.category;
}
function isRrwebError(event, hint) {
  if (event.type || !event.exception?.values?.length) return false;
  if (hint.originalException?.__rrweb__) return true;
  return false;
}
function resetReplayIdOnDynamicSamplingContext() {
  const dsc = getCurrentScope().getPropagationContext().dsc;
  if (dsc) delete dsc.replay_id;
  const activeSpan = getActiveSpan();
  if (activeSpan) {
    const dsc2 = getDynamicSamplingContextFromSpan(activeSpan);
    delete dsc2.replay_id;
  }
}
function setReplayIdOnDynamicSamplingContext(replayId) {
  const dsc = getCurrentScope().getPropagationContext().dsc;
  if (dsc) dsc.replay_id = replayId;
  const activeSpan = getActiveSpan();
  if (activeSpan) {
    const dsc2 = getDynamicSamplingContextFromSpan(activeSpan);
    dsc2.replay_id = replayId;
  }
}
function addFeedbackBreadcrumb(replay, event) {
  replay.triggerUserActivity();
  replay.addUpdate(() => {
    if (!event.timestamp) return true;
    replay.throttledAddEvent({
      type: EventType.Custom,
      timestamp: event.timestamp * 1e3,
      data: {
        tag: "breadcrumb",
        payload: {
          timestamp: event.timestamp,
          type: "default",
          category: "sentry.feedback",
          data: { feedbackId: event.event_id }
        }
      }
    });
    return false;
  });
}
function shouldSampleForBufferEvent(replay, event) {
  if (replay.recordingMode !== "buffer") return false;
  if (event.message === "Unable to send Replay") return false;
  if (!event.exception || event.type) return false;
  if (event.sdkProcessingMetadata?.hasDefaultSyntheticStacktrace) return false;
  return isSampled(replay.getOptions().errorSampleRate);
}
function handleGlobalEventListener(replay) {
  return Object.assign((event, hint) => {
    if (replay.session && shouldRefreshSession(replay.session, {
      maxReplayDuration: replay.getOptions().maxReplayDuration,
      sessionIdleExpire: replay.timeouts.sessionIdleExpire
    })) resetReplayIdOnDynamicSamplingContext();
    if (!replay.isEnabled() || replay.isPaused()) return event;
    if (isReplayEvent(event)) {
      delete event.breadcrumbs;
      return event;
    }
    if (!isErrorEvent3(event) && !isTransactionEvent2(event) && !isFeedbackEvent(event)) return event;
    if (!replay.checkAndHandleExpiredSession()) {
      resetReplayIdOnDynamicSamplingContext();
      return event;
    }
    if (isFeedbackEvent(event)) {
      const sessionId = replay.getSessionId();
      const feedbackReplayId = event.contexts.feedback.replay_id;
      if (feedbackReplayId && feedbackReplayId !== sessionId) return event;
      replay.flush();
      event.contexts.feedback.replay_id = sessionId;
      addFeedbackBreadcrumb(replay, event);
      return event;
    }
    if (isRrwebError(event, hint) && !replay.getOptions()._experiments.captureExceptions) {
      DEBUG_BUILD3 && debug2.log("Ignoring error from rrweb internals", event);
      return null;
    }
    const isErrorEventSampled = shouldSampleForBufferEvent(replay, event);
    if (isErrorEventSampled || replay.recordingMode === "session") event.tags = {
      ...event.tags,
      replayId: replay.getSessionId()
    };
    if (isErrorEventSampled && replay.recordingMode === "buffer" && replay.session?.sampled === "buffer") {
      const session = replay.session;
      session.dirty = true;
      if (replay.getOptions().stickySession) saveSession(session);
    }
    return event;
  }, { id: "Replay" });
}
function createPerformanceSpans(replay, entries) {
  return entries.map(({ type, start, end, name, data }) => {
    const response = replay.throttledAddEvent({
      type: EventType.Custom,
      timestamp: start,
      data: {
        tag: "performanceSpan",
        payload: {
          op: type,
          description: name,
          startTimestamp: start,
          endTimestamp: end,
          data
        }
      }
    });
    return typeof response === "string" ? Promise.resolve(null) : response;
  });
}
function handleHistory(handlerData) {
  const { from, to } = handlerData;
  const now = Date.now() / 1e3;
  return {
    type: "navigation.push",
    start: now,
    end: now,
    name: to,
    data: { previous: from }
  };
}
function handleHistorySpanListener(replay) {
  return (handlerData) => {
    if (!replay.isEnabled()) return;
    const result = handleHistory(handlerData);
    if (result === null) return;
    replay.getContext().urls.push(result.name);
    replay.triggerUserActivity();
    replay.addUpdate(() => {
      createPerformanceSpans(replay, [result]);
      return false;
    });
  };
}
function shouldFilterRequest(replay, url) {
  if (DEBUG_BUILD3 && replay.getOptions()._experiments.traceInternals) return false;
  return isSentryRequestUrl(url, getClient());
}
function addNetworkBreadcrumb(replay, result) {
  if (!replay.isEnabled()) return;
  if (result === null) return;
  if (shouldFilterRequest(replay, result.name)) return;
  replay.addUpdate(() => {
    createPerformanceSpans(replay, [result]);
    return true;
  });
}
function getBodySize(body) {
  if (!body) return;
  const textEncoder = new TextEncoder();
  try {
    if (typeof body === "string") return textEncoder.encode(body).length;
    if (body instanceof URLSearchParams) return textEncoder.encode(body.toString()).length;
    if (body instanceof FormData) {
      const formDataStr = serializeFormData(body);
      return textEncoder.encode(formDataStr).length;
    }
    if (body instanceof Blob) return body.size;
    if (body instanceof ArrayBuffer) return body.byteLength;
  } catch {
  }
}
function parseContentLengthHeader(header) {
  if (!header) return;
  const size = parseInt(header, 10);
  return isNaN(size) ? void 0 : size;
}
function mergeWarning(info, warning) {
  if (!info) return {
    headers: {},
    size: void 0,
    _meta: { warnings: [warning] }
  };
  const newMeta = { ...info._meta };
  newMeta.warnings = [...newMeta.warnings || [], warning];
  info._meta = newMeta;
  return info;
}
function makeNetworkReplayBreadcrumb(type, data) {
  if (!data) return null;
  const { startTimestamp, endTimestamp, url, method, statusCode, request, response } = data;
  return {
    type,
    start: startTimestamp / 1e3,
    end: endTimestamp / 1e3,
    name: url,
    data: {
      method,
      statusCode,
      request,
      response
    }
  };
}
function buildSkippedNetworkRequestOrResponse(bodySize) {
  return {
    headers: {},
    size: bodySize,
    _meta: { warnings: ["URL_SKIPPED"] }
  };
}
function buildNetworkRequestOrResponse(headers, bodySize, body) {
  if (!bodySize && Object.keys(headers).length === 0) return;
  if (!bodySize) return { headers };
  if (!body) return {
    headers,
    size: bodySize
  };
  const info = {
    headers,
    size: bodySize
  };
  const { body: normalizedBody, warnings } = normalizeNetworkBody(body);
  info.body = normalizedBody;
  if (warnings?.length) info._meta = { warnings };
  return info;
}
function getAllowedHeaders(headers, allowedHeaders) {
  return Object.entries(headers).reduce((filteredHeaders, [key, value]) => {
    const normalizedKey = key.toLowerCase();
    if (allowedHeaders.includes(normalizedKey) && headers[key]) filteredHeaders[normalizedKey] = value;
    return filteredHeaders;
  }, {});
}
function normalizeNetworkBody(body) {
  if (!body || typeof body !== "string") return { body };
  const exceedsSizeLimit = body.length > NETWORK_BODY_MAX_SIZE;
  const isProbablyJson = _strIsProbablyJson(body);
  if (exceedsSizeLimit) {
    const truncatedBody = body.slice(0, NETWORK_BODY_MAX_SIZE);
    if (isProbablyJson) return {
      body: truncatedBody,
      warnings: ["MAYBE_JSON_TRUNCATED"]
    };
    return {
      body: `${truncatedBody}\u2026`,
      warnings: ["TEXT_TRUNCATED"]
    };
  }
  if (isProbablyJson) try {
    return { body: JSON.parse(body) };
  } catch {
  }
  return { body };
}
function _strIsProbablyJson(str) {
  const first = str[0];
  const last = str[str.length - 1];
  return first === "[" && last === "]" || first === "{" && last === "}";
}
function urlMatches(url, urls) {
  const fullUrl = getFullUrl(url);
  return stringMatchesSomePattern(fullUrl, urls);
}
function getFullUrl(url, baseURI = WINDOW4.document.baseURI) {
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith(WINDOW4.location.origin)) return url;
  const fixedUrl = new URL(url, baseURI);
  if (fixedUrl.origin !== new URL(baseURI).origin) return url;
  const fullUrl = fixedUrl.href;
  if (!url.endsWith("/") && fullUrl.endsWith("/")) return fullUrl.slice(0, -1);
  return fullUrl;
}
async function captureFetchBreadcrumbToReplay(breadcrumb, hint, options) {
  try {
    const result = makeNetworkReplayBreadcrumb("resource.fetch", await _prepareFetchData(breadcrumb, hint, options));
    addNetworkBreadcrumb(options.replay, result);
  } catch (error2) {
    DEBUG_BUILD3 && debug2.exception(error2, "Failed to capture fetch breadcrumb");
  }
}
function enrichFetchBreadcrumb(breadcrumb, hint) {
  const { input, response } = hint;
  const reqSize = getBodySize(input ? getFetchRequestArgBody(input) : void 0);
  const resSize = response ? parseContentLengthHeader(response.headers.get("content-length")) : void 0;
  if (reqSize !== void 0) breadcrumb.data.request_body_size = reqSize;
  if (resSize !== void 0) breadcrumb.data.response_body_size = resSize;
}
async function _prepareFetchData(breadcrumb, hint, options) {
  const now = Date.now();
  const { startTimestamp = now, endTimestamp = now } = hint;
  const { url, method, status_code: statusCode = 0, request_body_size: requestBodySize, response_body_size: responseBodySize } = breadcrumb.data;
  const captureDetails = urlMatches(url, options.networkDetailAllowUrls) && !urlMatches(url, options.networkDetailDenyUrls);
  return {
    startTimestamp,
    endTimestamp,
    url,
    method,
    statusCode,
    request: captureDetails ? _getRequestInfo(options, hint.input, requestBodySize) : buildSkippedNetworkRequestOrResponse(requestBodySize),
    response: await _getResponseInfo(captureDetails, options, hint.response, responseBodySize)
  };
}
function _getRequestInfo({ networkCaptureBodies, networkRequestHeaders }, input, requestBodySize) {
  const headers = input ? getRequestHeaders(input, networkRequestHeaders) : {};
  if (!networkCaptureBodies) return buildNetworkRequestOrResponse(headers, requestBodySize, void 0);
  const requestBody = getFetchRequestArgBody(input);
  const [bodyStr, warning] = getBodyString(requestBody, debug2);
  const data = buildNetworkRequestOrResponse(headers, requestBodySize, bodyStr);
  if (warning) return mergeWarning(data, warning);
  return data;
}
async function _getResponseInfo(captureDetails, { networkCaptureBodies, networkResponseHeaders }, response, responseBodySize) {
  if (!captureDetails && responseBodySize !== void 0) return buildSkippedNetworkRequestOrResponse(responseBodySize);
  const headers = response ? getAllHeaders(response.headers, networkResponseHeaders) : {};
  if (!response || !networkCaptureBodies && responseBodySize !== void 0) return buildNetworkRequestOrResponse(headers, responseBodySize, void 0);
  const [bodyText, warning] = await _parseFetchResponseBody(response);
  const result = getResponseData(bodyText, {
    networkCaptureBodies,
    responseBodySize,
    captureDetails,
    headers
  });
  if (warning) return mergeWarning(result, warning);
  return result;
}
function getResponseData(bodyText, { networkCaptureBodies, responseBodySize, captureDetails, headers }) {
  try {
    const size = bodyText?.length && responseBodySize === void 0 ? getBodySize(bodyText) : responseBodySize;
    if (!captureDetails) return buildSkippedNetworkRequestOrResponse(size);
    if (networkCaptureBodies) return buildNetworkRequestOrResponse(headers, size, bodyText);
    return buildNetworkRequestOrResponse(headers, size, void 0);
  } catch (error2) {
    DEBUG_BUILD3 && debug2.exception(error2, "Failed to serialize response body");
    return buildNetworkRequestOrResponse(headers, responseBodySize, void 0);
  }
}
async function _parseFetchResponseBody(response) {
  const res = _tryCloneResponse(response);
  if (!res) return [void 0, "BODY_PARSE_ERROR"];
  try {
    return [await _tryGetResponseText(res)];
  } catch (error2) {
    if (error2 instanceof Error && error2.message.indexOf("Timeout") > -1) {
      DEBUG_BUILD3 && debug2.warn("Parsing text body from response timed out");
      return [void 0, "BODY_PARSE_TIMEOUT"];
    }
    DEBUG_BUILD3 && debug2.exception(error2, "Failed to get text body from response");
    return [void 0, "BODY_PARSE_ERROR"];
  }
}
function getAllHeaders(headers, allowedHeaders) {
  const allHeaders = {};
  allowedHeaders.forEach((header) => {
    if (headers.get(header)) allHeaders[header] = headers.get(header);
  });
  return allHeaders;
}
function getRequestHeaders(fetchArgs, allowedHeaders) {
  if (fetchArgs.length === 1 && typeof fetchArgs[0] !== "string") return getHeadersFromOptions(fetchArgs[0], allowedHeaders);
  if (fetchArgs.length === 2) return getHeadersFromOptions(fetchArgs[1], allowedHeaders);
  return {};
}
function getHeadersFromOptions(input, allowedHeaders) {
  if (!input) return {};
  const headers = input.headers;
  if (!headers) return {};
  if (headers instanceof Headers) return getAllHeaders(headers, allowedHeaders);
  if (Array.isArray(headers)) return {};
  return getAllowedHeaders(headers, allowedHeaders);
}
function _tryCloneResponse(response) {
  try {
    return response.clone();
  } catch (error2) {
    DEBUG_BUILD3 && debug2.exception(error2, "Failed to clone response body");
  }
}
function _tryGetResponseText(response) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout2(() => reject(/* @__PURE__ */ new Error("Timeout while trying to read response body")), 500);
    _getResponseText(response).then((txt) => resolve(txt), (reason) => reject(reason)).finally(() => clearTimeout(timeout));
  });
}
async function _getResponseText(response) {
  return response.text();
}
async function captureXhrBreadcrumbToReplay(breadcrumb, hint, options) {
  try {
    const result = makeNetworkReplayBreadcrumb("resource.xhr", _prepareXhrData(breadcrumb, hint, options));
    addNetworkBreadcrumb(options.replay, result);
  } catch (error2) {
    DEBUG_BUILD3 && debug2.exception(error2, "Failed to capture xhr breadcrumb");
  }
}
function enrichXhrBreadcrumb(breadcrumb, hint) {
  const { xhr, input } = hint;
  if (!xhr) return;
  const reqSize = getBodySize(input);
  const resSize = xhr.getResponseHeader("content-length") ? parseContentLengthHeader(xhr.getResponseHeader("content-length")) : _getBodySize(xhr.response, xhr.responseType);
  if (reqSize !== void 0) breadcrumb.data.request_body_size = reqSize;
  if (resSize !== void 0) breadcrumb.data.response_body_size = resSize;
}
function _prepareXhrData(breadcrumb, hint, options) {
  const now = Date.now();
  const { startTimestamp = now, endTimestamp = now, input, xhr } = hint;
  const { url, method, status_code: statusCode = 0, request_body_size: requestBodySize, response_body_size: responseBodySize } = breadcrumb.data;
  if (!url) return null;
  if (!xhr || !urlMatches(url, options.networkDetailAllowUrls) || urlMatches(url, options.networkDetailDenyUrls)) return {
    startTimestamp,
    endTimestamp,
    url,
    method,
    statusCode,
    request: buildSkippedNetworkRequestOrResponse(requestBodySize),
    response: buildSkippedNetworkRequestOrResponse(responseBodySize)
  };
  const xhrInfo = xhr[SENTRY_XHR_DATA_KEY];
  const networkRequestHeaders = xhrInfo ? getAllowedHeaders(xhrInfo.request_headers, options.networkRequestHeaders) : {};
  const networkResponseHeaders = getAllowedHeaders(parseXhrResponseHeaders(xhr), options.networkResponseHeaders);
  const [requestBody, requestWarning] = options.networkCaptureBodies ? getBodyString(input, debug2) : [void 0];
  const [responseBody, responseWarning] = options.networkCaptureBodies ? _getXhrResponseBody(xhr) : [void 0];
  const request = buildNetworkRequestOrResponse(networkRequestHeaders, requestBodySize, requestBody);
  const response = buildNetworkRequestOrResponse(networkResponseHeaders, responseBodySize, responseBody);
  return {
    startTimestamp,
    endTimestamp,
    url,
    method,
    statusCode,
    request: requestWarning ? mergeWarning(request, requestWarning) : request,
    response: responseWarning ? mergeWarning(response, responseWarning) : response
  };
}
function _getXhrResponseBody(xhr) {
  const errors = [];
  try {
    return [xhr.responseText];
  } catch (e3) {
    errors.push(e3);
  }
  try {
    return _parseXhrResponse(xhr.response, xhr.responseType);
  } catch (e3) {
    errors.push(e3);
  }
  DEBUG_BUILD3 && debug2.warn("Failed to get xhr response body", ...errors);
  return [void 0];
}
function _parseXhrResponse(body, responseType) {
  try {
    if (typeof body === "string") return [body];
    if (body instanceof Document) return [body.body.outerHTML];
    if (responseType === "json" && isObjectLike(body)) return [JSON.stringify(body)];
    if (!body) return [void 0];
  } catch (error2) {
    DEBUG_BUILD3 && debug2.exception(error2, "Failed to serialize body", body);
    return [void 0, "BODY_PARSE_ERROR"];
  }
  DEBUG_BUILD3 && debug2.log("Skipping network body because of body type", body);
  return [void 0, "UNPARSEABLE_BODY_TYPE"];
}
function _getBodySize(body, responseType) {
  try {
    return getBodySize(responseType === "json" && isObjectLike(body) ? JSON.stringify(body) : body);
  } catch {
    return;
  }
}
function handleNetworkBreadcrumbs(replay) {
  const client = getClient();
  try {
    const { networkDetailAllowUrls, networkDetailDenyUrls, networkCaptureBodies, networkRequestHeaders, networkResponseHeaders } = replay.getOptions();
    const options = {
      replay,
      networkDetailAllowUrls,
      networkDetailDenyUrls,
      networkCaptureBodies,
      networkRequestHeaders,
      networkResponseHeaders
    };
    if (client) client.on("beforeAddBreadcrumb", (breadcrumb, hint) => beforeAddNetworkBreadcrumb(options, breadcrumb, hint));
  } catch {
  }
}
function beforeAddNetworkBreadcrumb(options, breadcrumb, hint) {
  if (!breadcrumb.data) return;
  try {
    if (_isXhrBreadcrumb(breadcrumb) && _isXhrHint(hint)) {
      enrichXhrBreadcrumb(breadcrumb, hint);
      captureXhrBreadcrumbToReplay(breadcrumb, hint, options);
    }
    if (_isFetchBreadcrumb(breadcrumb) && _isFetchHint(hint)) {
      enrichFetchBreadcrumb(breadcrumb, hint);
      captureFetchBreadcrumbToReplay(breadcrumb, hint, options);
    }
  } catch (e3) {
    DEBUG_BUILD3 && debug2.exception(e3, "Error when enriching network breadcrumb");
  }
}
function _isXhrBreadcrumb(breadcrumb) {
  return breadcrumb.category === "xhr";
}
function _isFetchBreadcrumb(breadcrumb) {
  return breadcrumb.category === "fetch";
}
function _isXhrHint(hint) {
  return hint?.xhr;
}
function _isFetchHint(hint) {
  return hint?.input !== void 0;
}
function addGlobalListeners(replay) {
  const client = getClient();
  addClickKeypressInstrumentationHandler(handleDomListener(replay));
  addHistoryInstrumentationHandler(handleHistorySpanListener(replay));
  handleBreadcrumbs(replay);
  handleNetworkBreadcrumbs(replay);
  const eventProcessor = handleGlobalEventListener(replay);
  addEventProcessor(eventProcessor);
  if (client) {
    client.on("beforeSendEvent", handleBeforeSendEvent(replay));
    client.on("afterSendEvent", handleAfterSendEvent(replay));
    client.on("createDsc", (dsc) => {
      const replayId = replay.getSessionId();
      if (replayId && replay.isEnabled() && replay.recordingMode === "session") {
        if (replay.checkAndHandleExpiredSession()) dsc.replay_id = replayId;
      }
    });
    client.on("processSegmentSpan", handleProcessSegmentSpan(replay));
    client.on("spanStart", (span) => {
      replay.lastActiveSpan = span;
    });
    client.on("spanEnd", (span) => {
      replay.lastActiveSpan = span;
    });
    let replayIdOnFeedbackOpen;
    client.on("beforeSendFeedback", async (feedbackEvent, options) => {
      const feedbackContext = feedbackEvent.contexts?.feedback;
      if (!options?.includeReplay || !feedbackContext) return;
      if (feedbackContext.source === "widget" && replayIdOnFeedbackOpen) {
        feedbackContext.replay_id = replayIdOnFeedbackOpen;
        replayIdOnFeedbackOpen = void 0;
        return;
      }
      const replayId = replay.getSessionId();
      if (replay.isEnabled() && replayId) {
        if (feedbackContext.source === "api") await replay.sendBufferedReplayOrFlush();
        feedbackContext.replay_id = replayId;
      }
    });
    client.on("openFeedbackWidget", async () => {
      replayIdOnFeedbackOpen = void 0;
      addBreadcrumbEvent(replay, createBreadcrumb({ category: "sentry.feedback.open" }));
      await replay.sendBufferedReplayOrFlush();
      replayIdOnFeedbackOpen = replay.isEnabled() ? replay.getSessionId() : void 0;
    });
  }
}
async function addMemoryEntry(replay) {
  try {
    return await Promise.all(createPerformanceSpans(replay, [createMemoryEntry(WINDOW4.performance.memory)]));
  } catch {
    return [];
  }
}
function createMemoryEntry(memoryEntry) {
  const { jsHeapSizeLimit, totalJSHeapSize, usedJSHeapSize } = memoryEntry;
  const time = Date.now() / 1e3;
  return {
    type: "memory",
    name: "memory",
    start: time,
    end: time,
    data: { memory: {
      jsHeapSizeLimit,
      totalJSHeapSize,
      usedJSHeapSize
    } }
  };
}
function debounce2(func, wait, options) {
  return debounce(func, wait, {
    ...options,
    setTimeoutImpl: setTimeout2
  });
}
var NAVIGATOR = GLOBAL_OBJ.navigator;
function getRecordingSamplingOptions() {
  if (/iPhone|iPad|iPod/i.test(NAVIGATOR?.userAgent ?? "") || /Macintosh/i.test(NAVIGATOR?.userAgent ?? "") && NAVIGATOR?.maxTouchPoints && NAVIGATOR?.maxTouchPoints > 1) return { sampling: { mousemove: false } };
  return {};
}
function getHandleRecordingEmit(replay) {
  let hadFirstEvent = false;
  return (event, _isCheckout) => {
    try {
      if (!replay.checkAndHandleExpiredSession()) {
        DEBUG_BUILD3 && debug2.warn("Received replay event after session expired.");
        return;
      }
      const isCheckout = _isCheckout || !hadFirstEvent;
      hadFirstEvent = true;
      syncMirrorAttributesFromMutationEvent(event);
      if (replay.clickDetector) updateClickDetectorForRecordingEvent(replay.clickDetector, event);
      replay.addUpdate(() => {
        if (replay.recordingMode === "buffer" && isCheckout) replay.setInitialState();
        if (!addEventSync(replay, event, isCheckout)) return true;
        if (!isCheckout) return false;
        const session = replay.session;
        addSettingsEvent(replay, isCheckout);
        if (replay.recordingMode === "buffer" && session && replay.eventBuffer && !session.dirty) {
          const earliestEvent = replay.eventBuffer.getEarliestTimestamp();
          if (earliestEvent) {
            DEBUG_BUILD3 && debug2.log(`Updating session start time to earliest event in buffer to ${new Date(earliestEvent)}`);
            session.started = earliestEvent;
            if (replay.getOptions().stickySession) saveSession(session);
          }
        }
        if (session?.previousSessionId) return true;
        if (replay.recordingMode === "session") replay.flush();
        return true;
      });
    } catch (error2) {
      replay.handleException(error2);
    }
  };
}
function syncMirrorAttributesFromMutationEvent(event) {
  const data = event.data;
  if (event.type !== EventType.IncrementalSnapshot || !data || typeof data !== "object" || !("source" in data) || data.source !== IncrementalSource.Mutation || !("attributes" in data) || !Array.isArray(data.attributes)) return;
  for (const mutation of data.attributes) {
    const node = record.mirror.getNode(mutation.id);
    const meta = node && record.mirror.getMeta(node);
    if (!node || meta?.type !== NodeType.Element) continue;
    const attributes = { ...meta.attributes };
    let changed = false;
    for (const [attributeName, value] of Object.entries(mutation.attributes)) {
      if (!BREADCRUMB_RELEVANT_ATTRIBUTES.has(attributeName)) continue;
      if (value === null) delete attributes[attributeName];
      else attributes[attributeName] = value;
      changed = true;
    }
    if (changed) record.mirror.add(node, {
      ...meta,
      attributes
    });
  }
}
function createOptionsEvent(replay) {
  const options = replay.getOptions();
  return {
    type: EventType.Custom,
    timestamp: Date.now(),
    data: {
      tag: "options",
      payload: {
        shouldRecordCanvas: replay.isRecordingCanvas(),
        sessionSampleRate: options.sessionSampleRate,
        errorSampleRate: options.errorSampleRate,
        useCompressionOption: options.useCompression,
        blockAllMedia: options.blockAllMedia,
        maskAllText: options.maskAllText,
        maskAllInputs: options.maskAllInputs,
        useCompression: replay.eventBuffer ? replay.eventBuffer.type === "worker" : false,
        networkDetailHasUrls: options.networkDetailAllowUrls.length > 0,
        networkCaptureBodies: options.networkCaptureBodies,
        networkRequestHasHeaders: options.networkRequestHeaders.length > 0,
        networkResponseHasHeaders: options.networkResponseHeaders.length > 0
      }
    }
  };
}
function addSettingsEvent(replay, isCheckout) {
  if (!isCheckout || replay.session?.segmentId !== 0) return;
  addEventSync(replay, createOptionsEvent(replay), false);
}
function closestElementOfNode(node) {
  if (!node) return null;
  try {
    return node.nodeType === node.ELEMENT_NODE ? node : node.parentElement;
  } catch {
    return null;
  }
}
function createReplayEnvelope(replayEvent, recordingData, dsn, tunnel) {
  return createEnvelope(createEventEnvelopeHeaders(replayEvent, getSdkMetadataForEnvelopeHeader(replayEvent), tunnel, dsn), [[{ type: "replay_event" }, replayEvent], [{
    type: "replay_recording",
    length: typeof recordingData === "string" ? new TextEncoder().encode(recordingData).length : recordingData.length
  }, recordingData]]);
}
function prepareRecordingData({ recordingData, headers }) {
  let payloadWithSequence;
  const replayHeaders = `${JSON.stringify(headers)}
`;
  if (typeof recordingData === "string") payloadWithSequence = `${replayHeaders}${recordingData}`;
  else {
    const sequence = new TextEncoder().encode(replayHeaders);
    payloadWithSequence = new Uint8Array(sequence.length + recordingData.length);
    payloadWithSequence.set(sequence);
    payloadWithSequence.set(recordingData, sequence.length);
  }
  return payloadWithSequence;
}
async function prepareReplayEvent({ client, scope, replayId: event_id, event }) {
  const eventHint = {
    event_id,
    integrations: typeof client["_integrations"] === "object" && client["_integrations"] !== null && !Array.isArray(client["_integrations"]) ? Object.keys(client["_integrations"]) : void 0
  };
  client.emit("preprocessEvent", event, eventHint);
  const preparedEvent = await prepareEvent(client.getOptions(), event, eventHint, scope, client, getIsolationScope());
  if (!preparedEvent) return null;
  client.emit("postprocessEvent", preparedEvent, eventHint);
  preparedEvent.platform = preparedEvent.platform || "javascript";
  const { name, version, settings } = client.getSdkMetadata()?.sdk || {};
  preparedEvent.sdk = {
    ...preparedEvent.sdk,
    name: name || "sentry.javascript.unknown",
    version: version || "0.0.0",
    settings
  };
  return preparedEvent;
}
async function sendReplayRequest({ recordingData, replayId, segmentId: segment_id, eventContext, timestamp, session }) {
  const preparedRecordingData = prepareRecordingData({
    recordingData,
    headers: { segment_id }
  });
  const { urls, errorIds, traceIds, segmentNames, initialTimestamp } = eventContext;
  const client = getClient();
  const scope = getCurrentScope();
  const transport = client?.getTransport();
  const dsn = client?.getDsn();
  if (!client || !transport || !dsn || !session.sampled) return Promise.resolve({});
  const replayEvent = await prepareReplayEvent({
    scope,
    client,
    replayId,
    event: {
      type: REPLAY_EVENT_NAME,
      replay_start_timestamp: initialTimestamp / 1e3,
      timestamp: timestamp / 1e3,
      error_ids: errorIds,
      trace_ids: traceIds,
      segment_names: segmentNames,
      urls,
      replay_id: replayId,
      segment_id,
      replay_type: session.sampled
    }
  });
  if (!replayEvent) {
    DEBUG_BUILD3 && debug2.log("An event processor returned `null`, will not send event.");
    return Promise.resolve({});
  }
  delete replayEvent.sdkProcessingMetadata;
  const envelope = createReplayEnvelope(replayEvent, preparedRecordingData, dsn, client.getOptions().tunnel);
  let response;
  try {
    response = await transport.send(envelope);
  } catch (err) {
    const error2 = /* @__PURE__ */ new Error(UNABLE_TO_SEND_REPLAY);
    try {
      error2.cause = err;
    } catch {
    }
    throw error2;
  }
  const rateLimits = updateRateLimits({}, response);
  if (isRateLimited(rateLimits, "replay")) throw new RateLimitError(rateLimits);
  if (typeof response.statusCode === "number" && (response.statusCode < 200 || response.statusCode >= 300)) throw new TransportStatusCodeError(response.statusCode);
  return response;
}
var TransportStatusCodeError = class extends Error {
  constructor(statusCode) {
    super(`Transport returned status code ${statusCode}`);
  }
};
var RateLimitError = class extends Error {
  constructor(rateLimits) {
    super("Rate limit hit");
    this.rateLimits = rateLimits;
  }
};
var ReplayDurationLimitError = class extends Error {
  constructor() {
    super("Session is too long, not sending replay");
  }
};
async function sendReplay(replayData, retryConfig = {
  count: 0,
  interval: RETRY_BASE_INTERVAL
}) {
  const { recordingData, onError } = replayData;
  if (!recordingData.length) return;
  try {
    await sendReplayRequest(replayData);
    return true;
  } catch (err) {
    if (err instanceof TransportStatusCodeError || err instanceof RateLimitError) throw err;
    setContext("Replays", { _retryCount: retryConfig.count });
    if (onError) onError(err);
    if (retryConfig.count >= 3) {
      const error2 = /* @__PURE__ */ new Error(`${UNABLE_TO_SEND_REPLAY} - max retries exceeded`);
      try {
        error2.cause = err;
      } catch {
      }
      throw error2;
    }
    retryConfig.interval *= ++retryConfig.count;
    return new Promise((resolve, reject) => {
      setTimeout2(async () => {
        try {
          await sendReplay(replayData, retryConfig);
          resolve(true);
        } catch (err2) {
          reject(err2);
        }
      }, retryConfig.interval);
    });
  }
}
var THROTTLED = "__THROTTLED";
var SKIPPED = "__SKIPPED";
function throttle(fn, maxCount, durationSeconds) {
  const counter = /* @__PURE__ */ new Map();
  const _cleanup = (now) => {
    const threshold = now - durationSeconds;
    counter.forEach((_value, key) => {
      if (key < threshold) counter.delete(key);
    });
  };
  const _getTotalCount = () => {
    return [...counter.values()].reduce((a2, b3) => a2 + b3, 0);
  };
  let isThrottled = false;
  return (...rest) => {
    const now = Math.floor(Date.now() / 1e3);
    _cleanup(now);
    if (_getTotalCount() >= maxCount) {
      const wasThrottled = isThrottled;
      isThrottled = true;
      return wasThrottled ? SKIPPED : THROTTLED;
    }
    isThrottled = false;
    const count = counter.get(now) || 0;
    counter.set(now, count + 1);
    return fn(...rest);
  };
}
var ReplayContainer = class {
  constructor({ options, recordingOptions }) {
    this.eventBuffer = null;
    this.performanceEntries = [];
    this.replayPerformanceEntries = [];
    this.recordingMode = "session";
    this.timeouts = {
      sessionIdlePause: SESSION_IDLE_PAUSE_DURATION,
      sessionIdleExpire: SESSION_IDLE_EXPIRE_DURATION
    };
    this._lastActivity = Date.now();
    this._isEnabled = false;
    this._isPaused = false;
    this._requiresManualStart = false;
    this._hasInitializedCoreListeners = false;
    this._context = {
      errorIds: /* @__PURE__ */ new Set(),
      traceIds: /* @__PURE__ */ new Set(),
      segmentNames: /* @__PURE__ */ new Set(),
      urls: [],
      initialTimestamp: Date.now(),
      initialUrl: ""
    };
    this._recordingOptions = recordingOptions;
    this._options = options;
    this._debouncedFlush = debounce2(() => this._flush(), this._options.flushMinDelay, { maxWait: this._options.flushMaxDelay });
    this._throttledAddEvent = throttle((event, isCheckout) => addEvent(this, event, isCheckout), 300, 5);
    const { slowClickTimeout, slowClickIgnoreSelectors } = this.getOptions();
    const slowClickConfig = slowClickTimeout ? {
      threshold: Math.min(SLOW_CLICK_THRESHOLD, slowClickTimeout),
      timeout: slowClickTimeout,
      scrollTimeout: 300,
      ignoreSelector: slowClickIgnoreSelectors ? slowClickIgnoreSelectors.join(",") : ""
    } : void 0;
    if (slowClickConfig) this.clickDetector = new ClickDetector(this, slowClickConfig);
    if (DEBUG_BUILD3) {
      const experiments = options._experiments;
      debug2.setConfig({
        captureExceptions: !!experiments.captureExceptions,
        traceInternals: !!experiments.traceInternals
      });
    }
    this._handleVisibilityChange = () => {
      if (WINDOW4.document.visibilityState === "visible") this._doChangeToForegroundTasks();
      else this._doChangeToBackgroundTasks();
    };
    this._handleWindowBlur = () => {
      const breadcrumb = createBreadcrumb({ category: "ui.blur" });
      this._doChangeToBackgroundTasks(breadcrumb);
    };
    this._handleWindowFocus = () => {
      const breadcrumb = createBreadcrumb({ category: "ui.focus" });
      this._doChangeToForegroundTasks(breadcrumb);
    };
    this._handleKeyboardEvent = (event) => {
      handleKeyboardEvent(this, event);
    };
  }
  /** Get the event context. */
  getContext() {
    return this._context;
  }
  /** If recording is currently enabled. */
  isEnabled() {
    return this._isEnabled;
  }
  /** If recording is currently paused. */
  isPaused() {
    return this._isPaused;
  }
  /**
  * Determine if canvas recording is enabled
  */
  isRecordingCanvas() {
    return Boolean(this._canvas);
  }
  /** Get the replay integration options. */
  getOptions() {
    return this._options;
  }
  getMaskAttributeFn() {
    return this._recordingOptions.maskAttributeFn;
  }
  /** A wrapper to conditionally capture exceptions. */
  handleException(error2) {
    DEBUG_BUILD3 && debug2.exception(error2);
    if (this._options.onError) this._options.onError(error2);
  }
  /**
  * Initializes the plugin based on sampling configuration. Should not be
  * called outside of constructor.
  */
  initializeSampling(previousSessionId) {
    const { errorSampleRate, sessionSampleRate } = this._options;
    const requiresManualStart = errorSampleRate <= 0 && sessionSampleRate <= 0;
    this._requiresManualStart = requiresManualStart;
    if (requiresManualStart) return;
    this._initializeSessionForSampling(previousSessionId);
    if (!this.session) {
      DEBUG_BUILD3 && debug2.exception(/* @__PURE__ */ new Error("Unable to initialize and create session"));
      return;
    }
    if (this.session.sampled === false) return;
    this.recordingMode = this.session.sampled === "buffer" && this.session.segmentId === 0 ? "buffer" : "session";
    DEBUG_BUILD3 && debug2.infoTick(`Starting replay in ${this.recordingMode} mode`);
    this._initializeRecording();
  }
  /**
  * Start a replay regardless of sampling rate. Calling this will always
  * create a new session. Will log a message if replay is already in progress.
  *
  * Creates or loads a session, attaches listeners to varying events (DOM,
  * _performanceObserver, Recording, Sentry SDK, etc)
  */
  start() {
    if (this._isEnabled && this.recordingMode === "session") {
      DEBUG_BUILD3 && debug2.log("Recording is already in progress");
      return;
    }
    if (this._isEnabled && this.recordingMode === "buffer") {
      DEBUG_BUILD3 && debug2.log("Buffering is in progress, call `flush()` to save the replay");
      return;
    }
    DEBUG_BUILD3 && debug2.infoTick("Starting replay in session mode");
    this._updateUserActivity();
    const session = loadOrCreateSession({
      maxReplayDuration: this._options.maxReplayDuration,
      sessionIdleExpire: this.timeouts.sessionIdleExpire
    }, {
      stickySession: this._options.stickySession,
      sessionSampleRate: 1,
      allowBuffering: false
    });
    this.session = session;
    this.recordingMode = "session";
    this._initializeRecording();
  }
  /**
  * Start replay buffering. Buffers until `flush()` is called or, if
  * `replaysOnErrorSampleRate` > 0, an error occurs.
  */
  startBuffering() {
    if (this._isEnabled) {
      DEBUG_BUILD3 && debug2.log("Buffering is in progress, call `flush()` to save the replay");
      return;
    }
    DEBUG_BUILD3 && debug2.infoTick("Starting replay in buffer mode");
    const session = loadOrCreateSession({
      sessionIdleExpire: this.timeouts.sessionIdleExpire,
      maxReplayDuration: this._options.maxReplayDuration
    }, {
      stickySession: this._options.stickySession,
      sessionSampleRate: 0,
      allowBuffering: true
    });
    this.session = session;
    this.recordingMode = "buffer";
    this._initializeRecording();
  }
  /**
  * Start recording.
  *
  * Note that this will cause a new DOM checkout
  */
  startRecording() {
    try {
      const canvasOptions = this._canvas;
      this._stopRecording = record({
        ...this._recordingOptions,
        ...this.recordingMode === "buffer" ? { checkoutEveryNms: BUFFER_CHECKOUT_TIME } : this._options._experiments.continuousCheckout && { checkoutEveryNms: Math.max(36e4, this._options._experiments.continuousCheckout) },
        emit: getHandleRecordingEmit(this),
        ...getRecordingSamplingOptions(),
        onMutation: this._onMutationHandler.bind(this),
        ...canvasOptions ? {
          recordCanvas: canvasOptions.recordCanvas,
          getCanvasManager: canvasOptions.getCanvasManager,
          sampling: canvasOptions.sampling,
          dataURLOptions: canvasOptions.dataURLOptions
        } : {}
      });
    } catch (err) {
      this.handleException(err);
    }
  }
  /**
  * Stops the recording, if it was running.
  *
  * Returns true if it was previously stopped, or is now stopped,
  * otherwise false.
  */
  stopRecording() {
    try {
      if (this._stopRecording) {
        this._stopRecording();
        this._stopRecording = void 0;
      }
      return true;
    } catch (err) {
      this.handleException(err);
      return false;
    }
  }
  /**
  * Currently, this needs to be manually called (e.g. for tests). Sentry SDK
  * does not support a teardown
  */
  async stop({ forceFlush = false, reason } = {}) {
    if (!this._isEnabled) return;
    this._isEnabled = false;
    this.recordingMode = "buffer";
    const stopReason = reason ?? "manual";
    getClient()?.emit("replayEnd", {
      sessionId: this.session?.id,
      reason: stopReason
    });
    try {
      DEBUG_BUILD3 && debug2.log(`Stopping Replay triggered by ${stopReason}`);
      resetReplayIdOnDynamicSamplingContext();
      this._removeListeners();
      this.stopRecording();
      this._debouncedFlush.cancel();
      if (forceFlush) await this._flush({ force: true });
      this.eventBuffer?.destroy();
      this.eventBuffer = null;
      clearSession(this);
    } catch (err) {
      this.handleException(err);
    }
  }
  /**
  * Pause some replay functionality. See comments for `_isPaused`.
  * This differs from stop as this only stops DOM recording, it is
  * not as thorough of a shutdown as `stop()`.
  */
  pause() {
    if (this._isPaused) return;
    this._isPaused = true;
    this.stopRecording();
    DEBUG_BUILD3 && debug2.log("Pausing replay");
  }
  /**
  * Resumes recording, see notes for `pause().
  *
  * Note that calling `startRecording()` here will cause a
  * new DOM checkout.`
  */
  resume() {
    if (!this._isPaused || !this._checkSession()) return;
    this._isPaused = false;
    this.startRecording();
    DEBUG_BUILD3 && debug2.log("Resuming replay");
  }
  /**
  * If not in "session" recording mode, flush event buffer which will create a new replay.
  * Unless `continueRecording` is false, the replay will continue to record and
  * behave as a "session"-based replay.
  *
  * Otherwise, queue up a flush.
  */
  async sendBufferedReplayOrFlush({ continueRecording = true } = {}) {
    if (this.recordingMode === "session") return this.flushImmediate();
    const activityTime = Date.now();
    DEBUG_BUILD3 && debug2.log("Converting buffer to session");
    await this.flushImmediate();
    const hasStoppedRecording = this.stopRecording();
    if (!continueRecording || !hasStoppedRecording) return;
    if (this.recordingMode === "session") return;
    this.recordingMode = "session";
    if (this.session) {
      this.session.dirty = false;
      this._updateUserActivity(activityTime);
      this._updateSessionActivity(activityTime);
      this._maybeSaveSession();
      setReplayIdOnDynamicSamplingContext(this.session.id);
    }
    this.startRecording();
  }
  /**
  * We want to batch uploads of replay events. Save events only if
  * `<flushMinDelay>` milliseconds have elapsed since the last event
  * *OR* if `<flushMaxDelay>` milliseconds have elapsed.
  *
  * Accepts a callback to perform side-effects and returns true to stop batch
  * processing and hand back control to caller.
  */
  addUpdate(cb) {
    const cbResult = cb();
    if (this.recordingMode === "buffer" || !this._isEnabled) return;
    if (cbResult === true) return;
    this._debouncedFlush();
  }
  /**
  * Updates the user activity timestamp and resumes recording. This should be
  * called in an event handler for a user action that we consider as the user
  * being "active" (e.g. a mouse click).
  */
  triggerUserActivity() {
    this._updateUserActivity();
    if (!this._stopRecording) {
      if (!this._checkSession()) return;
      this.resume();
      return;
    }
    this.checkAndHandleExpiredSession();
    this._updateSessionActivity();
  }
  /**
  * Updates the user activity timestamp *without* resuming
  * recording. Some user events (e.g. keydown) can be create
  * low-value replays that only contain the keypress as a
  * breadcrumb. Instead this would require other events to
  * create a new replay after a session has expired.
  */
  updateUserActivity() {
    this._updateUserActivity();
    this._updateSessionActivity();
  }
  /**
  * Only flush if `this.recordingMode === 'session'`
  */
  conditionalFlush() {
    if (this.recordingMode === "buffer") return Promise.resolve();
    return this.flushImmediate();
  }
  /**
  * Flush using debounce flush
  */
  flush() {
    return this._debouncedFlush();
  }
  /**
  * Always flush via `_debouncedFlush` so that we do not have flushes triggered
  * from calling both `flush` and `_debouncedFlush`. Otherwise, there could be
  * cases of multiple flushes happening closely together.
  */
  flushImmediate() {
    this._debouncedFlush();
    return this._debouncedFlush.flush();
  }
  /**
  * Cancels queued up flushes.
  */
  cancelFlush() {
    this._debouncedFlush.cancel();
  }
  /** Get the current session (=replay) ID
  *
  * @param onlyIfSampled - If true, will only return the session ID if the session is sampled.
  */
  getSessionId(onlyIfSampled) {
    if (onlyIfSampled && this.session?.sampled === false) return;
    return this.session?.id;
  }
  /**
  * Checks if recording should be stopped due to user inactivity. Otherwise
  * check if session is expired and create a new session if so. Triggers a new
  * full snapshot on new session.
  *
  * Returns true if session is not expired, false otherwise.
  * @hidden
  */
  checkAndHandleExpiredSession() {
    if (this._lastActivity && isExpired(this._lastActivity, this.timeouts.sessionIdlePause) && this.session?.sampled === "session") {
      this.pause();
      return;
    }
    if (!this._checkSession()) return false;
    return true;
  }
  /**
  * Capture some initial state that can change throughout the lifespan of the
  * replay. This is required because otherwise they would be captured at the
  * first flush.
  */
  setInitialState() {
    const urlPath = `${WINDOW4.location.pathname}${WINDOW4.location.hash}${WINDOW4.location.search}`;
    const url = `${WINDOW4.location.origin}${urlPath}`;
    this.performanceEntries = [];
    this.replayPerformanceEntries = [];
    this._clearContext();
    this._context.initialUrl = url;
    this._context.initialTimestamp = Date.now();
    this._context.urls.push(url);
  }
  /**
  * Add a breadcrumb event, that may be throttled.
  * If it was throttled, we add a custom breadcrumb to indicate that.
  */
  throttledAddEvent(event, isCheckout) {
    const res = this._throttledAddEvent(event, isCheckout);
    if (res === "__THROTTLED") {
      const breadcrumb = createBreadcrumb({ category: "replay.throttled" });
      this.addUpdate(() => {
        return !addEventSync(this, {
          type: 5,
          timestamp: breadcrumb.timestamp || 0,
          data: {
            tag: "breadcrumb",
            payload: breadcrumb,
            metric: true
          }
        });
      });
    }
    return res;
  }
  /**
  * This will get the parametrized route name of the current page.
  * This is only available if performance is enabled, and if an instrumented router is used.
  */
  getCurrentRoute() {
    const lastActiveSpan = this.lastActiveSpan || getActiveSpan();
    const lastRootSpan = lastActiveSpan && getRootSpan(lastActiveSpan);
    if (!lastRootSpan) return;
    const spanJson = spanToJSON(lastRootSpan);
    const source = spanJson.attributes[mg2];
    if (!source || !["route", "custom"].includes(source)) return;
    return spanJson.name;
  }
  /**
  * Initialize and start all listeners to varying events (DOM,
  * Performance Observer, Recording, Sentry SDK, etc)
  */
  _initializeRecording() {
    this.setInitialState();
    this._updateSessionActivity();
    this.eventBuffer = createEventBuffer({
      useCompression: this._options.useCompression,
      workerUrl: this._options.workerUrl
    });
    this._removeListeners();
    this._addListeners();
    this._isEnabled = true;
    this._isPaused = false;
    if (this.session) getClient()?.emit("replayStart", {
      sessionId: this.session.id,
      recordingMode: this.recordingMode
    });
    this.startRecording();
    if (this.recordingMode === "session" && this.session) setReplayIdOnDynamicSamplingContext(this.session.id);
  }
  /**
  * Loads (or refreshes) the current session.
  */
  _initializeSessionForSampling(previousSessionId) {
    const allowBuffering = this._options.errorSampleRate > 0;
    const session = loadOrCreateSession({
      sessionIdleExpire: this.timeouts.sessionIdleExpire,
      maxReplayDuration: this._options.maxReplayDuration,
      previousSessionId
    }, {
      stickySession: this._options.stickySession,
      sessionSampleRate: this._options.sessionSampleRate,
      allowBuffering
    });
    this.session = session;
  }
  /**
  * Checks and potentially refreshes the current session.
  * Returns false if session is not recorded.
  */
  _checkSession() {
    if (!this.session) return false;
    const currentSession = this.session;
    if (shouldRefreshSession(currentSession, {
      sessionIdleExpire: this.timeouts.sessionIdleExpire,
      maxReplayDuration: this._options.maxReplayDuration
    })) {
      this._refreshSession(currentSession);
      return false;
    }
    return true;
  }
  /**
  * Refresh a session with a new one.
  * This stops the current session (without forcing a flush, as that would never work since we are expired),
  * and then does a new sampling based on the refreshed session.
  */
  async _refreshSession(session) {
    if (!this._isEnabled) return;
    await this.stop({ reason: "sessionExpired" });
    this.initializeSampling(session.id);
  }
  /**
  * Adds listeners to record events for the replay
  */
  _addListeners() {
    try {
      WINDOW4.document.addEventListener("visibilitychange", this._handleVisibilityChange);
      WINDOW4.addEventListener("blur", this._handleWindowBlur);
      WINDOW4.addEventListener("focus", this._handleWindowFocus);
      WINDOW4.addEventListener("keydown", this._handleKeyboardEvent);
      if (this.clickDetector) this.clickDetector.addListeners();
      if (!this._hasInitializedCoreListeners) {
        addGlobalListeners(this);
        this._hasInitializedCoreListeners = true;
      }
    } catch (err) {
      this.handleException(err);
    }
    this._performanceCleanupCallback = setupPerformanceObserver(this);
  }
  /**
  * Cleans up listeners that were created in `_addListeners`
  */
  _removeListeners() {
    try {
      WINDOW4.document.removeEventListener("visibilitychange", this._handleVisibilityChange);
      WINDOW4.removeEventListener("blur", this._handleWindowBlur);
      WINDOW4.removeEventListener("focus", this._handleWindowFocus);
      WINDOW4.removeEventListener("keydown", this._handleKeyboardEvent);
      if (this.clickDetector) this.clickDetector.removeListeners();
      if (this._performanceCleanupCallback) this._performanceCleanupCallback();
    } catch (err) {
      this.handleException(err);
    }
  }
  /**
  * Tasks to run when we consider a page to be hidden (via blurring and/or visibility)
  */
  _doChangeToBackgroundTasks(breadcrumb) {
    if (!this.session) return;
    if (shouldRefreshSession(this.session, {
      maxReplayDuration: this._options.maxReplayDuration,
      sessionIdleExpire: this.timeouts.sessionIdleExpire
    })) {
      resetReplayIdOnDynamicSamplingContext();
      return;
    }
    if (breadcrumb) this._createCustomBreadcrumb(breadcrumb);
    this.conditionalFlush();
  }
  /**
  * Tasks to run when we consider a page to be visible (via focus and/or visibility)
  */
  _doChangeToForegroundTasks(breadcrumb) {
    if (!this.session) return;
    if (!this.checkAndHandleExpiredSession()) {
      DEBUG_BUILD3 && debug2.log("Document has become active, but session has expired");
      return;
    }
    if (breadcrumb) this._createCustomBreadcrumb(breadcrumb);
  }
  /**
  * Update user activity (across session lifespans)
  */
  _updateUserActivity(_lastActivity = Date.now()) {
    this._lastActivity = _lastActivity;
  }
  /**
  * Updates the session's last activity timestamp
  */
  _updateSessionActivity(_lastActivity = Date.now()) {
    if (this.session) {
      this.session.lastActivity = _lastActivity;
      this._maybeSaveSession();
    }
  }
  /**
  * Helper to create (and buffer) a replay breadcrumb from a core SDK breadcrumb
  */
  _createCustomBreadcrumb(breadcrumb) {
    this.addUpdate(() => {
      this.throttledAddEvent({
        type: EventType.Custom,
        timestamp: breadcrumb.timestamp || 0,
        data: {
          tag: "breadcrumb",
          payload: breadcrumb
        }
      });
    });
  }
  /**
  * Observed performance events are added to `this.performanceEntries`. These
  * are included in the replay event before it is finished and sent to Sentry.
  */
  _addPerformanceEntries() {
    let performanceEntries = createPerformanceEntries(this.performanceEntries).concat(this.replayPerformanceEntries);
    this.performanceEntries = [];
    this.replayPerformanceEntries = [];
    if (this._requiresManualStart) {
      const initialTimestampInSeconds = this._context.initialTimestamp / 1e3;
      performanceEntries = performanceEntries.filter((entry) => entry.start >= initialTimestampInSeconds);
    }
    return Promise.all(createPerformanceSpans(this, performanceEntries));
  }
  /**
  * Clear _context
  */
  _clearContext() {
    this._context.errorIds.clear();
    this._context.traceIds.clear();
    this._context.segmentNames.clear();
    this._context.urls = [];
  }
  /** Update the initial timestamp based on the buffer content. */
  _updateInitialTimestampFromEventBuffer() {
    const { session, eventBuffer } = this;
    if (!session || !eventBuffer || this._requiresManualStart) return;
    if (session.segmentId) return;
    const earliestEvent = eventBuffer.getEarliestTimestamp();
    if (earliestEvent && earliestEvent < this._context.initialTimestamp) this._context.initialTimestamp = earliestEvent;
  }
  /**
  * Return and clear _context
  */
  _popEventContext() {
    const _context = {
      initialTimestamp: this._context.initialTimestamp,
      initialUrl: this._context.initialUrl,
      errorIds: Array.from(this._context.errorIds),
      traceIds: Array.from(this._context.traceIds),
      segmentNames: Array.from(this._context.segmentNames),
      urls: this._context.urls
    };
    this._clearContext();
    return _context;
  }
  /**
  * Flushes replay event buffer to Sentry.
  *
  * Performance events are only added right before flushing - this is
  * due to the buffered performance observer events.
  *
  * Should never be called directly, only by `flush`
  */
  async _runFlush() {
    const replayId = this.getSessionId();
    if (!this.session || !this.eventBuffer || !replayId) {
      DEBUG_BUILD3 && debug2.error("No session or eventBuffer found to flush.");
      return;
    }
    await this._addPerformanceEntries();
    if (!this.eventBuffer?.hasEvents) return;
    await addMemoryEntry(this);
    if (!this.eventBuffer) return;
    if (replayId !== this.getSessionId()) return;
    try {
      this._updateInitialTimestampFromEventBuffer();
      const timestamp = Date.now();
      if (timestamp - this._context.initialTimestamp > this._options.maxReplayDuration + 3e4) throw new ReplayDurationLimitError();
      const eventContext = this._popEventContext();
      const segmentId = this.session.segmentId++;
      this._maybeSaveSession();
      await sendReplay({
        replayId,
        recordingData: await this.eventBuffer.finish(),
        segmentId,
        eventContext,
        session: this.session,
        timestamp,
        onError: (err) => this.handleException(err)
      });
    } catch (err) {
      this.handleException(err);
      this.stop({ reason: "sendError" });
      const client = getClient();
      if (client) {
        let dropReason;
        if (err instanceof RateLimitError) dropReason = "ratelimit_backoff";
        else if (err instanceof ReplayDurationLimitError) dropReason = "invalid";
        else dropReason = "send_error";
        client.recordDroppedEvent(dropReason, "replay");
      }
    }
  }
  /**
  * Flush recording data to Sentry. Creates a lock so that only a single flush
  * can be active at a time. Do not call this directly.
  */
  async _flush({ force = false } = {}) {
    if (!this._isEnabled && !force) return;
    if (!this.checkAndHandleExpiredSession()) {
      DEBUG_BUILD3 && debug2.error("Attempting to finish replay event after session expired.");
      return;
    }
    if (!this.session) return;
    const start = this.session.started;
    const duration = Date.now() - start;
    this._debouncedFlush.cancel();
    const tooShort = duration < this._options.minReplayDuration;
    const tooLong = duration > this._options.maxReplayDuration + 5e3;
    if (tooShort || tooLong) {
      DEBUG_BUILD3 && debug2.log(`Session duration (${Math.floor(duration / 1e3)}s) is too ${tooShort ? "short" : "long"}, not sending replay.`);
      if (tooShort) this._debouncedFlush();
      return;
    }
    const eventBuffer = this.eventBuffer;
    if (eventBuffer && this.session.segmentId === 0 && !eventBuffer.hasCheckout) DEBUG_BUILD3 && debug2.log("Flushing initial segment without checkout.");
    const _flushInProgress = !!this._flushLock;
    if (!this._flushLock) this._flushLock = this._runFlush();
    try {
      await this._flushLock;
    } catch (err) {
      this.handleException(err);
    } finally {
      this._flushLock = void 0;
      if (_flushInProgress) this._debouncedFlush();
    }
  }
  /** Save the session, if it is sticky */
  _maybeSaveSession() {
    if (this.session && this._options.stickySession) saveSession(this.session);
  }
  /** Handler for rrweb.record.onMutation */
  _onMutationHandler(mutations) {
    const { ignoreMutations } = this._options._experiments;
    if (ignoreMutations?.length) {
      if (mutations.some((mutation) => {
        const el = closestElementOfNode(mutation.target);
        const selector = ignoreMutations.join(",");
        return el?.matches(selector);
      })) return false;
    }
    const count = mutations.length;
    const mutationLimit = this._options.mutationLimit;
    const mutationBreadcrumbLimit = this._options.mutationBreadcrumbLimit;
    const overMutationLimit = mutationLimit && count > mutationLimit;
    if (count > mutationBreadcrumbLimit || overMutationLimit) {
      const breadcrumb = createBreadcrumb({
        category: "replay.mutations",
        data: {
          count,
          limit: overMutationLimit
        }
      });
      this._createCustomBreadcrumb(breadcrumb);
    }
    if (overMutationLimit) {
      this.stop({
        reason: "mutationLimit",
        forceFlush: this.recordingMode === "session"
      });
      return false;
    }
    return true;
  }
};
function getOption(selectors, defaultSelectors) {
  return [...selectors, ...defaultSelectors].join(",");
}
function getPrivacyOptions({ mask, unmask, block, unblock, ignore }) {
  return {
    maskTextSelector: getOption(mask, [".sentry-mask", "[data-sentry-mask]"]),
    unmaskTextSelector: getOption(unmask, []),
    blockSelector: getOption(block, [
      ".sentry-block",
      "[data-sentry-block]",
      ...["base", "iframe[srcdoc]:not([src])"]
    ]),
    unblockSelector: getOption(unblock, []),
    ignoreSelector: getOption(ignore, [
      ".sentry-ignore",
      "[data-sentry-ignore]",
      'input[type="file"]'
    ])
  };
}
function maskAttribute({ el, key, maskAttributes, maskAllText, privacyOptions, value }) {
  if (privacyOptions.unmaskTextSelector && el.matches(privacyOptions.unmaskTextSelector)) return value;
  const masksNamedAttribute = maskAttributes.includes(key);
  const masksSubmitButtonValue = maskAllText && key === "value" && el.tagName === "INPUT" && ["submit", "button"].includes(el.getAttribute("type") || "");
  if (masksNamedAttribute || masksSubmitButtonValue) return value.replace(/[\S]/g, "*");
  return value;
}
var MEDIA_SELECTORS = 'img,image,svg,video,object,picture,embed,map,audio,link[rel="icon"],link[rel="apple-touch-icon"]';
var DEFAULT_NETWORK_HEADERS = [
  "content-length",
  "content-type",
  "accept"
];
var ORIGINAL_BODY = /* @__PURE__ */ Symbol.for("sentry__originalRequestBody");
var _initialized = false;
var _isRequestInstrumented = false;
function _INTERNAL_instrumentRequestInterface() {
  if (typeof Request === "undefined" || _isRequestInstrumented) return;
  const OriginalRequest = Request;
  try {
    const SentryRequest = function(input, init2) {
      const request = new OriginalRequest(input, init2);
      if (init2?.body != null) request[ORIGINAL_BODY] = init2.body;
      return request;
    };
    SentryRequest.prototype = OriginalRequest.prototype;
    GLOBAL_OBJ.Request = SentryRequest;
    _isRequestInstrumented = true;
  } catch {
  }
}
var _replayIntegration = ((options) => {
  return new Replay(options);
});
var replayIntegration = defineIntegration(_replayIntegration);
var Replay = class {
  constructor({ flushMinDelay = DEFAULT_FLUSH_MIN_DELAY, flushMaxDelay = DEFAULT_FLUSH_MAX_DELAY, minReplayDuration = MIN_REPLAY_DURATION, maxReplayDuration = MAX_REPLAY_DURATION, stickySession = true, useCompression = true, workerUrl, _experiments = {}, maskAllText = true, maskAllInputs = true, blockAllMedia = true, mutationBreadcrumbLimit = 750, mutationLimit = 1e4, slowClickTimeout = 7e3, slowClickIgnoreSelectors = [], networkDetailAllowUrls = [], networkDetailDenyUrls = [], networkCaptureBodies = true, networkRequestHeaders = [], networkResponseHeaders = [], mask = [], maskAttributes = [
    "title",
    "placeholder",
    "aria-label"
  ], unmask = [], block = [], unblock = [], ignore = [], maskFn, beforeAddRecordingEvent, beforeErrorSampling, onError, attachRawBodyFromRequest = false } = {}) {
    this.name = "Replay";
    const privacyOptions = getPrivacyOptions({
      mask,
      unmask,
      block,
      unblock,
      ignore
    });
    this._recordingOptions = {
      maskAllInputs,
      maskAllText,
      maskInputOptions: { password: true },
      maskTextFn: maskFn,
      maskInputFn: maskFn,
      maskAttributeFn: (key, value, el) => maskAttribute({
        maskAttributes,
        maskAllText,
        privacyOptions,
        key,
        value,
        el
      }),
      ...privacyOptions,
      slimDOMOptions: "all",
      inlineStylesheet: true,
      inlineImages: false,
      collectFonts: true,
      errorHandler: (err) => {
        try {
          err.__rrweb__ = true;
        } catch {
        }
      },
      recordCrossOriginIframes: Boolean(_experiments.recordCrossOriginIframes)
    };
    this._initialOptions = {
      flushMinDelay,
      flushMaxDelay,
      minReplayDuration: Math.min(minReplayDuration, MIN_REPLAY_DURATION_LIMIT),
      maxReplayDuration: Math.min(maxReplayDuration, MAX_REPLAY_DURATION),
      stickySession,
      useCompression,
      workerUrl,
      blockAllMedia,
      maskAllInputs,
      maskAllText,
      mutationBreadcrumbLimit,
      mutationLimit,
      slowClickTimeout,
      slowClickIgnoreSelectors,
      networkDetailAllowUrls,
      networkDetailDenyUrls,
      networkCaptureBodies,
      networkRequestHeaders: _getMergedNetworkHeaders(networkRequestHeaders),
      networkResponseHeaders: _getMergedNetworkHeaders(networkResponseHeaders),
      beforeAddRecordingEvent,
      beforeErrorSampling,
      onError,
      attachRawBodyFromRequest,
      _experiments
    };
    if (this._initialOptions.blockAllMedia) {
      this._recordingOptions.blockSelector = !this._recordingOptions.blockSelector ? MEDIA_SELECTORS : `${this._recordingOptions.blockSelector},${MEDIA_SELECTORS}`;
      this._recordingOptions.ignoreCSSAttributes = /* @__PURE__ */ new Set(["background-image"]);
    }
    if (this._isInitialized && isBrowser()) throw new Error("Multiple Sentry Session Replay instances are not supported");
    this._isInitialized = true;
  }
  /** If replay has already been initialized */
  get _isInitialized() {
    return _initialized;
  }
  /** Update _isInitialized */
  set _isInitialized(value) {
    _initialized = value;
  }
  /**
  * Setup and initialize replay container
  */
  afterAllSetup(client) {
    if (!isBrowser() || this._replay) return;
    if (this._initialOptions.attachRawBodyFromRequest) _INTERNAL_instrumentRequestInterface();
    this._setup(client);
    this._initialize(client);
  }
  /**
  * Start a replay regardless of sampling rate. Calling this will always
  * create a new session. Will log a message if replay is already in progress.
  *
  * Creates or loads a session, attaches listeners to varying events (DOM,
  * PerformanceObserver, Recording, Sentry SDK, etc)
  */
  start() {
    if (!this._replay) return;
    this._replay.start();
  }
  /**
  * Start replay buffering. Buffers until `flush()` is called or, if
  * `replaysOnErrorSampleRate` > 0, until an error occurs.
  */
  startBuffering() {
    if (!this._replay) return;
    this._replay.startBuffering();
  }
  /**
  * Currently, this needs to be manually called (e.g. for tests). Sentry SDK
  * does not support a teardown
  *
  * @param options.flush - Whether to flush the pending replay segment when stopping.
  * When recording in `session` mode, `stop()` flushes the buffered-but-unsent segment by
  * default (`flush: true`), matching the previous behavior. Pass `flush: false` to stop
  * recording without sending that pending segment — useful when a user withdraws consent
  * and no further data should leave the browser.
  *
  * Note: `flush: false` only prevents the *pending* (final) segment from being sent. It does
  * **not** retract segments that were already sent earlier during `session` recording.
  */
  stop(options) {
    if (!this._replay) return Promise.resolve();
    return this._replay.stop({
      forceFlush: options?.flush ?? this._replay.recordingMode === "session",
      reason: "manual"
    });
  }
  /**
  * If not in "session" recording mode, flush event buffer which will create a new replay.
  * If replay is not enabled, a new session replay is started.
  * Unless `continueRecording` is false, the replay will continue to record and
  * behave as a "session"-based replay.
  *
  * Otherwise, queue up a flush.
  */
  flush(options) {
    if (!this._replay) return Promise.resolve();
    if (!this._replay.isEnabled()) {
      this._replay.start();
      return Promise.resolve();
    }
    return this._replay.sendBufferedReplayOrFlush(options);
  }
  /**
  * Get the current session ID.
  *
  * @param onlyIfSampled - If true, will only return the session ID if the session is sampled.
  *
  */
  getReplayId(onlyIfSampled) {
    if (!this._replay?.isEnabled()) return;
    return this._replay.getSessionId(onlyIfSampled);
  }
  /**
  * Get the current recording mode. This can be either `session` or `buffer`.
  *
  * `session`: Recording the whole session, sending it continuously
  * `buffer`: Always keeping the last 60s of recording, requires:
  *   - having replaysOnErrorSampleRate > 0 to capture replay when an error occurs
  *   - or calling `flush()` to send the replay
  */
  getRecordingMode() {
    if (!this._replay?.isEnabled()) return;
    return this._replay.recordingMode;
  }
  processSpan(span) {
    const replayId = this.getReplayId(true);
    if (replayId) {
      safeSetSpanJSONAttributes(span, { [tg2]: replayId });
      if (this.getRecordingMode() === "buffer") safeSetSpanJSONAttributes(span, { "sentry._internal.replay_is_buffering": true });
    }
  }
  /**
  * Initializes replay.
  */
  _initialize(client) {
    if (!this._replay) return;
    this._maybeLoadFromReplayCanvasIntegration(client);
    this._replay.initializeSampling();
  }
  /** Setup the integration. */
  _setup(client) {
    const finalOptions = loadReplayOptionsFromClient(this._initialOptions, client);
    this._replay = new ReplayContainer({
      options: finalOptions,
      recordingOptions: this._recordingOptions
    });
  }
  /** Get canvas options from ReplayCanvas integration, if it is also added. */
  _maybeLoadFromReplayCanvasIntegration(client) {
    try {
      const canvasIntegration = client.getIntegrationByName("ReplayCanvas");
      if (!canvasIntegration) return;
      this._replay["_canvas"] = canvasIntegration.getOptions();
    } catch {
    }
  }
};
function loadReplayOptionsFromClient(initialOptions, client) {
  const opt = client.getOptions();
  const finalOptions = {
    sessionSampleRate: 0,
    errorSampleRate: 0,
    ...initialOptions
  };
  const replaysSessionSampleRate = parseSampleRate(opt.replaysSessionSampleRate);
  const replaysOnErrorSampleRate = parseSampleRate(opt.replaysOnErrorSampleRate);
  if (replaysSessionSampleRate == null && replaysOnErrorSampleRate == null) consoleSandbox(() => {
    console.warn("Replay is disabled because neither `replaysSessionSampleRate` nor `replaysOnErrorSampleRate` are set.");
  });
  if (replaysSessionSampleRate != null) finalOptions.sessionSampleRate = replaysSessionSampleRate;
  if (replaysOnErrorSampleRate != null) finalOptions.errorSampleRate = replaysOnErrorSampleRate;
  return finalOptions;
}
function _getMergedNetworkHeaders(headers) {
  return [...DEFAULT_NETWORK_HEADERS, ...headers.map((header) => header.toLowerCase())];
}

// node_modules/@sentry/browser/build/npm/esm/prod/eventbuilder.js
function exceptionFromError2(stackParser, ex) {
  const frames = parseStackFrames2(stackParser, ex);
  const exception = {
    type: extractType(ex),
    value: extractMessage(ex)
  };
  if (frames.length) exception.stacktrace = { frames };
  if (exception.type === void 0 && exception.value === "") exception.value = "Unrecoverable error caught";
  return exception;
}
function eventFromPlainObject(stackParser, exception, syntheticException, isUnhandledRejection) {
  const normalizeDepth = getClient()?.getOptions().normalizeDepth;
  const errorFromProp = getErrorPropertyFromObject(exception);
  const extra = { __serialized__: normalizeToSize(exception, normalizeDepth) };
  if (errorFromProp) return {
    exception: { values: [exceptionFromError2(stackParser, errorFromProp)] },
    extra
  };
  const event = {
    exception: { values: [{
      type: isEvent(exception) ? exception.constructor.name : isUnhandledRejection ? "UnhandledRejection" : "Error",
      value: getNonErrorObjectExceptionValue(exception, { isUnhandledRejection })
    }] },
    extra
  };
  if (syntheticException) {
    const frames = parseStackFrames2(stackParser, syntheticException);
    if (frames.length) event.exception.values[0].stacktrace = { frames };
  }
  return event;
}
function eventFromError(stackParser, ex) {
  return { exception: { values: [exceptionFromError2(stackParser, ex)] } };
}
function parseStackFrames2(stackParser, ex) {
  const stacktrace = ex.stacktrace || ex.stack || "";
  const fetchStack = stacktrace ? void 0 : getFetchErrorStack(ex);
  const skipLines = getSkipFirstStackStringLines(ex);
  const framesToPop = fetchStack ? 1 : getPopFirstTopFrames(ex);
  try {
    return stackParser(fetchStack || stacktrace, skipLines, framesToPop);
  } catch {
  }
  return [];
}
var reactMinifiedRegexp = /Minified React error #\d+;/i;
function getSkipFirstStackStringLines(ex) {
  if (ex && reactMinifiedRegexp.test(ex.message)) return 1;
  return 0;
}
function getPopFirstTopFrames(ex) {
  if (typeof ex.framesToPop === "number") return ex.framesToPop;
  return 0;
}
function isWebAssemblyException(exception) {
  if (typeof WebAssembly !== "undefined" && typeof WebAssembly.Exception !== "undefined") return exception instanceof WebAssembly.Exception;
  else return false;
}
function extractType(ex) {
  const name = ex?.name;
  if (!name && isWebAssemblyException(ex)) return ex.message && Array.isArray(ex.message) && ex.message.length == 2 ? ex.message[0] : "WebAssembly.Exception";
  return name;
}
function extractMessage(ex) {
  const message = ex?.message;
  if (isWebAssemblyException(ex)) {
    if (Array.isArray(ex.message) && ex.message.length == 2) return ex.message[1];
    return "wasm exception";
  }
  if (!message) return "No error message";
  if (message.error && typeof message.error.message === "string") return _enhanceErrorWithSentryInfo(message.error);
  return _enhanceErrorWithSentryInfo(ex);
}
function eventFromException(stackParser, exception, hint, attachStacktrace) {
  const event = eventFromUnknownInput2(stackParser, exception, hint?.syntheticException || void 0, attachStacktrace);
  addExceptionMechanism(event);
  event.level = "error";
  if (hint?.event_id) event.event_id = hint.event_id;
  return resolvedSyncPromise(event);
}
function eventFromMessage2(stackParser, message, level = "info", hint, attachStacktrace) {
  const event = eventFromString(stackParser, message, hint?.syntheticException || void 0, attachStacktrace);
  event.level = level;
  if (hint?.event_id) event.event_id = hint.event_id;
  return resolvedSyncPromise(event);
}
function eventFromUnknownInput2(stackParser, exception, syntheticException, attachStacktrace, isUnhandledRejection) {
  let event;
  if (isErrorEvent(exception) && exception.error) return eventFromError(stackParser, exception.error);
  if (isDOMError(exception) || isDOMException(exception)) {
    const domException = exception;
    if ("stack" in exception) {
      event = eventFromError(stackParser, exception);
      const firstException = event.exception?.values?.[0];
      if (attachStacktrace && syntheticException && firstException && !firstException.stacktrace) {
        const frames = parseStackFrames2(stackParser, syntheticException);
        if (frames.length) {
          firstException.stacktrace = { frames };
          addExceptionMechanism(event, { synthetic: true });
        }
      }
    } else {
      const name = domException.name || (isDOMError(domException) ? "DOMError" : "DOMException");
      const message = domException.message ? `${name}: ${domException.message}` : name;
      event = eventFromString(stackParser, message, syntheticException, attachStacktrace);
      addExceptionTypeValue(event, message);
    }
    return event;
  }
  if (isError(exception)) return eventFromError(stackParser, exception);
  if (isPlainObject(exception) || isEvent(exception)) {
    event = eventFromPlainObject(stackParser, exception, syntheticException, isUnhandledRejection);
    addExceptionMechanism(event, { synthetic: true });
    return event;
  }
  const stringifiedException = String(exception);
  event = eventFromString(stackParser, stringifiedException, syntheticException, attachStacktrace);
  addExceptionTypeValue(event, stringifiedException, void 0);
  addExceptionMechanism(event, { synthetic: true });
  return event;
}
function eventFromString(stackParser, message, syntheticException, attachStacktrace) {
  const event = {};
  if (attachStacktrace && syntheticException) {
    const frames = parseStackFrames2(stackParser, syntheticException);
    if (frames.length) event.exception = { values: [{
      value: message,
      stacktrace: { frames }
    }] };
    addExceptionMechanism(event, { synthetic: true });
  }
  if (isParameterizedString(message)) {
    const { __sentry_template_string__, __sentry_template_values__ } = message;
    event.logentry = {
      message: __sentry_template_string__,
      params: __sentry_template_values__
    };
    return event;
  }
  event.message = message;
  return event;
}
function getNonErrorObjectExceptionValue(exception, { isUnhandledRejection }) {
  const keys = extractExceptionKeysForMessage(exception);
  const captureType = isUnhandledRejection ? "promise rejection" : "exception";
  if (isErrorEvent(exception)) return `Event \`ErrorEvent\` captured as ${captureType} with message \`${exception.message}\``;
  if (isEvent(exception)) return `Event \`${getObjectClassName(exception)}\` (type=${exception.type}) captured as ${captureType}`;
  return `Object captured as ${captureType} with keys: ${keys}`;
}
function getObjectClassName(obj) {
  try {
    const prototype = Object.getPrototypeOf(obj);
    return prototype ? prototype.constructor.name : void 0;
  } catch {
  }
}
function getErrorPropertyFromObject(obj) {
  return Object.values(obj).find(isError);
}

// node_modules/@sentry/browser/build/npm/esm/prod/debug-build.js
var DEBUG_BUILD4 = typeof __SENTRY_DEBUG__ === "undefined" || __SENTRY_DEBUG__;

// node_modules/@sentry/browser/build/npm/esm/prod/utils/managedTunnel.js
function resolveBrowserTunnelOption(options) {
  const { tunnel, dsn, transportOptions } = options;
  if (!tunnel) return {
    tunnel,
    transportOptions
  };
  if (typeof tunnel === "string") return {
    tunnel,
    transportOptions: isSameOrigin(tunnel) ? withEnvelopeContentType(transportOptions) : transportOptions
  };
  const tunnelOptions = tunnel === true ? {} : tunnel;
  const dsnComponents = dsn && makeDsn(dsn);
  const tunnelPath = tunnelOptions.path ?? (dsnComponents && getTunnelPath(dsnComponents));
  if (!tunnelPath) return {
    tunnel: void 0,
    transportOptions
  };
  const resolvedTunnel = `${normalizeTunnelBasePath(tunnelOptions.basePath)}${tunnelPath}${tunnelOptions.trailingSlash ? "/" : ""}`;
  DEBUG_BUILD4 && debug.log(`Tunneling events to "${resolvedTunnel}"`);
  return {
    tunnel: resolvedTunnel,
    transportOptions: withEnvelopeContentType(transportOptions)
  };
}
function withEnvelopeContentType(transportOptions) {
  return {
    ...transportOptions,
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      ...transportOptions?.headers
    }
  };
}
function isSameOrigin(url) {
  const urlObject = parseStringToURLObject(url, WINDOW3.location?.href);
  if (!urlObject) return false;
  return isURLObjectRelative(urlObject) || urlObject.origin === WINDOW3.location?.origin;
}

// node_modules/@sentry/browser/build/npm/esm/prod/client.js
var BrowserClient = class extends Client {
  /**
  * Creates a new Browser SDK instance.
  *
  * @param options Configuration options for this SDK.
  */
  constructor(options) {
    const opts = applyDefaultOptions({
      ...options,
      ...resolveBrowserTunnelOption(options)
    });
    const sdkSource = WINDOW3.SENTRY_SDK_SOURCE || getSDKSource();
    applySdkMetadata(opts, "browser", ["browser"], sdkSource);
    super(opts);
    if (opts.routeProvider) setRouteProvider(opts.routeProvider, this);
    this._unhandledSessionStatus = "unhandled";
    const { userInfo } = this.getDataCollectionOptions();
    if (opts._metadata?.sdk) opts._metadata.sdk.settings = {
      infer_ip: userInfo ? "auto" : "never",
      ...opts._metadata.sdk.settings
    };
    const { sendClientReports } = this._options;
    const checkDrift = () => {
      timestampInSeconds();
    };
    const listeners = [
      [
        WINDOW3.document,
        "visibilitychange",
        () => {
          checkDrift();
          if (WINDOW3.document.visibilityState === "hidden") {
            if (sendClientReports) this._flushOutcomes();
            queueMicrotask(() => {
              this.flush();
            });
          }
        }
      ],
      [
        WINDOW3.document,
        "freeze",
        checkDrift
      ],
      [
        WINDOW3.document,
        "resume",
        checkDrift
      ],
      [
        WINDOW3,
        "pagehide",
        checkDrift
      ],
      [
        WINDOW3,
        "pageshow",
        checkDrift
      ]
    ];
    listeners.forEach(([target, name, listener]) => target?.addEventListener?.(name, listener));
    this.on("close", () => listeners.forEach(([target, name, listener]) => target?.removeEventListener?.(name, listener)));
    if (userInfo) this.on("beforeSendSession", addAutoIpAddressToSession);
  }
  /**
  * @inheritDoc
  */
  eventFromException(exception, hint) {
    return eventFromException(this._options.stackParser, exception, hint, this._options.attachStacktrace);
  }
  /**
  * @inheritDoc
  */
  eventFromMessage(message, level = "info", hint) {
    return eventFromMessage2(this._options.stackParser, message, level, hint, this._options.attachStacktrace);
  }
  /**
  * @inheritDoc
  */
  _prepareEvent(event, hint, currentScope, isolationScope) {
    event.platform = event.platform || "javascript";
    return super._prepareEvent(event, hint, currentScope, isolationScope);
  }
};
function applyDefaultOptions(optionsArg) {
  return {
    sendClientReports: true,
    parentSpanIsAlwaysRootSpan: true,
    ...optionsArg,
    release: optionsArg.release ?? getDefaultRelease()
  };
}
function getDefaultRelease() {
  return typeof __SENTRY_RELEASE__ === "string" ? __SENTRY_RELEASE__ : getReleaseFromMetaTag() ?? WINDOW3.SENTRY_RELEASE?.id;
}
function getReleaseFromMetaTag() {
  return WINDOW3.document?.querySelector?.(`meta[name="${RELEASE_META_TAG_NAME}"]`)?.getAttribute("content") || void 0;
}

// node_modules/@sentry/browser/build/npm/esm/prod/transports/fetch.js
var DEFAULT_BROWSER_TRANSPORT_BUFFER_SIZE = 40;
function makeFetchTransport(options, nativeFetch = getNativeImplementation("fetch")) {
  let pendingBodySize = 0;
  let pendingCount = 0;
  async function makeRequest(request) {
    const requestSize = request.body.length;
    pendingBodySize += requestSize;
    pendingCount++;
    const requestOptions = {
      body: request.body,
      method: "POST",
      referrerPolicy: "strict-origin",
      headers: options.headers,
      keepalive: pendingBodySize <= 6e4 && pendingCount < 15,
      ...options.fetchOptions
    };
    try {
      const response = await nativeFetch(options.url, requestOptions);
      return {
        statusCode: response.status,
        headers: {
          "x-sentry-rate-limits": response.headers.get("X-Sentry-Rate-Limits"),
          "retry-after": response.headers.get("Retry-After")
        }
      };
    } catch (e3) {
      clearCachedImplementation("fetch");
      throw e3;
    } finally {
      pendingBodySize -= requestSize;
      pendingCount--;
    }
  }
  return createTransport(options, makeRequest, makePromiseBuffer(options.bufferSize || DEFAULT_BROWSER_TRANSPORT_BUFFER_SIZE));
}

// node_modules/@sentry/browser/build/npm/esm/prod/stack-parsers.js
var CHROME_PRIORITY = 30;
var GECKO_PRIORITY = 50;
function createFrame(filename, func, lineno, colno) {
  const frame = {
    filename,
    function: func === "<anonymous>" ? UNKNOWN_FUNCTION : func,
    in_app: true
  };
  if (lineno !== void 0) frame.lineno = lineno;
  if (colno !== void 0) frame.colno = colno;
  return frame;
}
var chromeRegexNoFnName = /^\s*at (\S+?)(?::(\d+))(?::(\d+))\s*$/i;
var chromeRegex = /^\s*at (?:(.+?\)(?: \[.+\])?|.*?) ?\((?![^(]*\) )(?:address at )?)?(?:async )?((?:<anonymous>|[-a-z]+:|.*bundle|\/)?.*?)(?::(\d+))?(?::(\d+))?\)?\s*$/i;
var chromeEvalRegex = /\((\S*)(?::(\d+))(?::(\d+))\)/;
var chromeDataUriRegex = /at (.+?) ?\(data:(.+?),/;
var chromeStackParserFn = (line) => {
  const dataUriMatch = line.match(chromeDataUriRegex);
  if (dataUriMatch) return {
    filename: `<data:${dataUriMatch[2]}>`,
    function: dataUriMatch[1]
  };
  const noFnParts = chromeRegexNoFnName.exec(line);
  if (noFnParts) {
    const [, filename, line2, col] = noFnParts;
    return createFrame(filename, UNKNOWN_FUNCTION, +line2, +col);
  }
  const parts = chromeRegex.exec(line);
  if (parts) {
    if (parts[2]?.indexOf("eval") === 0) {
      const subMatch = chromeEvalRegex.exec(parts[2]);
      if (subMatch) {
        parts[2] = subMatch[1];
        parts[3] = subMatch[2];
        parts[4] = subMatch[3];
      }
    }
    const [func, filename] = extractSafariExtensionDetails(parts[1] || UNKNOWN_FUNCTION, parts[2]);
    return createFrame(filename, func, parts[3] ? +parts[3] : void 0, parts[4] ? +parts[4] : void 0);
  }
};
var chromeStackLineParser = [CHROME_PRIORITY, chromeStackParserFn];
var geckoREgex = /^\s*(.*?)(?:\(([^()]*)\))?(?:^|@)?((?:[-a-z]+)?:\/.*?|\[native code\]|[^@]*(?:bundle|\d+\.js)|\/[\w\-. /=]+)(?::(\d+))?(?::(\d+))?\s*$/i;
var geckoEvalRegex = /(\S+) line (\d+)(?: > eval line \d+)* > eval/i;
var gecko = (line) => {
  const parts = geckoREgex.exec(line);
  if (parts) {
    if (parts[3] && parts[3].indexOf(" > eval") > -1) {
      const subMatch = geckoEvalRegex.exec(parts[3]);
      if (subMatch) {
        parts[1] = parts[1] || "eval";
        parts[3] = subMatch[1];
        parts[4] = subMatch[2];
        parts[5] = "";
      }
    }
    let filename = parts[3];
    let func = parts[1] || UNKNOWN_FUNCTION;
    [func, filename] = extractSafariExtensionDetails(func, filename);
    return createFrame(filename, func, parts[4] ? +parts[4] : void 0, parts[5] ? +parts[5] : void 0);
  }
};
var geckoStackLineParser = [GECKO_PRIORITY, gecko];
var defaultStackLineParsers = [chromeStackLineParser, geckoStackLineParser];
var defaultStackParser = createStackParser(...defaultStackLineParsers);
var extractSafariExtensionDetails = (func, filename) => {
  const isSafariExtension = func.indexOf("safari-extension") !== -1;
  const isSafariWebExtension = func.indexOf("safari-web-extension") !== -1;
  return isSafariExtension || isSafariWebExtension ? [func.indexOf("@") !== -1 ? func.split("@")[0] : UNKNOWN_FUNCTION, isSafariExtension ? `safari-extension:${filename}` : `safari-web-extension:${filename}`] : [func, filename];
};

// node_modules/@sentry/browser/build/npm/esm/prod/integrations/breadcrumbs.js
var MAX_ALLOWED_STRING_LENGTH = 1024;
var INTEGRATION_NAME9 = "Breadcrumbs";
var _breadcrumbsIntegration = ((options = {}) => {
  const _options = {
    dom: true,
    fetch: true,
    history: true,
    sentry: true,
    xhr: true,
    ...options
  };
  return {
    name: INTEGRATION_NAME9,
    setup(client) {
      if (_options.dom) addClickKeypressInstrumentationHandler(_getDomBreadcrumbHandler(client, _options.dom));
      if (_options.xhr) addXhrInstrumentationHandler(_getXhrBreadcrumbHandler(client));
      if (_options.fetch) addFetchInstrumentationHandler(_getFetchBreadcrumbHandler(client));
      if (_options.history) addHistoryInstrumentationHandler(_getHistoryBreadcrumbHandler(client));
      if (_options.sentry) client.on("beforeSendEvent", _getSentryBreadcrumbHandler(client));
    }
  };
});
var breadcrumbsIntegration = defineIntegration(_breadcrumbsIntegration);
function _getSentryBreadcrumbHandler(client) {
  return function addSentryBreadcrumb(event) {
    if (getClient() !== client) return;
    addBreadcrumb({
      category: `sentry.${event.type === "transaction" ? "transaction" : "event"}`,
      event_id: event.event_id,
      level: event.level,
      message: getEventDescription(event)
    }, { event });
  };
}
function _getDomBreadcrumbHandler(client, dom) {
  return function _innerDomBreadcrumb(handlerData) {
    if (getClient() !== client) return;
    let target;
    let componentName;
    let keyAttrs = typeof dom === "object" ? dom.serializeAttribute : void 0;
    let maxStringLength = typeof dom === "object" && typeof dom.maxStringLength === "number" ? dom.maxStringLength : void 0;
    if (maxStringLength && maxStringLength > MAX_ALLOWED_STRING_LENGTH) {
      DEBUG_BUILD4 && debug.warn(`\`dom.maxStringLength\` cannot exceed ${MAX_ALLOWED_STRING_LENGTH}, but a value of ${maxStringLength} was configured. Sentry will use ${MAX_ALLOWED_STRING_LENGTH} instead.`);
      maxStringLength = MAX_ALLOWED_STRING_LENGTH;
    }
    if (typeof keyAttrs === "string") keyAttrs = [keyAttrs];
    try {
      const event = handlerData.event;
      const element = _isEvent(event) ? event.target : event;
      target = htmlTreeAsString(element, {
        keyAttrs,
        maxStringLength
      });
      componentName = getComponentName(element);
    } catch {
      target = "<unknown>";
    }
    if (target.length === 0) return;
    const breadcrumb = {
      category: `ui.${handlerData.name}`,
      message: target
    };
    if (componentName) breadcrumb.data = { "ui.component_name": componentName };
    addBreadcrumb(breadcrumb, {
      event: handlerData.event,
      name: handlerData.name,
      global: handlerData.global
    });
  };
}
function _getXhrBreadcrumbHandler(client) {
  return function _xhrBreadcrumb(handlerData) {
    if (getClient() !== client) return;
    const { startTimestamp, endTimestamp } = handlerData;
    const sentryXhrData = handlerData.xhr[SENTRY_XHR_DATA_KEY];
    if (!startTimestamp || !endTimestamp || !sentryXhrData) return;
    const { method, url, status_code, body } = sentryXhrData;
    const data = {
      method,
      url: getBreadcrumbUrl(url, client),
      status_code
    };
    const hint = {
      xhr: handlerData.xhr,
      input: body,
      startTimestamp,
      endTimestamp
    };
    const breadcrumb = {
      category: "xhr",
      data,
      type: "http",
      level: getBreadcrumbLogLevelFromHttpStatusCode(status_code)
    };
    client.emit("beforeOutgoingRequestBreadcrumb", breadcrumb, hint);
    addBreadcrumb(breadcrumb, hint);
  };
}
function _getFetchBreadcrumbHandler(client) {
  return function _fetchBreadcrumb(handlerData) {
    if (getClient() !== client) return;
    const { startTimestamp, endTimestamp } = handlerData;
    if (!endTimestamp) return;
    if (handlerData.fetchData.url.match(/sentry_key/) && handlerData.fetchData.method === "POST") return;
    if (handlerData.error) {
      const hint = {
        data: handlerData.error,
        input: handlerData.args,
        startTimestamp,
        endTimestamp
      };
      const breadcrumb = {
        category: "fetch",
        data: {
          ...handlerData.fetchData,
          url: getBreadcrumbUrl(handlerData.fetchData.url, client)
        },
        level: "error",
        type: "http"
      };
      client.emit("beforeOutgoingRequestBreadcrumb", breadcrumb, hint);
      addBreadcrumb(breadcrumb, hint);
    } else {
      const response = handlerData.response;
      const data = {
        ...handlerData.fetchData,
        url: getBreadcrumbUrl(handlerData.fetchData.url, client),
        status_code: response?.status
      };
      const hint = {
        input: handlerData.args,
        response,
        startTimestamp,
        endTimestamp
      };
      const breadcrumb = {
        category: "fetch",
        data,
        type: "http",
        level: getBreadcrumbLogLevelFromHttpStatusCode(data.status_code)
      };
      client.emit("beforeOutgoingRequestBreadcrumb", breadcrumb, hint);
      addBreadcrumb(breadcrumb, hint);
    }
  };
}
function _getHistoryBreadcrumbHandler(client) {
  return function _historyBreadcrumb(handlerData) {
    if (getClient() !== client) return;
    let from = handlerData.from;
    let to = handlerData.to;
    const parsedLoc = parseUrl(WINDOW3.location.href);
    let parsedFrom = from ? parseUrl(from) : void 0;
    const parsedTo = parseUrl(to);
    if (!parsedFrom?.path) parsedFrom = parsedLoc;
    if (parsedLoc.protocol === parsedTo.protocol && parsedLoc.host === parsedTo.host) to = parsedTo.relative;
    if (parsedLoc.protocol === parsedFrom.protocol && parsedLoc.host === parsedFrom.host) from = parsedFrom.relative;
    addBreadcrumb({
      category: "navigation",
      data: {
        from: filterCollectedUrl(from),
        to: filterCollectedUrl(to)
      }
    });
  };
}
function getBreadcrumbUrl(url, client) {
  const pageUrl = url === "" ? WINDOW3.location?.href : void 0;
  return filterCollectedUrl(pageUrl ? pageUrl.split("#")[0] ?? "" : url, client);
}
function _isEvent(event) {
  return !!event && !!event.target;
}

// node_modules/@sentry/browser/build/npm/esm/prod/integrations/browserapierrors.js
var DEFAULT_EVENT_TARGET = "EventTarget,Window,Node,ApplicationCache,AudioTrackList,BroadcastChannel,ChannelMergerNode,CryptoOperation,EventSource,FileReader,HTMLUnknownElement,IDBDatabase,IDBRequest,IDBTransaction,KeyOperation,MediaController,MessagePort,ModalWindow,Notification,SVGElementInstance,Screen,SharedWorker,TextTrack,TextTrackCue,TextTrackList,WebSocket,WebSocketWorker,Worker,XMLHttpRequest,XMLHttpRequestEventTarget,XMLHttpRequestUpload".split(",");
var INTEGRATION_NAME10 = "BrowserApiErrors";
var _browserApiErrorsIntegration = ((options = {}) => {
  const _options = {
    XMLHttpRequest: true,
    eventTarget: true,
    requestAnimationFrame: true,
    setInterval: true,
    setTimeout: true,
    unregisterOriginalCallbacks: false,
    ...options
  };
  return {
    name: INTEGRATION_NAME10,
    setupOnce() {
      if (_options.setTimeout) fill(WINDOW3, "setTimeout", _wrapTimeFunction);
      if (_options.setInterval) fill(WINDOW3, "setInterval", _wrapTimeFunction);
      if (_options.requestAnimationFrame) fill(WINDOW3, "requestAnimationFrame", _wrapRAF);
      if (_options.XMLHttpRequest && "XMLHttpRequest" in WINDOW3) fill(XMLHttpRequest.prototype, "send", _wrapXHR);
      const eventTargetOption = _options.eventTarget;
      if (eventTargetOption) (Array.isArray(eventTargetOption) ? eventTargetOption : DEFAULT_EVENT_TARGET).forEach((target) => _wrapEventTarget(target, _options));
    }
  };
});
var browserApiErrorsIntegration = defineIntegration(_browserApiErrorsIntegration);
function _wrapTimeFunction(original) {
  return function(...args) {
    const originalCallback = args[0];
    args[0] = wrap(originalCallback, { mechanism: {
      handled: false,
      type: `auto.browser.browserapierrors.${getFunctionName(original)}`
    } });
    return original.apply(this, args);
  };
}
function _wrapRAF(original) {
  return function(callback) {
    return original.apply(this, [wrap(callback, { mechanism: {
      data: { handler: getFunctionName(original) },
      handled: false,
      type: "auto.browser.browserapierrors.requestAnimationFrame"
    } })]);
  };
}
function _wrapXHR(originalSend) {
  return function(...args) {
    const xhr = this;
    [
      "onload",
      "onerror",
      "onprogress",
      "onreadystatechange"
    ].forEach((prop) => {
      if (prop in xhr && typeof xhr[prop] === "function") fill(xhr, prop, function(original) {
        const wrapOptions = { mechanism: {
          data: { handler: getFunctionName(original) },
          handled: false,
          type: `auto.browser.browserapierrors.xhr.${prop}`
        } };
        const originalFunction = getOriginalFunction(original);
        if (originalFunction) wrapOptions.mechanism.data.handler = getFunctionName(originalFunction);
        return wrap(original, wrapOptions);
      });
    });
    return originalSend.apply(this, args);
  };
}
function _wrapEventTarget(target, integrationOptions) {
  const proto = WINDOW3[target]?.prototype;
  if (!proto?.hasOwnProperty?.("addEventListener")) return;
  fill(proto, "addEventListener", function(original) {
    return function(eventName, fn, options) {
      try {
        if (isEventListenerObject(fn)) fn.handleEvent = wrap(fn.handleEvent, { mechanism: {
          data: {
            handler: getFunctionName(fn),
            target
          },
          handled: false,
          type: "auto.browser.browserapierrors.handleEvent"
        } });
      } catch {
      }
      if (integrationOptions.unregisterOriginalCallbacks) unregisterOriginalCallback(this, eventName, fn);
      return original.apply(this, [
        eventName,
        wrap(fn, { mechanism: {
          data: {
            handler: getFunctionName(fn),
            target
          },
          handled: false,
          type: "auto.browser.browserapierrors.addEventListener"
        } }),
        options
      ]);
    };
  });
  fill(proto, "removeEventListener", function(originalRemoveEventListener) {
    return function(eventName, fn, options) {
      try {
        if (Object.prototype.hasOwnProperty.call(fn, "__sentry_wrapped__")) {
          const originalEventHandler = fn.__sentry_wrapped__;
          if (originalEventHandler) originalRemoveEventListener.call(this, eventName, originalEventHandler, options);
        }
      } catch {
      }
      return originalRemoveEventListener.call(this, eventName, fn, options);
    };
  });
}
function isEventListenerObject(obj) {
  return typeof obj.handleEvent === "function";
}
function unregisterOriginalCallback(target, eventName, fn) {
  if (target && typeof target === "object" && "removeEventListener" in target && typeof target.removeEventListener === "function") target.removeEventListener(eventName, fn);
}

// node_modules/@sentry/browser/build/npm/esm/prod/integrations/browsersession.js
var browserSessionIntegration = defineIntegration((options = {}) => {
  const lifecycle = options.lifecycle ?? "page";
  return {
    name: "BrowserSession",
    setupOnce() {
      if (typeof WINDOW3.document === "undefined") {
        DEBUG_BUILD4 && debug.warn("Using the `browserSessionIntegration` in non-browser environments is not supported.");
        return;
      }
      startSession({ ignoreDuration: true });
      let initialSessionSent = false;
      whenIdleOrHidden(() => {
        if (!initialSessionSent) {
          captureSession();
          initialSessionSent = true;
        }
      });
      const isolationScope = getIsolationScope();
      let previousUser = isolationScope.getUser();
      isolationScope.addScopeListener((scope) => {
        const maybeNewUser = scope.getUser();
        if (previousUser?.id !== maybeNewUser?.id || previousUser?.ip_address !== maybeNewUser?.ip_address) {
          previousUser = maybeNewUser;
          if (initialSessionSent) captureSession();
        }
      });
      if (lifecycle === "route") addHistoryInstrumentationHandler(({ from, to }) => {
        if (from !== to) {
          startSession({ ignoreDuration: true });
          captureSession();
          initialSessionSent = true;
        }
      });
    }
  };
});

// node_modules/@sentry/browser/build/npm/esm/prod/integrations/culturecontext.js
var INTEGRATION_NAME11 = "CultureContext";
var _cultureContextIntegration = (() => {
  return {
    name: INTEGRATION_NAME11,
    preprocessEvent(event) {
      const culture = getCultureContext();
      if (culture) event.contexts = {
        ...event.contexts,
        culture: {
          ...culture,
          ...event.contexts?.culture
        }
      };
    },
    processSegmentSpan(span) {
      const culture = getCultureContext();
      if (culture) safeSetSpanJSONAttributes(span, {
        [Ca]: culture.locale,
        [qa]: culture.timezone,
        [xa]: culture.calendar
      });
    }
  };
});
var cultureContextIntegration = defineIntegration(_cultureContextIntegration);
function getCultureContext() {
  try {
    const intl = WINDOW3.Intl;
    if (!intl) return;
    const options = intl.DateTimeFormat().resolvedOptions();
    return {
      locale: options.locale,
      timezone: options.timeZone,
      calendar: options.calendar
    };
  } catch {
    return;
  }
}

// node_modules/@sentry/browser/build/npm/esm/prod/instrument/globalHandlers.js
function addGlobalErrorHandler(handler) {
  addHandler("error", handler);
  maybeInstrument("error", () => WINDOW3.addEventListener?.("error", triggerGlobalErrorHandlers));
}
function addGlobalUnhandledRejectionHandler(handler) {
  addHandler("unhandledrejection", handler);
  maybeInstrument("unhandledrejection", () => WINDOW3.addEventListener?.("unhandledrejection", triggerGlobalUnhandledRejectionHandlers));
}
function triggerGlobalErrorHandlers(event) {
  triggerHandlers("error", getHandlerDataFromErrorEvent(event));
}
function triggerGlobalUnhandledRejectionHandlers(event) {
  triggerHandlers("unhandledrejection", event);
}
function getHandlerDataFromErrorEvent(event) {
  if (isErrorEvent(event)) {
    const { message, filename, lineno, colno, error: error2 } = event;
    return {
      msg: message,
      url: filename,
      line: lineno,
      column: colno,
      error: error2
    };
  }
  return { msg: event };
}

// node_modules/@sentry/browser/build/npm/esm/prod/integrations/globalhandlers.js
var INTEGRATION_NAME12 = "GlobalHandlers";
var _globalHandlersIntegration = ((options = {}) => {
  const _options = {
    onerror: true,
    onunhandledrejection: true,
    ...options
  };
  return {
    name: INTEGRATION_NAME12,
    setupOnce() {
      Error.stackTraceLimit = 50;
    },
    setup(client) {
      if (_options.onerror) {
        _installGlobalOnErrorHandler(client);
        globalHandlerLog("onerror");
      }
      if (_options.onunhandledrejection) {
        _installGlobalOnUnhandledRejectionHandler(client);
        globalHandlerLog("onunhandledrejection");
      }
    }
  };
});
var globalHandlersIntegration = defineIntegration(_globalHandlersIntegration);
function _installGlobalOnErrorHandler(client) {
  addGlobalErrorHandler((data) => {
    const { stackParser, attachStacktrace } = getOptions();
    if (getClient() !== client || shouldIgnoreOnError(data)) return;
    const { msg, url, line, column, error: error2 } = data;
    const event = _enhanceEventWithInitialFrame(eventFromUnknownInput2(stackParser, error2 || msg, void 0, attachStacktrace, false), url, line, column);
    event.level = "error";
    captureEvent(event, {
      originalException: error2,
      mechanism: {
        handled: false,
        type: "auto.browser.global_handlers.onerror"
      }
    });
  });
}
function _installGlobalOnUnhandledRejectionHandler(client) {
  addGlobalUnhandledRejectionHandler((e3) => {
    const { stackParser, attachStacktrace } = getOptions();
    if (getClient() !== client || shouldIgnoreOnError()) return;
    const error2 = _getUnhandledRejectionError(e3);
    const event = isPrimitive(error2) ? _eventFromRejectionWithPrimitive(error2) : eventFromUnknownInput2(stackParser, error2, void 0, attachStacktrace, true);
    event.level = "error";
    captureEvent(event, {
      originalException: error2,
      mechanism: {
        handled: false,
        type: "auto.browser.global_handlers.onunhandledrejection"
      }
    });
  });
}
function _getUnhandledRejectionError(error2) {
  if (isPrimitive(error2)) return error2;
  try {
    if ("reason" in error2) return error2.reason;
    if ("detail" in error2 && "reason" in error2.detail) return error2.detail.reason;
  } catch {
  }
  return error2;
}
function _eventFromRejectionWithPrimitive(reason) {
  return { exception: { values: [{
    type: "UnhandledRejection",
    value: `Non-Error promise rejection captured with value: ${String(reason)}`
  }] } };
}
function _enhanceEventWithInitialFrame(event, url, lineno, colno) {
  const e3 = event.exception = event.exception || {};
  const ev = e3.values = e3.values || [];
  const ev0 = ev[0] = ev[0] || {};
  const ev0s = ev0.stacktrace = ev0.stacktrace || {};
  const ev0sf = ev0s.frames = ev0s.frames || [];
  if (ev0sf.length === 0) ev0sf.push({
    colno,
    lineno,
    filename: getFilenameFromUrl(url) ?? getLocationHref(),
    function: UNKNOWN_FUNCTION,
    in_app: true
  });
  return event;
}
function globalHandlerLog(type) {
  DEBUG_BUILD4 && debug.log(`Global Handler attached: ${type}`);
}
function getOptions() {
  return getClient()?.getOptions() || {
    stackParser: () => [],
    attachStacktrace: false
  };
}
function getFilenameFromUrl(url) {
  if (!isString(url) || url.length === 0) return;
  if (url.startsWith("data:")) return `<${stripDataUrlContent(url, false)}>`;
  return url;
}

// node_modules/@sentry/browser/build/npm/esm/prod/integrations/httpcontext.js
var httpContextIntegration = defineIntegration(() => {
  return {
    name: "HttpContext",
    preprocessEvent(event, _hint, client) {
      if (!WINDOW3.navigator && !WINDOW3.location && !WINDOW3.document) return;
      const { url, headers: collectedHeaders } = getHttpRequestData(client);
      const behavior = client.getDataCollectionOptions().httpHeaders.request;
      const userHeaders = Object.entries(event.request?.headers ?? {}).filter(([key]) => !(key in collectedHeaders));
      const headers = {
        ...filterKeyValueData(collectedHeaders, behavior),
        ...Object.fromEntries(userHeaders)
      };
      event.request = {
        url: filterCollectedUrl(url, client),
        ...event.request,
        ...Object.keys(headers).length > 0 ? { headers } : { headers: void 0 }
      };
    },
    processSpan(span, client) {
      if (!WINDOW3.navigator && !WINDOW3.location && !WINDOW3.document) return;
      const reqData = getHttpRequestData(client);
      const headers = filterKeyValueData(reqData.headers, client.getDataCollectionOptions().httpHeaders.request);
      const referer = headers["Referer"];
      const { hostname, protocol } = WINDOW3.location || {};
      safeSetSpanJSONAttributes(span, {
        [s_]: headers["User-Agent"],
        [Ib]: protocol === "file:" || hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || !!hostname?.endsWith(".localhost"),
        ...span.is_segment && {
          [Fy]: span.attributes?.[Vb] !== "http.client" ? filterCollectedUrl(reqData.url) : void 0,
          [`${bl}.referer`]: referer ? [referer] : void 0
        }
      });
    }
  };
});

// node_modules/@sentry/browser/build/npm/esm/prod/integrations/linkederrors.js
var DEFAULT_KEY = "cause";
var DEFAULT_LIMIT = 5;
var INTEGRATION_NAME13 = "LinkedErrors";
var _linkedErrorsIntegration = ((options = {}) => {
  const limit = options.limit || DEFAULT_LIMIT;
  const key = options.key || DEFAULT_KEY;
  return {
    name: INTEGRATION_NAME13,
    preprocessEvent(event, hint, client) {
      const options2 = client.getOptions();
      applyAggregateErrorsToEvent(exceptionFromError2, options2.stackParser, key, limit, event, hint);
    }
  };
});
var linkedErrorsIntegration = defineIntegration(_linkedErrorsIntegration);

// node_modules/@sentry/browser/build/npm/esm/prod/normalizeStringifyValue.js
var HTML_ELEMENT_CONSTRUCTOR_NAME_REGEX = /^HTML(\w*)Element$/;
function normalizeStringifyValue(value) {
  if (typeof window !== "undefined" && value === window) return "[Window]";
  if (typeof document !== "undefined" && value === document) return "[Document]";
  if (isElement2(value)) {
    const objName = getConstructorName2(value);
    if (HTML_ELEMENT_CONSTRUCTOR_NAME_REGEX.test(objName)) return `[HTMLElement: ${htmlTreeAsString(value)}]`;
  }
}
function getConstructorName2(value) {
  const prototype = Object.getPrototypeOf(value);
  return prototype?.constructor ? prototype.constructor.name : "null prototype";
}

// node_modules/@sentry/browser/build/npm/esm/prod/utils/detectBrowserExtension.js
function checkAndWarnIfIsEmbeddedBrowserExtension() {
  if (_isEmbeddedBrowserExtension()) {
    if (DEBUG_BUILD4) consoleSandbox(() => {
      console.error("[Sentry] You cannot use Sentry.init() in a browser extension, see: https://docs.sentry.io/platforms/javascript/best-practices/browser-extensions/");
    });
    return true;
  }
  return false;
}
function _isEmbeddedBrowserExtension() {
  if (typeof WINDOW3.window === "undefined") return false;
  const _window = WINDOW3;
  if (_window.nw) return false;
  if (!(_window["chrome"] || _window["browser"])?.runtime?.id) return false;
  const href = getLocationHref();
  return !(WINDOW3 === WINDOW3.top && /^(?:chrome-extension|moz-extension|ms-browser-extension|safari-web-extension):\/\//.test(href));
}

// node_modules/@sentry/browser/build/npm/esm/prod/sdk.js
function getDefaultIntegrations(_options) {
  return [
    eventFiltersIntegration(),
    functionToStringIntegration(),
    conversationIdIntegration(),
    browserApiErrorsIntegration(),
    breadcrumbsIntegration(),
    consoleIntegration(),
    globalHandlersIntegration(),
    linkedErrorsIntegration(),
    dedupeIntegration(),
    httpContextIntegration(),
    cultureContextIntegration(),
    browserSessionIntegration()
  ];
}
function init(userOptions = {}) {
  const options = captureOptionsSetByUser(userOptions);
  const shouldDisableBecauseIsBrowserExtenstion = !options.skipBrowserExtensionCheck && checkAndWarnIfIsEmbeddedBrowserExtension();
  let defaultIntegrations = options.defaultIntegrations == null ? getDefaultIntegrations(options) : options.defaultIntegrations;
  const integrations = getIntegrationsToSetup({
    integrations: options.integrations,
    defaultIntegrations
  });
  const clientOptions = {
    ...options,
    ...resolveBrowserTunnelOption(options),
    enabled: shouldDisableBecauseIsBrowserExtenstion ? false : options.enabled,
    stackParser: stackParserFromStackParserOptions(options.stackParser || defaultStackParser),
    integrations,
    transport: options.transport || makeFetchTransport
  };
  setNormalizeStringifier(normalizeStringifyValue);
  return initAndBind(BrowserClient, clientOptions);
}

// node_modules/@sentry/browser/build/npm/esm/prod/tracing/utils.js
function baggageHeaderHasSentryValues(baggageHeader) {
  return baggageHeader.split(",").some((value) => value.trim().startsWith("sentry-"));
}
function getFullURL(url) {
  try {
    return new URL(url, WINDOW3.location?.href).href;
  } catch {
    return;
  }
}
function isPerformanceResourceTiming(entry) {
  return entry.entryType === "resource" && "initiatorType" in entry && typeof entry.nextHopProtocol === "string" && (entry.initiatorType === "fetch" || entry.initiatorType === "xmlhttprequest");
}
function createHeadersSafely(headers) {
  try {
    return new Headers(headers);
  } catch {
    return;
  }
}

// node_modules/@sentry/browser/build/npm/esm/prod/tracing/request.js
function instrumentFetchRequests(client, options) {
  const { enableHTTPTimings = true, onRequestSpanStart, onRequestSpanEnd } = options;
  const { shouldCreateSpan, shouldAttachHeadersWithTargets, spans, propagateTraceparent } = getRequestSpanContext(client, options);
  addFetchInstrumentationHandler((handlerData) => {
    const createdSpan = instrumentFetchRequest(handlerData, shouldCreateSpan, shouldAttachHeadersWithTargets, spans, {
      propagateTraceparent,
      onRequestSpanEnd,
      urlBase: WINDOW3.location?.href
    });
    if (createdSpan) {
      const fullUrl = getFullURL(handlerData.fetchData.url);
      const host = fullUrl ? parseUrl(fullUrl).host?.replace(/^.*@/, "") : void 0;
      const sanitizedFullUrl = fullUrl ? stripDataUrlContent(fullUrl) : void 0;
      createdSpan.setAttributes({
        [Fy]: filterCollectedUrl(sanitizedFullUrl),
        [zg]: host
      });
      if (enableHTTPTimings) addHTTPTimings(createdSpan, client);
      onRequestSpanStart?.(createdSpan, { headers: handlerData.headers });
    }
  });
}
function instrumentXhrRequests(client, options) {
  const { enableHTTPTimings = true, onRequestSpanStart, onRequestSpanEnd } = options;
  const { shouldCreateSpan, shouldAttachHeadersWithTargets, spans, propagateTraceparent } = getRequestSpanContext(client, options);
  addXhrInstrumentationHandler((handlerData) => {
    const createdSpan = xhrCallback(handlerData, shouldCreateSpan, shouldAttachHeadersWithTargets, spans, propagateTraceparent, onRequestSpanEnd);
    if (createdSpan) {
      if (enableHTTPTimings) addHTTPTimings(createdSpan, client);
      onRequestSpanStart?.(createdSpan, { headers: createHeadersSafely(handlerData.xhr.__sentry_xhr_v3__?.request_headers) });
    }
  });
}
function getRequestSpanContext(client, { shouldCreateSpanForRequest, tracePropagationTargets }) {
  return {
    shouldCreateSpan: typeof shouldCreateSpanForRequest === "function" ? shouldCreateSpanForRequest : () => true,
    shouldAttachHeadersWithTargets: (url) => shouldAttachHeaders(url, tracePropagationTargets),
    spans: {},
    propagateTraceparent: client.getOptions().propagateTraceparent
  };
}
var HTTP_TIMING_WAIT_MS = 300;
function addHTTPTimings(span, client) {
  const url = spanToJSON(span).attributes[Fy];
  if (!url || typeof url !== "string") return;
  let onEntryFound = () => void setTimeout(unsubscribePerformanceObsever);
  if (hasSpanStreamingEnabled(client)) {
    const originalEnd = span.end.bind(span);
    span.end = (endTimestamp) => {
      const capturedEndTimestamp = endTimestamp ?? timestampInSeconds();
      let isEnded = false;
      const endSpanAndCleanup = () => {
        if (isEnded) return;
        isEnded = true;
        setTimeout(unsubscribePerformanceObsever);
        originalEnd(capturedEndTimestamp);
        clearTimeout(fallbackTimeout);
      };
      onEntryFound = endSpanAndCleanup;
      const fallbackTimeout = setTimeout(endSpanAndCleanup, HTTP_TIMING_WAIT_MS);
    };
  }
  const unsubscribePerformanceObsever = addPerformanceInstrumentationHandler("resource", ({ entries }) => {
    entries.forEach((entry) => {
      if (isPerformanceResourceTiming(entry) && entry.name.endsWith(url)) {
        span.setAttributes(resourceTimingToSpanAttributes(entry));
        onEntryFound();
      }
    });
  });
}
function shouldAttachHeaders(targetUrl, tracePropagationTargets) {
  const href = getLocationHref();
  if (!href) {
    const isRelativeSameOriginRequest = !!targetUrl.match(/^\/(?!\/)/);
    if (!tracePropagationTargets) return isRelativeSameOriginRequest;
    else return matchesTracePropagationTargets(targetUrl, tracePropagationTargets);
  } else {
    let resolvedUrl;
    let currentOrigin;
    try {
      resolvedUrl = new URL(targetUrl, href);
      currentOrigin = new URL(href).origin;
    } catch {
      return false;
    }
    const isSameOriginRequest = resolvedUrl.origin === currentOrigin;
    if (!tracePropagationTargets) return isSameOriginRequest;
    else return matchesTracePropagationTargets(resolvedUrl.toString(), tracePropagationTargets) || isSameOriginRequest && matchesTracePropagationTargets(resolvedUrl.pathname, tracePropagationTargets);
  }
}
function xhrCallback(handlerData, shouldCreateSpan, shouldAttachHeaders2, spans, propagateTraceparent, onRequestSpanEnd) {
  const xhr = handlerData.xhr;
  const sentryXhrData = xhr?.[SENTRY_XHR_DATA_KEY];
  if (!xhr || xhr.__sentry_own_request__ || !sentryXhrData) return;
  const { url, method } = sentryXhrData;
  const shouldCreateSpanResult = hasSpansEnabled() && shouldCreateSpan(url);
  if (handlerData.endTimestamp) {
    const spanId = xhr.__sentry_xhr_span_id__;
    if (!spanId) return;
    const span2 = spans[spanId];
    if (span2) {
      if (shouldCreateSpanResult && sentryXhrData.status_code !== void 0) {
        setHttpStatus(span2, sentryXhrData.status_code);
        span2.end();
        onRequestSpanEnd?.(span2, {
          headers: createHeadersSafely(parseXhrResponseHeaders(xhr)),
          error: handlerData.error
        });
      }
      delete spans[spanId];
    }
    return;
  }
  const fullUrl = getFullURL(url);
  const parsedUrl = fullUrl ? parseUrl(fullUrl) : parseUrl(url);
  const sanitizedFullUrl = fullUrl ? stripDataUrlContent(fullUrl) : void 0;
  const urlForSpanName = stripDataUrlContent(stripUrlQueryAndFragment(url));
  const client = getClient();
  const hasParent = !!getActiveSpan();
  const shouldEmitSpan = hasParent || !!client && hasSpanStreamingEnabled(client);
  const host = parsedUrl?.host?.replace(/^.*@/, "");
  const domain = getUrlDomain(fullUrl || url);
  const streamedName = domain ? `${method} ${domain}` : method;
  const span = shouldCreateSpanResult && shouldEmitSpan ? startInactiveSpan2({
    name: !!client && hasSpanStreamingEnabled(client) ? streamedName : `${method} ${urlForSpanName}`,
    attributes: {
      type: "xhr",
      [gl]: method,
      [Fy]: filterCollectedUrl(sanitizedFullUrl),
      [zg]: host,
      [Wy]: domain,
      [Wb]: "auto.http.browser",
      [Vb]: CE,
      [Ab]: "client",
      [Hy]: host ? parsedUrl?.path || "/" : void 0,
      [i_]: host ? parsedUrl?.protocol : void 0,
      [e_]: filterCollectedUrlQuery(getUrlQuery(parsedUrl?.search)),
      [jy]: filterCollectedUrlFragment(getUrlFragment(parsedUrl?.hash))
    }
  }) : new SentryNonRecordingSpan();
  const spanForTraceHeaders = spanIsIgnored(span) && hasParent ? void 0 : span;
  if (shouldCreateSpanResult && !shouldEmitSpan) client?.recordDroppedEvent("no_parent_span", "span");
  xhr.__sentry_xhr_span_id__ = span.spanContext().spanId;
  spans[xhr.__sentry_xhr_span_id__] = span;
  if (shouldAttachHeaders2(url)) addTracingHeadersToXhrRequest(xhr, hasSpansEnabled() && shouldEmitSpan ? spanForTraceHeaders : void 0, propagateTraceparent);
  if (client) client.emit("beforeOutgoingRequestSpan", span, handlerData);
  return span;
}
function addTracingHeadersToXhrRequest(xhr, span, propagateTraceparent) {
  const { "sentry-trace": sentryTrace, baggage, traceparent } = getTraceData({
    span,
    propagateTraceparent
  });
  if (sentryTrace) setHeaderOnXhr(xhr, sentryTrace, baggage, traceparent);
}
function setHeaderOnXhr(xhr, sentryTraceHeader, sentryBaggageHeader, traceparentHeader) {
  const originalHeaders = xhr.__sentry_xhr_v3__?.request_headers;
  if (originalHeaders?.["sentry-trace"] || !xhr.setRequestHeader) return;
  try {
    xhr.setRequestHeader("sentry-trace", sentryTraceHeader);
    if (traceparentHeader && !originalHeaders?.["traceparent"]) xhr.setRequestHeader("traceparent", traceparentHeader);
    if (sentryBaggageHeader) {
      const originalBaggageHeader = originalHeaders?.["baggage"];
      if (!originalBaggageHeader || !baggageHeaderHasSentryValues(originalBaggageHeader)) xhr.setRequestHeader("baggage", sentryBaggageHeader);
    }
  } catch {
  }
}

// node_modules/@sentry/browser/build/npm/esm/prod/integrations/webVitals.js
var WEB_VITALS_INTEGRATION_NAME = "WebVitals";
var webVitalsIntegration = defineIntegration((options = {}) => {
  const { ignore = [], softNavigations = true, bfcacheNavigations = true } = options;
  const ignored = new Set(ignore);
  return {
    name: WEB_VITALS_INTEGRATION_NAME,
    setup(client) {
      const spanStreamingEnabled = hasSpanStreamingEnabled(client);
      const reportSoftNavs = softNavigations && spanStreamingEnabled && supportsSoftNavigations();
      const reportBfcache = bfcacheNavigations && spanStreamingEnabled;
      const perNavigation = reportSoftNavs || reportBfcache;
      if (reportSoftNavs) {
        enableSoftNavigationReporting();
        startSoftNavigationCorrelation(client);
      }
      if (reportBfcache) enableBfcacheReporting();
      const trackClsOnPageloadSpan = !spanStreamingEnabled && !ignored.has("cls");
      const trackLcpOnPageloadSpan = !spanStreamingEnabled && !ignored.has("lcp");
      const finalizeWebVitals = startTrackingWebVitals({
        trackCls: trackClsOnPageloadSpan,
        trackLcp: trackLcpOnPageloadSpan,
        client
      });
      const pageloadSpans = /* @__PURE__ */ new WeakSet();
      client.on("afterStartPageLoadSpan", (span) => {
        pageloadSpans.add(span);
      });
      client.on("spanEnd", (span) => {
        if (!pageloadSpans.delete(span)) return;
        finalizeWebVitals();
        addWebVitalsToSpan(span, {
          recordClsOnPageloadSpan: trackClsOnPageloadSpan,
          recordLcpOnPageloadSpan: trackLcpOnPageloadSpan,
          spanStreamingEnabled
        });
      });
      if (spanStreamingEnabled) {
        if (!ignored.has("lcp")) trackLcpAsSpan(client, perNavigation);
        if (!ignored.has("cls")) trackClsAsSpan(client, perNavigation);
      }
      if (!ignored.has("inp")) trackInpAsSpan(client, perNavigation);
    },
    afterAllSetup() {
      if (!ignored.has("inp")) registerInpInteractionListener();
    }
  };
});

// node_modules/@sentry/browser/build/npm/esm/prod/tracing/backgroundtab.js
function registerBackgroundTabDetection() {
  if (WINDOW3.document) WINDOW3.document.addEventListener("visibilitychange", () => {
    const activeSpan = getActiveSpan();
    if (!activeSpan) return;
    const rootSpan = getRootSpan(activeSpan);
    if (WINDOW3.document.hidden && rootSpan) {
      const cancelledStatus = "cancelled";
      const { attributes: { [Vb]: op }, status } = spanToJSON(rootSpan);
      if (DEBUG_BUILD4) debug.log(`[Tracing] Transaction: ${cancelledStatus} -> since tab moved to the background, op: ${op}`);
      if (status === "ok") rootSpan.setStatus({
        code: SPAN_STATUS_ERROR,
        message: cancelledStatus
      });
      rootSpan.setAttribute(Lm, "document.hidden");
      rootSpan.end();
    }
  });
  else DEBUG_BUILD4 && debug.warn("[Tracing] Could not set up background tab detection due to lack of global document");
}

// node_modules/@sentry/browser/build/npm/esm/prod/tracing/spanErrorInstrumentation.js
function registerSpanErrorInstrumentation() {
  addGlobalErrorHandler(setActiveRootSpanErrorStatus);
  addGlobalUnhandledRejectionHandler(setActiveRootSpanErrorStatus);
}
function setActiveRootSpanErrorStatus() {
  const activeSpan = getActiveSpan();
  const rootSpan = activeSpan && getRootSpan(activeSpan);
  if (rootSpan) {
    const message = "internal_error";
    DEBUG_BUILD4 && debug.log(`[Tracing] Root span: ${message} -> Global error occurred`);
    rootSpan.setStatus({
      code: SPAN_STATUS_ERROR,
      message
    });
  }
}

// node_modules/@sentry/browser/build/npm/esm/prod/tracing/linkedTraces.js
var PREVIOUS_TRACE_KEY = "sentry_previous_trace";
var PREVIOUS_TRACE_TMP_SPAN_ATTRIBUTE = "sentry.previous_trace";
function linkTraces(client, { linkPreviousTrace, consistentTraceSampling }) {
  const useSessionStorage = linkPreviousTrace === "session-storage";
  let inMemoryPreviousTraceInfo = useSessionStorage ? getPreviousTraceFromSessionStorage() : void 0;
  client.on("spanStart", (span) => {
    if (getRootSpan(span) !== span) return;
    const oldPropagationContext = getCurrentScope().getPropagationContext();
    inMemoryPreviousTraceInfo = addPreviousTraceSpanLink(inMemoryPreviousTraceInfo, span, oldPropagationContext);
    if (useSessionStorage) storePreviousTraceInSessionStorage(inMemoryPreviousTraceInfo);
  });
  let isFirstTraceOnPageload = true;
  if (consistentTraceSampling) client.on("beforeSampling", (mutableSamplingContextData) => {
    if (!inMemoryPreviousTraceInfo) return;
    const scope = getCurrentScope();
    const currentPropagationContext = scope.getPropagationContext();
    if (isFirstTraceOnPageload && currentPropagationContext.parentSpanId) {
      isFirstTraceOnPageload = false;
      return;
    }
    scope.setPropagationContext({
      ...currentPropagationContext,
      dsc: {
        ...currentPropagationContext.dsc,
        sample_rate: String(inMemoryPreviousTraceInfo.sampleRate),
        sampled: String(spanContextSampled(inMemoryPreviousTraceInfo.spanContext))
      },
      sampleRand: inMemoryPreviousTraceInfo.sampleRand
    });
    mutableSamplingContextData.parentSampled = spanContextSampled(inMemoryPreviousTraceInfo.spanContext);
    mutableSamplingContextData.parentSampleRate = inMemoryPreviousTraceInfo.sampleRate;
    mutableSamplingContextData.spanAttributes = {
      ...mutableSamplingContextData.spanAttributes,
      [SEMANTIC_ATTRIBUTE_SENTRY_PREVIOUS_TRACE_SAMPLE_RATE]: inMemoryPreviousTraceInfo.sampleRate
    };
  });
}
function addPreviousTraceSpanLink(previousTraceInfo, span, oldPropagationContext) {
  const spanJson = spanToJSON(span);
  function getSampleRate() {
    try {
      const oldSampleRate = Number(spanJson.attributes[SEMANTIC_ATTRIBUTE_SENTRY_SAMPLE_RATE] ?? oldPropagationContext.dsc?.sample_rate);
      return Number.isNaN(oldSampleRate) ? 0 : oldSampleRate;
    } catch {
      return 0;
    }
  }
  const updatedPreviousTraceInfo = {
    spanContext: span.spanContext(),
    startTimestamp: spanJson.start_timestamp,
    sampleRate: getSampleRate(),
    sampleRand: oldPropagationContext.sampleRand
  };
  if (!previousTraceInfo) return updatedPreviousTraceInfo;
  const previousTraceSpanCtx = previousTraceInfo.spanContext;
  if (previousTraceSpanCtx.traceId === spanJson.trace_id) return previousTraceInfo;
  if (Date.now() / 1e3 - previousTraceInfo.startTimestamp <= 3600) {
    if (DEBUG_BUILD4) debug.log(`Adding previous_trace \`${JSON.stringify(previousTraceSpanCtx)}\` link to span \`${JSON.stringify({
      op: spanJson.attributes[Vb],
      ...span.spanContext()
    })}\``);
    span.addLink({
      context: previousTraceSpanCtx,
      attributes: { [wb]: "previous_trace" }
    });
    span.setAttribute(PREVIOUS_TRACE_TMP_SPAN_ATTRIBUTE, `${previousTraceSpanCtx.traceId}-${previousTraceSpanCtx.spanId}-${spanContextSampled(previousTraceSpanCtx) ? 1 : 0}`);
  }
  return updatedPreviousTraceInfo;
}
function storePreviousTraceInSessionStorage(previousTraceInfo) {
  try {
    WINDOW3.sessionStorage.setItem(PREVIOUS_TRACE_KEY, JSON.stringify(previousTraceInfo));
  } catch (e3) {
    DEBUG_BUILD4 && debug.warn("Could not store previous trace in sessionStorage", e3);
  }
}
function getPreviousTraceFromSessionStorage() {
  try {
    const previousTraceInfo = WINDOW3.sessionStorage?.getItem(PREVIOUS_TRACE_KEY);
    return JSON.parse(previousTraceInfo);
  } catch {
    return;
  }
}
function spanContextSampled(ctx) {
  return ctx.traceFlags === 1;
}

// node_modules/@sentry/browser/build/npm/esm/prod/integrations/linkedTraces.js
var _linkedTracesIntegration = ((options = {}) => {
  const { storage = "in-memory", consistentTraceSampling = false } = options;
  return {
    name: "LinkedTraces",
    setup(client) {
      if (isBotUserAgent()) return;
      linkTraces(client, {
        linkPreviousTrace: storage,
        consistentTraceSampling
      });
    }
  };
});
var linkedTracesIntegration = defineIntegration(_linkedTracesIntegration);

// node_modules/@sentry/browser/build/npm/esm/prod/integrations/fetchTracing.js
var INTEGRATION_NAME14 = "FetchTracing";
var _fetchTracingIntegration = ((options = {}) => {
  return {
    name: INTEGRATION_NAME14,
    setup(client) {
      if (isBotUserAgent()) return;
      instrumentFetchRequests(client, {
        ...options,
        tracePropagationTargets: client.getOptions().tracePropagationTargets
      });
    }
  };
});
var fetchTracingIntegration = defineIntegration(_fetchTracingIntegration);

// node_modules/@sentry/browser/build/npm/esm/prod/integrations/xhrTracing.js
var INTEGRATION_NAME15 = "XhrTracing";
var _xhrTracingIntegration = ((options = {}) => {
  return {
    name: INTEGRATION_NAME15,
    setup(client) {
      if (isBotUserAgent()) return;
      instrumentXhrRequests(client, {
        ...options,
        tracePropagationTargets: client.getOptions().tracePropagationTargets
      });
    }
  };
});
var xhrTracingIntegration = defineIntegration(_xhrTracingIntegration);

// node_modules/@sentry/browser/build/npm/esm/prod/tracing/browserTracingIntegration.js
var BROWSER_TRACING_INTEGRATION_ID = "BrowserTracing";
var DEFAULT_BROWSER_TRACING_OPTIONS = {
  ...TRACING_DEFAULTS,
  instrumentNavigation: true,
  instrumentBfcacheRestore: true,
  instrumentPageLoad: true,
  markBackgroundSpan: true,
  detectRedirects: true,
  enableReportPageLoaded: false
};
var DEFAULT_FORWARDED_OPTIONS = {
  enableInp: true,
  enableLongTask: true,
  enableLongAnimationFrame: true,
  traceFetch: true,
  traceXHR: true,
  linkPreviousTrace: "in-memory"
};
var browserTracingIntegrationFn = ((options = {}) => {
  if ("enableElementTiming" in options) consoleSandbox(() => {
    console.warn("[Sentry] `enableElementTiming` is deprecated and no longer has any effect. Use the standalone `elementTimingIntegration` instead.");
  });
  const { enableInp, webVitals, enableLongTask, enableLongAnimationFrame, ignoreResourceSpans, traceFetch, traceXHR, shouldCreateSpanForRequest, enableHTTPTimings, onRequestSpanStart, onRequestSpanEnd, linkPreviousTrace, consistentTraceSampling } = {
    ...DEFAULT_FORWARDED_OPTIONS,
    ...options
  };
  return _browserTracingIntegration(options, (client) => {
    if (!client.addIntegration) return;
    const ignore = webVitals?.ignore ?? [];
    client.addIntegration(webVitalsIntegration({
      ...webVitals,
      ignore: enableInp || ignore.includes("inp") ? ignore : [...ignore, "inp"]
    }));
    if (enableLongTask || enableLongAnimationFrame) client.addIntegration(longTasksIntegration({
      enableLongTask,
      enableLongAnimationFrame
    }));
    client.addIntegration(resourcesIntegration({ ignoreResourceSpans }));
    const requestOptions = {
      shouldCreateSpanForRequest,
      enableHTTPTimings,
      onRequestSpanStart,
      onRequestSpanEnd
    };
    if (traceFetch) client.addIntegration(fetchTracingIntegration(requestOptions));
    if (traceXHR) client.addIntegration(xhrTracingIntegration(requestOptions));
    if (linkPreviousTrace !== "off") client.addIntegration(linkedTracesIntegration({
      storage: linkPreviousTrace,
      consistentTraceSampling
    }));
  });
});
var browserTracingIntegration = defineIntegration(browserTracingIntegrationFn);
var browserTracingCoreIntegrationFn = ((options = {}) => _browserTracingIntegration(options));
var browserTracingCoreIntegration = defineIntegration(browserTracingCoreIntegrationFn);
function _browserTracingIntegration(options, addDefaultIntegrations) {
  const optionalWindowDocument = WINDOW3.document;
  const { beforeStartSpan, idleTimeout, finalTimeout, childSpanTimeout, markBackgroundSpan, instrumentPageLoad, instrumentNavigation, instrumentBfcacheRestore, detectRedirects, enableReportPageLoaded } = {
    ...DEFAULT_BROWSER_TRACING_OPTIONS,
    ...options
  };
  const _isBot = isBotUserAgent();
  let lastInteractionTimestamp;
  let _pageloadSpan;
  function _createRouteSpan(client, startSpanOptions, makeActive = true, url) {
    const isPageloadSpan = startSpanOptions.op === "pageload";
    const initialSpanName = startSpanOptions.name;
    const finalStartSpanOptions = beforeStartSpan ? beforeStartSpan(startSpanOptions) : startSpanOptions;
    const urlObject = parseStringToURLObject(url || getLocationHref());
    const attributes = {
      [Hy]: urlObject?.pathname,
      ...urlObject && !isURLObjectRelative(urlObject) && { [Fy]: filterCollectedUrl(urlObject.href) },
      ...finalStartSpanOptions.attributes
    };
    if (initialSpanName !== finalStartSpanOptions.name) attributes[mg] = "custom";
    finalStartSpanOptions.attributes = attributes;
    if (!makeActive) {
      const now = dateTimestampInSeconds();
      startInactiveSpan2({
        ...finalStartSpanOptions,
        startTime: now
      }).end(now);
      return;
    }
    const idleSpan = startIdleSpan(finalStartSpanOptions, {
      idleTimeout,
      finalTimeout,
      childSpanTimeout,
      disableAutoFinish: isPageloadSpan,
      trimIdleSpanEndTimestamp: !enableReportPageLoaded
    });
    if (isPageloadSpan && enableReportPageLoaded) _pageloadSpan = idleSpan;
    setActiveIdleSpan(client, idleSpan);
    function emitFinish() {
      if (optionalWindowDocument && ["interactive", "complete"].includes(optionalWindowDocument.readyState)) {
        client.emit("idleSpanEnableAutoFinish", idleSpan);
        optionalWindowDocument.removeEventListener("readystatechange", emitFinish);
      }
    }
    if (isPageloadSpan && !enableReportPageLoaded && optionalWindowDocument) {
      optionalWindowDocument.addEventListener("readystatechange", emitFinish);
      emitFinish();
    }
  }
  return {
    name: BROWSER_TRACING_INTEGRATION_ID,
    setup(client) {
      if (_isBot) {
        DEBUG_BUILD4 && debug.log("[Tracing] Skipping browserTracingIntegration setup for bot user agent.");
        return;
      }
      registerSpanErrorInstrumentation();
      if (detectRedirects && optionalWindowDocument) {
        const interactionHandler = () => {
          lastInteractionTimestamp = timestampInSeconds();
        };
        addEventListener("click", interactionHandler, { capture: true });
        addEventListener("keydown", interactionHandler, {
          capture: true,
          passive: true
        });
      }
      function maybeEndActiveSpan() {
        const activeSpan = getActiveIdleSpan(client);
        if (activeSpan && !spanToJSON(activeSpan).end_timestamp) {
          DEBUG_BUILD4 && debug.log(`[Tracing] Finishing current active span with op: ${spanToJSON(activeSpan).attributes[Vb]}`);
          activeSpan.setAttribute(Eb, "cancelled");
          activeSpan.end();
        }
      }
      client.on("beforeIdleSpanEnd", (span) => {
        if (getActiveIdleSpan(client) !== span) return;
        addPerformanceEntries(span, { spanStreamingEnabled: hasSpanStreamingEnabled(client) });
        setActiveIdleSpan(client, void 0);
        const scope = getCurrentScope();
        const oldPropagationContext = scope.getPropagationContext();
        scope.setPropagationContext({
          ...oldPropagationContext,
          traceId: span.spanContext().traceId,
          sampled: spanIsSampled(span),
          dsc: getDynamicSamplingContextFromSpan(span)
        });
        if (_pageloadSpan === span) _pageloadSpan = void 0;
      });
      client.on("startNavigationSpan", (startSpanOptions, navigationOptions) => {
        if (getClient() !== client) return;
        if (navigationOptions?.isRedirect) {
          DEBUG_BUILD4 && debug.warn("[Tracing] Detected redirect, navigation span will not be the root span, but a child span.");
          _createRouteSpan(client, {
            op: _,
            ...startSpanOptions
          }, false, navigationOptions.url);
          return;
        }
        lastInteractionTimestamp = void 0;
        maybeEndActiveSpan();
        const scope = getCurrentScope();
        scope.setPropagationContext({
          traceId: generateTraceId(),
          sampleRand: Math.random(),
          propagationSpanId: hasSpansEnabled() ? void 0 : generateSpanId()
        });
        scope.setSDKProcessingMetadata({ normalizedRequest: void 0 });
        _createRouteSpan(client, {
          op: E,
          ...startSpanOptions,
          parentSpan: null
        }, true, navigationOptions?.url);
      });
      client.on("startPageLoadSpan", (startSpanOptions, traceOptions = {}) => {
        if (getClient() !== client) return;
        maybeEndActiveSpan();
        const sentryTrace = traceOptions.sentryTrace || getMetaContent("sentry-trace") || getServerTiming("sentry-trace");
        const baggage = traceOptions.baggage || getMetaContent("baggage") || getServerTiming("baggage");
        const propagationContext = propagationContextFromHeaders(sentryTrace, baggage);
        const scope = getCurrentScope();
        scope.setPropagationContext(propagationContext);
        if (!hasSpansEnabled()) scope.getPropagationContext().propagationSpanId = generateSpanId();
        const requestData = getHttpRequestData(client);
        scope.setSDKProcessingMetadata({ normalizedRequest: {
          ...requestData,
          url: filterCollectedUrl(requestData.url, client)
        } });
        _createRouteSpan(client, {
          op: e,
          ...startSpanOptions
        });
      });
      client.on("endPageloadSpan", () => {
        if (enableReportPageLoaded && _pageloadSpan) {
          _pageloadSpan.setAttribute(Eb, "reportPageLoaded");
          _pageloadSpan.end();
        }
      });
      WINDOW3.addEventListener?.("pagehide", () => {
        const activeSpan = getActiveIdleSpan(client);
        if (activeSpan && !spanToJSON(activeSpan).end_timestamp) {
          activeSpan.setAttribute(Eb, "documentHidden");
          activeSpan.end();
        }
        client.flush();
      });
    },
    afterAllSetup(client) {
      if (_isBot) return;
      _INTERNAL_ensureBrowserSpanStreaming(client);
      addDefaultIntegrations?.(client);
      let startingUrl = getLocationHref();
      if (WINDOW3.location) {
        if (instrumentPageLoad) startBrowserTracingPageLoadSpan(client, {
          name: hasSpanStreamingEnabled(client) ? PAGELOAD_SPAN_NAME_FALLBACK : WINDOW3.location.pathname,
          attributes: {
            [mg]: "url",
            [Wb]: "auto.pageload.browser"
          }
        });
        if (instrumentNavigation) addHistoryInstrumentationHandler(({ to, from }) => {
          if (from === void 0 && startingUrl !== void 0 && startingUrl.indexOf(to) !== -1) {
            startingUrl = void 0;
            return;
          }
          startingUrl = void 0;
          const parsed = parseStringToURLObject(to);
          const activeSpan = getActiveIdleSpan(client);
          const navigationIsRedirect = activeSpan && detectRedirects && isRedirect(activeSpan, lastInteractionTimestamp);
          startBrowserTracingNavigationSpan(client, {
            name: hasSpanStreamingEnabled(client) ? NAVIGATION_SPAN_NAME_FALLBACK : parsed?.pathname || WINDOW3.location.pathname,
            attributes: {
              [mg]: "url",
              [Wb]: "auto.navigation.browser"
            }
          }, {
            url: to,
            isRedirect: navigationIsRedirect
          });
        });
        if (instrumentBfcacheRestore) WINDOW3.addEventListener?.("pageshow", (event) => {
          if (!event.persisted) return;
          startingUrl = void 0;
          startBrowserTracingNavigationSpan(client, {
            name: hasSpanStreamingEnabled(client) ? NAVIGATION_SPAN_NAME_FALLBACK : WINDOW3.location?.pathname || "/",
            attributes: {
              [mg]: "url",
              [Wb]: "auto.navigation.browser.bfcache",
              [$t]: "back-forward-cache"
            }
          }, { url: WINDOW3.location?.href });
        });
      }
      if (markBackgroundSpan) registerBackgroundTabDetection();
    }
  };
}
function startBrowserTracingPageLoadSpan(client, spanOptions, traceOptions) {
  const isFallbackSpanName = spanOptions.name === PAGELOAD_SPAN_NAME_FALLBACK;
  getCurrentScope().setTransactionName(isFallbackSpanName ? WINDOW3.location?.pathname : spanOptions.name);
  const timeOrigin = browserPerformanceTimeOrigin();
  const pageloadSpanOptions = {
    ...spanOptions,
    startTime: spanOptions.startTime ?? (timeOrigin ? timeOrigin / 1e3 : void 0)
  };
  client.emit("startPageLoadSpan", pageloadSpanOptions, traceOptions);
  const pageloadSpan = getActiveIdleSpan(client);
  if (pageloadSpan) client.emit("afterStartPageLoadSpan", pageloadSpan);
  return pageloadSpan;
}
function startBrowserTracingNavigationSpan(client, spanOptions, options) {
  const { url, isRedirect: isRedirect2 } = options || {};
  client.emit("beforeStartNavigationSpan", spanOptions, {
    isRedirect: isRedirect2,
    url
  });
  client.emit("startNavigationSpan", spanOptions, {
    isRedirect: isRedirect2,
    url
  });
  const scope = getCurrentScope();
  const isFallbackSpanName = spanOptions.name === NAVIGATION_SPAN_NAME_FALLBACK;
  scope.setTransactionName(isFallbackSpanName ? url && parseStringToURLObject(url)?.pathname || WINDOW3.location?.pathname : spanOptions.name);
  if (url && !isRedirect2) scope.setSDKProcessingMetadata({ normalizedRequest: {
    ...getHttpRequestData(client),
    url: filterCollectedUrl(url, client)
  } });
  return getActiveIdleSpan(client);
}
function getMetaContent(metaName) {
  return WINDOW3.document?.querySelector(`meta[name=${metaName}]`)?.getAttribute("content") || void 0;
}
function getServerTiming(name) {
  return WINDOW3.performance?.getEntriesByType?.("navigation")[0]?.serverTiming?.find((entry) => entry.name === name)?.description;
}
var ACTIVE_IDLE_SPAN_PROPERTY = "_sentry_idleSpan";
function getActiveIdleSpan(client) {
  return client[ACTIVE_IDLE_SPAN_PROPERTY];
}
function setActiveIdleSpan(client, span) {
  addNonEnumerableProperty(client, ACTIVE_IDLE_SPAN_PROPERTY, span);
}
var REDIRECT_THRESHOLD = 1.5;
function isRedirect(activeSpan, lastInteractionTimestamp) {
  const spanData = spanToJSON(activeSpan);
  const now = dateTimestampInSeconds();
  if (now - spanData.start_timestamp > REDIRECT_THRESHOLD) return false;
  if (lastInteractionTimestamp && now - lastInteractionTimestamp <= REDIRECT_THRESHOLD) return false;
  return true;
}

// src/sentry-ui-entry.js
var extensionRuntime = globalThis.browser?.runtime || globalThis.chrome?.runtime;
var extensionVersion = extensionRuntime?.getManifest?.().version;
init({
  dsn: "https://d194383c53fc2d19d20b44fa4a1bf647@o4508399609184256.ingest.us.sentry.io/4512602254082048",
  release: extensionVersion ? `poqum-wallet@${extensionVersion}` : void 0,
  environment: "production",
  integrations: [
    browserTracingIntegration(),
    replayIntegration({
      maskAllText: true,
      maskAllInputs: true,
      blockAllMedia: true,
      networkDetailAllowUrls: []
    })
  ],
  tracesSampleRate: 0.1,
  replaysSessionSampleRate: 0.05,
  replaysOnErrorSampleRate: 1,
  sendDefaultPii: false
});
/*! Bundled license information:

@sentry/core/build/esm/utils/env.js:
  (*! __SENTRY_SDK_SOURCE__ *)

@sentry/replay/build/npm/esm/index.js:
  (*! *****************************************************************************
  Copyright (c) Microsoft Corporation.
  
  Permission to use, copy, modify, and/or distribute this software for any
  purpose with or without fee is hereby granted.
  
  THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
  REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
  AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
  INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
  LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
  OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
  PERFORMANCE OF THIS SOFTWARE.
  ***************************************************************************** *)
*/
