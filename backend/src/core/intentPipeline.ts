import { z } from "zod";
import { publicFetch, getSpecialitiesCached, getAllPharmaciesCached } from "../lib/medvibesApi.js";
import { logger } from "../lib/logger.js";
import { CONFIG } from "../config.js";
import { containsAny, stripRequestWords, parseRelativeDate, sanitizeExtractedParameters } from "../lib/utils.js";
import { findBestMatch } from "../lib/similarity.js";
import { applyLocationHeuristic } from "../lib/nluHeuristics.js";
import { ExtractedParameters } from "../types.js";
import { addTrace } from "../lib/traceContext.js";
import { restrictParametersToManifest } from "./manifestValidator.js";

async function getSpellingSuggestion(msg: string): Promise<string | null> {
  // Only suggest if the message is long enough to be a real query (not greetings/filler)
  if (msg.trim().split(" ").length > 4) return null; // multi-word casual phrases are not typos
  const specs = await getSpecialitiesCached();
  const specNames = specs.map((s) => s.name || "");
  const pharmacies = getAllPharmaciesCached().map(p => p.name);
  const match = findBestMatch(msg, [...specNames, ...pharmacies]);
  // Only suggest if the match is genuinely close (lowered to 0.45 for regional names)
  return match && match.score > 0.45 ? match.match : null;
}

export interface ResolvedIntent {
  domain: string;
  action: string;
  parameters: ExtractedParameters;
  reply: string | null;
  suggestion: string | null;
}

export interface IntentData {
  domain: string;
  action: string;
  parameters: ExtractedParameters;
}

export interface CorrectionRule {
  name: string;
  apply: (data: IntentData, msg: string, heuristicIntent: string | null, rawMessage: string) => IntentData;
}

const CORRECTION_RULES: CorrectionRule[] = [
  {
    name: "Pharmacy to Vaccine Rewrite",
    apply: (data, msg, _heuristicIntent, rawMessage) => {
      if (data.domain === "pharmacy" && containsAny(msg, ["vaccine", "vaccination", "shot", "dose", "jab"])) {
        data.domain = "vaccine";
        data.parameters.vaccineType = data.parameters.vaccineType || data.parameters.medicineName;
        logger.debug(`[Correction] Rewrote pharmacy → vaccine for: "${rawMessage}"`);
      }
      return data;
    }
  },
  {
    name: "Keyword Fallback",
    apply: (data, msg, heuristicIntent, _rawMessage) => {
      if (!data.domain || data.domain === "none") {
        if (heuristicIntent) {
          data.domain = heuristicIntent;
          data.action = "general";
          if (data.domain === "pharmacy") data.parameters.medicineName = data.parameters.medicineName || stripRequestWords(msg);
          else if (data.domain === "labtest") data.parameters.labTestName = data.parameters.labTestName || stripRequestWords(msg);
        }
      }
      return data;
    }
  }
];

import { getAllModules, findModuleByDomain, buildStage1SystemPrompt, buildStage2SystemPrompt, resolveHeuristicIntent } from "./moduleRegistry.js";

// Lazy singletons — computed once after initModules() has run at startup.
let _validIntents: Set<string> | null = null;
function getValidIntents(): Set<string> {
  if (!_validIntents) _validIntents = new Set(getAllModules().map(m => m.intent));
  return _validIntents;
}


const classificationSchema = z.object({
  domain: z
    .string()
    .toLowerCase()
    .transform((val) => val.replace("domain.", "").replace("intent.", ""))
    .refine((val) => getValidIntents().has(val))
    .catch("none"),
  action: z.string().toLowerCase().catch("general"),
});

const replySchema = z.object({
  reply: z.string().nullable().catch(null),
});

export function getReplyJsonSchema() {
  return {
    type: "object",
    properties: {
      reply: { type: ["string", "null"] }
    },
    required: ["reply"]
  };
}

export function getClassificationJsonSchema() {
  return {
    type: "object",
    properties: {
      domain: { type: "string" },
      action: { type: "string" }
    },
    required: ["domain", "action"]
  };
}

