import {
  FlowManifest,
  FlowEventPayload,
  BotResponse,
  ChatBlock,
  FormField,
  UserLocation,
  SummaryField,
} from "../types.js";
import { BotModule } from "../types.js";
import { UserSession, saveGuestPendingIntent } from "../lib/userSessionStore.js";
import { logger } from "../lib/logger.js";

// Auth gate
export function buildAuthRequiredResponse(manifest: FlowManifest, rawMessage?: string, sessionId?: string): BotResponse {
  return requireAuthResponse(manifest, rawMessage, sessionId);
}

function requireAuthResponse(manifest: FlowManifest, rawMessage?: string, sessionId?: string): BotResponse {
  if (rawMessage && sessionId) saveGuestPendingIntent(sessionId, rawMessage);
  return {
    text: manifest.authPrompt || "Please log in to continue.",
    requiresAuth: true,
    pendingMessage: rawMessage,
    domain: manifest.domain,
    step: "auth_required",
    blocks: [
      {
        type: "auth_required",
        authPrompt: manifest.authPrompt || "You need to log in to access this feature.",
        authButtonLabel: manifest.authButtonLabel || "Log In Now",
      },
    ],
  };
}

function isGuestSession(userSession: UserSession | undefined): boolean {
  return !userSession || userSession.name === "Guest" || !!(userSession as any).isGuest;
}

// Search form builder

async function buildSearchForm(manifest: FlowManifest, data: Record<string, any>): Promise<ChatBlock> {
  const sf = manifest.searchForm;
  // Pre-fill field defaults from current flowState/data (data[f.id] takes precedence over empty default)
  const fields: FormField[] = await Promise.all(sf.fields.map(async (f) => {
    const dynamicOptions = manifest.optionLoaders?.[f.id]
      ? await manifest.optionLoaders[f.id](data)
      : undefined;
    const prefillVal = data[f.id];
    const hasPrefill = prefillVal !== undefined && prefillVal !== null && prefillVal !== "";
    const canonicalOptionValue = dynamicOptions?.find((option) =>
      String(option.value).trim().toLowerCase() === String(prefillVal ?? "").trim().toLowerCase() ||
      String(option.label).trim().toLowerCase() === String(prefillVal ?? "").trim().toLowerCase()
    )?.value;
    return {
      ...f,
      defaultValue: canonicalOptionValue ?? (hasPrefill ? prefillVal : (f.defaultValue ?? "")),
      ...(dynamicOptions ? { options: dynamicOptions } : {}),
    };
  }));

  return {
    type: "fill_form",
    formType: `${manifest.domain}_search`,
    blockTitle: sf.blockTitle,
    submitLabel: sf.submitLabel,
    submitStep: "search_results",
    submitAction: "submitted",
    canCancel: true,
    cancelStep: "cancelled",
    cancelAction: "cancel_flow",
    fields,
    ...(sf.emptyQueryError ? { emptyQueryError: sf.emptyQueryError } : {}),
  };
}

export async function buildSearchFormResponse(
  manifest: FlowManifest,
  data: Record<string, any>,
  text?: string
): Promise<BotResponse> {
  const block = await buildSearchForm(manifest, data);
  const flowState: Record<string, any> = {};
  for (const f of manifest.searchForm.fields) {
    const val = data[f.id] ?? f.defaultValue;
    if (val !== undefined) flowState[f.id] = val;
  }
  // These values are produced by a control rather than being fields of their
  // own, so the loop above never sees them. Preserve them when rebuilding a
  // form or moving stages. locationLat/locationLng in particular are the
  // coordinates the location autocomplete already resolved — dropping them
  // here made every bounce ("no results", "back") re-geocode the typed text
  // and potentially land somewhere slightly different from what the user
  // actually picked.
  for (const key of ["familyMemberId", "familyPartnerId", "familyName", "locationLat", "locationLng"]) {
    if (data[key] !== undefined) flowState[key] = data[key];
  }

  return {
    text: text ?? `${manifest.searchForm.blockTitle}:`,
    domain: manifest.domain,
    step: "initial_search",
    blocks: [block],
    flowState,
  };
}

// Selection form builder

