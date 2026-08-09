// caps concurrent load instead of an uncapped Promise.all
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < items.length) {
      const i = nextIndex++;
      results[i] = await fn(items[i], i);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export function clean(text: string | null | undefined): string {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function containsAny(text: string | null | undefined, keywords: string[]): boolean {
  const normalized = " " + clean(text) + " ";
  return keywords.some((kw) => normalized.includes(" " + clean(kw) + " "));
}

const FILLER_WORDS = [
  "i want", "i need", "i am", "please", "pls", "show me", "show", "open", "visit", 
  "find", "search for", "search", "take me to", "get me", "go to", "buy", "order", 
  "where can i get", "where can i find", "where can i buy", "where can i", 
  "where to get", "where to buy", "how to get", "how can i get", 
  "is there", "are there", "do you have", "can you", "can i",
  "what are the medicines", "what are the", "what is the", "what are", "what is", "what",
  "which are the medicines", "which are the", "which are", "which is", "which",
  "list of", "list", "medicines", "medicine", "drugs", "drug",
  "looking for", "looking", "for", "from", "at", "in", "the", "a", "an", "some", "any", 
  "to", "do", "get", "me", "are", "is", "there"
];

const FILLER_REGEX = new RegExp(`^(${FILLER_WORDS.join("|")})\\s+`);

// strips category words anywhere in the string (not just the start like stripRequestWords);
// falls back to the original text if stripping would empty it out
export function stripCategoryWords(text: string | null | undefined, words: string[]): string {
  const raw = String(text || "").trim();
  if (!raw) return raw;
  const pattern = new RegExp(`\\b(${words.join("|")})\\b`, "gi");
  const stripped = raw.replace(pattern, " ").replace(/\s+/g, " ").trim();
  return stripped || raw;
}

// Longer phrases must precede the words they contain ("lab test" before
// "test") so the regex alternation prefers the full phrase at that position.
export const LAB_TEST_CATEGORY_WORDS = ["lab tests", "lab test", "labtest", "diagnostic test", "blood test", "tests", "test", "panel", "package", "checkup", "check up", "profile"];
export const MEDICINE_CATEGORY_WORDS = ["medicines", "medicine", "medication", "tablets", "tablet", "capsules", "capsule", "syrup", "drugs", "drug"];
export const DOCTOR_NAME_CATEGORY_WORDS = ["doctors", "doctor", "physician", "dr\\.", "dr"];
export const VACCINE_CATEGORY_WORDS = ["vaccinations", "vaccination", "vaccines", "vaccine", "immunization", "shots", "shot", "jabs", "jab", "doses", "dose"];

export function stripRequestWords(text: string | null | undefined): string {
  let prev = "";
  let curr = clean(text).replace(/\b(available|availability|avail)\b/gi, "").replace(/\s+/g, " ").trim();
  while (prev !== curr) {
    prev = curr;
    curr = curr.replace(FILLER_REGEX, "").trim();
  }
  return curr;
}

// this is the haversine formula for distance between two lat/lng points in km
export function calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth's radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return Math.round(R * c * 10) / 10;
}

export function formatSlotTime(raw: unknown): string {
  if (!raw) return "Selected Time";
  const value = String(raw);
  const match = value.match(/(?:T|^)(\d{1,2}):(\d{2})(?::\d{2})?/);
  if (!match) return value;
  const hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? "pm" : "am";
  const displayHour = hour % 12 || 12;
  return `${String(displayHour).padStart(2, "0")}:${minute} ${suffix}`;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function formatDateDisplay(raw: unknown): string {
  if (!raw) return "";
  const str = String(raw).trim();
  const isoMatch = str.match(/^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10) - 1;
    const d = parseInt(isoMatch[3], 10);
    const dt = new Date(y, m, d);
    if (!isNaN(dt.getTime())) {
      const dayName = DAY_NAMES[dt.getDay()];
      const monthName = MONTH_NAMES[m];
      const dayPadded = String(d).padStart(2, '0');
      return `${dayName}, ${dayPadded} ${monthName} ${y}`;
    }
  }
  return str;
}

export function formatDateTimeDisplay(dateRaw: unknown, timeRaw?: unknown): string {
  const dateStr = String(dateRaw || "").trim();

  // If dateRaw contains full ISO timestamp with 'T' (e.g. 2026-08-04T21:20:00)
  if (dateStr.includes("T")) {
    const [dPart, tPart] = dateStr.split("T");
    const formattedDate = formatDateDisplay(dPart);
    const formattedTime = formatSlotTime(tPart);
    if (formattedTime && formattedTime !== "Selected Time") {
      return `${formattedDate} at ${formattedTime}`;
    }
    return formattedDate;
  }

  const formattedDate = formatDateDisplay(dateStr);

  if (timeRaw) {
    const formattedTime = formatSlotTime(timeRaw);
    if (formattedTime && formattedTime !== "Selected Time") {
      return formattedDate ? `${formattedDate} at ${formattedTime}` : formattedTime;
    }
  }

  return formattedDate || "Scheduled Date";
}


export function parseRelativeDate(text: string | null | undefined): string | null {
  if (!text) return null;
  const lower = text.toLowerCase();

  const isoMatch = lower.match(/\b(202[0-9]-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01]))\b/);
  if (isoMatch) return isoMatch[1];

  const now = new Date();
  const nowIST = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  
  if (lower.includes("day after tomorrow")) {
    const d = new Date(nowIST);
    d.setDate(nowIST.getDate() + 2);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, '0') + "-" + String(d.getDate()).padStart(2, '0');
  }

  if (lower.includes("tomorrow") || lower.includes("tomm") || lower.includes("tomorow")) {
    const d = new Date(nowIST);
    d.setDate(nowIST.getDate() + 1);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, '0') + "-" + String(d.getDate()).padStart(2, '0');
  }

  if (lower.includes("today") || lower.includes("tonight")) {
    return nowIST.getFullYear() + "-" + String(nowIST.getMonth() + 1).padStart(2, '0') + "-" + String(nowIST.getDate()).padStart(2, '0');
  }

  // Ordinal day numbers (e.g., "23rd", "25th", "28th", "1st")
  const dayMatch = lower.match(/\b([1-9]|[12][0-9]|3[01])(?:st|nd|rd|th)\b/);
  if (dayMatch) {
    const targetDay = parseInt(dayMatch[1], 10);
    const d = new Date(nowIST);
    if (targetDay < d.getDate()) {
      d.setMonth(d.getMonth() + 1);
    }
    d.setDate(targetDay);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, '0') + "-" + String(d.getDate()).padStart(2, '0');
  }

  // Weekday names (e.g., "monday", "this friday", "next tuesday")
  const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  for (let i = 0; i < weekdays.length; i++) {
    if (lower.includes(weekdays[i])) {
      const targetDayIndex = i;
      const currentDayIndex = nowIST.getDay();
      let diff = targetDayIndex - currentDayIndex;
      if (diff <= 0) diff += 7; // Next occurrence
      const d = new Date(nowIST);
      d.setDate(nowIST.getDate() + diff);
      return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, '0') + "-" + String(d.getDate()).padStart(2, '0');
    }
  }

  return null;
}

