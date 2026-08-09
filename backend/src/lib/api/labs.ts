import { logger } from "../logger.js";
import { CONFIG } from "../../config.js";
import { fetchWithRetry, publicFetch } from "./client.js";

// LABTEST API INTEGRATION

export async function searchLabCompanies(searchText: string): Promise<any[]> {
  try {
    const rawSearch = (searchText || '').trim().toLowerCase();
    let url = `${CONFIG.API_BASE_URL}/api/query/search-companies?isLaboratory=true&searchText=${encodeURIComponent(rawSearch)}`;
    let response = await publicFetch(url);
    let data = await response.json();
    let labs = Array.isArray(data) ? data : [];

    if (labs.length === 0) {
      const allLabsUrl = `${CONFIG.API_BASE_URL}/api/query/search-companies?isLaboratory=true&searchText=`;
      const allRes = await publicFetch(allLabsUrl);
      const allData = (await allRes.json()) as any[];
      if (Array.isArray(allData)) {
        if (rawSearch) {
          labs = allData.filter(l => (l.name || l.companyName || '').toLowerCase().includes(rawSearch));
        } else {
          labs = allData;
        }
      }
    }
    return labs;
  } catch (err) {
    logger.error("[LabtestAPI] searchLabCompanies failed:", err);
    return [];
  }
}

export async function getLabTestsForCompany(companyId: number): Promise<any[]> {
  try {
    const url = `${CONFIG.API_BASE_URL}/api/query/filter-lab-test-with-groups-packages?companyId=${companyId}`;
    const response = await publicFetch(url);
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch (err) {
    logger.error(`[LabtestAPI] getLabTestsForCompany(${companyId}) failed:`, err);
    return [];
  }
}

// using the customer's own token
export async function searchLabTests(searchText: string, token: string, size = 100): Promise<any[]> {
  try {
    const url = new URL(`${CONFIG.API_BASE_URL}/api/query/search-lab-test`);
    url.searchParams.set("size", String(size));
    url.searchParams.set("searchText", (searchText || "").trim());
    url.searchParams.set("page", "0");
    const response = await publicFetch(url.toString(), { headers: { Authorization: `Bearer ${token}` } });
    const data = await response.json();
    return Array.isArray(data) ? data.filter((t: any) => t?.isActive !== false && t?.id && t?.companyId) : [];
  } catch (err) {
    logger.error(`[LabtestAPI] searchLabTests failed:`, err);
    return [];
  }
}

function buildTestByCompanyUrl(testId: number, companyId?: number, customerId?: number): string {
  const url = new URL(`${CONFIG.API_BASE_URL}/api/query/test-by-company-id`);
  url.searchParams.set("size", "50");
  url.searchParams.set("page", "0");
  url.searchParams.set("labTestIds", String(testId));
  if (customerId) url.searchParams.set("customerId", String(customerId));
  if (companyId) url.searchParams.set("companyIds", String(companyId));
  url.searchParams.set("isOld", "true");
  return url.toString();
}

// using the customer's own token
export async function getLabTestProviders(testId: number, token: string, customerId?: number, companyId?: number): Promise<any[]> {
  try {
    let response = await publicFetch(buildTestByCompanyUrl(testId, companyId, customerId), { headers: { Authorization: `Bearer ${token}` } });
    const data = await response.json();
    const providers = Array.isArray(data?.result) ? data.result : [];
    // Some records are not associated with the logged-in customer's
    // saved lab preferences. Retry without customerId, but still return only
    // providers explicitly linked to this test.
    if (providers.length === 0 && customerId) {
      response = await publicFetch(buildTestByCompanyUrl(testId, companyId), { headers: { Authorization: `Bearer ${token}` } });
      const fallbackData = await response.json();
      return Array.isArray(fallbackData?.result) ? fallbackData.result : [];
    }
    return providers;
  } catch (err) {
    logger.error(`[LabtestAPI] getLabTestProviders(${testId}) failed:`, err);
    return [];
  }
}

export async function createLabReceipt(params: {
  token: string;
  companyId: number;
  labTestId: number;
  customerId: number;
  bookedForId?: number;
  price: number;
  bookingDate: string;
  collectionDate: string;
  homeCollection: boolean;
}): Promise<{ id: number }> {
  const bookedById = params.customerId;
  const patientId = params.bookedForId || params.customerId;
  const payload = {
    comapnyId: params.companyId,
    receiptsTestDtos: [{
      labTestId: params.labTestId,
      comapnyId: params.companyId,
      isActive: true,
      price: params.price,
      subTotal: params.price,
      total: params.price,
      taxDetails: "0",
      totalTax: "0.00",
      childTaxes: null,
      taxToDisplay: params.price.toFixed(2),
      discountAmount: 0,
      disountPerc: 0,
    }],
    total: params.price,
    testDate: params.collectionDate,
    subTotal: params.price,
    isActive: true,
    isRoutineCheckup: false,
    isSettled: false,
    paymentStatusName: "Pending",
    receiptType: "ONLINE",
    bookedById,
    customerId: patientId,
    customerName: null,
    homeCollection: params.homeCollection,
    taxTotal: 0,
    discount: 0,
    additionalTaxes: "",
    doctorId: null,
    providerId: null,
    bookingDate: params.bookingDate,
    receiptDate: params.bookingDate,
    collectionDate: params.collectionDate,
  };

  const response = await fetchWithRetry(`${CONFIG.API_BASE_URL}/api/command/create-receipt`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify(payload),
  }, 90000);

  let data: any = {};
  try { data = await response.json(); } catch { /* handled below */ }
  if (!response.ok || !data.id) {
    throw new Error(`Lab receipt creation failed: ${data.message || `HTTP ${response.status}`}`);
  }
  return { id: Number(data.id) };
}

export async function getLabReceiptDetails(receiptId: number, token: string): Promise<any> {
  const response = await publicFetch(`${CONFIG.API_BASE_URL}/api/query/receipt-by-id?id=${receiptId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json();
  return data?.receiptsDetailsDTo || data?.result || data;
}
