// Barrel re-export for the Medvibes API client; actual code lives under lib/api/.

import { logger } from "./logger.js";
import { apiCache, clearFetchTracking } from "./api/client.js";
import { resetDoctorCaches } from "./api/doctors.js";
import { resetPharmacyCaches } from "./api/pharmacy.js";

export * from "./api/client.js";
export * from "./api/doctors.js";
export * from "./api/pharmacy.js";
export * from "./api/labs.js";
export * from "./api/vaccines.js";
export * from "./api/customer.js";

// used by the admin /admin/cache/clear endpoint
export function clearAllCaches() {
  apiCache.flushAll();
  clearFetchTracking();
  resetDoctorCaches();
  resetPharmacyCaches();
  logger.info("[Cache] All caches cleared");
}
