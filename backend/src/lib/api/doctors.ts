import Fuse from "fuse.js";
import { logger } from "../logger.js";
import { CONFIG } from "../../config.js";
import { Doctor, UserLocation } from "../../types.js";
import STATIC_ENTITIES from "../../data/entities.js";
import { calculateDistance } from "../utils.js";
import { compareNullableDistance } from "../location.js";
import {
  apiCache,
  HARD_TTL_S,
  SLOTS_TTL_S,
  markFetched,
  PROFILE_URL,
  fetchWithRetry,
  publicFetch,
  withStaleWhileRevalidate,
} from "./client.js";

// DOCTOR API INTEGRATION

let activeSpecialitiesFetchPromise: Promise<SpecialityItem[]> | null = null;
let activeDoctorsFetchPromise: Promise<Doctor[]> | null = null;

/** Resets this file's in-memory dedup/refresh flags. Called by clearAllCaches(). */
export function resetDoctorCaches() {
  activeSpecialitiesFetchPromise = null;
  activeDoctorsFetchPromise = null;
}

const STATIC_SPECIALITIES = STATIC_ENTITIES
  .filter((e) => e.entity === "specialist")
  .flatMap((e) => e.names);

const BASE_KEYWORDS = ["dr", "doctor", "doctors", "hospital", "clinic", "specialist", "dentist", "dental"];
let cachedKeywords: string[] = [...BASE_KEYWORDS, ...STATIC_SPECIALITIES];

export interface SpecialityItem {
  id: number;
  name: string;
  departmentName: string;
}

export function getCachedKeywords(): string[] {
  return cachedKeywords;
}

function updateCachedKeywords(specialities: SpecialityItem[]) {
  const keywordsSet = new Set<string>(BASE_KEYWORDS);

  for (const s of specialities) {
    if (s.name) keywordsSet.add(s.name.toLowerCase().trim());
    if (s.departmentName) keywordsSet.add(s.departmentName.toLowerCase().trim());
  }

  for (const s of specialities) {
    const nameLower = s.name.toLowerCase().trim();
    const matchedStatic = STATIC_ENTITIES.find(
      (e) => e.entity === "specialist" && e.names.some((n) => nameLower.includes(n) || n.includes(nameLower))
    );
    if (matchedStatic) {
      for (const synonym of matchedStatic.names) {
        keywordsSet.add(synonym.toLowerCase().trim());
      }
    }
  }

  cachedKeywords = Array.from(keywordsSet);
  logger.debug(`[DoctorAPI] Dynamic keywords updated. Total count: ${cachedKeywords.length}`);
}

async function fetchSpecialities(): Promise<SpecialityItem[]> {
  if (activeSpecialitiesFetchPromise) {
    logger.info("[DoctorAPI] fetchSpecialities call deduplicated; returning active fetch promise.");
    return activeSpecialitiesFetchPromise;
  }

  const fetchPromise = (async () => {
    logger.info("[DoctorAPI] Fetching dynamic specialities...");
    try {
      const response = await publicFetch(`${CONFIG.API_BASE_URL}/api/query/specialities-filter?size=100&isActive=true`, {}, 90000);
      const data = (await response.json()) as any[];
      if (!Array.isArray(data)) return [];

      const specialities: SpecialityItem[] = data
        .filter((s) => s.isActive !== false && s.name)
        .map((s) => ({
          id: s.id,
          name: s.name.trim(),
          departmentName: (s.departmentName || "").trim(),
        }));
      apiCache.set("specialitiesList", specialities, HARD_TTL_S);
      markFetched("specialitiesList");
      updateCachedKeywords(specialities);
      return specialities;
    } catch (err) {
      logger.error("[DoctorAPI] fetchSpecialities failed, returning empty:", err);
    }
    return [];
  })();

  activeSpecialitiesFetchPromise = fetchPromise;
  try {
    return await fetchPromise;
  } finally {
    activeSpecialitiesFetchPromise = null;
  }
}

export async function getSpecialitiesCached(forceRefresh = false): Promise<SpecialityItem[]> {
  return withStaleWhileRevalidate("specialitiesList", fetchSpecialities, forceRefresh);
}