export interface UnderstandResponse {
  domain: string | null;
  action: string | null;
  parameters: ExtractedParameters | null;
  reply: string | null;
}

let isOllamaAlive = true;
let ollamaDownSince = 0;
const OLLAMA_RETRY_COOLDOWN_MS = 60_000;
let ollamaSuccessCount = 0;
let ollamaFailureCount = 0;

// Stage 1: Classifies the user's message into a domain and action.
export async function classifyIntent(message: string): Promise<{ domain: string; action: string }> {
  if (!isOllamaAlive) {
    if (Date.now() - ollamaDownSince < OLLAMA_RETRY_COOLDOWN_MS) {
      return fallbackClassify(message);
    }
    isOllamaAlive = true;
    logger.info("[intentPipeline] Retrying Ollama classification after cooldown");
  }

  try {
    const reqBody = {
      model: CONFIG.OLLAMA_MODEL,
      messages: [
        { role: "system", content: buildStage1SystemPrompt() },
        { role: "user", content: message },
      ],
      stream: false,
      format: getClassificationJsonSchema(),
      options: { temperature: 0.1, top_p: 0.9, num_predict: 1000, num_gpu: 0, think: false },
    };
    const response = await publicFetch(
      CONFIG.OLLAMA_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reqBody),
      },
      CONFIG.OLLAMA_TIMEOUT_MS,
    );

    const resJson = (await response.json()) as { message?: { content?: string } };
    const raw = (resJson.message?.content || "").trim();
    addTrace(raw);
    
    // Extract JSON block even if there is preamble
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    const cleaned = jsonMatch ? jsonMatch[0] : raw;
    
    let jsonObj = JSON.parse(cleaned);
    const parsed = classificationSchema.safeParse(jsonObj);
    if (parsed.success) {
      ollamaSuccessCount++;
      if ((ollamaSuccessCount + ollamaFailureCount) % 100 === 0) {
        logger.info("[Ollama Stats]", { success: ollamaSuccessCount, failures: ollamaFailureCount });
      }
      return parsed.data;
    }
    logger.error("[intentPipeline] Stage 1 Zod parse failed", { error: parsed.error });
    return fallbackClassify(message);
  } catch (error: any) {
    const errMsg = error.name === "AbortError" ? "The operation was aborted due to timeout" : error.message;
    logger.error("Ollama classification error", { error: errMsg });
    if (error.name === "AbortError" || error.cause || error.message.includes("fetch")) {
      isOllamaAlive = false;
      ollamaDownSince = Date.now();
    }
    ollamaFailureCount++;
    if ((ollamaSuccessCount + ollamaFailureCount) % 100 === 0) {
      logger.info("[Ollama Stats]", { success: ollamaSuccessCount, failures: ollamaFailureCount });
    }
    return fallbackClassify(message);
  }
}

export function fallbackClassify(message: string): { domain: string; action: string } {
  const text = message.toLowerCase().replace(/[^a-z0-9\s.]/g, " ");
  const heuristic = resolveHeuristicIntent(text);
  return { domain: heuristic || "none", action: "general" };
}

// the fallback parameter shape (null entries) built from every module's manifest.extraction.fields
let _emptyParamsShape: ExtractedParameters | null = null;
function getEmptyParams(): ExtractedParameters {
  if (!_emptyParamsShape) {
    const shape: ExtractedParameters = {};
    for (const mod of getAllModules()) {
      for (const field of mod.manifest?.extraction?.fields || []) {
        shape[field] = null;
      }
    }
    _emptyParamsShape = shape;
  }
  // Fresh copy — callers mutate the result.
  return { ..._emptyParamsShape };
}

// Fills gaps the LLM missed.
function applyModuleHeuristics(rawMessage: string, domain: string, existing?: ExtractedParameters | null): ExtractedParameters {
  let params: ExtractedParameters = { ...getEmptyParams(), ...(existing || {}) };

  params = applyLocationHeuristic(rawMessage, params);

  const heuristics = findModuleByDomain(domain)?.manifest?.nlu?.heuristics;
  if (heuristics) {
    try {
      params = heuristics(rawMessage, params) as ExtractedParameters;
    } catch (error: any) {
      logger.warn(`[NLU] Heuristics for domain "${domain}" threw: ${error.message}`);
    }
  }

  return params;
}

