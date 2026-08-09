import { FlowManifest } from "../../types.js";
import { formatDateDisplay } from "../../lib/utils.js";
import { labTestHeuristics } from "../../lib/nluHeuristics.js";

export const LabTestManifest: FlowManifest = {
  domain: "lab_test",
  domainAliases: ["labtest", "lab"],

  // Mixed: search-companies and filter-lab-test-with-groups-packages are public
  // (so a lab-name search works for guests), but search-lab-test and
  // test-by-company-id are 401 — the test-name branch of search() raises the
  // auth prompt itself. See LabTestModule.search.
  requiresAuthToBook: true,
  authPrompt: "You need to log in to schedule diagnostic tests and home sample collection.",
  authButtonLabel: "Log In to Book",

  // Searching by *test* name goes through search-lab-test / test-by-company-id,
  // both 401 without a customer token. Searching by lab name only reads the
  // public company + catalogue endpoints, so leave that open to guests.
  searchRequiresAuth: (data) => Boolean(String(data.labTestName || data.q || "").trim()),

  objectType: "lab_test",
  searchQueryFields: ["labTestName", "labName"],
  paymentKind: "lab_receipt",

  ui: {
    title: "Lab Test",
    icon: "🧪",
    quickActionLabel: "Book Lab Test",
    exampleQuery: "book a blood test at Rain and Shine",
    pickerStepLabel: "Select Test",
    expectedSteps: 5,
  },

  nlu: {
    quickActionPhrases: ["i need to book a blood test"],
    heuristics: labTestHeuristics,
  },
  extraction: {
    fields: ["labName", "labTestName", "dateStr", "locationQuery"],
    rules: [
      "Extract labName only when a named laboratory or diagnostic center is mentioned.",
      "Extract labTestName when a specific diagnostic test, panel, or package is requested.",
      "Extract dateStr when the user specifies a booking date."
    ]
  },

  searchForm: {
    blockTitle: "Book a Lab Test",
    submitLabel: "Search Diagnostic Labs 🧪",
    emptyQueryError: "⚠️ Please enter a Test / Package Name or a Lab to search.",
    fields: [
      {
        id: "labTestName",
        type: "text",
        label: "Test Name",
        placeholder: "e.g. Blood Test, Lipid Profile",
        searchable: true,
        defaultValue: ""
      },
      {
        // Searchable on its own: search() answers "what does Thyrocare offer?"
        // from the lab's own catalogue. Without this flag the frontend's
        // "at least one search field" gate refused to submit a lab-only
        // search at all, making this field unusable unless a test was typed too.
        id: "labName",
        type: "text",
        label: "Lab / Diagnostic Center",
        placeholder: "e.g. Thyrocare, Metropolis",
        searchable: true,
        defaultValue: ""
      },
      {
        id: "locationQuery",
        type: "location_autocomplete",
        label: "Your Location",
        placeholder: "e.g. Kozhikode",
        defaultValue: ""
      }
    ]
  },

  // dateStr/collectionType/patientType intentionally live only in
  // selectionForm below, not here — search() never reads any of the three
  // (it only filters by test/lab name and location), so asking them before
  // the user has even picked a test/lab was pure friction that got asked
  // again anyway once a real slot needed scheduling.
  selectionForm: {
    blockTitle: "Schedule Details",
    submitLabel: "Continue to Confirmation 📋",
    submitStep: "fill_details",
    canGoBack: true,
    cancelStep: "initial_search",
    fields: [
      {
        id: "dateStr",
        type: "date_carousel",
        label: "Preferred Sample Date",
        defaultValue: new Date().toISOString().split("T")[0]
      },
      {
        id: "collectionType",
        type: "toggle",
        label: "Sample Collection Mode",
        defaultValue: "Home Collection",
        options: [
          { label: "🏠 Home Collection", value: "Home Collection" },
          { label: "🏥 Walk-in Visit", value: "Walk-in Visit" }
        ]
      },
      {
        id: "patientType",
        type: "patient_selector",
        label: "Patient",
        defaultValue: "Myself",
        dependentSelector: { triggerValue: "Family Member", idFields: ["familyMemberId", "familyPartnerId"] }
      }
    ]
  },

  summaryMapping: {
    "Test Name": (data) => data.labTestName || data.labTestObj?.testName || data.labTestObj?.name || data.q || "Lab Test",
    "Diagnostic Center": (data) => data.labName || data.labObj?.companyName || data.labObj?.name || "Diagnostic Center",
    "Date": (data) => formatDateDisplay(data.dateStr) || "Scheduled Date",
    "Collection Mode": (data) => data.collectionType || "Home Collection",
    "Patient": (data) => data.patientType === "Family Member" ? `Family Member (${data.familyName || 'Selected'})` : "Myself"
  },
  confirmationTitle: "Review & Reserve Lab Test",
  confirmLabel: "Reserve Test & Continue to Payment",
  cancelLabel: "Start Over",

  hooks: {
    onSelected: (data) => {
      const labName = data.labObj?.name || data.labObj?.companyName || data.labName || "Diagnostic Lab";
      const testName = data.labTestObj?.testName || data.labTestObj?.name || data.labTestName || data.q || "Diagnostic Test";
      return {
        ...data,
        labObj: data.labObj,
        labTestObj: data.labTestObj,
        labName,
        labTestName: testName
      };
    },
    selectionText: (data) => {
      const labName = data.labObj?.name || data.labObj?.companyName || data.labName || "Diagnostic Lab";
      const testName = data.labTestObj?.testName || data.labTestObj?.name || data.labTestName || data.q || "Diagnostic Test";
      return `🧪 Selected **${testName}** at **${labName}**. Please select your preferred date and sample collection mode:`;
    },
    confirmationText: (data) => {
      const testName = data.labTestName || data.labTestObj?.testName || data.labTestObj?.name || data.q || "Lab Test";
      return `Review your lab test booking details for **${testName}**:`;
    }
  }
};