interface DoctorDTO {
  id: number;
  partnerName?: string;
  lastName?: string;
  specialityName?: string;
  departmentName?: string;
  district?: string;
  imageUrl?: string | null;
  consultationFee?: number | null;
  isAvailableToday?: boolean | null;
  qualification?: string | null;
  totalYearOfExp?: string | null;
}

interface HospitalDTO {
  id?: number;
  companyId?: number;
  partnerId?: number;
  name?: string;
  district?: string;
  latitude?: number | null;
  longitude?: number | null;
}

interface ApiDoctorItem {
  doctorDTO?: DoctorDTO;
  cuurentlyWorkingHospitalDto?: HospitalDTO;
  partnerDto?: { imageUrl?: string | null };
  distance?: number | null;
  averageRatings?: number | null;
}

function makeDoctor(apiItem: ApiDoctorItem, location?: UserLocation): Doctor {
  const doctor = apiItem.doctorDTO || { id: 0 };
  const hospital = apiItem.cuurentlyWorkingHospitalDto || {};
  const name = [doctor.partnerName, doctor.lastName].filter(Boolean).join(" ");

  let distance = apiItem.distance ?? null;
  if (distance === null && location && hospital.latitude && hospital.longitude) {
    distance = calculateDistance(location.lat, location.lng, hospital.latitude, hospital.longitude);
  }

  const hospId = hospital.id || hospital.companyId || hospital.partnerId || (doctor as any).hospitalId;

  return {
    id: doctor.id,
    hospitalId: hospId,
    companyId: hospId,
    partnerId: (doctor as any).partnerId || hospId,
    name: name ? `Dr. ${name}` : "Doctor",
    speciality: doctor.specialityName || doctor.departmentName || "Doctor",
    department: doctor.departmentName || "",
    hospital: hospital.name || "Medvibes partner hospital",
    district: doctor.district || hospital.district || "",
    imageUrl: doctor.imageUrl || apiItem.partnerDto?.imageUrl || null,
    profileUrl: `${PROFILE_URL}/${doctor.id}`,
    distance,
    latitude: hospital.latitude || null,
    longitude: hospital.longitude || null,
    consultationFee: doctor.consultationFee ?? undefined,
    rating: apiItem.averageRatings ?? undefined,
    isAvailableToday: doctor.isAvailableToday ?? undefined,
    qualification: doctor.qualification ?? undefined,
    experience: doctor.totalYearOfExp ?? undefined,
  };
}

// Caches both the doctor list and a Fuse.js fuzzy search index.
async function fetchAllDoctors(): Promise<Doctor[]> {
  if (activeDoctorsFetchPromise) {
    logger.info("[DoctorAPI] fetchAllDoctors call deduplicated; returning active fetch promise.");
    return activeDoctorsFetchPromise;
  }

  const fetchPromise = (async () => {
    logger.info("[DoctorAPI] Fetching complete doctor registry for cache...");
    const doctors: Doctor[] = [];
    let page = 0;
    const pageSize = 40;

    while (true) {
      logger.debug(`[DoctorAPI] Fetching page ${page} of doctor registry...`);
      try {
        const url = new URL(`${CONFIG.API_BASE_URL}/api/query/doctors-filter`);
        url.searchParams.set("size", String(pageSize));
        url.searchParams.set("page", String(page));

        const response = await publicFetch(url.toString(), {}, 120000);
        const data = (await response.json()) as ApiDoctorItem[];

        if (!Array.isArray(data) || data.length === 0) {
          break;
        }

        const isValidDoctorRecord = (d: Doctor): boolean => {
          if (!d.id) return false;
          if (d.name.length < 4) return false;
          if (/\d/.test(d.name)) return false; // Contains digits
          if (/\b(test|dummy|asdad|sdsdf)\b/i.test(d.name)) return false;
          if (/(.)\1{3,}/.test(d.name)) return false; // 4+ repeated chars
          return true;
        };

        const pageDoctors = data.map(item => makeDoctor(item)).filter(isValidDoctorRecord);
        doctors.push(...pageDoctors);

        if (data.length < pageSize) {
          break;
        }
        page++;
        if (page > 10) break; // Safety cap
      } catch (err: any) {
        logger.error(`[DoctorAPI] fetchAllDoctors failed at page ${page}:`, err.message || err);
        if (doctors.length > 0) {
          break; // Return partial list rather than throwing if we already have some doctors
        }
        throw err;
      }
    }

    const fuseIndex = new Fuse(doctors, {
      keys: ["name", "speciality", "hospital"],
      includeScore: true,
      threshold: 0.6
    });
    apiCache.set("doctorsFuse", fuseIndex, 86400);
    apiCache.set("doctorsList", doctors, 86400);
    markFetched("doctorsList");

    logger.info(`[DoctorAPI] Cached ${doctors.length} doctors successfully.`);
    return doctors;
  })();

  activeDoctorsFetchPromise = fetchPromise;
  try {
    return await fetchPromise;
  } finally {
    activeDoctorsFetchPromise = null;
  }
}

