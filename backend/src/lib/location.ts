// Location lookup from a local GeoNames extract (7k towns), with a Nominatim fallback
// for the rare miss to avoid its 1 req/s rate limit.
import Fuse from "fuse.js";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { UserLocation } from "../types.js";
import { calculateDistance } from "./utils.js";

interface Place {
  n: string;
  s: string;
  lat: number;
  lng: number;
  p: number;
  alt?: string[];
}

const dataPath = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "inPlaces.json");
const PLACES: Place[] = JSON.parse(readFileSync(dataPath, "utf8")).places;

/** "Kozhikode, Kerala" */
function label(place: Place): string {
  return place.s ? `${place.n}, ${place.s}` : place.n;
}

function toSuggestion(place: Place): LocationSuggestion {
  return { label: label(place), lat: place.lat, lng: place.lng, type: "city" };
}

// Exact lookups by name and by alias. PLACES is sorted by population descending
// and the first writer wins, so "Delhi" resolves to the city of 11 million
// rather than to whichever hamlet shares the name.
const byExactName = new Map<string, Place>();
for (const place of PLACES) {
  for (const name of [place.n, ...(place.alt || [])]) {
    const key = name.toLowerCase();
    if (!byExactName.has(key)) byExactName.set(key, place);
  }
}

const fuse = new Fuse(PLACES, {
  keys: [
    { name: "n", weight: 2 },
    { name: "alt", weight: 1 },
  ],
  threshold: 0.3,
  includeScore: true,
});

function startsWithQuery(place: Place, query: string): boolean {
  return [place.n, ...(place.alt || [])].some((name) => name.toLowerCase().startsWith(query));
}

// ranked exact -> prefix -> fuzzy; prefix tier exists so a typed prefix always outranks Fuse's edit-distance score
function lookup(query: string, limit: number): Place[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];

  const exact = byExactName.get(normalized);

  // PLACES is sorted by population descending, so this stays in that order.
  const prefixed = PLACES.filter((p) => p !== exact && startsWithQuery(p, normalized));

  // The prefix scan costs ~0.1ms. Fuse costs 6-48ms and gets *worse* as the
  // query grows, because bitap is O(text x pattern) — so the long queries that
  // should be easiest were the most expensive. Skip fuzzy entirely when it
  // cannot change the answer: either prefix hits already fill the list, or the user
  // has typed enough (>=5 chars) that a literal prefix match is what they mean.
  // Typos still reach Fuse, because they produce no prefix hit at all.
  const head = [...(exact ? [exact] : []), ...prefixed];
  if (head.length >= limit || (head.length > 0 && normalized.length >= 5)) {
    return head.slice(0, limit);
  }

  // ponytail: Fuse.search is synchronous and runs on the event loop, so this
  // blocks every concurrent request for up to ~40ms while it scans 7k places.
  // Fine at today's traffic; the frontend also fires one request per keystroke
  // with no debounce, which is the more likely place to actually feel this.
  // Upgrade path if it shows up in profiling: debounce the input field first
  // (cheapest fix, cuts call volume directly), then consider trimming PLACES
  // searched by an admin1 prefilter, or moving the search off-thread.
  const seen = new Set<Place>(head);
  const fuzzy = fuse
    .search(normalized, { limit: limit + 5 })
    .sort((a, b) => {
      const gap = (a.score ?? 1) - (b.score ?? 1);
      return Math.abs(gap) > 0.05 ? gap : b.item.p - a.item.p;
    })
    .map((r) => r.item)
    .filter((p) => !seen.has(p));

  return [...head, ...fuzzy].slice(0, limit);
}

export interface LocationSuggestion {
  label: string;
  lat: number;
  lng: number;
  type?: string;
}

// Nominatim fallback — only reached when the local dataset has no match at all.
// Still rate-limited to 1 req/sec per their policy, and still serialized,
// because that lane is now almost never used.
const missCache = new Map<string, UserLocation | null>();
let lastGeocoderRequestAt = 0;
let geocoderQueue = Promise.resolve();

async function geocoderFetch(url: string): Promise<Response> {
  const run = geocoderQueue.then(async () => {
    const wait = Math.max(0, 1000 - (Date.now() - lastGeocoderRequestAt));
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    lastGeocoderRequestAt = Date.now();
    return fetch(url, { headers: { "User-Agent": "MedvibesAgent/1.0 (location search)" } });
  });
  geocoderQueue = run.then(() => undefined, () => undefined);
  return run;
}