// resolves extracted entities via the module's manifest.nlu.normalize
async function normalizeDynamicEntities(rawMessage: string, domain: string, params: ExtractedParameters): Promise<ExtractedParameters> {
  const normalize = findModuleByDomain(domain)?.manifest?.nlu?.normalize;
  if (!normalize) return params;
  try {
    return (await normalize(rawMessage, params)) as ExtractedParameters;
  } catch (error: any) {
    logger.warn(`[NLU] Normalization for domain "${domain}" threw: ${error.message}`);
    return params;
  }
}

// Stage 2: Extracts parameters (e.g. dateStr, doctorName) based on the classified domain.
export async function extractDomainParameters(message: string, domain: string, activeModule: any): Promise<ExtractedParameters> {
  if (!activeModule.parameterSchema || !activeModule.parameterJsonSchema) {
    return getEmptyParams();
  }

  if (!isOllamaAlive) {
    return getEmptyParams();
  }

  const attempts: Array<{ temperature: number; numPredict: number; note: string }> = [
    { temperature: 0.1, numPredict: 1000, note: "first attempt" },
    { temperature: 0, numPredict: 1500, note: "retry (deterministic)" },
  ];

  for (const attempt of attempts) {
    try {
      const sysPrompt = buildStage2SystemPrompt(domain);
      logger.debug(`[Ollama Stage 2 (${attempt.note})] Sending prompt:\n` + sysPrompt);
      const reqBody = {
        model: CONFIG.OLLAMA_MODEL,
        messages: [
          { role: "system", content: sysPrompt },
          { role: "user", content: message },
        ],
        stream: false,
        format: activeModule.parameterJsonSchema,
        options: { temperature: attempt.temperature, top_p: 0.9, num_predict: attempt.numPredict, num_gpu: 0, think: false },
      };
      const response = await publicFetch(
        CONFIG.OLLAMA_URL,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(reqBody),
        },
        CONFIG.OLLAMA_TIMEOUT_MS,
      );

      const resJson = (await response.json()) as { message?: { content?: string } };
      const raw = (resJson.message?.content || "").trim();
      logger.debug(`[Ollama Stage 2 Raw Output (${attempt.note})]: ` + raw);
      addTrace(raw);

      // Extract JSON block even if there is preamble
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      const cleaned = jsonMatch ? jsonMatch[0] : raw;

      let jsonObj = JSON.parse(cleaned);

      // Unwrap if LLM wrapped it in {"output": {"parameters": ...}} or {"parameters": ...}
      if (jsonObj.output && jsonObj.output.parameters) {
        jsonObj = jsonObj.output.parameters;
      } else if (jsonObj.parameters) {
        jsonObj = jsonObj.parameters;
      }
      const parsed = activeModule.parameterSchema.safeParse(jsonObj);
      if (parsed.success) {
        return { ...getEmptyParams(), ...parsed.data } as ExtractedParameters;
      }
      logger.error("[intentPipeline] Stage 2 Zod parse failed", { attempt: attempt.note, error: parsed.error });
    } catch (error: any) {
      logger.error("Ollama extraction error", { attempt: attempt.note, error: error.message });
    }
  }

  logger.error("[intentPipeline] Stage 2 extraction failed", { domain, attempts: attempts.length });
  return getEmptyParams();
}

