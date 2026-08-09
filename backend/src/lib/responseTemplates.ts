import { BotResponse, ChatBlock, PaymentKind } from "../types.js";
import { CONFIG } from "../config.js";
import { formatDateTimeDisplay } from "./utils.js";

export interface PendingReservationParams {
  domain: string;
  bookingId: string;
  itemTitle: string;
  entityLabel: string; // e.g. "Doctor", "Vaccine", "Lab Test", "Medicine Order"
  providerName?: string; // e.g. Hospital or Diagnostic Center
  providerLabel?: string; // display label for providerName (default "Provider")
  dateDisplay?: string;
  patientDisplay?: string;
  checkoutUrl?: string;
  paymentKind?: PaymentKind;
  extraReceiptLines?: Array<{ label: string; value: string }>;
  expiresInMinutes: number; // Required parameter (e.g. 5)
}

export interface ConfirmedReceiptParams {
  domain: string;
  bookingId: string;
  itemTitle: string;
  entityLabel: string;
  providerName?: string;
  providerLabel?: string; // display label for providerName (default "Provider")
  dateDisplay?: string;
  patientDisplay?: string;
  extraReceiptLines?: Array<{ label: string; value: string }>;
}

// shared here since doctor/teleconsultation/vaccination all read the same fields
export function buildAppointmentPaymentLines(details: any): { lines: Array<{ label: string; value: string }>; mode: string | undefined } {
  const mode = details.paymentMode
    || (details.paymentStatusName === "Paid" && details.serviceCharge ? "OFFLINE" : undefined);
  const isOffline = String(mode).toUpperCase() === "OFFLINE";
  const lines: Array<{ label: string; value: string }> = [];
  const money = (value: unknown) => `₹${Number(value).toFixed(2)}`;

  if (details.serviceCharge != null) {
    lines.push({ label: "Handling / Platform Fee", value: money(details.serviceCharge) });
  }

  if (isOffline) {
    if (details.consultationFee != null) {
      lines.push({ label: "Amount Due at Hospital / Clinic", value: money(details.consultationFee) });
    }
    if (details.serviceCharge != null) {
      lines.push({ label: "Paid Now / Handling Charges", value: money(details.serviceCharge) });
      if (details.consultationFee != null) {
        lines.push({
          label: "Grand Total",
          value: money(Number(details.serviceCharge) + Number(details.consultationFee)),
        });
      }
    }
  } else if (details.amountFromWallet != null) {
    lines.push({ label: "Paid Online", value: money(details.amountFromWallet) });
  }

  return { lines, mode };
}

// builds the shared "Booking ID / item / provider / date / patient" receipt rows, then merges
// in domain-specific extra lines (skipping duplicates and status lines, which callers add themselves)
function buildReceiptLines(params: {
  bookingId: string;
  itemTitle: string;
  entityLabel: string;
  providerName?: string;
  providerLabel?: string;
  dateDisplay?: string;
  patientDisplay?: string;
  extraReceiptLines?: Array<{ label: string; value: string }>;
}): Array<{ label: string; value: string }> {
  const { bookingId, itemTitle, entityLabel, providerName, providerLabel = "Provider", dateDisplay, patientDisplay, extraReceiptLines = [] } = params;
  const formattedDate = dateDisplay ? formatDateTimeDisplay(dateDisplay) : undefined;

  const receiptLines: Array<{ label: string; value: string }> = [
    { label: "Booking ID", value: `#${bookingId}` },
    { label: entityLabel, value: itemTitle }
  ];

  if (providerName) {
    receiptLines.push({ label: providerLabel, value: providerName });
  }
  if (formattedDate) {
    receiptLines.push({ label: "Date & Time", value: formattedDate });
  }
  if (patientDisplay) {
    receiptLines.push({ label: "Patient", value: patientDisplay });
  }

  const existingLabels = new Set(receiptLines.map((l) => l.label.toLowerCase()));
  extraReceiptLines.forEach((line) => {
    const lower = line.label.toLowerCase();
    if (!existingLabels.has(lower) && lower !== "status" && lower !== "payment status") {
      receiptLines.push(line);
      existingLabels.add(lower);
    }
  });

  return receiptLines;
}

