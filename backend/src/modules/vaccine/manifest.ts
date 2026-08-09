import { FlowManifest } from "../../types.js";
import { formatDateTimeDisplay } from "../../lib/utils.js";
import { vaccineHeuristics, normalizeVaccine } from "../../lib/nluHeuristics.js";
import { searchVaccinations } from "../../lib/medvibesApi.js";

export const VaccineManifest: FlowManifest = {
  domain: "vaccine_booking",
  domainAliases: ["vaccine"],

  // The vaccination catalogue and provider search are public; filter-slots is
  // 401 without a customer token, so the wall lands on the slot picker.
  requiresAuthToBook: true,
  authPrompt: "You need to log in to pick a vaccination slot at our partner healthcare centers.",
  authButtonLabel: "Log In to Book",

  objectType: "vaccine",
  searchQueryFields: ["vaccineType", "locationQuery"],
  paymentKind: "appointment",

  ui: {
    title: "Vaccination",
    icon: "💉",
    quickActionLabel: "Book Vaccination",
    exampleQuery: "book a covishield vaccine",
    pickerStepLabel: "Select Vaccine",
    expectedSteps: 5,
  },

  nlu: {
    quickActionPhrases: ["i want to book a vaccination"],
    heuristics: vaccineHeuristics,
    normalize: normalizeVaccine,
  },
  extraction: {
    fields: ["vaccineType"],
    rules: [
      "Extract vaccineType from the vaccine, shot, jab, or immunization requested by the user.",
      "Do not invent a vaccine name; resolve it against the live staging catalogue later."
    ]
  },

  searchForm: {
    blockTitle: "Book a Vaccination",
    submitLabel: "Search Vaccination Centers 💉",
    emptyQueryError: "⚠️ Please enter a Vaccine Name to search.",
    fields: [
      {
        id: "vaccineType",
        type: "select",
        label: "Vaccine Name / Type",
        placeholder: "e.g. COVID-19, TT, Hepatitis B",
        searchable: true,
        defaultValue: "",
        options: []
      },
      {
        id: "locationQuery",
        type: "location_autocomplete",
        label: "Your Location",
        placeholder: "e.g. Kozhikode, City Hospital",
        defaultValue: ""
      },
      {
        id: "dateStr",
        type: "date_carousel",
        label: "Preferred Date",
        defaultValue: new Date().toISOString().split("T")[0]
      }
    ]
  },

  // Vaccines are a closed catalogue, so the field is a dropdown off the live
  // list rather than free text — a typo used to return zero centers with no
  // hint of why. searchVaccinations("") returns the whole cached catalogue.
  optionLoaders: {
    vaccineType: async () => {
      const all = await searchVaccinations("");
      const names = [...new Set(
        all.map((v: any) => v.vaccinationName).filter(Boolean)
      )].sort();
      return names.map((name) => ({ label: name, value: name }));
    },
  },

  // patientType intentionally lives only in selectionForm below — search()
  // never reads it (only vaccineType/locationQuery/dateStr affect results),
  // so asking it before a vaccine/center is even picked was pure friction,
  // re-asked again at the slot step regardless.
  selectionForm: {
    blockTitle: "Pick a Time Slot",
    submitLabel: "Continue to Confirmation 📋",
    submitStep: "fill_details",
    canGoBack: true,
    cancelStep: "initial_search",
    slotDataSource: {
      endpoint: "/search/slots/:doctorId/:dateStr",
      paramsFrom: ["doctorId", "dateStr", "hospitalId", "companyId", "vaccinationId", "isVaccinationSlot"]
    },
    fields: [
      {
        id: "dateStr",
        type: "date_carousel",
        label: "Vaccination Date",
        defaultValue: new Date().toISOString().split("T")[0]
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
        label: "Recipient Patient",
        defaultValue: "Myself",
        dependentSelector: { triggerValue: "Family Member", idFields: ["familyMemberId", "familyPartnerId"] }
      }
    ]
  },

  summaryMapping: {
    "Vaccine": (data) => data.vaccineObj?.vaccinationName || data.vaccineObj?.name || data.vaccineName || "Vaccination",
    "Center / Doctor": (data) => data.doctorObj?.name || data.doctorName || "Vaccination Center",
    "Hospital": (data) => data.doctorObj?.hospital || data.hospitalName || "Medical Center",
    "Date & Time": (data) => formatDateTimeDisplay(data.dateStr, data.slotObj?.startTime || data.selectedSlotObj?.startTime || data.timeSlotLabel || data.timeSlotId),
    "Patient": (data) => data.patientType === "Family Member" ? `Family Member (${data.familyName || 'Selected'})` : "Myself"
  },
  confirmationTitle: "Vaccination Summary",
  confirmLabel: "Reserve Vaccination & Continue to Payment",
  cancelLabel: "Start Over",

  hooks: {
    onSelected: (data) => {
      const doctorObj = data.doctorObj;
      const vaccineObj = data.vaccineObj;
      return {
        ...data,
        doctorId: doctorObj?.id || doctorObj?.doctorId || data.doctorId,
        vaccinationId: vaccineObj?.id || data.vaccinationId,
        isVaccinationSlot: true,
        hospitalId: doctorObj?.hospitalId || doctorObj?.companyId || data.hospitalId,
        companyId: doctorObj?.companyId || data.companyId,
        doctorObj,
        vaccineObj,
        doctorName: doctorObj?.name || data.doctorName || "Vaccination Center",
        hospitalName: doctorObj?.hospital || data.hospitalName || "Medical Center",
        vaccineName: vaccineObj?.vaccinationName || vaccineObj?.name || data.vaccineName || "Vaccination"
      };
    },
    selectionText: (data) => {
      const vaccineName = data.vaccineObj?.vaccinationName || data.vaccineObj?.name || data.vaccineName || "Vaccination";
      const doctorName = data.doctorObj?.name || data.doctorName || "Vaccination Center";
      const hospitalName = data.doctorObj?.hospital || data.hospitalName || "Medical Center";
      return `💉 Selected **${vaccineName}** at **${doctorName}** (${hospitalName}). Please select your date and time slot:`;
    },
    confirmationText: (data) => {
      const vaccineName = data.vaccineObj?.vaccinationName || data.vaccineObj?.name || data.vaccineName || "Vaccination";
      return `Review your vaccination booking details for **${vaccineName}**:`;
    }
  }
};