export const RELATIVE_PROXIMITY_PHRASES = [
  "near me",
  "nearby",
  "closest",
  "nearest",
  "around me",
  "close to me",
  "near my location",
  "close by",
  "near here",
  "around here",
  "in my area",
  "local"
];

const RELATIVE_PROXIMITY_REGEX = new RegExp(`\\b(${RELATIVE_PROXIMITY_PHRASES.join("|")})\\b`, "gi");

export function sanitizeLocationQuery(loc: string | null | undefined): string | null {
  if (!loc) return null;
  const trimmed = loc.trim();
  const lower = trimmed.toLowerCase();

  // If the string is purely a relative proximity expression (e.g. "near me"), return null
  if (RELATIVE_PROXIMITY_PHRASES.some((phrase) => lower === phrase || lower === phrase.replace(/\s+/g, ""))) {
    return null;
  }

  // Strip relative phrases appended to a real location (e.g. "Kozhikode near me" -> "Kozhikode")
  const cleaned = trimmed.replace(RELATIVE_PROXIMITY_REGEX, "").replace(/\s+/g, " ").trim();
  if (!cleaned || RELATIVE_PROXIMITY_PHRASES.includes(cleaned.toLowerCase())) {
    return null;
  }

  return cleaned;
}

const GENERIC_INTENT_SENTENCES = [
  "i want to visit a doctor", "find doctor", "book doctor", "book doctor appointment",
  "doctor appointment", "doctor", "i need a doctor", "see a doctor", "visit doctor",
  "i need to order medicines", "order medicine", "order medicines", "buy medicine",
  "pharmacy", "medicines", "i need to book a blood test", "book lab test", "lab test", "lab",
  "i want to book a vaccination", "book vaccination", "vaccine", "vaccination"
];

export function isGenericIntentSentence(val?: string): boolean {
  if (!val) return true;
  const s = val.toLowerCase().trim();
  return GENERIC_INTENT_SENTENCES.includes(s) ||
    s.startsWith("i want to ") ||
    s.startsWith("i need to ") ||
    s.startsWith("book a ") ||
    s.startsWith("find a ") ||
    s.startsWith("order ");
}

