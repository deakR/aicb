// Doctor booking module: manifest-driven search, booking, and payment flow.
import { BotModule, ExtractedParameters, ChatBlock } from "../../types.js";
import { DoctorManifest } from "./manifest.js";
import { buildPendingReservationResponse, buildPaymentStatusResponse, buildAppointmentPaymentLines, buildExecutionErrorResponse } from "../../lib/responseTemplates.js";
import { searchDoctors, createAppointment, getAppointmentDetails, getCachedKeywords, getSpecialitiesCached } from "../../lib/medvibesApi.js";
import { CONFIG } from "../../config.js";
import { logger } from "../../lib/logger.js";
import { parseRelativeDate, sanitizeLocationQuery, formatDateTimeDisplay, resolvePatientDisplay, resolveBookedForId, formatSearchCriteria, stripCategoryWords, stripRequestWords, DOCTOR_NAME_CATEGORY_WORDS } from "../../lib/utils.js";
import { buildSearchFormResponse } from "../../core/genericFlow.js";
import { loadProviderAvailabilities, sortByAvailability, resolveAvailabilityBadge, providerKey } from "../../lib/providerAvailability.js";
import { resolveLocation, formatDistance, formatLocationForSummary } from "../../lib/location.js";
import { deriveParameterSchema } from "../../core/manifestSchema.js";

const { zodSchema: doctorParamsSchema, jsonSchema: doctorParamsJsonSchema } = deriveParameterSchema(DoctorManifest);

function formatProviderName(hospital?: string | null, district?: string | null): string {
  const name = hospital || "Medvibes Hospital";
  const loc = district?.trim();
  return loc ? `${name}, ${loc}` : name;
}

