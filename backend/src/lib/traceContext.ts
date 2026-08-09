// Per-request trace log via AsyncLocalStorage, surfaced on DEBUG_LLM.
import { AsyncLocalStorage } from "async_hooks";

export const traceStorage = new AsyncLocalStorage<string[]>();

// Appends a trace message to the current request's asynchronous execution log.
// @param message - The text describing the checkpoint event.
export function addTrace(message: string) {
  const store = traceStorage.getStore();
  if (store) {
    const timestamp = new Date().toISOString().split("T")[1].slice(0, -1);
    store.push(`[${timestamp}] ${message}`);
  }
}