function buildSelectionForm(manifest: FlowManifest, data: Record<string, any>): ChatBlock {
  const sf = manifest.selectionForm!;
  // `??` and not a `!== undefined` check: an explicit null in flowState means
  // "nothing carried over", not "override the manifest default with null".
  // A picker payload emitting `dateStr: data.dateStr || null` used to erase
  // the manifest's own default date, leaving the booking with no date at all.
  const fields: FormField[] = sf.fields.map((f) => ({
    ...f,
    defaultValue: data[f.id] ?? f.defaultValue,
  }));

  let dataSource: ChatBlock["dataSource"] | undefined;
  if (sf.slotDataSource) {
    const params: Record<string, any> = {};
    for (const key of sf.slotDataSource.paramsFrom) {
      if (data[key] !== undefined) params[key] = data[key];
    }
    dataSource = { kind: "api", endpoint: sf.slotDataSource.endpoint, params };
  }

  return {
    type: "fill_form",
    formType: `${manifest.domain}_selection`,
    blockTitle: sf.blockTitle,
    submitLabel: sf.submitLabel,
    submitStep: sf.submitStep || "fill_details",
    submitAction: "submitted",
    canGoBack: sf.canGoBack,
    canCancel: true,
    cancelStep: sf.cancelStep || "initial_search",
    cancelAction: "search",
    fields,
    dataSource,
  };
}

// Confirmation builder

function buildSummary(
  mapping: Record<string, SummaryField>,
  data: Record<string, any>
): Record<string, string> {
  const summary: Record<string, string> = {};
  for (const [label, fieldOrFn] of Object.entries(mapping)) {
    if (typeof fieldOrFn === "function") {
      summary[label] = fieldOrFn(data) || "";
    } else {
      const val = data[fieldOrFn];
      summary[label] = val !== undefined && val !== null ? String(val) : "";
    }
  }
  return summary;
}

function buildConfirmationResponse(
  manifest: FlowManifest,
  data: Record<string, any>
): BotResponse {
  const summary = buildSummary(manifest.summaryMapping, data);
  const text = manifest.hooks?.confirmationText?.(data)
    ?? `Please review and confirm your booking:`;

  const block: ChatBlock = {
    type: "confirmation",
    blockTitle: manifest.confirmationTitle || "Review Details",
    summary,
    confirmLabel: manifest.confirmLabel || "Confirm",
    cancelLabel: manifest.cancelLabel || "Start Over",
    cancelStep: "initial_search",
    cancelAction: "search",
  };

  return {
    text,
    domain: manifest.domain,
    step: manifest.confirmationStep || "confirm_booking",
    blocks: [block],
    flowState: { ...data },
  };
}

function hasIncompleteDependentSelection(manifest: FlowManifest, data: Record<string, any>): boolean {
  const allFields = [
    ...manifest.searchForm.fields,
    ...(manifest.selectionForm?.fields || []),
  ];
  return allFields.some((f) => {
    if (!f.dependentSelector) return false;
    if (data[f.id] !== f.dependentSelector.triggerValue) return false;
    return !f.dependentSelector.idFields.some((idField) => data[idField]);
  });
}

const FAMILY_SELECTION_MESSAGE = "Please choose the family member this booking is for before continuing.";

async function buildSelectionStepError(
  manifest: FlowManifest,
  data: Record<string, any>,
  text: string
): Promise<BotResponse> {
  if (manifest.selectionForm) {
    return {
      text,
      domain: manifest.domain,
      step: manifest.selectionForm.submitStep || "fill_details",
      blocks: [buildSelectionForm(manifest, data)],
      flowState: { ...data },
    };
  }
  return buildSearchFormResponse(manifest, data, text);
}

function isBlank(value: any): boolean {
  if (value === undefined || value === null) return true;
  return typeof value === "string" && value.trim() === "";
}

// backend must re-check this too, not just the frontend's submit guard
function findMissingRequiredFields(manifest: FlowManifest, data: Record<string, any>): FormField[] {
  return (manifest.selectionForm?.fields || []).filter((f) => f.required && isBlank(data[f.id]));
}

/** Message describing why this step can't advance yet, or null if it can. */
function validateSelectionStep(manifest: FlowManifest, data: Record<string, any>): string | null {
  if (hasIncompleteDependentSelection(manifest, data)) return FAMILY_SELECTION_MESSAGE;
  const missing = findMissingRequiredFields(manifest, data);
  if (missing.length > 0) {
    return `Please complete ${missing.map((f) => `**${f.label || f.id}**`).join(" and ")} before continuing.`;
  }
  return null;
}