export const DoctorModule: BotModule = {
  intent: "doctor",
  description: "User wants to book an appointment, find a named doctor, or search for a specialist (e.g. cardiologist).",
  rules: [
    "Extract doctorName ONLY if a specific named person is mentioned (e.g. Dr. Mehta, Dr. Rajan). Do NOT put speciality words (ENT, cardiologist, orthopedist) into doctorName.",
    "Extract speciality if a type of doctor (e.g. ENT, cardiologist, dermatologist, orthopedist) is requested.",
    "Extract hospitalName ONLY if a real hospital or clinic name is mentioned (e.g. NDZ Hospital, ABC Medical Centre). Do NOT put location phrases (near me, nearby, closest) into hospitalName.",
    "Extract locationQuery if user specifies a city, region, or town name (e.g. Kozhikode, Ernakulam, Bangalore).",
    "\"book a [test]\" -> labtest (NOT doctor)",
    "\"book a [vaccine]\" -> vaccine (NOT doctor)"
  ],
  examples: [
    { input: "book an appointment with dr. mehta", output: { intent: "doctor", parameters: { doctorName: "Mehta" } as any, reply: null } },
    { input: "i need a cardiologist", output: { intent: "doctor", parameters: { speciality: "cardiologist" } as any, reply: null } },
    { input: "find me a dermatologist in Kozhikode", output: { intent: "doctor", parameters: { speciality: "dermatologist", locationQuery: "Kozhikode" } as any, reply: null } },
    { input: "i need an ENT doctor near Kochi", output: { intent: "doctor", parameters: { speciality: "ENT", locationQuery: "Kochi" } as any, reply: null } },
    { input: "find an orthopedist nearby", output: { intent: "doctor", parameters: { speciality: "orthopedist" } as any, reply: null } },
    { input: "doctors available at NDZ Hospital", output: { intent: "doctor", parameters: { hospitalName: "NDZ Hospital" } as any, reply: null } },
    { input: "is there a cardiologist at ABC Medical Centre?", output: { intent: "doctor", parameters: { speciality: "cardiologist", hospitalName: "ABC Medical Centre" } as any, reply: null } }
  ],
  // Doctor keywords are dynamic: BASE_KEYWORDS plus every speciality name the
  // catalogue returns. keywordsFn takes precedence over a static `keywords`
  // array, so one is deliberately not declared here.
  keywordsFn: () => getCachedKeywords(),
  parameterSchema: doctorParamsSchema,
  parameterJsonSchema: doctorParamsJsonSchema,
  prefill: (params: ExtractedParameters | null) => ({
    doctorName: params?.doctorName || null,
    speciality: params?.speciality || null,
    hospitalName: params?.hospitalName || null,
    locationQuery: sanitizeLocationQuery(params?.locationQuery) || null,
    dateStr: params?.dateStr || null,
  }),
  search: async (data: any, session?: any, location?: any) => {
    const q = data.q || [data.doctorName, data.speciality, data.hospitalName].filter(Boolean).join(" ").trim();
    const dateStr = parseRelativeDate(data.dateStr) || parseRelativeDate(data.q) || data.dateStr || "";
    const locationQuery = sanitizeLocationQuery(data.locationQuery) || "";

    if (!q && !data.hospitalName && !data.speciality && !locationQuery) {
      return buildSearchFormResponse(DoctorManifest, data, "I can help you book an appointment. Please search for a doctor:");
    }

    let searchLocation = location;
    if (data.locationLat != null && data.locationLng != null) {
      searchLocation = { lat: parseFloat(data.locationLat), lng: parseFloat(data.locationLng) };
      logger.info(`[DoctorAPI] Using pre-geocoded coordinates from selected location: lat=${searchLocation.lat}, lng=${searchLocation.lng}`);
    } else if (locationQuery) {
      searchLocation = await resolveLocation(locationQuery, location);
      if (searchLocation) logger.info(`[DoctorAPI] Resolved location "${locationQuery}" to lat=${searchLocation.lat}, lng=${searchLocation.lng}`);
    }

    // Strip the generic "doctor"/"Dr" a user naturally adds.
    const cleanDoctorName = (raw: string) => stripCategoryWords(stripRequestWords(raw) || raw, DOCTOR_NAME_CATEGORY_WORDS);
    const doctorSearchText = data.doctorName
      ? cleanDoctorName(data.doctorName)
      : (data.speciality || data.hospitalName)
        ? undefined
        : cleanDoctorName(q);

    const specialityId = data.specialityId || (data.speciality
      ? (await getSpecialitiesCached()).find((s) =>
          s.name.toLowerCase() === String(data.speciality).toLowerCase() ||
          s.departmentName.toLowerCase() === String(data.speciality).toLowerCase()
        )?.id
      : undefined);

    const doctors = await searchDoctors({
      searchText: doctorSearchText,
      speciality: data.speciality || undefined,
      specialityId,
      hospitalName: data.hospitalName || undefined,
    }, searchLocation, 500);


    const doctorAvailabilitiesMap = await loadProviderAvailabilities(doctors, session?.token, {
      startDate: dateStr || undefined,
      days: dateStr ? 1 : 7,
    });

    const sortedDoctors = sortByAvailability(doctors, doctorAvailabilitiesMap);

    const spec = data.speciality || "";
    const docN = data.doctorName || "";
    const loc = data.locationQuery || "";

    const criteriaDesc = formatSearchCriteria(
      [spec && `**${spec}**`, docN && `**${docN}**`, loc && `near **${formatLocationForSummary(loc)}**`],
      { fallback: q ? `**${q}**` : "your search criteria" }
    );

    if (sortedDoctors.length > 0) {
      const count = sortedDoctors.length;
      const blocks: ChatBlock[] = [
        {
          type: "object_picker",
          objectType: "doctor",
          items: sortedDoctors.map(d => {
            const avail = doctorAvailabilitiesMap.get(providerKey(d.id, d.hospitalId))?.avail;
            return {
              id: d.id,
              title: d.name,
              subtitle: `${d.speciality} • ${d.hospital}${formatDistance(d.distance) ? ` • ${formatDistance(d.distance)}` : ''}`,
              badge: resolveAvailabilityBadge(doctorAvailabilitiesMap, d.id, d.hospitalId),
              price: d.consultationFee || 500,
              imageUrl: d.imageUrl,
              rating: d.rating,
              linkUrl: d.profileUrl,
              linkLabel: "View profile",
              payload: {
                type: "flow_event",
                domain: "doctor_booking",
                step: "select_doctor",
                action: "selected",
                // Deliberately NOT overwriting doctorName/speciality/hospitalName here:
                // those hold the user's original search terms, which module.search()
                // needs verbatim if the user later hits "Change Selection" and the
                // flow re-searches. doctorObj carries the selected doctor's real name/
                // hospital for display — every downstream read already prefers
                // doctorObj first (see summaryMapping, buildPendingReservationResponse),
                // so overwriting these was redundant as well as destructive.
                data: {
                  doctorObj: d,
                  doctorId: d.id,
                  dateStr: avail?.dateStr || dateStr,
                }
              }
            };
          })
        }
      ];

      return {
        text: `Found **${count} doctor${count > 1 ? 's' : ''}** matching ${criteriaDesc}:`,
        blocks,
        intent: "doctor"
      };
    }
    return buildSearchFormResponse(
      DoctorManifest,
      { ...data, speciality: spec, doctorName: docN, locationQuery: loc, dateStr },
      `No doctors found matching ${criteriaDesc}. Try another search:`
    );
  },
  execute: async (data: any, session: any) => {
    const slotObj = data.slotObj || data.selectedSlotObj;
    const doctorObj = data.doctorObj;
    if (!doctorObj?.id || !slotObj?.id) {
      return buildExecutionErrorResponse({
        domain: "doctor_booking",
        text: "Could not confirm appointment: missing required doctor or time slot ID. Please select a doctor and an available slot to proceed.",
        flowState: data,
      });
    }
    const bookingSlot = {
      ...slotObj,
      doctorId: slotObj.doctorId || doctorObj.id,
      slotsId: slotObj.slotsId || slotObj.id,
      hospitalId: slotObj.hospitalId || doctorObj.hospitalId,
    };
    const bookedForId = resolveBookedForId(data);
    let result: any = null;
    try {
      result = await createAppointment(
        session.token,
        bookingSlot,
        session.customerId,
        data.dateStr,
        false,
        bookedForId
      );
    } catch (err: any) {
      logger.error("[DoctorModule] Staging API appointment failed", { error: err.message });
      const blocked = String(err.message || "").startsWith("BLOCKED: ");
      return buildExecutionErrorResponse({
        domain: "doctor_booking",
        text: blocked
          ? err.message.replace(/^BLOCKED: /, "")
          : "I couldn't create the appointment because the staging booking service rejected the request.",
        flowState: data,
      });
    }
    
    const dateDisplay = formatDateTimeDisplay(data.dateStr, data.slotObj?.startTime || data.selectedSlotObj?.startTime || data.timeSlotLabel || data.timeSlotId);
    const patientDisplay = resolvePatientDisplay(data, session);

    return buildPendingReservationResponse({
      domain: "doctor_booking",
      bookingId: result.id,
      itemTitle: data.doctorObj?.name || data.doctorName || "Doctor",
      entityLabel: "Doctor Appointment",
      providerName: formatProviderName(data.doctorObj?.hospital || data.hospitalName, data.doctorObj?.district),
      providerLabel: "Hospital / Clinic",
      dateDisplay,
      patientDisplay,
      expiresInMinutes: 5,
      paymentKind: "appointment",
    });
  },
  checkPayment: async (data: any, session: any) => {
    const bookingId = Number(data.bookingId);
    if (!session?.token || !bookingId) return { text: "I need a valid booking to check payment status.", isSuccess: false };
    try {
      const d = await getAppointmentDetails(bookingId, session.token);
      const { lines: paymentLines, mode } = buildAppointmentPaymentLines(d);
      if (d.tokenNumber != null) paymentLines.push({ label: "Token", value: String(d.tokenNumber) });
      return buildPaymentStatusResponse({
        domain: "doctor_booking",
        paymentKind: DoctorManifest.paymentKind,
        bookingId: String(d.bookingId || bookingId),
        itemTitle: d.doctorName || "Doctor Appointment",
        entityLabel: "Doctor Appointment",
        providerName: formatProviderName(d.hospitalName, d.hospitalDistrict || d.hospitalLocation),
        providerLabel: "Hospital / Clinic",
        dateDisplay: d.consultationDateTime || d.bookingDate,
        patientDisplay: d.bookedForPartnerName || d.bookedByPartnerName || session.name || "Myself",
        paymentStatus: d.paymentStatusName || d.appoinmentStatusName || d.statusName || "Pending",
        paymentMode: mode,
        paymentLines,
        checkoutUrl: `${CONFIG.CLIENT_BASE_URL}/booking-history/booking-details/${bookingId}`
      });
    } catch (err: any) {
      return { text: `I couldn't check this booking yet: ${err.message}`, isSuccess: false };
    }
  },
  manifest: DoctorManifest
};
