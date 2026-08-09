import { FlowManifest } from "../../types.js";
import { pharmacyHeuristics } from "../../lib/nluHeuristics.js";

export const PharmacyManifest: FlowManifest = {
  domain: "pharmacy_order",
  domainAliases: ["pharmacy"],

  // Product search, selection, the quantity stepper and the review summary are
  // all either public endpoints or rendered locally from productObj — only the
  // reserve step POSTs sale-orders-list, which needs a customer token. So a
  // guest can see their real total before being asked to log in.
  requiresAuthToConfirm: true,
  authPrompt: "Log in to your Medvibes account to reserve this order.",
  authButtonLabel: "Log In Now",

  objectType: "medicine",
  searchQueryFields: ["medicineName", "q"],
  paymentKind: "sale_order",

  ui: {
    title: "Medicine Order",
    icon: "💊",
    quickActionLabel: "Order Medicine",
    exampleQuery: "buy paracetamol",
    pickerStepLabel: "Select Item",
    detailsStepLabel: "Quantity",
    expectedSteps: 5,
  },

  nlu: {
    quickActionPhrases: ["i need to order medicines"],
    heuristics: pharmacyHeuristics,
  },
  extraction: {
    fields: ["medicineName", "pharmacyName", "locationQuery"],
    rules: [
      "Extract medicineName when a specific medicine or product is named.",
      "Extract pharmacyName only when a named pharmacy is mentioned.",
      "Do not extract quantity; quantity is collected by the form stepper."
    ]
  },

  searchForm: {
    blockTitle: "Order Medicine",
    submitLabel: "Search Available Medicines 💊",
    emptyQueryError: "⚠️ Please enter a Medicine / Product Name or a Pharmacy to search.",
    fields: [
      {
        id: "medicineName",
        type: "text",
        label: "Medicine / Product Name",
        placeholder: "e.g. Paracetamol, Dolo 650",
        searchable: true,
      },
      {
        // Searchable on its own: "what's in stock at Apollo?" is a real query
        // and search() answers it once the store resolves to an id.
        id: "pharmacyName",
        type: "text",
        label: "Pharmacy",
        placeholder: "e.g. Apollo Pharmacy",
        searchable: true,
        defaultValue: ""
      },
      {
        id: "locationQuery",
        type: "location_autocomplete",
        label: "Your Location",
        placeholder: "e.g. Kozhikode",
        defaultValue: ""
      },
    ],
  },

  // quantity intentionally lives only in selectionForm below — search() never
  // reads it (only medicineName/pharmacyName/locationQuery affect results), so
  // asking "how many?" before the user has seen a single product or its price
  // was pure friction. Same reasoning the doctor/labtest/vaccine manifests
  // already apply to patientType.
  selectionForm: {
    blockTitle: "Order Quantity",
    submitLabel: "Continue to Confirmation 📋",
    submitStep: "fill_details",
    canGoBack: true,
    cancelStep: "initial_search",
    fields: [
      {
        id: "quantity",
        type: "stepper",
        label: "Quantity",
        defaultValue: 1,
      },
    ],
  },

  confirmationTitle: "Review & Reserve Order",
  confirmationStep: "confirm_order",
  confirmLabel: "Reserve Order & Continue to Payment",
  cancelLabel: "Change Order",
  summaryMapping: {
    "Medicine": (d) => d.productObj?.medicineName || d.productObj?.productName || d.productObj?.title || d.medicineName || "",
    "Pharmacy": (d) => {
      const name = d.productObj?.pharmacyName || d.productObj?.companyName || d.pharmacyName || "Medvibes Pharmacy";
      const loc = d.productObj?.city || d.productObj?.district || d.productObj?.location || d.locationQuery;
      return loc ? `${name} (${loc})` : name;
    },
    "Quantity": (d) => String(d.quantity ?? 1),
    "Total": (d) => {
      const price = d.productObj?.unitPrice || d.productObj?.mrp || 0;
      const qty = Number(d.quantity ?? 1);
      return `Rs. ${(price * qty).toFixed(2)}`;
    },
  },

  hooks: {
    onSelected: (data) => {
      const prod = data.productObj || data.selectedObj || {};
      const loc = prod.city || prod.district || prod.location || data.locationQuery;
      return {
        ...data,
        productObj: prod,
        medicineName: prod.medicineName || prod.productName || data.medicineName,
        pharmacyName: prod.pharmacyName || prod.companyName || data.pharmacyName,
        locationQuery: loc || data.locationQuery,
      };
    },
    confirmationText: (data) => {
      const medName = data.productObj?.medicineName || data.productObj?.productName || data.productObj?.title || data.medicineName || "Medicine";
      const pharmName = data.productObj?.pharmacyName || data.productObj?.companyName || data.pharmacyName || "Medvibes Pharmacy";
      const loc = data.productObj?.city || data.productObj?.district || data.productObj?.location || data.locationQuery;
      const pharmDesc = loc ? `${pharmName} (${loc})` : pharmName;
      return `💊 Selected **${medName}** from **${pharmDesc}**. Ready to review and confirm your order:`;
    },
  },
};
