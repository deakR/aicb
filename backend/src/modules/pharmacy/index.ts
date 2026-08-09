// Pharmacy module: manifest-driven medicine search, order, and payment flow.
import { BotModule, ExtractedParameters, ObjectPickerItem } from "../../types.js";
import { PharmacyManifest } from "./manifest.js";
import { searchMedicines, createSaleOrder, getSaleOrderDetails, getAllPharmacies, PRODUCT_URL } from "../../lib/medvibesApi.js";
import { CONFIG } from "../../config.js";
import { logger } from "../../lib/logger.js";
import { buildPendingReservationResponse, buildPaymentStatusResponse, buildExecutionErrorResponse } from "../../lib/responseTemplates.js";
import { buildSearchFormResponse } from "../../core/genericFlow.js";
import { resolveLocation, formatDistance, formatLocationForSummary } from "../../lib/location.js";
import { deriveParameterSchema } from "../../core/manifestSchema.js";
import { clampPositiveInt, resolveBookingCustomerId, stripCategoryWords, stripRequestWords, MEDICINE_CATEGORY_WORDS } from "../../lib/utils.js";
import { matchProviderName, formatSuggestions } from "../../lib/nameMatch.js";

const { zodSchema: pharmacyParamsSchema, jsonSchema: pharmacyParamsJsonSchema } = deriveParameterSchema(PharmacyManifest);


