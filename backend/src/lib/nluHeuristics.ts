// Reusable NLU gap-fillers referenced from module manifests; run after the LLM and
// only fill fields it left empty, never overwrite its output.

import { getSpecialitiesCached, searchVaccinations } from "./medvibesApi.js";
import { findBestMatch } from "./similarity.js";
import { stripRequestWords } from "./utils.js";
import { logger } from "./logger.js";

/** Minimum fuzzy-match score before an extracted value is rewritten to a canonical name. */
const CANONICAL_MATCH_THRESHOLD = 0.62;

const COMMON_SPECIALTIES_MAP: Record<string, string> = {
  cardiologist: "Cardiologist",
  cardiology: "Cardiologist",
  dermatologist: "Dermatologist",
  dermatology: "Dermatologist",
  pediatrician: "Pediatrician",
  paediatrician: "Pediatrician",
  pediatrics: "Pediatrician",
  paediatrics: "Pediatrician",
  orthopedist: "Orthopedics",
  orthopedic: "Orthopedics",
  orthopedics: "Orthopedics",
  orthopaedics: "Orthopedics",
  orthopaedic: "Orthopedics",
  neurologist: "Neurologist",
  neurology: "Neurologist",
  gynecologist: "Gynecologist",
  gynaecologist: "Gynecologist",
  gynecology: "Gynecologist",
  gynaecology: "Gynecologist",
  ent: "ENT Specialist",
  ophthalmologist: "Ophthalmologist",
  "eye specialist": "Ophthalmologist",
  optometrist: "Optometrist",
  urologist: "Urologist",
  urology: "Urologist",
  psychiatrist: "Psychiatrist",
  psychiatry: "Psychiatrist",
  "general medicine": "General Medicine",
  "general physician": "General Medicine",
  physician: "General Medicine",
  dentist: "Dentist",
  dental: "Dentist",
};

const INDIAN_CITIES_MAP: Record<string, string> = {
  kozhikode: "Kozhikode",
  calicut: "Kozhikode",
  kochi: "Kochi",
  cochin: "Kochi",
  ernakulam: "Kochi",
  trivandrum: "Trivandrum",
  thiruvananthapuram: "Trivandrum",
  kannur: "Kannur",
  thrissur: "Thrissur",
  malappuram: "Malappuram",
  palakkad: "Palakkad",
  kottayam: "Kottayam",
  alappuzha: "Alappuzha",
  wayanad: "Wayanad",
  kasaragod: "Kasaragod",
  bangalore: "Bengaluru",
  bengaluru: "Bengaluru",
  chennai: "Chennai",
  mumbai: "Mumbai",
  delhi: "Delhi",
  hyderabad: "Hyderabad",
  pune: "Pune",
  kolkata: "Kolkata",
  coimbatore: "Coimbatore",
  madurai: "Madurai",
  mysore: "Mysuru",
  mangalore: "Mangaluru",
};

function matchWord(text: string, word: string): boolean {
  return new RegExp(`\\b${word}\\b`, "i").test(text);
}

/**
 * Fills locationQuery from a known city name. Applied to every module by the
 * pipeline (a location is meaningful in any domain), so manifests don't declare it.
 */
export function applyLocationHeuristic(rawMessage: string, params: Record<string, any>): Record<string, any> {
  if (params.locationQuery) return params;
  const lower = rawMessage.toLowerCase().trim();
  for (const [key, canonical] of Object.entries(INDIAN_CITIES_MAP)) {
    if (matchWord(lower, key)) {
      params.locationQuery = canonical;
      break;
    }
  }
  return params;
}

/** Speciality, "Dr. <name>", and "<x> Hospital" rules. Shared by doctor + teleconsultation. */
export function doctorHeuristics(rawMessage: string, params: Record<string, any>): Record<string, any> {
  const lower = rawMessage.toLowerCase().trim();

  if (!params.speciality) {
    for (const [key, canonical] of Object.entries(COMMON_SPECIALTIES_MAP)) {
      if (matchWord(lower, key)) {
        params.speciality = canonical;
        break;
      }
    }
  }

  if (!params.doctorName) {
    const drMatch = rawMessage.match(/\b(dr\.?|doctor)\s+([a-z]+(?:\s+[a-z]+)?)/i);
    const nameCandidate = drMatch?.[2]?.trim();
    if (nameCandidate && !COMMON_SPECIALTIES_MAP[nameCandidate.toLowerCase()]) {
      params.doctorName = `Dr. ${nameCandidate.charAt(0).toUpperCase() + nameCandidate.slice(1)}`;
    }
  }

  if (!params.hospitalName) {
    const providerMatch = rawMessage.match(
      /\b(?:at|from)\s+(.+?(?:hospital|clinic|medical\s+center|medical\s+centre))(?=\s+(?:today|tomorrow|on|near|in)\b|$)/i
    );
    if (providerMatch?.[1]) params.hospitalName = providerMatch[1].trim();
  }

  return params;
}

