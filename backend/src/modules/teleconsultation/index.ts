// Teleconsultation module: manifest-driven video-consultation booking flow.
import { BotModule, ExtractedParameters } from "../../types.js";
import { searchDoctors, createTeleconsultationAppointment, getAppointmentDetails, getSpecialitiesCached } from "../../lib/medvibesApi.js";
import { parseRelativeDate, sanitizeLocationQuery, formatDateTimeDisplay, resolvePatientDisplay, resolveBookedForId, formatSearchCriteria, stripCategoryWords, stripRequestWords, DOCTOR_NAME_CATEGORY_WORDS } from "../../lib/utils.js";
import { CONFIG } from "../../config.js";
import { TeleconsultationManifest } from "./manifest.js";
import { buildPendingReservationResponse, buildPaymentStatusResponse, buildAppointmentPaymentLines, buildExecutionErrorResponse } from "../../lib/responseTemplates.js";
import { logger } from "../../lib/logger.js";
import { buildSearchFormResponse } from "../../core/genericFlow.js";
import { formatDistance, formatLocationForSummary } from "../../lib/location.js";
import { resolveLocation } from "../../lib/location.js";
import { loadProviderAvailabilities, sortByAvailability, resolveAvailabilityBadge, providerKey } from "../../lib/providerAvailability.js";
import { deriveParameterSchema } from "../../core/manifestSchema.js";

const { zodSchema: teleconsultationParamsSchema, jsonSchema: teleconsultationParamsJsonSchema } = deriveParameterSchema(TeleconsultationManifest);