export const PharmacyModule: BotModule = {
  intent: "pharmacy",
  description: "User wants to buy medicines, drugs, or pharmacy products (e.g. dolo, paracetamol, etc).",
  rules: [
    "Extract medicineName if a specific drug or product is named.",
    "Extract pharmacyName if a specific pharmacy or chemist is mentioned.",
    "Do NOT extract quantity or try to process it. Do NOT classify medicines as labtests!"
  ],
  examples: [
    { input: "i need dolo 650", output: { intent: "pharmacy", parameters: { medicineName: "Dolo 650" } as any, reply: null } },
    { input: "buy paracetamol", output: { intent: "pharmacy", parameters: { medicineName: "paracetamol" } as any, reply: null } },
    { input: "is betnovate available at VR Pharmacy?", output: { intent: "pharmacy", parameters: { medicineName: "betnovate", pharmacyName: "VR Pharmacy" } as any, reply: null } },
    { input: "what medicines are at Apollo Pharmacy?", output: { intent: "pharmacy", parameters: { pharmacyName: "Apollo Pharmacy" } as any, reply: null } }
  ],
  keywords: ["medicine", "pharmacy", "buy", "drug", "tablet", "syrup", "order"],
  parameterSchema: pharmacyParamsSchema,
  parameterJsonSchema: pharmacyParamsJsonSchema,
  manifest: PharmacyManifest,
  prefill: (params: ExtractedParameters | null) => ({
    medicineName: params?.medicineName || null,
    pharmacyName: params?.pharmacyName || null,
    locationQuery: params?.locationQuery || null,
  }),
  search: async (data: any, _session?: any, location?: any) => {
    const rawQ = data.medicineName || data.q || "";
    // Strip the quantity prefix first, then the generic category word wherever it lands.
    const withoutQuantity = rawQ.replace(/^\d+\s*(strips?|tablets?|boxes?|packs?|of)?\s*/i, "").trim() || rawQ;
    const q = stripCategoryWords(stripRequestWords(withoutQuantity) || withoutQuantity, MEDICINE_CATEGORY_WORDS);
    const pharmacyName = String(data.pharmacyName || "").trim();

    // A pharmacy on its own is a legitimate search — only bounce when neither
    // field carries anything to search on.
    if (!q && !data.medicineName && !pharmacyName) {
      return buildSearchFormResponse(PharmacyManifest, data, "Please enter a Medicine or Product Name, or a Pharmacy, to search:");
    }

    let companyId: number | undefined;
    // Set when the typed name was a near-miss, so the reply can say which
    // store it actually searched rather than quietly substituting one.
    let correctedPharmacyName: string | undefined;
    let resolvedPharmacyName = pharmacyName;

    if (pharmacyName) {
      let pharmacies: Awaited<ReturnType<typeof getAllPharmacies>>;
      try {
        pharmacies = await getAllPharmacies();
      } catch (err: any) {
        logger.warn(`[PharmacyModule] Could not load the pharmacy list to resolve "${pharmacyName}": ${err.message}`);
        return buildSearchFormResponse(
          PharmacyManifest,
          data,
          `I couldn't reach the pharmacy directory to look up **${pharmacyName}** just now. Please try again:`
        );
      }

      const match = matchProviderName(pharmacies, pharmacyName, (p) => p.name);
      if (match.kind === "none") {
        return buildSearchFormResponse(
          PharmacyManifest,
          { ...data, pharmacyName: "" },
          `I couldn't find a pharmacy called **${pharmacyName}**. Try a different name, or leave it blank to search every pharmacy:`
        );
      }
      if (match.kind === "suggestions") {
        return buildSearchFormResponse(
          PharmacyManifest,
          { ...data, pharmacyName: "" },
          `I couldn't find a pharmacy called **${pharmacyName}**. Did you mean ${formatSuggestions(match.names)}?`
        );
      }
      if (match.kind === "corrected") correctedPharmacyName = match.matchedName;
      resolvedPharmacyName = match.matchedName;

      // Never continue with an unapplied filter — a search scoped to a named
      // store must stay scoped to that store.
      companyId = match.item.companyId ?? match.item.id;
      if (!companyId) {
        return buildSearchFormResponse(
          PharmacyManifest,
          { ...data, pharmacyName: "" },
          `I couldn't look up **${match.matchedName}** because that store has no id on record. Try another pharmacy, or leave it blank to search every pharmacy:`
        );
      }
    }

    const searchLocation = data.locationLat != null && data.locationLng != null
      ? { lat: Number(data.locationLat), lng: Number(data.locationLng) }
      : await resolveLocation(data.locationQuery, location);
    const results = await searchMedicines(q, 100, companyId, searchLocation);
    if (results.length > 0) {
      const items: ObjectPickerItem[] = results.map((m: any) => ({
        id: m.id || m.productId || m.medicineName,
        title: m.medicineName || m.productName,
        subtitle: `Pharmacy: ${m.pharmacyName || m.companyName || 'Medvibes Pharmacy'}${m.city || m.location ? ` (${m.city || m.location})` : ''}${formatDistance(m.distance) ? ` • ${formatDistance(m.distance)}` : ''}`,
        price: m.unitPrice || m.mrp || 0,
        imageUrl: m.imageUrl || null,
        // Only link when the product has a real id; a bare /product-details
        // with no id would land the user on a broken page.
        ...(m.productId || m.id
          ? { linkUrl: `${PRODUCT_URL}/${m.productId || m.id}`, linkLabel: "View medicine" }
          : {}),
        payload: {
          type: "flow_event",
          domain: "pharmacy_order",
          step: "select_medicine",
          action: "selected",
          data: { productObj: m }
        }
      }));

      const medName = data.medicineName || q || "";
      // A pharmacy-only search has no product to name, so "for your search"
      // would read as though nothing were filtering it at all.
      const criteriaDesc = medName ? `for **${medName}**` : resolvedPharmacyName ? "in stock" : "for your search";
      const count = results.length;
      const locDesc = data.locationQuery ? ` near **${formatLocationForSummary(data.locationQuery)}**` : "";
      // Say so when the typed name was corrected. Substituting a different
      // store without a word is how a user ends up browsing the wrong stock.
      const correctionNote = correctedPharmacyName
        ? `No pharmacy called **${pharmacyName}** — showing **${correctedPharmacyName}** instead.\n\n`
        : "";
      return {
        text: `${correctionNote}Found **${count} medicine option${count > 1 ? 's' : ''}** ${criteriaDesc}${resolvedPharmacyName ? ` at **${resolvedPharmacyName}**` : ''}${locDesc}:`,
        blocks: [
          {
            type: "object_picker",
            objectType: "medicine",
            items
          }
        ],
        // Carry the resolved spelling forward so a re-search or "back" uses the
        // real store name rather than the typo.
        ...(resolvedPharmacyName ? { flowState: { pharmacyName: resolvedPharmacyName } } : {}),
        intent: "pharmacy"
      };
    }

    const medName = data.medicineName || q || "";
    const criteriaDesc = medName ? `for **${medName}**` : "for your search";
    const atPharmacy = resolvedPharmacyName ? ` at **${resolvedPharmacyName}**` : "";

    return buildSearchFormResponse(
      PharmacyManifest,
      { ...data, medicineName: q, ...(resolvedPharmacyName ? { pharmacyName: resolvedPharmacyName } : {}) },
      `No medicines found ${criteriaDesc}${atPharmacy}. Try another product:`
    );
  },
  execute: async (data: any, session: any) => {
    const price = data.productObj?.unitPrice || data.productObj?.mrp || 0;
    const qty = clampPositiveInt(data.quantity);
    const totalPrice = (price * qty).toFixed(2);

    let saleOrderIdNum: number | undefined;

    try {
      const orderCustomerId = resolveBookingCustomerId(session);
      const result = await createSaleOrder(session?.token, orderCustomerId, data.productObj, qty);
      if (result && result.saleOrderId) {
        saleOrderIdNum = result.saleOrderId;
      }
    } catch (err: any) {
      logger.error("[PharmacyModule] Staging API order failed", { error: err.message });
      return buildExecutionErrorResponse({
        domain: "pharmacy_order",
        text: "I couldn't place the medicine order because the staging order service rejected the request.",
        flowState: data,
        confirmationStep: PharmacyManifest.confirmationStep,
      });
    }

    if (!saleOrderIdNum) {
      return buildExecutionErrorResponse({
        domain: "pharmacy_order",
        text: "I couldn't place the medicine order because no order ID was returned.",
        flowState: data,
        confirmationStep: PharmacyManifest.confirmationStep,
      });
    }

    const medName = data.productObj?.productName || data.productObj?.medicineName || data.medicineName || "Medicine";
    const pharmacyName = data.productObj?.pharmacyName || data.productObj?.companyName || data.pharmacyName || "Medvibes Pharmacy";
    const pharmacyLocation = data.productObj?.city || data.productObj?.district || data.productObj?.location || "Local Store";
    return buildPendingReservationResponse({
      domain: "pharmacy_order",
      bookingId: String(saleOrderIdNum),
      checkoutUrl: `${CONFIG.CLIENT_BASE_URL}/order-details?id=${saleOrderIdNum}`,
      itemTitle: medName,
      entityLabel: "Medicine Order",
      providerName: `${pharmacyName} (${pharmacyLocation})`,
      dateDisplay: "Immediate Dispatch",
      expiresInMinutes: 5,
      paymentKind: "sale_order",
      extraReceiptLines: [
        { label: "Quantity", value: `${qty}` },
        { label: "Total Price", value: `Rs. ${totalPrice}` }
      ]
    });
  },
  checkPayment: async (data: any, session: any) => {
    const orderId = Number(String(data.bookingId).replace(/^#/, ""));
    if (!session?.token || !orderId) return { text: "I need a valid medicine order to check payment status.", isSuccess: false };
    try {
      const order = await getSaleOrderDetails(orderId, session.token);
      const paid = order.isConfirm === true || order.amountPaid != null;
      const paymentLines = [];
      if (order.serviceCharge != null) paymentLines.push({ label: "Handling / Platform Fee", value: `₹${Number(order.serviceCharge).toFixed(2)}` });
      if (order.amountPaid != null) paymentLines.push({ label: "Paid Online", value: `₹${Number(order.amountPaid).toFixed(2)}` });
      if (order.totalAmount != null) paymentLines.push({ label: "Order Total", value: `₹${Number(order.totalAmount).toFixed(2)}` });
      return buildPaymentStatusResponse({
        domain: "pharmacy_order",
        paymentKind: PharmacyManifest.paymentKind,
        bookingId: String(order.id || orderId),
        itemTitle: order.productNameList || order.saleOrderProductLinesDTOs?.map((p: any) => p.product || p.productName).filter(Boolean).join(", ") || "Medicine Order",
        entityLabel: "Medicine Order",
        providerName: order.vender?.name || order.companyName || "Medvibes Pharmacy",
        dateDisplay: order.scheduledDate || order.orderDate || "Immediate Dispatch",
        patientDisplay: order.customer || session.name || "Myself",
        paymentStatus: paid ? "Paid / Confirmed" : order.status || "Pending",
        paymentMode: order.paymentMode,
        paymentLines,
        checkoutUrl: `${CONFIG.CLIENT_BASE_URL}/order-details?id=${orderId}`
      });
    } catch (err: any) {
      return { text: `I couldn't check this medicine order yet: ${err.message}`, isSuccess: false };
    }
  }
};
