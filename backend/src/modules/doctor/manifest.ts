import { FlowManifest } from "../../types.js";
import { getSpecialitiesCached } from "../../lib/medvibesApi.js";
import { formatDateTimeDisplay } from "../../lib/utils.js";
import { doctorHeuristics, normalizeSpeciality } from "../../lib/nluHeuristics.js";

export const DoctorManifest: FlowManifest = {
  domain: "doctor_booking",
  domainAliases: ["doctor"],

  // doctors-filter/specialities-filter are public; filter-slots is 401 without a
  // customer token — so guests may search and browse, and the wall lands on the
  // slot picker, which is the first thing that actually needs a login.
  requiresAuthToBook: true,
  authPrompt: "You need to log in to pick an appointment slot with our specialists.",
  authButtonLabel: "Log In to Book",

  objectType: "doctor",
  searchQueryFields: ["speciality", "doctorName"],
  paymentKind: "appointment",

  ui: {
    title: "Doctor Appointment",
    icon: "🩺",
    quickActionLabel: "Find Doctor",
    exampleQuery: "i need a cardiologist",
    pickerStepLabel: "Select Doctor",
    detailsStepLabel: "Details & Slot",
    expectedSteps: 5,
  },

  nlu: {
    quickActionPhrases: ["i want to visit a doctor"],
    heuristics: doctorHeuristics,
    normalize: normalizeSpeciality,
  },
  extraction: {
    fields: ["doctorName", "speciality", "hospitalName", "locationQuery", "dateStr"],
    rules: [
      "Extract doctorName only when a specific named doctor is mentioned.",
      "Extract speciality when a doctor type is requested.",
      "Extract hospitalName only when a named clinic or hospital is mentioned."
    ]
  },

  searchForm: {
    blockTitle: "Find a Doctor",
    submitLabel: "Search Available Doctors 👨‍⚕️",
    emptyQueryError: "⚠️ Please enter a Speciality or Doctor Name to search.",
    fields: [
      {
        id: "speciality",
        type: "select",
        label: "Speciality",
        searchable: true,
        defaultValue: "",
        options: []
      },
      {
        id: "doctorName",
        type: "text",
        label: "Doctor Name (Optional)",
        placeholder: "e.g. Dr. David",
        searchable: true,
        defaultValue: ""
      },
      {
        id: "hospitalName",
        type: "text",
        label: "Clinic / Hospital (Optional)",
        placeholder: "e.g. Test Self clinic",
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
      {
        id: "dateStr",
        type: "date_carousel",
        label: "Preferred Date"
      }
    ]
  },

  // patientType intentionally lives only in selectionForm below — search()
  // never reads it (only speciality/doctorName/hospitalName/locationQuery/
  // dateStr affect results), so asking it before a doctor is even picked
  // was pure friction, re-asked again at the slot step regardless.
  optionLoaders: {
    speciality: async () => (await getSpecialitiesCached()).map((s) => ({
      label: s.name,
      value: s.name,
    })),
  },

  selectionForm: {
    blockTitle: "Pick a Time Slot",
    submitLabel: "Continue to Confirmation",
    submitStep: "select_slot",
    canGoBack: true,
    slotDataSource: {
      endpoint: "/search/slots/:doctorId/:dateStr",
      paramsFrom: ["doctorId", "dateStr", "hospitalId"]
    },
    fields: [
      {
        id: "dateStr",
        type: "date_carousel",
        label: "Select Date"
      },
      {
        id: "timeSlotId",
        type: "time_slots",
        label: "Available Time Slot",
        required: true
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
    "Doctor": (data) => data.doctorObj?.name || data.doctorName || "Doctor",
    "Hospital": (data) => data.doctorObj?.hospital || data.hospitalName || "Hospital",
    "Date & Time": (data) => formatDateTimeDisplay(data.dateStr, data.slotObj?.startTime || data.selectedSlotObj?.startTime || data.timeSlotLabel || data.timeSlotId),
    "Patient": (data) => data.patientType === "Family Member" ? `Family Member (${data.familyName || 'Selected'})` : "Myself",
    "Fee": (data) => data.doctorObj?.consultationFee ? `Rs. ${data.doctorObj.consultationFee}` : "Rs. 500"
  },

  confirmationTitle: "Review & Reserve Appointment",
  confirmLabel: "Reserve Slot & Continue to Payment",
  cancelLabel: "Start Over",

  hooks: {
    // Deliberately NOT overwriting doctorName/hospitalName here — they hold
    // the user's original search terms, needed verbatim if "Change Selection"
    // re-runs the search (module.search() reads them). doctorObj carries the
    // selected doctor's real name/hospital, and every display read
    // (selectionText/confirmationText/summaryMapping below) already prefers
    // doctorObj first.
    onSelected: (data) => {
      return {
        ...data,
        doctorId: data.doctorObj?.id || data.doctorId,
        hospitalId: data.doctorObj?.hospitalId || data.doctorObj?.companyId || data.doctorObj?.partnerId,
      };
    },
    selectionText: (data) => {
      const docName = data.doctorObj?.name || data.doctorName || "Doctor";
      const hospName = data.doctorObj?.hospital || data.hospitalName || "Hospital";
      return `Selected **${docName}** (${hospName}). Please pick an appointment date and time slot:`;
    },
    confirmationText: (data) => {
      const docName = data.doctorObj?.name || data.doctorName || "Doctor";
      return `Review your appointment details for **${docName}**:`;
    }
  }
};