// runs module.search() and wraps it into a search_results response, shared by "search" and "back"
async function runSearchStep(
  manifest: FlowManifest,
  module: BotModule,
  data: Record<string, any>,
  userSession: UserSession | undefined,
  location: UserLocation | undefined
): Promise<BotResponse> {
  if (hasIncompleteDependentSelection(manifest, data)) {
    return buildSelectionStepError(manifest, data, FAMILY_SELECTION_MESSAGE);
  }
  if (!module.search) {
    logger.warn("[GenericFlow] module.search is not defined", { domain: manifest.domain });
    return buildSearchFormResponse(manifest, data, "Search is not available for this module.");
  }
  const dataLocation = Number.isFinite(Number(data.locationLat)) && Number.isFinite(Number(data.locationLng))
    ? { lat: Number(data.locationLat), lng: Number(data.locationLng) }
    : location;
  const searchRes = await module.search(data, userSession, dataLocation);
  return {
    ...searchRes,
    domain: manifest.domain,
    step: "search_results",
    flowState: { ...data, ...(searchRes.flowState || {}) },
  };
}

export class GenericFlow {
  static async handle(
    manifest: FlowManifest,
    event: FlowEventPayload,
    module: BotModule,
    userSession: UserSession | undefined,
    location: UserLocation | undefined,
    rawMessage?: string,
    sessionId?: string
  ): Promise<BotResponse> {
    const response = await GenericFlow.dispatch(manifest, event, module, userSession, location, rawMessage, sessionId);
    return manifest.ui ? { ...response, ui: manifest.ui } : response;
  }