export async function getAllDoctors(forceRefresh = false): Promise<Doctor[]> {
  return withStaleWhileRevalidate("doctorsList", fetchAllDoctors, forceRefresh);
}

function getLevenshteinDistance(a: string, b: string): number {
  const matrix = [];
  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substitution
          matrix[i][j - 1] + 1,     // insertion
          matrix[i - 1][j] + 1      // deletion
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

function getSimilarity(s1: string, s2: string): number {
  const longer = s1.length > s2.length ? s1 : s2;
  const shorter = s1.length > s2.length ? s2 : s1;
  if (longer.length === 0) return 1.0;
  return (longer.length - getLevenshteinDistance(longer, shorter)) / longer.length;
}

function matchHospitalFuzzy(hospital: string, query: string): boolean {
  const h = hospital.toLowerCase().trim();
  const q = query.toLowerCase().trim();
  if (h.includes(q) || q.includes(h)) return true;

  // Do not let generic words such as "hospital" make unrelated providers
  // match. A fuzzy match is only acceptable when a distinctive token overlaps
  // or the full names are very close (for example a small spelling typo).
  const generic = new Set(["hospital", "clinic", "centre", "center", "lab", "labs", "medical"]);
  const hTokens = h.split(/[^a-z0-9]+/).filter(t => t.length >= 3 && !generic.has(t));
  const qTokens = q.split(/[^a-z0-9]+/).filter(t => t.length >= 3 && !generic.has(t));
  if (hTokens.some(ht => qTokens.some(qt => ht.includes(qt) || qt.includes(ht)))) return true;
  return getSimilarity(h.replace(/\s+/g, ""), q.replace(/\s+/g, "")) >= 0.78;
}

// Computes distances dynamically and filters results by searchText or speciality.
export async function searchDoctors(
  params: { searchText?: string; speciality?: string; specialityId?: number; hospitalName?: string; isTeleconsultation?: boolean; vaccinationId?: number; startDate?: string; endDate?: string } = {},
  location?: UserLocation,
  size?: number
): Promise<Doctor[]> {
  try {
    let list: Doctor[] = [];
    let fromLiveApi = false;

    if (params.searchText || params.specialityId || params.isTeleconsultation || params.vaccinationId || params.startDate || params.endDate) {
      const url = new URL(`${CONFIG.API_BASE_URL}/api/query/doctors-filter`);
      url.searchParams.set("size", String(size || 40));
      url.searchParams.set("page", "0");
      url.searchParams.set("isActive", "true");
      if (params.searchText) url.searchParams.set("searchText", params.searchText);
      if (params.specialityId) url.searchParams.set("specialityIds", String(params.specialityId));
      if (params.isTeleconsultation) url.searchParams.set("isTeleconsultation", "true");
      if (params.vaccinationId) url.searchParams.set("vaccinationId", String(params.vaccinationId));
      if (params.startDate) url.searchParams.set("startDate", params.startDate);
      if (params.endDate) url.searchParams.set("endDate", params.endDate);

      const response = await publicFetch(url.toString(), {}, 90000);
      const data = (await response.json()) as ApiDoctorItem[];
      list = Array.isArray(data) ? data.map(item => makeDoctor(item, location)).filter(d => d.id) : [];
      if (list.length > 0) {
        fromLiveApi = true;
      } else if (params.vaccinationId) {
        // An empty vaccination-filter response means no linked provider is
        // available for that vaccine/date. Never replace it with arbitrary
        // doctors from the general cache.
        logger.info(`[DoctorAPI] No staging vaccination providers found for vaccinationId=${params.vaccinationId}.`);
        return [];
      } else {
        // A filtered live response is authoritative. Returning cached doctors
        // here can show providers that are no longer active or eligible for
        // the requested speciality, mode, vaccine, or date.
        logger.info(`[DoctorAPI] Live API returned 0 results for "${params.searchText}". No providers available from staging.`);
        return [];
      }
    } else {
      list = await getAllDoctors();
    }

    if (params.searchText && !fromLiveApi) {
      const rawSearch = params.searchText.toLowerCase().trim();

      // Normalize common American→British medical spelling variants
      // (Indian medical databases typically use British spelling)
      const SPELL_MAP: Record<string, string> = {
        "orthopedist": "orthopaedics",
        "orthopedics": "orthopaedics",
        "orthopedic": "orthopaedic",
        "gynecologist": "gynaecology",
        "gynecology": "gynaecology",
        "pediatrician": "paediatrics",
        "pediatrics": "paediatrics",
        "pediatric": "paediatric",
        "anesthesiologist": "anaesthesiology",
        "anesthesiology": "anaesthesiology",
        "anesthesia": "anaesthesia",
        "hematologist": "haematology",
        "hematology": "haematology",
        "ophthalmologist": "ophthalmology",
        "neurologist": "neurology",
        "urologist": "urology",
        "dermatologist": "dermatology",
        "radiologist": "radiology",
        "oncologist": "oncology",
        "cardiologist": "cardiology",
        "pulmonologist": "pulmonology",
        "rheumatologist": "rheumatology",
        "endocrinologist": "endocrinology",
        "gastroenterologist": "gastroenterology",
        "nephrologist": "nephrology",
        "psychiatrist": "psychiatry",
        "psychologist": "psychology",
      };
      const cleanSearch = SPELL_MAP[rawSearch] ?? rawSearch;

      const fuse = apiCache.get<Fuse<Doctor>>("doctorsFuse");
      if (fuse) {
        const fuseResults = fuse.search(cleanSearch);
        const threshold = cleanSearch.trim().split(/\s+/).length === 1 ? 0.45 : 0.4;
        const filtered = fuseResults
          .filter(r => r.score !== undefined && r.score <= threshold)
          .sort((a, b) => {
             const aNameMatch = a.item.name.toLowerCase().includes(cleanSearch) ? -1 : 1;
             const bNameMatch = b.item.name.toLowerCase().includes(cleanSearch) ? -1 : 1;
             if (aNameMatch !== bNameMatch) return aNameMatch - bNameMatch;
             return (a.score || 0) - (b.score || 0);
          })
          .map(r => r.item);

        if (filtered.length > 0) {
          list = filtered;
        } else {
          // Fuse found nothing — fall back to direct substring match on name/speciality/hospital.
          // This catches edge cases like spelling variants Fuse can't bridge.
          list = list.filter(d =>
            d.name.toLowerCase().includes(cleanSearch) ||
            (d.speciality || "").toLowerCase().includes(cleanSearch) ||
            (d.hospital || "").toLowerCase().includes(cleanSearch) ||
            // Also try the original raw query in case the map changed it
            (cleanSearch !== rawSearch && (
              d.name.toLowerCase().includes(rawSearch) ||
              (d.speciality || "").toLowerCase().includes(rawSearch)
            ))
          );
        }
      } else {
        list = list.filter(d =>
          d.name.toLowerCase().includes(cleanSearch) ||
          (d.speciality || "").toLowerCase().includes(cleanSearch) ||
          (d.hospital || "").toLowerCase().includes(cleanSearch) ||
          // Also try the original raw query in case the map changed it
          (cleanSearch !== rawSearch && (
            d.name.toLowerCase().includes(rawSearch) ||
            (d.speciality || "").toLowerCase().includes(rawSearch)
          ))
        );
        list.sort((a, b) => {
          const aName = a.name.toLowerCase().includes(cleanSearch) ? -1 : 1;
          const bName = b.name.toLowerCase().includes(cleanSearch) ? -1 : 1;
          return aName - bName;
        });
      }
    }

    if (params.speciality && !params.specialityId) {
      const specQueryLower = params.speciality.toLowerCase().trim();

      // Strip common doctor-type suffixes so "cardiologist" matches "cardiology", etc.
      const stemSpec = (s: string) => s
        .replace(/[^a-z0-9]/g, "")
        .replace(/(ist|ics|ogy|iatry|istry|ology)$/, "");

      const queryStem = stemSpec(specQueryLower);

      list = list.filter(d => {
        const rawSpec = (d.speciality || d.department || "").toLowerCase().trim();
        if (!rawSpec) return false;

        // Direct inclusion match
        if (rawSpec.includes(specQueryLower) || specQueryLower.includes(rawSpec)) return true;

        // For short acronyms like "ent", require an exact word match
        if (specQueryLower.length <= 3) {
          const words = rawSpec.split(/[\s\W]+/);
          return words.includes(specQueryLower) || rawSpec === specQueryLower;
        }

        const docStem = stemSpec(rawSpec);
        // Stem match
        if (docStem.includes(queryStem) || queryStem.includes(docStem)) return true;

        // Levenshtein fuzzy match for typos like "cardilogist" -> "cardiologist"
        if (queryStem.length >= 4 && docStem.length >= 4) {
          const dist = getLevenshteinDistance(queryStem, docStem);
          if (dist <= 2) return true;
        }
        return false;
      });
    }

    if (params.hospitalName) {
      list = list.filter(d => d.hospital && matchHospitalFuzzy(d.hospital, params.hospitalName!));
    }

    if (location) {
      list = list.map(d => {
        if (d.latitude != null && d.longitude != null) {
          return {
            ...d,
            distance: calculateDistance(location.lat, location.lng, d.latitude, d.longitude)
          };
        }
        return d;
      });
      list.sort(compareNullableDistance);
    }

    if (size) {
      list = list.slice(0, size);
    }

    return list;
  } catch (err: any) {
    logger.error("[DoctorAPI] searchDoctors failed", { error: err.message, params });
    throw err;
  }
}

// TIME SLOT FETCHING (for autobook)

export interface TimeSlot {
  id: number;
  slotsId: number;
  doctorId: number;
  doctorPartnerId?: number | null;
  hospitalId: number;
  hospitalCompanyId?: number | null;
  startTime: string;
  bookingDate: string;
  status: string;
  consultationFee?: number;
}

// Serves cached results for 45 seconds. Coordinates with IST timezone.
export async function getTimeSlotsForDoctor(
  doctorId: number,
  token: string,
  targetDate?: string,
  hospitalId?: number,
  isTeleConsultation?: boolean,
  vaccinationId?: number,
  isVaccinationSlot = false,
  companyId?: number
): Promise<TimeSlot[]> {
  const now = new Date();
  const nowIST = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const todayStr = nowIST.getFullYear() + "-" + String(nowIST.getMonth() + 1).padStart(2, '0') + "-" + String(nowIST.getDate()).padStart(2, '0');
  const d = targetDate || todayStr;

  const cacheKey = `slots:${doctorId}:${d}:${hospitalId || 'all'}:${isTeleConsultation ? 'tele' : 'inperson'}:${vaccinationId || 'none'}:${isVaccinationSlot ? 'vaccination' : 'standard'}:${companyId || 'all'}`;
  const cachedSlots = apiCache.get<TimeSlot[]>(cacheKey);
  if (cachedSlots) {
    logger.debug(`[DoctorAPI] Returning cached slots for key: ${cacheKey}`);
    return cachedSlots;
  }

  if (!token) throw new Error("A customer login token is required to fetch time slots.");

  let url = `${CONFIG.API_BASE_URL}/api/query/filter-slots?doctorId=${doctorId}&startDate=${d}T00:00:00Z&endDate=${d}T23:59:59Z`;
  url += `&isSlotsForAppointments=true&isActive=true&isVaccinationSlot=${isVaccinationSlot}`;
  if (isTeleConsultation !== undefined) {
    url += `&isTeleConsultation=${isTeleConsultation}`;
  }
  if (vaccinationId) url += `&vaccinationId=${vaccinationId}`;
  if (companyId) url += `&companyId=${companyId}`;

  if (d === todayStr) {
    const timeComponent = String(now.getUTCHours()).padStart(2, '0') + ":" + String(now.getUTCMinutes()).padStart(2, '0') + ":" + String(now.getUTCSeconds()).padStart(2, '0');
      url += `&startTime=1111-11-11T${timeComponent}Z`;
  }

  const res = await fetchWithRetry(url, {
    headers: { Authorization: `Bearer ${token}` },
  }, 90000);
  if (!res.ok) {
    if (res.status === 401) throw new Error("401 Unauthorized");
    throw new Error(`Slots fetch failed: HTTP ${res.status}`);
  }

  let raw: any[] = [];
  try {
    raw = (await res.json()) as any[];
  } catch {
    throw new Error("Slots fetch failed: Invalid JSON");
  }
  const availableSlots: TimeSlot[] = [];

  for (const group of raw) {
    if (!group.slotsDto || !group.slotsDto.timeSlots) continue;
    const parent = group.slotsDto;

    // Hospital matching check to prevent merging timeslots across multiple hospitals (skip for teleconsultations)
    if (hospitalId && isTeleConsultation !== true) {
      const parentHospId = parent.hospitalId || parent.companyId || parent.doctorPartnerId || group.companyDto?.id || group.partnerDto?.id;
      if (parentHospId && parentHospId !== hospitalId) continue;
    }

    for (const ts of parent.timeSlots) {
      const statusName = (ts.timeSlotStatusName || "").toLowerCase();
      if (
        statusName !== "available" && ts.statusId !== 54 && ts.statusId !== 56 &&
        statusName !== "token" && ts.statusId !== 18
      ) continue;

      if (ts.noOfTokenAvailable !== undefined && ts.noOfTokenAvailable <= 0) continue;

      availableSlots.push({
        id: ts.id,
        slotsId: ts.slotsId ?? parent.id,
        doctorId: parent.doctorId,
        doctorPartnerId: group.partnerDto?.id || parent.doctorPartnerId,
        hospitalId: parent.hospitalId,
        hospitalCompanyId: group.companyDto?.id || parent.companyId,
        startTime: ts.time ?? "",
        bookingDate: parent.bookingDate ?? "",
        status: ts.timeSlotStatusName || "AVAILABLE",
        consultationFee: parent.consultationFee,
      });
    }
  }

  apiCache.set(cacheKey, availableSlots, SLOTS_TTL_S);
  return availableSlots;
}

// coarse "which day has a bookable slot" check for search-result badges — fetches the whole
// date window in one call instead of one request per day, separate from getTimeSlotsForDoctor
export async function getAvailableDatesForDoctor(
  doctorId: number,
  startDate: string,
  endDate: string,
  token: string,
  hospitalId?: number,
  isTeleConsultation?: boolean,
  vaccinationId?: number,
  isVaccinationSlot = false,
  companyId?: number
): Promise<string[]> {
  const cacheKey = `slotsRange:${doctorId}:${startDate}:${endDate}:${hospitalId || "all"}:${isTeleConsultation ? "tele" : "inperson"}:${vaccinationId || "none"}:${isVaccinationSlot ? "vaccination" : "standard"}:${companyId || "all"}`;
  const cached = apiCache.get<string[]>(cacheKey);
  if (cached) return cached;

  if (!token) throw new Error("A customer login token is required to fetch available dates.");
  let url = `${CONFIG.API_BASE_URL}/api/query/filter-slots?doctorId=${doctorId}&startDate=${startDate}T00:00:00Z&endDate=${endDate}T23:59:59Z`;
  url += `&isSlotsForAppointments=true&isActive=true&isVaccinationSlot=${isVaccinationSlot}`;
  if (isTeleConsultation !== undefined) url += `&isTeleConsultation=${isTeleConsultation}`;
  if (vaccinationId) url += `&vaccinationId=${vaccinationId}`;
  if (companyId) url += `&companyId=${companyId}`;

  const res = await fetchWithRetry(url, { headers: { Authorization: `Bearer ${token}` } }, 90000);
  if (!res.ok) {
    if (res.status === 401) throw new Error("401 Unauthorized");
    throw new Error(`Slots range fetch failed: HTTP ${res.status}`);
  }

  let raw: any[] = [];
  try {
    raw = (await res.json()) as any[];
  } catch {
    throw new Error("Slots range fetch failed: Invalid JSON");
  }

  const now = new Date();
  const nowIST = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const todayStr = `${nowIST.getFullYear()}-${String(nowIST.getMonth() + 1).padStart(2, "0")}-${String(nowIST.getDate()).padStart(2, "0")}`;

  const availableDates = new Set<string>();
  for (const group of raw) {
    if (!group.slotsDto?.timeSlots) continue;
    const parent = group.slotsDto;

    if (hospitalId && isTeleConsultation !== true) {
      const parentHospId = parent.hospitalId || parent.companyId || parent.doctorPartnerId || group.companyDto?.id || group.partnerDto?.id;
      if (parentHospId && parentHospId !== hospitalId) continue;
    }

    const bookingDate = String(parent.bookingDate || "").slice(0, 10);
    if (!bookingDate) continue;

    for (const ts of parent.timeSlots) {
      const statusName = (ts.timeSlotStatusName || "").toLowerCase();
      if (
        statusName !== "available" && ts.statusId !== 54 && ts.statusId !== 56 &&
        statusName !== "token" && ts.statusId !== 18
      ) continue;
      if (ts.noOfTokenAvailable !== undefined && ts.noOfTokenAvailable <= 0) continue;

      // For today only, drop slots whose time-of-day has already passed.
      if (bookingDate === todayStr) {
        const timeMatch = String(ts.time || "").match(/T(\d{2}):(\d{2}):(\d{2})/);
        if (timeMatch) {
          const slotMinutes = Number(timeMatch[1]) * 60 + Number(timeMatch[2]);
          const nowMinutes = nowIST.getHours() * 60 + nowIST.getMinutes();
          if (slotMinutes < nowMinutes) continue;
        }
      }

      availableDates.add(bookingDate);
      break; // one confirmed slot is enough to mark this date available
    }
  }

  const sorted = Array.from(availableDates).sort();
  apiCache.set(cacheKey, sorted, SLOTS_TTL_S);
  return sorted;
}

// APPOINTMENT CREATION (for autobook)

export interface AppointmentResult {
  id: number;
  confirmationUrl: string;
}

export async function getAppointmentDetails(appointmentId: number, token: string): Promise<any> {
  const response = await publicFetch(`${CONFIG.API_BASE_URL}/api/query/appointments-id?id=${appointmentId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json();
  return data?.appointmentDTO || data?.result || data;
}

// Surfaces a blocked relationship as a clear message instead of an opaque rejection.
export async function checkBlockedCustomer(
  doctorId: number,
  customerId: number,
  token: string
): Promise<{ isActive: boolean; blockedReason?: string | null }> {
  const res = await fetchWithRetry(
    `${CONFIG.API_BASE_URL}/api/query/check-blocked-customer?doctorId=${doctorId}&customerId=${customerId}`,
    { headers: { Authorization: `Bearer ${token}` } },
    30000
  );
  if (!res.ok) return { isActive: false };
  const data = await res.json().catch(() => ({}));
  return { isActive: !!data?.isActive, blockedReason: data?.blockedReason ?? data?.reason ?? null };
}

export async function createAppointment(
  token: string,
  slot: TimeSlot,
  customerId: number,
  bookingDate: string,
  isTeleconsultation: boolean = false,
  bookedForId?: number
): Promise<AppointmentResult> {
  const payload = {
    appoinementToDoctorId: String(slot.doctorId),
    appoinmentStatusName: "Pending",
    bookedById: customerId,
    bookedForId: bookedForId || customerId,
    bookingDate: bookingDate.includes("T") ? bookingDate : `${bookingDate}T00:00:00`,
    consultationFeeStatusName: "Pending",
    hospitalId: slot.hospitalId,
    isTeleconsultation: isTeleconsultation,
    paymentMode: null,
    paymentStatusName: "Pending",
    slotsId: slot.slotsId,
    statusName: "Pending",
    timeSlotDate: `1111-11-11T${slot.startTime.split('T')[1] || "00:00:00"}`,
    timeSlotId: slot.id,
    timeSlotStatusName: "Pending"
  };

  logger.info(`[AutoBook] Creating appointment: doctorId=${slot.doctorId}, slotId=${slot.id}, customerId=${customerId}`);

  const blocked = await checkBlockedCustomer(slot.doctorId, bookedForId || customerId, token);
  if (blocked.isActive) {
    throw new Error(`BLOCKED: ${blocked.blockedReason || "This patient is blocked from booking with this doctor."}`);
  }

  const res = await fetchWithRetry(`${CONFIG.API_BASE_URL}/api/command/appointments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  }, 90000);

  let data: { message?: string; result?: { id?: number } } = {};
  try {
    data = await res.json();
  } catch {
    // Keep data empty to fall through to error handling if not ok
  }

  if (!res.ok || !data.result?.id) {
    const msg = data.message || `HTTP ${res.status}`;
    if (res.status === 401) throw new Error("401 Unauthorized");
    throw new Error(`Appointment creation failed: ${msg}`);
  }

  const apptId = data.result.id;
  return {
    id: apptId,
    confirmationUrl: `${CONFIG.CLIENT_BASE_URL}/booking-confirmation/${apptId}`,
  };
}