// Generates a chitchat reply using Ollama when intent is greeting or none.
export async function generateReply(message: string, _domain: string): Promise<string | null> {
  if (!isOllamaAlive) return null;

  try {
    const systemPrompt = `You are Medvibes AI Chatbot, a helpful, warm, and friendly healthcare assistant.
Answer the user's chitchat/greeting/none message politely, warmly, and concisely with relevant health & friendly emojis (like 🩺, ✨, 👋, 💊, 👨‍⚕️, 😊).
Keep your response under 2 sentences. DO NOT give medical advice.
Output a JSON object conforming to the schema.`;

    const reqBody = {
      model: CONFIG.OLLAMA_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: message },
      ],
      stream: false,
      format: getReplyJsonSchema(),
      options: { temperature: 0.5, top_p: 0.9, num_predict: 150, num_gpu: 0, think: false },
    };
    const response = await publicFetch(
      CONFIG.OLLAMA_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reqBody),
      },
      CONFIG.OLLAMA_TIMEOUT_MS,
    );

    const resJson = (await response.json()) as { message?: { content?: string } };
    const raw = (resJson.message?.content || "").trim();
    const cleaned = raw.replace(/^```json?\s*/i, "").replace(/\s*```$/i, "").trim();

    let jsonObj = JSON.parse(cleaned);
    const parsed = replySchema.safeParse(jsonObj);
    if (parsed.success) {
      addTrace(raw);
      return parsed.data.reply;
    }
    return null;
  } catch (error: any) {
    logger.error("Ollama reply generation error", { error: error.message });
    return null;
  }
}



const FAST_PATH_INTENTS = new Set([
  "greeting", "emergency", "bloodbank", "wallet",
  "history", "plans", "articles", "hospitals",
]);

/**
 * Matches a message against every module's declared quick-action phrases.
 * Built once, after the registry is populated.
 */
let _quickActionIndex: Map<string, string> | null = null;
function resolveQuickActionDomain(normalizedMessage: string): string | null {
  if (!_quickActionIndex) {
    _quickActionIndex = new Map();
    for (const mod of getAllModules()) {
      for (const phrase of mod.manifest?.nlu?.quickActionPhrases || []) {
        _quickActionIndex.set(phrase.trim().toLowerCase(), mod.intent);
      }
    }
  }
  return _quickActionIndex.get(normalizedMessage) ?? null;
}

/** Builds a ResolvedIntent for any fast path that skipped Ollama entirely —
 *  every such path shares the same "nothing came from the model" shape. */
function fastPathResult(domain: string, action: string, parameters: ExtractedParameters = getEmptyParams()): ResolvedIntent {
  return {
    domain,
    action,
    parameters,
    reply: null,
    suggestion: null,
  };
}

