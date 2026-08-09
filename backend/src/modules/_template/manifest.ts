// Reference manifest — copy with index.ts to create a new booking module.
import { FlowManifest } from "../../types.js";

// GenericFlow drives every step from this config; adding a module means creating
// this file plus index.ts, nothing outside your own folder. Fields marked REQUIRED
// are validated at startup by core/manifestValidator.ts.
export const TemplateManifest: FlowManifest = {
  // REQUIRED, globally unique — the string sent in every flow_event
  domain: "template_domain",
  // extra names the NLU may resolve to this module
  domainAliases: ["template"],

  // Pick the level that matches the first step whose upstream API needs a
  // customer token, so guests are never stopped earlier than the API stops them:
  //   requiresAuth          — block guests entirely (even search)
  //   requiresAuthToBook    — guests may search/browse; login to select
  //   requiresAuthToConfirm — guests may also fill details and review; login to confirm
  // For a search that is only partly public, add searchRequiresAuth(data).
  requiresAuthToBook: true,
  authPrompt: "Please log in to proceed with your booking.",
  authButtonLabel: "Log In to Book",

  // shown on object_picker cards
  objectType: "template_item",

  // which extracted params to try, in order, as the free-text search query
  searchQueryFields: ["itemName"],

  // which payment API a pending reservation is re-checked against, pass to checkPayment()
  paymentKind: "appointment",

  // REQUIRED in practice — every field here must also exist on one of the forms below,
  // the LLM schemas are derived from this list by core/manifestSchema.ts
  extraction: {
    fields: ["itemName", "locationQuery", "dateStr"],
    rules: [
      "Extract itemName when the user names a specific item.",
      "Extract locationQuery only when an explicit city or town is stated.",
    ],
  },

  /** Labels the chat wizard renders. Without this the UI falls back to generic wording. */
  ui: {
    title: "Template Booking",
    icon: "📦",
    // Omit quickActionLabel if this module should not get a quick-action button.
    quickActionLabel: "Book a template item",
    pickerStepLabel: "Select Item",
    detailsStepLabel: "Details & Slot",
    expectedSteps: 5,
  },

  // optional language handling, heuristics run after the LLM and only fill blanks — see lib/nluHeuristics.ts
  nlu: {
    quickActionPhrases: ["book a template item"],
    // heuristics: myHeuristics,
    // normalize: myNormalizer,
  },

  /** REQUIRED. Step 1 — the search form. */
  searchForm: {
    blockTitle: "Find an Item",
    submitLabel: "Search Items",
    emptyQueryError: "⚠️ Please enter an Item Name to search.",
    fields: [
      {
        id: "itemName",
        type: "text",
        label: "Item Name",
        placeholder: "e.g. Item Name",
        // `searchable` marks this as valid search input; submitting with every
        // searchable field empty triggers emptyQueryError instead of a request.
        searchable: true,
        defaultValue: "",
      },
      {
        id: "locationQuery",
        type: "location_autocomplete",
        label: "Your Location",
        placeholder: "e.g. Kozhikode",
        defaultValue: "",
      },
      {
        id: "dateStr",
        type: "date_carousel",
        label: "Preferred Date",
      },
    ],
  },

  // optional step 3, shown after picking a result — omit to go straight to confirmation.
  // the time_slots field type fetches doctor-shaped slots and needs doctorId+hospitalId in
  // flowState; if your domain has no doctor, model availability in the object_picker instead
  selectionForm: {
    blockTitle: "Confirm Booking Details",
    submitLabel: "Continue to Confirmation",
    submitStep: "fill_details",
    canGoBack: true,
    fields: [
      {
        id: "dateStr",
        type: "date_carousel",
        label: "Select Date",
      },
      {
        id: "patientType",
        type: "patient_selector",
        label: "Patient",
        defaultValue: "Myself",
        // Makes GenericFlow block the flow until a family member is chosen.
        dependentSelector: { triggerValue: "Family Member", idFields: ["familyMemberId", "familyPartnerId"] },
      },
    ],
  },

  // REQUIRED, step 4 — confirmation summary rows, each a flowState key or a function
  summaryMapping: {
    "Item": (data) => data.itemObj?.name || data.itemName || "Item",
    "Date": (data) => data.dateStr || "Not selected",
    "Patient": (data) =>
      data.patientType === "Family Member" ? `Family Member (${data.familyName || "Selected"})` : "Myself",
  },

  confirmationTitle: "Review & Reserve",
  confirmLabel: "Reserve & Continue to Payment",
  cancelLabel: "Start Over",

  /** Optional data shaping and dynamic bot copy. */
  hooks: {
    // Normalise the picked object into flat flowState keys the later steps need.
    onSelected: (data) => ({
      ...data,
      itemId: data.itemObj?.id || data.itemId,
      itemName: data.itemObj?.name || data.itemName,
    }),
    selectionText: (data) => `Selected **${data.itemObj?.name || data.itemName || "item"}**. Please confirm the details:`,
    confirmationText: (data) => `Review your booking for **${data.itemObj?.name || data.itemName || "item"}**:`,
  },
};