export async function createTeleconsultationAppointment(
  token: string,
  slot: TimeSlot,
  customerId: number,
  bookingDate: string,
  bookedForId?: number,
  callbackTeleNumber?: string | null
): Promise<AppointmentResult> {
  const payload = {
    timeSlotId: slot.id,
    statusName: "Pending",
    timeSlotDate: `1111-11-11T${slot.startTime.split('T')[1] || "00:00:00"}`,
    timeSlotStatusName: "Pending",
    callBackTeleNumber: callbackTeleNumber || null,
    appoinementToDoctorId: String(slot.doctorId),
    hospitalId: slot.hospitalId,
    slotsId: slot.slotsId,
    bookedForId: bookedForId || customerId,
    isTeleconsultation: true,
    appoinmentStatusName: "Pending",
    teleConsultationStatusName: "Pending",
    paymentStatusName: "Pending",
    bookingDate: bookingDate.includes("T") ? bookingDate : `${bookingDate}T00:00:00`,
    bookedById: customerId,
  };

  const blocked = await checkBlockedCustomer(slot.doctorId, bookedForId || customerId, token);
  if (blocked.isActive) {
    throw new Error(`BLOCKED: ${blocked.blockedReason || "This patient is blocked from booking with this doctor."}`);
  }

  const res = await fetchWithRetry(`${CONFIG.API_BASE_URL}/api/command/teleappointments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  }, 90000);

  let data: { message?: string; result?: { id?: number }; id?: number } = {};
  try {
    data = await res.json();
  } catch {
    // Preserve the HTTP error below when the response is not JSON.
  }

  const appointmentId = data.result?.id || data.id;
  if (!res.ok || !appointmentId) {
    const msg = data.message || `HTTP ${res.status}`;
    if (res.status === 401) throw new Error("401 Unauthorized");
    throw new Error(`Teleconsultation creation failed: ${msg}`);
  }

  return {
    id: appointmentId,
    confirmationUrl: `${CONFIG.CLIENT_BASE_URL}/booking-confirmation/${appointmentId}`,
  };
}
