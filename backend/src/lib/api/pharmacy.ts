import { logger } from "../logger.js";
import { CONFIG } from "../../config.js";
import { UserLocation } from "../../types.js";
import { distanceFrom, compareNullableDistance } from "../location.js";
import {
  apiCache,
  HARD_TTL_S,
  markFetched,
  fetchWithRetry,
  publicFetch,
  withStaleWhileRevalidate,
} from "./client.js";

// PHARMACY API INTEGRATION

let activePharmaciesFetchPromise: Promise<CachedPharmacy[]> | null = null;

/** Resets this file's in-memory dedup/refresh flags. Called by clearAllCaches(). */
export function resetPharmacyCaches() {
  activePharmaciesFetchPromise = null;
}

export interface CachedPharmacy {
  id: number;
  companyId: number | null;
  name: string;
  city?: string;
  latitude?: number | null;
  longitude?: number | null;
}

async function fetchAllPharmacies(): Promise<CachedPharmacy[]> {
  if (activePharmaciesFetchPromise) {
    logger.info("[PharmacyAPI] fetchAllPharmacies call deduplicated; returning active fetch promise.");
    return activePharmaciesFetchPromise;
  }

  const fetchPromise = (async () => {
    try {
      let page = 0;
      const pageSize = 80;
      const loaded: CachedPharmacy[] = [];
      const newMap = new Map<number, string>();

      while (true) {
        const url = `${CONFIG.API_BASE_URL}/api/query/search-companies?isPharmacy=true&size=${pageSize}&page=${page}&isApproved=true&isActive=true&isSearchFromHome=true`;
        logger.debug(`[PharmacyAPI] Fetching registered pharmacy stores page ${page} from: ${url}`);
        const response = await publicFetch(url, {}, 90000);
        const data = await response.json();
        const list = Array.isArray(data) ? data : ((data as any).content || []);
        logger.debug(`[PharmacyAPI] Received ${list.length} pharmacy records on page ${page}.`);

        for (const item of list) {
          const id = item.id || item.companyId;
          const name = item.name || item.companyName;
          if (id && name) {
            const entry: CachedPharmacy = {
              id: Number(id),
              companyId: item.companyId ? Number(item.companyId) : null,
              name: String(name).trim(),
              city: item.city || "",
              latitude: item.latitude != null ? Number(item.latitude) : null,
              longitude: item.longitude != null ? Number(item.longitude) : null
            };
            loaded.push(entry);
            newMap.set(entry.id, entry.name);
            if (entry.companyId) newMap.set(entry.companyId, entry.name);
          }
        }

        if (list.length < pageSize) {
          break;
        }
        page++;
        if (page > 20) break; // Safety cap to avoid infinite loops
      }

      logger.info(`[PharmacyAPI] Cached ${loaded.length} pharmacies successfully across ${page + 1} pages.`);

      apiCache.set("pharmaciesList", loaded, HARD_TTL_S);
      apiCache.set("pharmaciesMap", newMap, HARD_TTL_S);
      markFetched("pharmaciesList");

      return loaded;
    } catch (err: any) {
      logger.error("[PharmacyAPI] Failed to fetch pharmacies for cache:", err);
      return apiCache.get<CachedPharmacy[]>("pharmaciesList") || [];
    }
  })();

  activePharmaciesFetchPromise = fetchPromise;

  return fetchPromise.finally(() => {
    activePharmaciesFetchPromise = null;
  });
}

export async function getAllPharmacies(forceRefresh = false): Promise<CachedPharmacy[]> {
  return withStaleWhileRevalidate("pharmaciesList", fetchAllPharmacies, forceRefresh);
}

export function getAllPharmaciesCached(): CachedPharmacy[] {
  return apiCache.get<CachedPharmacy[]>("pharmaciesList") || [];
}

// Ensures the pharmacy companyId→name map is ready without triggering a full re-fetch.
// Separates the map dependency from the heavy getAllPharmacies() catalog download.
async function ensurePharmacyMapReady(): Promise<Map<number, string>> {
  const map = apiCache.get<Map<number, string>>("pharmaciesMap");
  if (map) return map;
  // Map not ready — trigger a full fetch which also builds the map
  await getAllPharmacies();
  return apiCache.get<Map<number, string>>("pharmaciesMap") || new Map<number, string>();
}

