import { FlowManifest } from "../../types.js";
import { getSpecialitiesCached } from "../../lib/medvibesApi.js";
import { formatDateTimeDisplay } from "../../lib/utils.js";
import { doctorHeuristics, normalizeSpeciality } from "../../lib/nluHeuristics.js";

export const TeleconsultationManifest: FlowManifest = {
  domain: "teleconsultation_booking",
  domainAliases: ["teleconsultation", "teleconsult", "video_call", "online_doctor", "video_consultation"],
  // Same as doctor booking: the doctor search is public, filter-slots is not.
  requiresAuthToBook: true,
  authPrompt: "You need to log in to pick a slot for your video consultation.",
  authButtonLabel: "Log In to Book",
  paymentKind: "appointment",

  ui: {
    title: "Video Consultation",
    icon: "📹",
    quickActionLabel: "Video Consultation",
    exampleQuery: "video consultation with a cardiologist",
    pickerStepLabel: "Select Doctor",
    detailsStepLabel: "Details & Slot",
    expectedSteps: 5,
  },

  nlu: {
    // Must outrank the doctor module: "video consultation with a doctor"
    // matches both keyword sets, and the online flow is the correct one.
    keywordPriority: 10,
    heuristics: doctorHeuristics,
    normalize: normalizeSpeciality,
  },
  // Teleconsultation is online-only; there's no physical distance concept,
  // so don't auto-inject the user's GPS location into the search form.
  skipLocationAutofill: true,
  extraction: {
    fields: ["doctorName", "speciality", "hospitalName", "dateStr"],
    rules: [
      "Extract doctorName only when a specific doctor is named.",
      "Extract speciality when a type of doctor is requested.",
      "Extract hospitalName only when a named provider is mentioned.",
      "Do not extract locationQuery; teleconsultation does not require physical distance."
    ]
  },

  searchForm: {
    blockTitle: "Find a Video Teleconsultant 📹",
    submitLabel: "Search Available Teleconsultants",
    emptyQueryError: "⚠️ Please enter a Speciality or Teleconsultant Name to search.",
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
        id: "dateStr",
        type: "date_carousel",
        label: "Preferred Date"
      }
    ]
  },

  optionLoaders: {
    speciality: async () => (await getSpecialitiesCached()).map((s) => ({
      label: s.name,
      value: s.name,
    })),
  },

  selectionForm: {
    blockTitle: "Pick a Video Time Slot",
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
        label: "Available Video Time Slot",
        required: true
      },
      {
        id: "callBackTeleNumber",
        type: "tel",
        label: "Callback Phone Number",
        placeholder: "e.g. 9876543210",
        defaultValue: "",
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
    "Doctor / Teleconsultant": (data) => data.doctorObj?.name || data.doctorName || "Doctor",
    "Specialty": (data) => data.doctorObj?.speciality || data.speciality || "Speciality",
    "Hospital / Provider": (data) => data.doctorObj?.hospital || data.hospitalName || "Medvibes Telehealth",
    "Date & Time": (data) => formatDateTimeDisplay(data.dateStr, data.slotObj?.startTime || data.selectedSlotObj?.startTime || data.timeSlotLabel || data.timeSlotId),
    "Patient": (data) => data.patientType === "Family Member" ? `Family Member (${data.familyName || 'Selected'})` : "Myself",
    "Callback Number": (data) => data.callBackTeleNumber || "—",
    "Consultation Mode": () => "📹 Video Call"
  },

  confirmationTitle: "Review & Reserve Video Consultation",
  confirmLabel: "Reserve Video Slot & Continue to Payment",
  cancelLabel: "Cancel",
  objectType: "teleconsultation",

  hooks: {
    // Deliberately NOT overwriting doctorName/speciality/hospitalName here —
    // see summaryMapping above, which already prefers doctorObj first. These
    // fields hold the user's original search terms, needed verbatim if
    // "Change Selection" re-runs the search.
    onSelected: (data) => {
      const doc = data.doctorObj || {};
      return {
        ...data,
        doctorId: doc.id || data.doctorId,
        consultationFee: doc.consultationFee || 500,
        consultationType: "video"
      };
    },
    selectionText: (data) =>
      `Selected **${data.doctorObj?.name || data.doctorName || 'Doctor'}** (${data.doctorObj?.hospital || data.hospitalName || 'Medvibes Telehealth'}). Please pick a date and video time slot:`
  }
};
