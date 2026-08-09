import NodeCache from "node-cache";
import { logger } from "./logger.js";

export interface UserSession {
  token: string;
  userId: number;
  customerId: number;
  partnerId?: number;
  name: string;
  loggedInAt: number;
  activeDomain?: string;
  activeFlow?: any; // Legacy compatibility property for /api/clear-flow endpoint
}

// 6-hour TTL matches the auth JWT expiry
const userSessionCache = new NodeCache({ stdTTL: 6 * 60 * 60, checkperiod: 300 });

// after login or flow state changes
export function saveUserSession(sessionId: string, session: UserSession): void {
  userSessionCache.set(sessionId, session);
  logger.info("[UserSession] Saved", { sessionId, userId: session.userId, customerId: session.customerId });
}

// Returns undefined for guests.
export function getUserSession(sessionId: string): UserSession | undefined {
  return userSessionCache.get<UserSession>(sessionId);
}

// called on logout or manual session clear.
export function clearUserSession(sessionId: string): void {
  userSessionCache.del(sessionId);
  logger.info("[UserSession] Cleared", { sessionId });
}

// Guest Pending Intent Store (stores guest queries before login; TTL: 10 minutes)

const guestPendingIntentCache = new NodeCache({ stdTTL: 10 * 60, checkperiod: 120 });

export function saveGuestPendingIntent(sessionId: string, message: string): void {
  guestPendingIntentCache.set(sessionId, message);
  logger.info("[GuestIntent] Pending intent saved", { sessionId, messageLength: message.length });
}

export function getAndClearGuestPendingIntent(sessionId: string): string | undefined {
  const msg = guestPendingIntentCache.get<string>(sessionId);
  if (msg) {
    guestPendingIntentCache.del(sessionId);
    logger.info("[GuestIntent] Pending intent consumed", { sessionId });
  }
  return msg;
}
