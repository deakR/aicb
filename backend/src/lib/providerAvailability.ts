import pLimit from "p-limit";
import { getAvailableDatesForDoctor } from "./medvibesApi.js";

export interface ProviderAvailability {
  id: number;
  avail: { label: string; dateStr: string } | null;
  /**
   * Why availability is not known, when it isn't. "no_token" means we never
   * asked (guest — filter-slots is 401 without a customer token); "error"
   * means the lookup was attempted and failed. Absent means the answer is
   * trustworthy: the provider genuinely has no free slots.
   */
  unknown?: "no_token" | "error";
}

// The same doctor can be listed under several hospitals in one search result
// (one row per hospital association, same doctor.id). Availability is fetched
// per hospital (getAvailableDatesForDoctor scopes slots to hospitalId), so the
// cache/lookup key must include hospitalId too — keying by id alone collapses
// distinct hospitals' results onto whichever call finishes last.
export function providerKey(id: number, hospitalId?: number | null): string {
  return `${id}:${hospitalId ?? "none"}`;
}

interface AvailabilityOptions {
  startDate?: string;
  days?: number;
  consultationType?: string;
  vaccinationId?: number;
  isVaccinationSlot?: boolean;
}

function todayInIndia(): string {
  const now = new Date();
  const ist = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  return `${ist.getFullYear()}-${String(ist.getMonth() + 1).padStart(2, "0")}-${String(ist.getDate()).padStart(2, "0")}`;
}

function addDays(dateStr: string, days: number): string {
  const date = new Date(`${dateStr}T00:00:00+05:30`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Badge shown to a guest, whose token-less session can't reach filter-slots. */
export const AVAILABILITY_LOGIN_LABEL = "Log in to see slots";
/** Badge shown when a slot lookup was attempted and failed. */
export const AVAILABILITY_UNAVAILABLE_LABEL = "Availability unavailable";

// shared slot lookup for doctor/teleconsultation/vaccination cards, one call per provider's whole date window
export async function loadProviderAvailabilities(providers: any[], token: string | undefined, options: AvailabilityOptions = {}) {
  const firstDate = options.startDate || todayInIndia();
  const lastDate = addDays(firstDate, Math.max(1, options.days ?? 7) - 1);

  // filter-slots is 401 without a customer token, so for a guest every lookup
  // would fail identically. Skip the calls rather than firing N doomed requests
  // and reporting the failures as "no slots".
  if (!token) {
    return new Map(providers.map((provider) => {
      const key = providerKey(provider.id, provider.hospitalId);
      return [key, { key, avail: null, unknown: "no_token" as const }];
    }));
  }

  const limit = pLimit(5);
  const results = await Promise.all(providers.map(provider => limit(async () => {
    let avail: ProviderAvailability["avail"] = null;
    let unknown: ProviderAvailability["unknown"] = undefined;
    try {
      const dates = await getAvailableDatesForDoctor(
        provider.id, firstDate, lastDate, token, provider.hospitalId,
        options.consultationType === "video", options.vaccinationId, options.isVaccinationSlot === true
      );
      if (dates.length > 0) {
        avail = { label: "Available 🟢", dateStr: dates[0] };
      }
    } catch {
      // One provider's slot failure must not hide all other providers — but it
      // also must not be reported as a confirmed "no slots".
      unknown = "error";
    }
    return { key: providerKey(provider.id, provider.hospitalId), avail, unknown };
  })));
  return new Map(results.map(result => [result.key, result]));
}

type AvailabilityMap = Map<string, { key: string; avail: ProviderAvailability["avail"]; unknown?: ProviderAvailability["unknown"] }>;

export function sortByAvailability<T extends { id: number; hospitalId?: number | null; distance?: number | null }>(
  providers: T[],
  availabilityMap: AvailabilityMap
): T[] {
  // With no availability signal (guest), ranking by it would just be noise —
  // fall through to the distance ordering alone.
  const hasSignal = [...availabilityMap.values()].some((entry) => !entry.unknown);
  return [...providers].sort((a, b) => {
    if (hasSignal) {
      const availA = availabilityMap.get(providerKey(a.id, a.hospitalId))?.avail ? 1 : 0;
      const availB = availabilityMap.get(providerKey(b.id, b.hospitalId))?.avail ? 1 : 0;
      if (availA !== availB) return availB - availA;
    }
    return (a.distance ?? 999999) - (b.distance ?? 999999);
  });
}

/** The object_picker badge text for a provider: its availability label, or a not-available fallback. */
export function resolveAvailabilityBadge(availabilityMap: AvailabilityMap, id: number, hospitalId?: number | null): string {
  const entry = availabilityMap.get(providerKey(id, hospitalId));
  if (entry?.avail?.label) return entry.avail.label;
  // Never claim "no slots" for a provider we were never able to check.
  if (!entry || entry.unknown === "error") return AVAILABILITY_UNAVAILABLE_LABEL;
  if (entry.unknown === "no_token") return AVAILABILITY_LOGIN_LABEL;
  return "No slots available";
}