// Uses the pharmacy map to enrich results with human-readable storefront names.
// The map is fetched separately via ensurePharmacyMapReady() to keep concerns clean.
export async function searchMedicines(searchText: string, size = 100, companyId?: number, location?: UserLocation): Promise<any[]> {
  try {
    const pharmaciesMap = await ensurePharmacyMapReady();

    // A company-scoped search always casts the widest net regardless of
    // `size` — the API-level size limits total candidates *before* the
    // companyId filter runs, so a low size here would silently drop
    // that pharmacy's own matching products before we ever see them.
    const fetchSize = companyId ? 5000 : size;
    let url = `${CONFIG.API_BASE_URL}/api/query/companies-for-medicine-products?searchText=${encodeURIComponent(searchText)}&size=${fetchSize}&isGenericMedicineName=false&isPharmacyHome=true`;

    const response = await publicFetch(url);
    let products = (await response.json()) as any[];

    if (companyId) {
      products = products.filter((p) => p.companyId ? Number(p.companyId) === companyId : false);
    }

    const pharmacies = getAllPharmaciesCached();
    const enriched = products.map((p) => {
      const cId = p.companyId ? Number(p.companyId) : null;
      const pharmacyName = cId ? pharmaciesMap.get(cId) : null;
      const pharmacy = cId ? pharmacies.find((item) => item.id === cId || item.companyId === cId) : undefined;
      return {
        ...p,
        pharmacyName: pharmacyName || p.companyName || null,
        pharmacyId: cId,
        city: p.city || pharmacy?.city || null,
        distance: p.distance ?? distanceFrom(location, pharmacy?.latitude, pharmacy?.longitude)
      };
    });
    if (location) {
      enriched.sort(compareNullableDistance);
    }
    return enriched;
  } catch (err: any) {
    logger.error("[PharmacyAPI] searchMedicines failed", { error: err.message, searchText, companyId });
    throw err;
  }
}

// using the logged-in customer's own token
export async function createSaleOrder(
  token?: string | null,
  customerId?: number | null,
  product?: any,
  quantity?: number
): Promise<{ saleOrderId: number }> {
  const url = `${CONFIG.API_BASE_URL}/api/command/sale-orders-list`;
  if (!token || token.startsWith("mock_")) {
    throw new Error("A customer login token is required to create a sale order.");
  }
  const tokenToUse = token;
  if (!customerId || typeof customerId !== "number" || customerId <= 0) {
    throw new Error("Sale order requires a valid customer ID");
  }
  if (!product?.id && !product?.productId) {
    throw new Error("Sale order requires a valid product ID");
  }
  if (!product?.companyId && !product?.pharmacyId) {
    throw new Error("Sale order requires a valid pharmacy/company ID");
  }
  const customerIdToUse = customerId;
  const qtyToUse = quantity || 1;

  const dateOnlyStr = new Date().toISOString().split('T')[0] + 'T00:00:00Z';
  const price = product?.unitPrice || product?.mrp;
  const pId = product.productId || product.id;
  const companyId = product.companyId || product.pharmacyId;
  const batch = product.batch || product.batchNumber || null;
  const description = product.description || product.descriptionId || null;
  if (!price || Number(price) <= 0) {
    throw new Error("Sale order requires a valid product price");
  }

  const payload = [{
    companyId,
    customerId: customerIdToUse,
    createdById: customerIdToUse,
    isActive: true,
    isWebsiteOrder: true,
    orderDate: dateOnlyStr,
    saleStatusId: null,
    amountTaxed: 0,
    amountUnTaxed: 0,
    total: 0,
    totalAmount: 0,
    amountRefunded: 0,
    status: "START",
    saleOrderProductLinesDTOs: [
      {
        companyId,
        isActive: true,
        orderedQuantity: qtyToUse,
        unitPrice: price,
        uom: product?.uomName || "NOS",
        uomId: product?.uomId || 437,
        mrp: price,
        batch,
        description,
        productId: pId
      }
    ]
  }];

  const response = await fetchWithRetry(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${tokenToUse}`,
    },
    body: JSON.stringify(payload)
  }, 90000);

  if (!response.ok) {
    const errText = await response.text();
    logger.error("[PharmacyAPI] Sale order error response:", errText);
    throw new Error(`Sale order failed: HTTP ${response.status} - ${errText.slice(0, 100)}`);
  }

  let results: any[];
  try {
    results = (await response.json()) as any[];
  } catch {
    throw new Error("Failed to create sale order. Invalid JSON response.");
  }

  if (!results || results.length === 0 || !results[0].id) {
    throw new Error("Failed to create sale order. No ID returned.");
  }

  return { saleOrderId: results[0].id };
}

export async function getSaleOrderDetails(orderId: number, token: string): Promise<any> {
  const response = await publicFetch(`${CONFIG.API_BASE_URL}/api/query/get-sale-orders-by-id?ids=${orderId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json();
  return Array.isArray(data) ? (data[0]?.saleOrderDto || data[0]) : (data?.saleOrderDto || data?.result || data);
}