// strips the category word users append to a catalogue name ("thyroid test" -> "thyroid") and
// tidies leftover punctuation, so the prefilled search form matches what was actually searched.
// returns null (not the original) when nothing usable is left
function cleanCatalogueName(value: string, categoryWords: string[]): string | null {
  const stripped = stripCategoryWords(value, categoryWords)
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, "")
    .trim();
  return stripped || null;
}

export function sanitizeExtractedParameters(params: any): any {
  if (!params) return params;

  // 1. Location Sanitization
  if (params.locationQuery) {
    params.locationQuery = sanitizeLocationQuery(params.locationQuery);
  }

  // 2. Doctor Name / Speciality Noise Sanitization
  if (params.doctorName) {
    params.doctorName = cleanCatalogueName(params.doctorName, DOCTOR_NAME_CATEGORY_WORDS);

    const docNameLower = (params.doctorName || "").toLowerCase();
    // "dr"/"doctors" are here because a name made of nothing but an honorific
    // survives the strip above — stripCategoryWords falls back to the original
    // rather than returning an empty string — and is not a name anyone can
    // search for.
    if (
      !params.doctorName ||
      ["near me", "nearby", "doctor", "doctors", "dr", "specialist", "physician", "cardiologist", "dermatologist", "ent", "orthopedist"].includes(docNameLower) ||
      isGenericIntentSentence(docNameLower)
    ) {
      params.doctorName = null;
    }
  }

  // 3. Hospital Name Sanitization
  if (params.hospitalName) {
    const hospLower = params.hospitalName.toLowerCase().trim();
    if (RELATIVE_PROXIMITY_PHRASES.includes(hospLower) || isGenericIntentSentence(hospLower)) {
      params.hospitalName = null;
    }
  }

  // 4. Free-text catalogue names — same treatment as doctorName above.
  // Deliberately NOT applied to vaccineType or speciality: those are select
  // fields bound to the live catalogue, and their manifests declare an
  // nlu.normalize that already rewrites them to a canonical name (which runs
  // *before* this function). Stripping afterwards would only risk undoing
  // that. No vaccine name contains "vaccine", "vaccination", "dose" or
  // "shot" as a word, so there is nothing to strip there anyway.
  if (params.labTestName) {
    params.labTestName = cleanCatalogueName(params.labTestName, LAB_TEST_CATEGORY_WORDS);
  }
  if (params.medicineName) {
    params.medicineName = cleanCatalogueName(params.medicineName, MEDICINE_CATEGORY_WORDS);
  }

  // 5. Generic Sentence Filter for Domain Fields
  if (params.speciality && isGenericIntentSentence(params.speciality)) {
    params.speciality = null;
  }
  if (params.medicineName && isGenericIntentSentence(params.medicineName)) {
    params.medicineName = null;
  }
  if (params.labTestName && isGenericIntentSentence(params.labTestName)) {
    params.labTestName = null;
  }
  if (params.vaccineName && isGenericIntentSentence(params.vaccineName)) {
    params.vaccineName = null;
  }
  if (params.q && isGenericIntentSentence(params.q)) {
    params.q = null;
  }

  return params;
}

// resolves the "Patient" display name, shared across every module with a patient_selector field
export function resolvePatientDisplay(data: Record<string, any>, session?: { name?: string } | null): string {
  // "Family Member" is the only value the patient-selector UI ever emits —
  // must match resolveBookedForId's check exactly. A lowercase "family" alias
  // used to be accepted here but nowhere else, so a value that displayed
  // correctly could silently book under the wrong id.
  return data.patientType === "Family Member" ? (data.familyName || "Family Member") : (session?.name || "Myself");
}

// resolves bookedForId from patient-selector state
export function resolveBookedForId(data: Record<string, any>): any {
  return data.patientType === "Family Member" ? (data.familyMemberId ?? data.familyPartnerId) : undefined;
}

// for SALE ORDERS and RECEIPTS only; appointments use session.customerId directly
export function resolveBookingCustomerId(session: { customerId?: number; partnerId?: number } | null | undefined): number | undefined {
  return session?.partnerId || session?.customerId || undefined;
}

/** Clamps a raw quantity value (which may be negative, NaN, or a string) to a positive integer. */
export function clampPositiveInt(raw: unknown, fallback = 1): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/** Joins non-empty search-criteria fragments (e.g. "**cardiologist**", "near **Kochi**") into one description string. */
export function formatSearchCriteria(
  parts: Array<string | false | null | undefined>,
  options?: { separator?: string; fallback?: string }
): string {
  const joined = parts.filter(Boolean).join(options?.separator ?? " · ");
  return joined || (options?.fallback ?? "your search");
}
