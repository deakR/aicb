// Per-request log correlation context, propagated through async work via
// AsyncLocalStorage so every logger.* call can tag its line with the
// requestId/sessionId/userId it belongs to without threading them through
// every function signature.
import { AsyncLocalStorage } from "async_hooks";

export interface LogContext {
  requestId?: string;
  sessionId?: string;
  userId?: number;
  path?: string;
  method?: string;
}

const storage = new AsyncLocalStorage<LogContext>();

export function runWithLogContext<T>(ctx: LogContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

export function getLogContext(): LogContext {
  return storage.getStore() ?? {};
}

// Attach extra fields to the current request's context (e.g. userId once the
// user authenticates mid-request). Safe to call without an active context.
export function setLogContext(patch: Partial<LogContext>): void {
  const store = storage.getStore();
  if (store) Object.assign(store, patch);
}
