// Reference module — copy this folder to add a new booking domain.
import { BotModule, ExtractedParameters, ObjectPickerItem } from "../../types.js";
import { TemplateManifest } from "./manifest.js";
import { buildPendingReservationResponse, buildPaymentStatusResponse } from "../../lib/responseTemplates.js";
import { buildSearchFormResponse } from "../../core/genericFlow.js";
import { deriveParameterSchema } from "../../core/manifestSchema.js";
import { resolveLocation, formatDistance, formatLocationForSummary } from "../../lib/location.js";
import { resolvePatientDisplay, resolveBookedForId, formatSearchCriteria } from "../../lib/utils.js";
import { CONFIG } from "../../config.js";
import { logger } from "../../lib/logger.js";

// derives the zod + JSON schemas the LLM is constrained to, from manifest.extraction.fields
const { zodSchema, jsonSchema } = deriveParameterSchema(TemplateManifest);

export const TemplateModule: BotModule = {
  // must match the domain the NLU classifies to, keep it a single lowercase word
  intent: "template",

  // shown to the LLM in the Stage 1 classifier prompt — make it discriminating
  description: "User wants to book a template item.",

  // few-shot examples for the classifier/extractor, cover phrasings that could be confused with another module
  examples: [
    { input: "book a template item", output: { intent: "template", parameters: { itemName: null } as any, reply: null } },
    { input: "i need a widget in Kochi", output: { intent: "template", parameters: { itemName: "widget", locationQuery: "Kochi" } as any, reply: null } },
  ],

  // cheap keyword fast-path, matched whole-word, before the LLM runs
  keywords: ["template", "widget"],

  parameterSchema: zodSchema,
  parameterJsonSchema: jsonSchema,
  manifest: TemplateManifest,

  // maps NLU output onto the search form's initial values
  prefill: (params: ExtractedParameters | null) => ({
    itemName: params?.itemName || null,
    locationQuery: params?.locationQuery || null,
    dateStr: params?.dateStr || null,
  }),

  // step 2 — run the search, return an object_picker; return buildSearchFormResponse(...)
  // whenever there's nothing to show so the user lands on a pre-filled form, not a dead end
  search: async (data: any, _session?: any, location?: any) => {
    const query = data.itemName || data.q || "";

    if (!query) {
      return buildSearchFormResponse(TemplateManifest, data, "Please enter an item name to search:");
    }

    const searchLocation =
      data.locationLat != null && data.locationLng != null
        ? { lat: Number(data.locationLat), lng: Number(data.locationLng) }
        : await resolveLocation(data.locationQuery, location);

    // Replace with the real API call. Keep the shape: an array of results,
    // each carrying whatever execute() will later need to place the booking.
    const results: any[] = await Promise.resolve([]);
    void searchLocation;

    const criteria = formatSearchCriteria(
      [query && `**${query}**`, data.locationQuery && `near **${formatLocationForSummary(data.locationQuery)}**`],
      { fallback: "your search" }
    );

    if (results.length === 0) {
      return buildSearchFormResponse(
        TemplateManifest,
        { ...data, itemName: query },
        `No items found for ${criteria}. Try another search:`
      );
    }

    const items: ObjectPickerItem[] = results.map((item: any) => ({
      id: item.id,
      title: item.name,
      subtitle: `${item.provider}${formatDistance(item.distance) ? ` • ${formatDistance(item.distance)}` : ""}`,
      badge: item.available ? "Available 🟢" : "Unavailable",
      price: item.price,
      imageUrl: item.imageUrl,
      // Optional: link the card to its page on the customer site. Use one of the
      // exported page URLs in lib/api/client.ts, and only set it when the id
      // exists so a card never renders a broken link.
      // linkUrl: item.id ? `${PROFILE_URL}/${item.id}` : undefined,
      // linkLabel: "View details",
      // The payload is echoed back as the flow_event when the user taps a card.
      // Put everything execute() needs into `data`.
      payload: {
        type: "flow_event",
        domain: TemplateManifest.domain,
        step: "search_results",
        action: "selected",
        data: { itemObj: item, itemId: item.id, itemName: item.name, dateStr: data.dateStr },
      },
    }));

    return {
      text: `Found **${items.length} item${items.length > 1 ? "s" : ""}** for ${criteria}:`,
      blocks: [{ type: "object_picker", objectType: TemplateManifest.objectType, items }],
      intent: "template",
    };
  },

  // step 5 — place the booking, must return one of the response builders (a plain object
  // with no `blocks` renders a blank chat bubble; GenericFlow throws in dev to catch that)
  execute: async (data: any, session: any) => {
    if (!session?.token || !data.itemObj?.id) {
      return { text: "I couldn't complete this booking because the selection is incomplete.", isSuccess: false };
    }

    let bookingId: string;
    try {
      // Replace with the real booking call.
      // resolveBookedForId maps the patient_selector state onto the booking's
      // patient id; use it verbatim if your form has a patient_selector.
      const result = await Promise.resolve({ id: Date.now() });
      void resolveBookedForId(data);
      bookingId = String(result.id);
    } catch (err: any) {
      logger.error("[TemplateModule] Booking failed", { error: err.message });
      return { text: "I couldn't complete the booking because the service rejected the request.", isSuccess: false };
    }

    return buildPendingReservationResponse({
      domain: TemplateManifest.domain,
      bookingId,
      checkoutUrl: `${CONFIG.CLIENT_BASE_URL}/booking-confirmation/${bookingId}`,
      itemTitle: data.itemObj?.name || data.itemName || "Item",
      entityLabel: "Template Booking",
      providerName: data.itemObj?.provider,
      providerLabel: "Provider",
      dateDisplay: data.dateStr,
      patientDisplay: resolvePatientDisplay(data, session),
      expiresInMinutes: 5,
      paymentKind: TemplateManifest.paymentKind,
    });
  },

  /** Optional — powers the "I've completed payment" button on the receipt. */
  checkPayment: async (data: any, session: any) => {
    const bookingId = Number(data.bookingId);
    if (!session?.token || !bookingId) {
      return { text: "I need a valid booking to check payment status.", isSuccess: false };
    }
    try {
      // Replace with the real details lookup.
      const details: any = await Promise.resolve({ status: "Pending" });
      return buildPaymentStatusResponse({
        domain: TemplateManifest.domain,
        paymentKind: TemplateManifest.paymentKind,
        bookingId: String(bookingId),
        itemTitle: data.itemName || "Item",
        entityLabel: "Template Booking",
        dateDisplay: data.dateStr,
        patientDisplay: session.name || "Myself",
        paymentStatus: details.status || "Pending",
        checkoutUrl: `${CONFIG.CLIENT_BASE_URL}/booking-confirmation/${bookingId}`,
      });
    } catch (err: any) {
      return { text: `I couldn't check this booking yet: ${err.message}`, isSuccess: false };
    }
  },
};
