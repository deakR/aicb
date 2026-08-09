import NodeCache from "node-cache";
import { logger } from "../logger.js";
import { CONFIG } from "../../config.js";

export const apiCache = new NodeCache();

// Stale-While-Revalidate Cache Strategy
// Data is served immediately from cache. If it's older than STALE_MS,
// a background refresh is fired so the NEXT request gets fresh data.
export const STALE_MS = 10 * 60 * 1000; // 10 minutes — start background refresh after this age
export const HARD_TTL_S = 7 * 24 * 60 * 60; // 7 days — node-cache hard expiry (safety net)
export const SLOTS_TTL_S = 45; // Short-lived cache; availability can change quickly.

const fetchedAtMap = new Map<string, number>();

export function markFetched(key: string) {
  fetchedAtMap.set(key, Date.now());
}

export function ageMs(key: string): number {
  const t = fetchedAtMap.get(key);
  return t !== undefined ? Date.now() - t : Infinity;
}

export function clearFetchTracking() {
  fetchedAtMap.clear();
}

const refreshingKeys = new Set<string>();

export async function withStaleWhileRevalidate<T>(
  key: string,
  fetchFn: () => Promise<T>,
  forceRefresh = false
): Promise<T> {
  if (!forceRefresh) {
    const cached = apiCache.get<T>(key);
    if (cached !== undefined) {
      if (ageMs(key) > STALE_MS && !refreshingKeys.has(key)) {
        logger.info("[Cache] Stale entry — revalidating in background", { key });
        refreshingKeys.add(key);
        fetchFn()
          .finally(() => refreshingKeys.delete(key))
          .catch((err) => logger.error("[Cache] Background refresh failed", { key, error: err.message }));
      }
      return cached;
    }
  }

  // Cache miss or forced refresh — must fetch synchronously
  return fetchFn();
}

// Customer-site page URLs, matching the main app's routes. Cards link here so a
// user can read the full page before committing to a booking or an order.
export const PROFILE_URL = `${CONFIG.CLIENT_BASE_URL}/doctor-profile`;
export const PRODUCT_URL = `${CONFIG.CLIENT_BASE_URL}/product-details`;
export const LABORATORY_URL = `${CONFIG.CLIENT_BASE_URL}/laboratory-details`;

// Dynamic Fetch Wrappers with Timeout & Retries

// Re-creates the AbortSignal on each attempt to avoid using an already aborted signal.
// Exported (not just used internally) because a few callers need the raw,
// non-throwing Response — e.g. to build a custom error message from the body.
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  timeoutMs?: number,
  attempts = 2,
  delayMs = 500
): Promise<Response> {
  for (let i = 1; i <= attempts; i++) {
    try {
      const signal = timeoutMs ? AbortSignal.timeout(timeoutMs) : init.signal;
      const res = await fetch(url, { ...init, signal });
      return res;
    } catch (err: any) {
      if (i === attempts) {
        throw err;
      }
      logger.warn(`[MedvibesClient] Fetch to ${url} failed (attempt ${i}/${attempts}): ${err.message || err}. Retrying...`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw new Error(`Fetch failed for ${url}`);
}

export async function publicFetch(
  url: string,
  options: RequestInit = {},
  timeoutMs = 90000
): Promise<Response> {
  const response = await fetchWithRetry(url, options, timeoutMs);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }
  return response;
}
