import Fuse from "fuse.js";
import { logger } from "../logger.js";
import { CONFIG } from "../../config.js";
import { apiCache, publicFetch } from "./client.js";

// VACCINE API INTEGRATION
export async function searchVaccinations(query: string): Promise<any[]> {
  try {
    const KEY = "all_vaccines";
    let allVaccines = apiCache.get<any[]>(KEY);

    if (!allVaccines) {
      const url = `${CONFIG.API_BASE_URL}/api/query/vaccinations-filter-VaccinationType?type=&size=5000&isActive=true`;
      const response = await publicFetch(url);
      allVaccines = (await response.json()) as any[];
      apiCache.set(KEY, allVaccines, 3600); // cache for 1 hour
    }

    if (!query || query.trim() === "") return allVaccines;

    const fuse = new Fuse(allVaccines, {
      keys: ["vaccinationName", "vaccineCategory"],
      threshold: 0.4,
    });

    return fuse.search(query).map(r => r.item);
  } catch (err) {
    logger.error("[VaccineAPI] searchVaccinations failed:", err);
    throw err;
  }
}