// canonical "Pending Payment" response, shared across all booking domains
export function buildPendingReservationResponse(params: PendingReservationParams): BotResponse {
  const {
    domain,
    bookingId,
    itemTitle,
    entityLabel,
    providerName,
    providerLabel,
    dateDisplay,
    patientDisplay,
    checkoutUrl,
    paymentKind,
    extraReceiptLines,
    expiresInMinutes
  } = params;

  // 1. Clean Top Text — Headline & Warning only (No duplicate bullet lists!)
  const text = `📋 **${entityLabel} Reserved (Pending Payment)**\n\n` +
    `⚠️ *Reservation held for ${expiresInMinutes} minutes. Please complete payment to confirm.*`;

  // 2. Comprehensive, Non-Duplicated Reservation Summary Card
  const receiptLines = buildReceiptLines({ bookingId, itemTitle, entityLabel, providerName, providerLabel, dateDisplay, patientDisplay, extraReceiptLines });
  receiptLines.push({ label: "Expires In", value: `${expiresInMinutes} minutes ⏱️` });
  receiptLines.push({ label: "Status", value: "Pending Payment ⏳" });

  const finalCheckoutUrl = checkoutUrl || `${CONFIG.CLIENT_BASE_URL}/booking-confirmation/${bookingId}`;

  const successBlock: ChatBlock = {
    type: "success_receipt",
    receiptLines,
    actionLink: {
      label: "Proceed to Checkout & Pay 💳",
      url: finalCheckoutUrl
    },
    ...(paymentKind ? {
      statusLink: {
        label: "I've completed payment - Check status",
        payload: {
          type: "flow_event",
          domain,
          step: "payment_status",
          action: "refresh",
          data: { bookingId, paymentKind }
        }
      }
    } : {})
  };

  return {
    text,
    domain,
    step: "pending_payment",
    isSuccess: false,
    blocks: [successBlock],
    flowState: {
      bookingId,
      status: "pending_payment",
      expiresInMinutes
    }
  };
}

// for fully paid or offline-confirmed bookings
export function buildConfirmedReceiptResponse(params: ConfirmedReceiptParams): BotResponse {
  const { domain, bookingId, itemTitle, entityLabel, providerName, providerLabel, dateDisplay, patientDisplay, extraReceiptLines } = params;

  const text = `✅ **${entityLabel} Booking Confirmed**\n\n` +
    `Your reservation **#${bookingId}** has been confirmed successfully.`;

  const receiptLines = buildReceiptLines({ bookingId, itemTitle, entityLabel, providerName, providerLabel, dateDisplay, patientDisplay, extraReceiptLines });
  receiptLines.push({ label: "Status", value: "Confirmed ✅" });

  return {
    text,
    domain,
    step: "success",
    isSuccess: true,
    blocks: [{ type: "success_receipt", receiptLines }],
    flowState: { bookingId, status: "confirmed" }
  };
}

// builds a "Try Again" / "Cancel" response for a failed module.execute(), so the wizard card
// isn't a dead end. sets confirmStep/confirmAction explicitly since dispatch() overwrites the
// top-level step to "error" after a failed execute(), so the retry can't rely on the page step
export function buildExecutionErrorResponse(params: {
  domain: string;
  text: string;
  flowState: Record<string, any>;
  confirmationStep?: string;
}): BotResponse {
  const { domain, text, flowState, confirmationStep = "confirm_booking" } = params;
  return {
    text,
    domain,
    step: confirmationStep,
    isSuccess: false,
    blocks: [{
      type: "confirmation",
      blockTitle: "Booking Failed",
      confirmLabel: "Try Again",
      confirmStep: confirmationStep,
      confirmAction: "confirmed",
      cancelLabel: "Cancel",
      cancelStep: "cancelled",
      cancelAction: "cancel_flow",
    }],
    flowState,
  };
}

export interface PaymentStatusParams extends ConfirmedReceiptParams {
  paymentStatus: string;
  paymentMode?: string;
  paymentLines?: Array<{ label: string; value: string }>;
  checkoutUrl?: string;
  // which payment API to re-check against if still unpaid — pass the manifest's paymentKind
  paymentKind?: PaymentKind;
}
export function buildPaymentStatusResponse(params: PaymentStatusParams): BotResponse {
  const normalizedStatus = String(params.paymentStatus || "").trim().toLowerCase();
  const explicitlyUnpaid = /unpaid|not\s+paid|pending|await|failed|cancel|due|rejected|expired/.test(normalizedStatus);
  const isPaid = !explicitlyUnpaid && /paid|confirm|booked|settled|success|complete/.test(normalizedStatus);
  const lines = [
    ...(params.paymentLines || []),
    { label: "Payment Status", value: params.paymentStatus || "Pending" },
    ...(params.paymentMode ? [{ label: "Payment Mode", value: params.paymentMode }] : [])
  ];

  if (!isPaid) {
    return buildPendingReservationResponse({
      domain: params.domain,
      bookingId: params.bookingId,
      itemTitle: params.itemTitle,
      entityLabel: params.entityLabel,
      providerName: params.providerName,
      providerLabel: params.providerLabel,
      dateDisplay: params.dateDisplay,
      patientDisplay: params.patientDisplay,
      checkoutUrl: params.checkoutUrl,
      paymentKind: params.paymentKind,
      extraReceiptLines: lines,
      expiresInMinutes: 5
    });
  }

  return buildConfirmedReceiptResponse({
    ...params,
    extraReceiptLines: lines
  });
}