  private static async dispatch(
    manifest: FlowManifest,
    event: FlowEventPayload,
    module: BotModule,
    userSession: UserSession | undefined,
    location: UserLocation | undefined,
    rawMessage?: string,
    sessionId?: string
  ): Promise<BotResponse> {
    logger.info(
      "[GenericFlow] Step processed",
      { domain: manifest.domain, step: event.step, action: event.action }
    );

    const isGuest = isGuestSession(userSession);
    const isCancelAction = event.action === "cancel_flow" || event.action === "cancelled";
    // "back" only ever re-runs the search or re-renders the search form, so it
    // is as guest-safe as the search itself.
    const isSearchStep =
      event.step === "initial_search" ||
      event.action === "search" ||
      event.action === "back" ||
      (event.step === "search_results" && event.action === "submitted");
    const isConfirmAction = event.action === "confirmed" || event.action === "confirm";

    // Auth gate — cancelling out of a wizard never requires login, only booking does
    if (manifest.requiresAuth && isGuest && !isCancelAction) {
      return requireAuthResponse(manifest, rawMessage, sessionId);
    }
    if (manifest.requiresAuthToBook && isGuest && !isSearchStep && !isCancelAction) {
      return requireAuthResponse(manifest, rawMessage, sessionId);
    }
    if (manifest.requiresAuthToConfirm && isGuest && isConfirmAction) {
      return requireAuthResponse(manifest, rawMessage, sessionId);
    }
    // Partly-public search: this query in particular needs a token upstream.
    if (isGuest && !isCancelAction && manifest.searchRequiresAuth?.(event.data || {})) {
      return requireAuthResponse(manifest, rawMessage, sessionId);
    }

    const data = event.data || {};

    if (event.step === "payment_status" && module.checkPayment) {
      return module.checkPayment(data, userSession!);
    }

    // Custom step override
    if (manifest.customSteps?.[event.step]) {
      return manifest.customSteps[event.step](event, data, userSession, location, rawMessage, sessionId);
    }

    // Cancel / back at any step
    if (event.action === "cancel_flow" || event.action === "cancelled") {
      if (userSession) {
        userSession.activeDomain = undefined;
      }
      return {
        text: "No problem! I've cancelled that booking process. What else can I help you with today?",
        domain: manifest.domain,
        step: "cancelled",
        isSuccess: false,
        blocks: [],
      };
    }
    if (event.action === "back") {
      if (event.step === "search_results" && module.search) {
        return runSearchStep(manifest, module, data, userSession, location);
      }
      return buildSearchFormResponse(
        manifest,
        data,
        "No problem! Let's start fresh:"
      );
    }

    // Step 1: initial_search / search -> show search form
    if (event.step === "initial_search" || event.action === "search") {
      return buildSearchFormResponse(manifest, data);
    }

    // Step 2: search_results + submitted -> call search API
    if (event.step === "search_results" && event.action === "submitted") {
      return runSearchStep(manifest, module, data, userSession, location);
    }

    // Step 3: selected from object picker
    if (event.action === "selected") {
      // Allow hook to enrich/transform data (e.g. extract doctorId from selected object)
      const enrichedData = manifest.hooks?.onSelected ? manifest.hooks.onSelected(data) : data;

      if (hasIncompleteDependentSelection(manifest, enrichedData)) {
        return buildSelectionStepError(manifest, enrichedData, FAMILY_SELECTION_MESSAGE);
      }

      if (manifest.selectionForm) {
        // Show details / slot form
        const text =
          manifest.hooks?.selectionText?.(enrichedData) ??
          "Please fill in the remaining details:";
        const block = buildSelectionForm(manifest, enrichedData);
        return {
          text,
          domain: manifest.domain,
          step: (manifest.selectionForm as any).submitStep || "fill_details",
          blocks: [block],
          flowState: enrichedData,
        };
      }

      // No selection form — skip straight to confirmation
      return buildConfirmationResponse(manifest, enrichedData);
    }

    // Step 4: fill_details + submitted -> confirmation
    const submitStep = manifest.selectionForm?.submitStep || "fill_details";
    if (event.step === submitStep && event.action === "submitted") {
      const problem = validateSelectionStep(manifest, data);
      if (problem) return buildSelectionStepError(manifest, data, problem);
      return buildConfirmationResponse(manifest, data);
    }

    // Step 5: confirmation step + confirmed -> execute.
    // Must use the same expression buildConfirmationResponse() emits, or a
    // module with a custom confirmationStep sends a step nothing matches and
    // falls through to the search form — losing the whole cart.
    if (
      event.step === (manifest.confirmationStep || "confirm_booking") &&
      (event.action === "confirmed" || event.action === "confirm")
    ) {
      // Re-checked here and not only at the selection step: a confirm event
      // can arrive with data that never passed through that step.
      const problem = validateSelectionStep(manifest, data);
      if (problem) return buildSelectionStepError(manifest, data, problem);
      if (!module.execute) {
        logger.warn("[GenericFlow] module.execute is not defined", { domain: manifest.domain });
        return { text: "Booking execution is not configured for this module.", domain: manifest.domain, step: "error" };
      }
      const execRes = await module.execute(data, userSession!);
      const executionSucceeded = execRes.isSuccess !== false && execRes.step !== "error";
      const pendingPayment = execRes.flowState?.status === "pending_payment";
      if (executionSucceeded && (!execRes.blocks || execRes.blocks.length === 0)) {
        const message =
          `[GenericFlow] module.execute() returned a "successful" response with no blocks — ` +
          "the user will see a blank bubble. Build the response with buildConfirmedReceiptResponse/" +
          "buildPendingReservationResponse instead of returning raw booking data.";
        if (process.env.NODE_ENV === "production") {
          logger.error(message, { domain: manifest.domain });
        } else {
          throw new Error(message);
        }
      }
      return {
        ...execRes,
        domain: manifest.domain,
        step: pendingPayment ? "pending_payment" : (executionSucceeded ? "success" : "error"),
        isSuccess: executionSucceeded && !pendingPayment,
        flowState: {
          ...data,
          status: pendingPayment ? "pending_payment" : (executionSucceeded ? "confirmed" : "failed"),
          ...(execRes.flowState || {})
        },
      };
    }

    // Fallback: back to search form
    logger.warn(
      "[GenericFlow] Unhandled step — falling back to search form",
      { domain: manifest.domain, step: event.step, action: event.action }
    );
    return buildSearchFormResponse(manifest, data);
  }

  static resolveSearchQuery(
    manifest: FlowManifest,
    prefillData: Record<string, any>,
    rawMessage: string
  ): string {
    const fields = manifest.searchQueryFields ?? ["q"];
    for (const key of fields) {
      const val = prefillData[key];
      if (val && typeof val === "string" && val.trim()) return val.trim();
    }
    return rawMessage;
  }
}