export const TeleconsultationModule: BotModule = {
  intent: "teleconsultation",
  description: "User wants an online video consultation or teleconsultation with a doctor.",
  keywords: [
    "teleconsultation",
    "teleconsult",
    "video consultation",
    "video call",
    "video call doctor",
    "online consultation",
    "online doctor",
  ],
  examples: [
    { input: "I want a video consultation with a doctor", output: { intent: "teleconsultation", parameters: {}, reply: null } },
    { input: "Book teleconsultation with cardiologist", output: { intent: "teleconsultation", parameters: { speciality: "cardiologist" }, reply: null } },
    { input: "book a video consultation with a dermatologist", output: { intent: "teleconsultation", parameters: { speciality: "dermatologist" }, reply: null } }
  ],
  parameterSchema: teleconsultationParamsSchema,
  parameterJsonSchema: teleconsultationParamsJsonSchema,
  manifest: TeleconsultationManifest,

  prefill: (params: ExtractedParameters | null) => ({
    doctorName: params?.doctorName || null,
    speciality: params?.speciality || null,
    hospitalName: params?.hospitalName || null,
    locationQuery: sanitizeLocationQuery(params?.locationQuery) || null,
    dateStr: params?.dateStr || null,
    consultationType: "video"
  }),

  search: async (data: any, session?: any, location?: any) => {
    const q = data.q || [data.doctorName, data.speciality, data.hospitalName].filter(Boolean).join(" ").trim();
    const dateStr = parseRelativeDate(data.dateStr) || parseRelativeDate(data.q) || data.dateStr || "";
    const searchLocation = data.locationLat != null && data.locationLng != null
      ? { lat: Number(data.locationLat), lng: Number(data.locationLng) }
      : data.locationQuery
        ? await resolveLocation(sanitizeLocationQuery(data.locationQuery), location)
        : undefined;

    if (!q && !data.hospitalName && !data.speciality) {
      return buildSearchFormResponse(
        TeleconsultationManifest,
        { ...data, dateStr },
        "I can help you book an online video consultation. Please search for a doctor:"
      );
    }

    const specialityId = data.specialityId || (data.speciality
      ? (await getSpecialitiesCached()).find((s) =>
          s.name.toLowerCase() === String(data.speciality).toLowerCase() ||
          s.departmentName.toLowerCase() === String(data.speciality).toLowerCase()
        )?.id
      : undefined);
    const doctors = await searchDoctors({
      // Keep each criterion separate, and strip the generic "doctor"/"Dr".
      searchText: data.doctorName ? stripCategoryWords(stripRequestWords(data.doctorName) || data.doctorName, DOCTOR_NAME_CATEGORY_WORDS) : undefined,
      speciality: data.speciality,
      specialityId,
      hospitalName: data.hospitalName || undefined,
      isTeleconsultation: true
    }, searchLocation, 500);

    const doctorAvailabilities = await loadProviderAvailabilities(doctors, session?.token, {
      startDate: dateStr || undefined,
      days: dateStr ? 1 : 7,
      consultationType: "video",
    });

    const criteriaParts = [
      data.speciality && `**${data.speciality}**`,
      data.doctorName && `**${data.doctorName}**`,
      data.hospitalName && `at **${data.hospitalName}**`,
      data.locationQuery && `near **${formatLocationForSummary(data.locationQuery)}**`,
    ];

    if (doctors.length === 0) {
      return buildSearchFormResponse(
        TeleconsultationManifest,
        { ...data, speciality: data.speciality || "", doctorName: data.doctorName || "", dateStr },
        `No video consultation doctors found for ${formatSearchCriteria(criteriaParts)}. Try another search:`
      );
    }

    const items = sortByAvailability(doctors, doctorAvailabilities).map(d => ({
      id: d.id,
      title: d.name,
      subtitle: `${d.speciality} • ${d.hospital || 'Medvibes Telehealth'}${formatDistance(d.distance) ? ` • ${formatDistance(d.distance)}` : ''}`,
      badge: resolveAvailabilityBadge(doctorAvailabilities, d.id, d.hospitalId),
      price: d.consultationFee || 500,
      rating: d.rating,
      linkUrl: d.profileUrl,
      linkLabel: "View profile",
      payload: {
        type: "flow_event",
        domain: "teleconsultation_booking",
        step: "search_results",
        action: "selected",
        // Not overwriting doctorName/speciality/hospitalName: they hold the
        // user's original search terms, needed verbatim if "Change Selection"
        // re-runs the search. doctorObj carries the selected doctor's real
        // name/hospital for display (summaryMapping already prefers it).
        data: {
          doctorObj: d,
          doctorId: d.id,
          dateStr: doctorAvailabilities.get(providerKey(d.id, d.hospitalId))?.avail?.dateStr || dateStr || new Date().toISOString().split("T")[0],
          consultationType: "video"
        }
      }
    }));

    const foundCriteria = criteriaParts.filter(Boolean).join(" · ");

    return {
      text: `Found **${doctors.length} video consultation doctor${doctors.length > 1 ? 's' : ''}**${foundCriteria ? ` for ${foundCriteria}` : ''}:`,
      blocks: [
        {
          type: "object_picker",
          objectType: "teleconsultation",
          items
        }
      ],
      intent: "teleconsultation"
    };
  },

  execute: async (data: any, session: any) => {
    const doctorObj = data.doctorObj || { id: data.doctorId, name: data.doctorName, hospital: data.hospitalName };
    const dateStr = data.dateStr || new Date().toISOString().split("T")[0];
    const timeSlot = data.slotObj || data.selectedSlotObj;
    const patientDisplay = resolvePatientDisplay(data, session);

    let appointmentId: string | undefined;

    try {
      if (session?.token && session?.customerId) {
        const slotObj = timeSlot;
        if (!slotObj?.id || !slotObj?.slotsId || !slotObj?.doctorId) {
          return buildExecutionErrorResponse({
            domain: "teleconsultation_booking",
            text: "I couldn't create the teleconsultation because the selected slot data is incomplete. Please choose another slot.",
            flowState: data,
          });
        }
        const bookedForId = resolveBookedForId(data);
        const result = await createTeleconsultationAppointment(
          session.token,
          slotObj as any,
          session.customerId,
          dateStr,
          bookedForId,
          data.callBackTeleNumber || null
        );
        if (result && result.id) {
          appointmentId = String(result.id);
        }
      }
    } catch (err: any) {
      logger.error("[TeleconsultationModule] Staging API booking failed", { error: err.message });
      const blocked = String(err.message || "").startsWith("BLOCKED: ");
      return buildExecutionErrorResponse({
        domain: "teleconsultation_booking",
        text: blocked
          ? err.message.replace(/^BLOCKED: /, "")
          : "I couldn't create the teleconsultation because the staging booking service rejected the request.",
        flowState: data,
      });
    }

    if (!appointmentId) {
      return buildExecutionErrorResponse({
        domain: "teleconsultation_booking",
        text: "I couldn't create the teleconsultation because no appointment ID was returned.",
        flowState: data,
      });
    }

    return buildPendingReservationResponse({
      domain: "teleconsultation_booking",
      bookingId: appointmentId,
      checkoutUrl: `${CONFIG.CLIENT_BASE_URL}/booking-confirmation/${appointmentId}`,
      itemTitle: doctorObj.name || data.doctorName || "Doctor Video Consultation",
      entityLabel: "Video Consultation",
      providerName: doctorObj.hospital || data.hospitalName || "Medvibes Telehealth",
      providerLabel: "Hospital / Clinic",
      dateDisplay: formatDateTimeDisplay(dateStr, timeSlot?.startTime || timeSlot?.timeSlotId),
      patientDisplay,
      expiresInMinutes: 5,
      paymentKind: "appointment",
      extraReceiptLines: [
        { label: "Consultation Mode", value: "📹 Video Call" }
      ]
    });
  },
  checkPayment: async (data: any, session: any) => {
    const bookingId = Number(data.bookingId);
    if (!session?.token || !bookingId) return { text: "I need a valid teleconsultation booking to check payment status.", isSuccess: false };
    try {
      const d = await getAppointmentDetails(bookingId, session.token);
      const { lines: paymentLines, mode } = buildAppointmentPaymentLines(d);
      return buildPaymentStatusResponse({
        domain: "teleconsultation_booking",
        paymentKind: TeleconsultationManifest.paymentKind,
        bookingId: String(d.bookingId || bookingId),
        itemTitle: d.doctorName || "Video Consultation",
        entityLabel: "Video Consultation",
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
      return { text: `I couldn't check this teleconsultation yet: ${err.message}`, isSuccess: false };
    }
  }
};