// Main NLU entrypoint: runs heuristic fast paths first, falls back to Ollama if needed.
export async function resolveIntent(rawMessage: string): Promise<ResolvedIntent> {
  const msg = rawMessage.toLowerCase().trim();

  // Fast path matching for explicit UI button clicks and keyword heuristics.
  // 1. Explicit UI Button Clicks
  const availabilityMatch = msg.match(/^check availability for (?:dr\.?\s*)?(.+)$/);
  if (availabilityMatch) {
    const doctorName = rawMessage.substring(rawMessage.toLowerCase().indexOf("for ") + 4).trim();
    logger.debug(`[FastPath] Button Click -> booking for ${doctorName}`);
    return fastPathResult("doctor", "book", { ...getEmptyParams(), doctorName });
  }

  // Quick action buttons. Each module declares the exact phrases its own
  // button sends via manifest.nlu.quickActionPhrases, so adding a module's
  // button never means editing this file.
  const quickActionDomain = resolveQuickActionDomain(msg);
  if (quickActionDomain) {
    logger.debug(`[FastPath] Quick action "${rawMessage}" → ${quickActionDomain} (Ollama skipped)`);
    return fastPathResult(quickActionDomain, "general");
  }

  // 2. Keyword Heuristics
  const heuristicIntent = resolveHeuristicIntent(msg);
  if (heuristicIntent && FAST_PATH_INTENTS.has(heuristicIntent)) {
    logger.debug(`[FastPath] "${rawMessage}" → ${heuristicIntent} (Ollama skipped)`);
    return fastPathResult(heuristicIntent, "general");
  }

  let domain = "none";
  let action = "general";
  let parameters = getEmptyParams();
  let reply: string | null = null;

  if (heuristicIntent) {
    logger.debug(`[FastPath] "${rawMessage}" → ${heuristicIntent} (Stage 1 Skipped)`);
    domain = heuristicIntent;
    // We default to "general" or "book" based on simple keywords if heuristic matched
    if (msg.includes("book") || msg.includes("appointment") || msg.includes("schedule")) {
      action = "book";
    }
  } else {
    // Stage 1: Classify intent domain & action
    const classification = await classifyIntent(rawMessage);
    domain = classification.domain || "none";
    action = classification.action || "general";
  }

  // Stage 2: Scoped entity extraction or reply generation
  const activeModule = getAllModules().find(m => m.intent === domain);
  if (activeModule?.parameterSchema && activeModule?.parameterJsonSchema) {
    parameters = await extractDomainParameters(rawMessage, domain, activeModule);
  } else if (["chitchat", "greeting", "none"].includes(domain)) {
    reply = await generateReply(rawMessage, domain);
  }

  // Heuristic parameter reinforcement (extracts specialties, Indian cities, doctor names, etc.)
  if (domain && domain !== "none" && domain !== "chitchat" && domain !== "greeting") {
    parameters = applyModuleHeuristics(rawMessage, domain, parameters);
    parameters = await normalizeDynamicEntities(rawMessage, domain, parameters);
  }

  // Clean up parameters and post-process with CorrectionRules

  // Sanitize parameter strings to strip any trailing LLM formatting artifacts
  if (parameters) {
    for (const key of Object.keys(parameters) as Array<keyof typeof parameters>) {
      const val = parameters[key];
      if (typeof val === "string") {
        parameters[key] = val.replace(/[\}\]\"\s]+$/, "").trim();
      }
    }
    parameters = sanitizeExtractedParameters(parameters);
  }

  // Resolve relative date expressions (e.g. "tomorrow", "today", "day after tomorrow")
  if (parameters) {
    const relative = parseRelativeDate(rawMessage);
    if (relative) {
      parameters.dateStr = relative;
      logger.info("[NLU] Resolved relative date", { dateStr: relative });
    }
  }

  // Run the CorrectionRule pipeline
  let intentData: IntentData = { domain, action, parameters };
  for (const rule of CORRECTION_RULES) {
    intentData = rule.apply(intentData, msg, heuristicIntent, rawMessage);
  }
  domain = intentData.domain;
  action = intentData.action;
  parameters = intentData.parameters;

  const manifestModule = findModuleByDomain(domain);
  if (manifestModule?.manifest) {
    parameters = restrictParametersToManifest(manifestModule.manifest, parameters);
  }

  const nonNullParams = parameters ? Object.fromEntries(Object.entries(parameters).filter(([_, v]) => v !== null && v !== undefined)) : {};
  logger.info("[NLU] Intent resolved", { domain, action, params: nonNullParams });

  domain = domain || "none";
  let suggestion = null;

  // If Ollama and heuristic both failed, try spelling suggestion lazily
  if (domain === "none") {
    suggestion = await getSpellingSuggestion(msg);
  }

  return {
    domain,
    action,
    parameters,
    reply,
    suggestion,
  };
}

// Ollama Keep-Alive to prevent the model from being unloaded from VRAM
let keepAliveTimer: NodeJS.Timeout | null = null;
export function startOllamaKeepAlive() {
  if (keepAliveTimer) clearInterval(keepAliveTimer);
  
  // Ping every 4 minutes (240,000 ms)
  keepAliveTimer = setInterval(async () => {
    try {
      const reqBody = {
        model: CONFIG.OLLAMA_MODEL,
        messages: [{ role: "user", content: "ping" }],
        stream: false,
        options: { num_predict: 1, num_gpu: 0, think: false },
      };
      await publicFetch(CONFIG.OLLAMA_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reqBody),
      }, 45000);
      logger.debug("[Ollama] Keep-alive ping successful");
    } catch (err: any) {
      logger.warn("[Ollama] Keep-alive ping failed", { error: err.message });
    }
  }, 4 * 60 * 1000);
  
  logger.info("[Ollama] Keep-alive initialized");
}