async function geocodeRemote(query: string): Promise<UserLocation | null> {
  const key = query.trim().toLowerCase();
  if (missCache.has(key)) return missCache.get(key)!;
  let resolved: UserLocation | null = null;
  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}, India&format=json&limit=1&countrycodes=in`;
    const response = await geocoderFetch(url);
    const data = response.ok ? await response.json() : [];
    if (Array.isArray(data) && data[0]) {
      resolved = { lat: Number(data[0].lat), lng: Number(data[0].lon) };
    }
  } catch {
    resolved = null;
  }
  // Bounded so a stream of junk queries cannot grow this without limit.
  if (missCache.size > 5000) missCache.clear();
  missCache.set(key, resolved);
  return resolved;
}

/** Search exact places for the form autocomplete. The selected result carries coordinates. */
export async function searchLocations(query: string, limit = 5): Promise<LocationSuggestion[]> {
  if (query.trim().length < 3) return [];
  return lookup(query, limit).map(toSuggestion);
}

/** Pure nearest-known-town fallback — see reverseGeocodeLabel for why this
 * is the fallback path, not the primary one. */
function nearestPlaceLabel(loc: { lat: number; lng: number }): string | null {
  let nearest: Place | undefined;
  let nearestDistance = Infinity;
  for (const place of PLACES) {
    const distance = calculateDistance(loc.lat, loc.lng, place.lat, place.lng);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = place;
    }
  }
  // Beyond ~150km the nearest town is not a useful description of where the
  // user is (they are at sea, or outside India), so say nothing.
  return nearest && nearestDistance <= 150 ? label(nearest) : null;
}

// labels a GPS point ("share my location") via Nominatim's reverse endpoint for street-level
// precision the local town dataset can't give; falls back to the nearest known town if unreachable
export async function reverseGeocodeLabel(loc: { lat: number; lng: number }): Promise<string | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?lat=${loc.lat}&lon=${loc.lng}&format=jsonv2&addressdetails=1`;
    const response = await geocoderFetch(url);
    const data = response.ok ? await response.json() : null;
    if (data?.display_name) return data.display_name;
  } catch {
    // fall through to the local fallback below
  }
  return nearestPlaceLabel(loc);
}

/** Resolve a typed city/area, preferring it over browser-provided coordinates. */
export async function resolveLocation(
  locationQuery?: string | null,
  fallback?: UserLocation
): Promise<UserLocation | undefined> {
  const query = locationQuery?.trim();
  if (!query) return fallback;

  const [match] = lookup(query, 1);
  if (match) return { lat: match.lat, lng: match.lng };

  return (await geocodeRemote(query)) || fallback;
}

export function distanceFrom(location: UserLocation | undefined, lat?: number | null, lng?: number | null): number | null {
  if (!location || lat == null || lng == null) return null;
  return calculateDistance(location.lat, location.lng, lat, lng);
}

/** Sorts ascending by distance, with null/undefined distances always sorted last. */
export function compareNullableDistance(a: { distance?: number | null }, b: { distance?: number | null }): number {
  if (a.distance == null && b.distance == null) return 0;
  if (a.distance == null) return 1;
  if (b.distance == null) return -1;
  return a.distance - b.distance;
}

export function sortByDistance<T>(
  items: T[],
  location: UserLocation | undefined,
  getCoordinates: (item: T) => { lat?: number | null; lng?: number | null }
): Array<T & { distance?: number | null }> {
  const enriched = items.map((item) => {
    const coords = getCoordinates(item);
    return { ...item, distance: distanceFrom(location, coords.lat, coords.lng) };
  });
  if (!location) return enriched;
  return enriched.sort(compareNullableDistance);
}

export function formatDistance(distance?: number | null): string {
  return distance == null ? "" : `${distance.toFixed(1)} km away`;
}

/** Keep long reverse-geocoded labels readable in conversational result headings. */
export function formatLocationForSummary(label?: string | null): string {
  if (!label) return "";
  const parts = label.split(",").map(part => part.trim()).filter(Boolean);
  if (parts.length <= 3) return parts.filter(part => !/^india$/i.test(part)).join(", ");

  const withoutCountry = parts.filter(part => !/^india$/i.test(part) && !/^\d{5,6}$/.test(part));
  const first = withoutCountry[0];
  const city = withoutCountry.length >= 3 ? withoutCountry[withoutCountry.length - 2] : withoutCountry[1];
  return first && city && first.toLowerCase() !== city.toLowerCase()
    ? `${first}, ${city}`
    : (first || city || label);
}