/** Pulls a product name out of "buy/order/need <x>". */
export function pharmacyHeuristics(rawMessage: string, params: Record<string, any>): Record<string, any> {
  if (params.medicineName) return params;
  const match = rawMessage.match(/\b(?:buy|order|need|for|search)\s+([a-z0-9]+)/i);
  const candidate = match?.[1];
  if (candidate && !["medicine", "medicines", "drugs", "a", "the"].includes(candidate.toLowerCase())) {
    params.medicineName = candidate.charAt(0).toUpperCase() + candidate.slice(1);
  }
  return params;
}

/** Pulls a test name out of "book/schedule/need <x>". */
export function labTestHeuristics(rawMessage: string, params: Record<string, any>): Record<string, any> {
  if (params.labTestName) return params;
  const match = rawMessage.match(/\b(?:book|schedule|need|for)\s+([a-z0-9\s]+?)(?:\s+in|\s+at|\s+near|$)/i);
  const candidate = match?.[1]?.trim();
  if (candidate && !["lab test", "blood test", "test"].includes(candidate.toLowerCase())) {
    params.labTestName = candidate;
  }
  return params;
}

const VACCINE_STOPWORDS = ["a", "an", "the", "to", "i", "need", "get", "book", "put", "have", "my", "me", "one"];

/** Handles both "rabies vaccine" (name before) and "vaccine for covid" (name after). */
export function vaccineHeuristics(rawMessage: string, params: Record<string, any>): Record<string, any> {
  if (params.vaccineType) return params;

  const before = rawMessage.match(
    /\b([a-z0-9][a-z0-9\s\-]*?)\s+(?:vaccine|vaccination|vaccinations|shot|shots|jab|jabs|dose|doses|booster)\b/i
  );
  const after = rawMessage.match(/\b(?:vaccine|vaccination|shot|jab|dose)\s+(?:for|against|of)\s+([a-z0-9][a-z0-9\s\-]*)/i);

  const candidate = (after?.[1] || before?.[1] || "")
    .trim()
    .split(/\s+/)
    .filter((token) => !VACCINE_STOPWORDS.includes(token.toLowerCase()))
    .join(" ");

  if (candidate && !["vaccine", "vaccination", "shot"].includes(candidate.toLowerCase())) {
    params.vaccineType = candidate;
    logger.debug(`[NLU] Heuristic vaccine name candidate "${candidate}" for: "${rawMessage}"`);
  }
  return params;
}

/**
 * Rewrites an extracted speciality to the canonical staging name so the search
 * API gets a value it recognises. Shared by doctor + teleconsultation.
 */
export async function normalizeSpeciality(
  _rawMessage: string,
  params: Record<string, any>
): Promise<Record<string, any>> {
  if (!params.speciality) return params;
  try {
    const specialities = await getSpecialitiesCached();
    const names = specialities.flatMap((item: any) => [item.name, item.departmentName]).filter(Boolean);
    const match = findBestMatch(params.speciality, names);
    if (match && match.score >= CANONICAL_MATCH_THRESHOLD) {
      logger.debug(`[NLU] Resolved speciality "${params.speciality}" → staging speciality "${match.match}"`);
      params.speciality = match.match;
    }
  } catch (error: any) {
    logger.warn(`[NLU] Speciality normalization unavailable: ${error.message}`);
  }
  return params;
}

/** Rewrites an extracted vaccine name to a live staging vaccination name. */
export async function normalizeVaccine(
  rawMessage: string,
  params: Record<string, any>
): Promise<Record<string, any>> {
  try {
    const vaccines = await searchVaccinations("");
    const names = vaccines.map((v: any) => String(v.vaccinationName || v.name || "")).filter(Boolean);
    if (names.length === 0) return params;

    const candidate =
      params.vaccineType ||
      stripRequestWords(rawMessage)
        .replace(/\b(vaccine|vaccination|vaccinations|shot|shots|dose|doses|jab|jabs)\b/gi, "")
        .trim();
    if (!candidate) return params;

    const match = findBestMatch(candidate, names);
    if (match && match.score >= CANONICAL_MATCH_THRESHOLD) {
      logger.debug(`[NLU] Resolved vaccine candidate "${candidate}" → staging vaccine "${match.match}"`);
      params.vaccineType = match.match;
    }
  } catch (error: any) {
    logger.warn(`[NLU] Vaccine normalization unavailable: ${error.message}`);
  }
  return params;
}
