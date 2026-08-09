import { resolveIntent, ResolvedIntent } from "./intentPipeline.js";
import { BotResponse, UserLocation, ActionPayload, FlowEventPayload } from "../types.js";
import { logger } from "../lib/logger.js";
import { getHandlersMap, findModuleByDomain } from "./moduleRegistry.js";
import { getUserSession, clearUserSession, UserSession } from "../lib/userSessionStore.js";
import { GenericFlow } from "./genericFlow.js";
import { reverseGeocodeLabel } from "../lib/location.js";
import { RELATIVE_PROXIMITY_PHRASES } from "../lib/utils.js";

function wantsNearby(raw: string): boolean {
  const lower = raw.toLowerCase();
  return RELATIVE_PROXIMITY_PHRASES.some((p) => lower.includes(p));
}

const SITE_PITCH =
  "I'm Medvibes AI, your healthcare assistant. I can help you find doctors, order medicines, schedule vaccines, book lab tests, and more.";

export interface PipelineContext {
  rawMessage: string;
  msg: string;
  payload: ActionPayload | undefined;
  sessionId: string;
  location?: UserLocation;
  rawLocation?: UserLocation;
  requestId?: string;
  userSession: UserSession | undefined;
  nluData?: ResolvedIntent;
}

function checkLocationGate(ctx: PipelineContext): BotResponse | undefined {
  if (wantsNearby(ctx.rawMessage) && (!ctx.rawLocation || (!ctx.rawLocation.lat && !ctx.rawLocation.lng))) {
    return {
      text: "📍 To find results near you, I need access to your location. Please **enable location access** in your browser and try again.",
      intent: "none",
    };
  }
}

function handleGlobalCommands(ctx: PipelineContext): BotResponse | undefined {
  if (/^logout\b/i.test(ctx.msg)) {
    clearUserSession(ctx.sessionId);
    return { text: "You've been logged out. Your session has been cleared.", intent: "none" };
  }
}

async function dispatchDomainRouting(ctx: PipelineContext): Promise<BotResponse> {
  const nluData = ctx.nluData!;
  const domain = nluData.domain;

  if (ctx.userSession && domain && domain !== "none" && domain !== "chitchat" && domain !== "greeting") {
    if (ctx.userSession.activeDomain && ctx.userSession.activeDomain !== domain) {
      logger.info("[DomainGuard] Session domain transition", {
        sessionId: ctx.sessionId,
        userId: ctx.userSession.userId,
        from: ctx.userSession.activeDomain,
        to: domain,
      });
    }
    ctx.userSession.activeDomain = domain;
  }

  // Manifest-based auto-dispatch for all manifest-driven modules
  const manifestMod = findModuleByDomain(domain);
  if (manifestMod?.manifest) {
    const prefillData = manifestMod.prefill?.(nluData.parameters) ?? {};
    // Domains flagged skipLocationAutofill (e.g. online-only teleconsultation)
    // don't get the user's GPS location injected into the search form unless
    // they explicitly supplied a location preference.
    if (!manifestMod.manifest.skipLocationAutofill && ctx.location && ctx.location.lat != null && ctx.location.lng != null && !prefillData.locationQuery) {
      const label = await reverseGeocodeLabel(ctx.location);
      if (label) prefillData.locationQuery = label;
      (prefillData as any).locationLat = ctx.location.lat;
      (prefillData as any).locationLng = ctx.location.lng;
    }
    const searchQuery = GenericFlow.resolveSearchQuery(manifestMod.manifest, prefillData, ctx.rawMessage);
    const flowEvent: FlowEventPayload = { type: "flow_event", domain: manifestMod.manifest.domain, step: "initial_search", action: "search", data: { q: searchQuery, ...prefillData } };
    return buildResponse(await GenericFlow.handle(manifestMod.manifest, flowEvent, manifestMod, ctx.userSession, ctx.location, ctx.rawMessage, ctx.sessionId));
  }

  // Chitchat / greeting / unknown
  if (domain === "none" || domain === "chitchat" || domain === "greeting") {
    let finalText = nluData.reply;
    if (!finalText) {
      if (domain === "greeting") {
        finalText = "Hey there! 👋 Welcome to Medvibes.";
      } else if (domain === "chitchat") {
        finalText = nluData.suggestion
          ? `Did you mean "${nluData.suggestion}"? If not, no worries!`
          : "I'm not quite sure what you meant!";
      } else {
        finalText = nluData.suggestion
          ? `Did you mean "${nluData.suggestion}"?`
          : "I didn't quite catch that.";
      }
    }
    if (domain === "greeting" || domain === "chitchat") {
      finalText = `${finalText} ${SITE_PITCH}`;
    }
    return { text: finalText, suggestion: nluData.suggestion, intent: domain };
  }

  // Simple handler-map modules (articles, hospitals, wallet, etc.)
  const handler = getHandlersMap()[domain];
  if (handler) {
    const botResponse = await handler(ctx.rawMessage, nluData.parameters, ctx.location, ctx.sessionId);
    return buildResponse({ ...botResponse, intent: domain });
  }

  return { text: "I can help with doctor appointments, medicines, vaccines, and lab tests.", intent: domain };
}

export async function processMessage(
  rawMessage: string,
  payload: ActionPayload | undefined,
  sessionId: string,
  location?: UserLocation,
  requestId?: string
): Promise<BotResponse> {
  const raw = rawMessage.replace(/[?>,.\s]+$/, "").trim();
  const msg = raw.toLowerCase().trim();

  const ctx: PipelineContext = {
    rawMessage: raw,
    msg,
    payload,
    sessionId,
    location,
    rawLocation: location,
    requestId,
    userSession: getUserSession(sessionId),
  };

  let res = checkLocationGate(ctx); if (res) return res;
  res = handleGlobalCommands(ctx); if (res) return res;

  // Handle flow_event payloads — all interactive block actions
  if (payload?.type === "flow_event") {
    const flowEvent = payload as FlowEventPayload;

    // Manifest-based auto-dispatch for all manifest-driven modules
    const manifestModule = findModuleByDomain(flowEvent.domain);
    if (manifestModule?.manifest) {
      return buildResponse(await GenericFlow.handle(manifestModule.manifest, flowEvent, manifestModule, ctx.userSession, ctx.location, ctx.rawMessage, ctx.sessionId));
    }

    // Unknown flow domain — fall through to NLU
  }

  ctx.nluData = await resolveIntent(raw);

  logger.info("[NLU] Resolved", {
    sessionId: ctx.sessionId,
    userId: ctx.userSession?.userId,
    domain: ctx.nluData.domain,
    action: ctx.nluData.action,
  });

  return await dispatchDomainRouting(ctx);
}

function buildResponse(base: BotResponse): BotResponse {
  if (process.env.DEBUG_LLM !== "true") return base;
  return { ...base, rawLlm: { intent: base.intent || null, parameters: null, reply: null } };
}
