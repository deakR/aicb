// Vaccine module: manifest-driven vaccination search and booking flow.
import { BotModule, ExtractedParameters, ChatBlock } from "../../types.js";
import { searchVaccinations, searchDoctors, createAppointment, getAppointmentDetails } from "../../lib/medvibesApi.js";
import { stripRequestWords, resolvePatientDisplay, resolveBookedForId, formatSearchCriteria, formatDateTimeDisplay, stripCategoryWords, VACCINE_CATEGORY_WORDS } from "../../lib/utils.js";
import { VaccineManifest } from "./manifest.js";
import { buildSearchFormResponse } from "../../core/genericFlow.js";
import { buildPendingReservationResponse, buildPaymentStatusResponse, buildAppointmentPaymentLines, buildExecutionErrorResponse } from "../../lib/responseTemplates.js";
import { CONFIG } from "../../config.js";
import { logger } from "../../lib/logger.js";
import { resolveLocation, formatDistance, formatLocationForSummary } from "../../lib/location.js";
import { loadProviderAvailabilities, sortByAvailability, resolveAvailabilityBadge, providerKey } from "../../lib/providerAvailability.js";
import { deriveParameterSchema } from "../../core/manifestSchema.js";

const { zodSchema: vaccineParamsSchema, jsonSchema: vaccineParamsJsonSchema } = deriveParameterSchema(VaccineManifest);

export const VaccineModule: BotModule = {
  intent: "vaccine",
  description: "User wants a vaccine, vaccination, jab, shot, or booster.",
  examples: [
    { input: "where can i get tt vaccine?", output: { intent: "vaccine", parameters: { doctorName: null, speciality: null, pharmacyName: null, medicineName: null, vaccineType: "TT", labTestName: null }, reply: null } },
    { input: "book a covid vaccine", output: { intent: "vaccine", parameters: { doctorName: null, speciality: null, pharmacyName: null, medicineName: null, vaccineType: "covid", labTestName: null }, reply: null } },
    { input: "do you have rabies vaccination?", output: { intent: "vaccine", parameters: { doctorName: null, speciality: null, pharmacyName: null, medicineName: null, vaccineType: "rabies", labTestName: null }, reply: null } }
  ],
  keywords: ["vaccine", "vaccines", "vaccination", "vaccinations", "shot", "shots", "dose", "doses", "jab", "jabs"],
  parameterSchema: vaccineParamsSchema,
  parameterJsonSchema: vaccineParamsJsonSchema,
  // locationQuery/dateStr aren't LLM-extracted for this domain (see
  // manifest.extraction.fields), but the pipeline's global location and
  // relative-date passes fill them for every domain, and search() reads both.
  // Leaving them out of prefill dropped them a second time, after
  // restrictParametersToManifest had already been fixed to keep them.
  prefill: (params: ExtractedParameters | null) => ({
    vaccineType: params?.vaccineType || null,
    locationQuery: params?.locationQuery || null,
    dateStr: params?.dateStr || null,
  }),
  search: async (data: any, session?: any, location?: any) => {
    const rawQ = data.q || data.vaccineName || data.vaccineType || "";
    // "COVID vaccine" degrades Fuse's match score below threshold where
    // "COVID" alone matches cleanly — strip the generic word wherever it lands.
    const cleanQ = stripCategoryWords(stripRequestWords(rawQ) || rawQ, VACCINE_CATEGORY_WORDS);

    if (!rawQ && !data.vaccineType) {
      return buildSearchFormResponse(VaccineManifest, data, "Please enter a Vaccine Name to search for vaccinations:");
    }
    let vaccines = await searchVaccinations(cleanQ);

    if (vaccines.length === 0) {
      const allVaccines = await searchVaccinations("");
      if (cleanQ) {
        const tokens = cleanQ.toLowerCase().split(/\s+/).filter((t: string) => t.length > 1);
        vaccines = allVaccines.filter((v: any) =>
          tokens.some((t: string) => (v.vaccinationName || "").toLowerCase().includes(t))
        );
      }
    }

    const selectedVac =
      vaccines.find((v: any) =>
        cleanQ ? (v.vaccinationName || "").toLowerCase().includes(cleanQ.toLowerCase()) : true
      ) || vaccines[0];

    let doctors: any[] = [];
    const selectedDate = data.dateStr || new Date().toISOString().split("T")[0];
    if (selectedVac?.id) {
      doctors = await searchDoctors({
        vaccinationId: selectedVac.id,
        startDate: `${selectedDate}T00:00:00Z`,
        endDate: `${selectedDate}T23:59:59Z`
      }, data.locationLat != null && data.locationLng != null
        ? { lat: Number(data.locationLat), lng: Number(data.locationLng) }
        : await resolveLocation(data.locationQuery, location), 500);
    }
    const providerAvailabilities = await loadProviderAvailabilities(doctors, session?.token, {
      startDate: selectedDate,
      days: data.dateStr ? 1 : 7,
      vaccinationId: selectedVac?.id,
      isVaccinationSlot: true,
    });

    // Never show arbitrary doctors as vaccination providers — only a doctor
    // explicitly linked to the selected vaccine.

    const vacName = data.vaccineName || data.vaccineType || cleanQ || "";
    const loc = data.locationQuery || "";
    const criteriaDesc = formatSearchCriteria(
      [vacName && `**${vacName}**`, loc && `near **${formatLocationForSummary(loc)}**`],
      { fallback: cleanQ ? `**${cleanQ}**` : "your search" }
    );

    if (doctors.length > 0) {
      const blocks: ChatBlock[] = [
        {
          type: "object_picker",
          objectType: "vaccine",
          items: sortByAvailability(doctors, providerAvailabilities).map((d: any) => ({
            id: d.id,
            title: d.name,
            subtitle: `${selectedVac ? selectedVac.vaccinationName : 'Vaccination'} • ${d.hospital}${formatDistance(d.distance) ? ` • ${formatDistance(d.distance)}` : ''}`,
            badge: resolveAvailabilityBadge(providerAvailabilities, d.id, d.hospitalId),
            price: d.consultationFee || 500,
            imageUrl: d.imageUrl,
            linkUrl: d.profileUrl,
            linkLabel: "View profile",
            payload: {
              type: "flow_event",
              domain: "vaccine_booking",
              step: "select_vaccine",
              action: "selected",
              data: {
                doctorObj: d,
                doctorId: d.id,
                doctorName: d.name,
                hospitalName: d.hospital,
                vaccineObj: selectedVac || { id: 1, vaccinationName: cleanQ || "Vaccination" },
                vaccineName: selectedVac ? selectedVac.vaccinationName : (cleanQ || "Vaccination"),
                vaccinationId: selectedVac?.id,
                isVaccinationSlot: true,
                dateStr: providerAvailabilities.get(providerKey(d.id, d.hospitalId))?.avail?.dateStr || selectedDate,
              }
            }
          }))
        }
      ];

      const count = doctors.length;
      return {
        text: `Found **${count} center${count > 1 ? 's' : ''}** offering ${criteriaDesc}:`,
        blocks,
        intent: "vaccine"
      };
    }

    return buildSearchFormResponse(
      VaccineManifest,
      { ...data, vaccineName: data.vaccineName || cleanQ || "" },
      `No centers offering ${criteriaDesc}:`
    );
  },
  execute: async (data: any, session: any) => {
    const slotObj = data.slotObj || data.selectedSlotObj;
    if (!session?.token || !session?.customerId || !slotObj?.id || !slotObj?.slotsId || !slotObj?.doctorId) {
      return buildExecutionErrorResponse({
        domain: "vaccine_booking",
        text: "I couldn't create the vaccination booking because the selected slot data is incomplete.",
        flowState: data,
      });
    }
    const bookedForId = resolveBookedForId(data);
    try {
      const result = await createAppointment(
        session.token,
        { ...slotObj, hospitalId: slotObj.hospitalId || data.hospitalId, doctorId: slotObj.doctorId || data.doctorId },
        session.customerId,
        data.dateStr,
        false,
        bookedForId
      );
      const patientDisplay = resolvePatientDisplay(data, session);
      return buildPendingReservationResponse({
        domain: "vaccine_booking",
        bookingId: String(result.id),
        checkoutUrl: `${CONFIG.CLIENT_BASE_URL}/booking-confirmation/${result.id}`,
        itemTitle: data.vaccineObj?.vaccinationName || data.vaccineName || "Vaccination",
        entityLabel: "Vaccination",
        providerName: data.doctorObj?.hospital || data.hospitalName || "Vaccination Center",
        providerLabel: "Hospital / Clinic",
        dateDisplay: formatDateTimeDisplay(data.dateStr || slotObj.bookingDate, slotObj.startTime),
        patientDisplay,
        expiresInMinutes: 5,
        paymentKind: "appointment",
        extraReceiptLines: [
          { label: "Consultation / Vaccine Fee", value: `₹${Number(slotObj.consultationFee || data.vaccineObj?.amount || 0).toFixed(2)}` }
        ]
      });
    } catch (err: any) {
      logger.error("[VaccineModule] Staging API appointment failed", { error: err.message });
      const blocked = String(err.message || "").startsWith("BLOCKED: ");
      return buildExecutionErrorResponse({
        domain: "vaccine_booking",
        text: blocked
          ? err.message.replace(/^BLOCKED: /, "")
          : "I couldn't create the vaccination booking because the staging booking service rejected the request.",
        flowState: data,
      });
    }
  },
  checkPayment: async (data: any, session: any) => {
    const bookingId = Number(data.bookingId);
    if (!session?.token || !bookingId) return { text: "I need a valid vaccination booking to check payment status.", isSuccess: false };
    try {
      const d = await getAppointmentDetails(bookingId, session.token);
      const { lines: paymentLines, mode } = buildAppointmentPaymentLines(d);
      return buildPaymentStatusResponse({
        domain: "vaccine_booking",
        paymentKind: VaccineManifest.paymentKind,
        bookingId: String(d.bookingId || bookingId),
        itemTitle: d.vaccinationName || "Vaccination",
        entityLabel: "Vaccination",
        providerName: d.hospitalName,
        providerLabel: "Hospital / Clinic",
        dateDisplay: d.consultationDateTime || d.bookingDate,
        patientDisplay: d.bookedForPartnerName || d.bookedByPartnerName || session.name || "Myself",
        paymentStatus: d.paymentStatusName || d.appoinmentStatusName || d.statusName || "Pending",
        paymentMode: mode,
        paymentLines,
        checkoutUrl: `${CONFIG.CLIENT_BASE_URL}/booking-history/booking-details/${bookingId}`
      });
    } catch (err: any) {
      return { text: `I couldn't check this vaccination yet: ${err.message}`, isSuccess: false };
    }
  },
  manifest: VaccineManifest
};
