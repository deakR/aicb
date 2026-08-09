import { BotModule, HandlerFunction } from "../types.js";
import { containsAny } from "../lib/utils.js";
import { logger } from "../lib/logger.js";
import { readdirSync } from "fs";
import { fileURLToPath, pathToFileURL } from "url";
import { join, dirname } from "path";
import { validateFlowManifest, validateManifestExtractionContract } from "./manifestValidator.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let _modules: BotModule[] = [];
let _initialized = false;

function isBotModule(val: unknown): val is BotModule {
  return (
    val !== null &&
    typeof val === "object" &&
    typeof (val as any).intent === "string" &&
    Array.isArray((val as any).examples)
  );
}

export async function initModules(): Promise<void> {
  if (_initialized) return;

  const modulesDir = join(__dirname, "..", "modules");

  const folders = readdirSync(modulesDir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    // These folders are scaffolding or legacy/fabricated flows. Keep the
    // source available for reference, but never expose them as live intents.
    .filter(d => d.name !== "_template")
    .map(d => d.name)
    .sort(); // alphabetical order for deterministic system prompt output

  const discovered: BotModule[] = [];

  for (const folder of folders) {
    const indexUrl = pathToFileURL(join(modulesDir, folder, "index.js")).href;
    try {
      const mod = await import(indexUrl);
      for (const key of Object.keys(mod)) {
        if (isBotModule(mod[key])) {
          const botModule = mod[key] as BotModule;
          if (botModule.manifest) {
            validateFlowManifest(botModule.manifest);
            validateManifestExtractionContract(botModule.manifest, botModule.parameterJsonSchema);
          }
          discovered.push(botModule);
          logger.debug(`[Registry] ✓ modules/${folder} → intent "${(mod[key] as BotModule).intent}" (${key})`);
        }
      }
    } catch (err: any) {
      logger.warn(`[Registry] Skipped modules/${folder}: ${err.message}`);
    }
  }

  // Cross-module conformance: two manifests claiming the same domain (or a
  // domain colliding with another's alias) would make GenericFlow's dispatch
  // non-deterministic — fail fast at startup instead of at request time.
  const seenDomains = new Map<string, string>(); // domain -> owning module intent
  for (const mod of discovered) {
    if (!mod.manifest) continue;
    const domains = [mod.manifest.domain, ...(mod.manifest.domainAliases || [])];
    for (const domain of domains) {
      const owner = seenDomains.get(domain);
      if (owner && owner !== mod.intent) {
        throw new Error(
          `[Registry] Domain "${domain}" is claimed by both "${owner}" and "${mod.intent}". ` +
          "Each manifest's domain and domainAliases must be globally unique."
        );
      }
      seenDomains.set(domain, mod.intent);
    }
  }

  _modules = discovered;
  _initialized = true;
  logger.info(`[Registry] ${_modules.length} modules loaded from ${folders.length} folders.`);
}

// initModules() must have been called first.
export function getAllModules(): BotModule[] {
  if (!_initialized) {
    throw new Error("[Registry] Modules not initialized. Call `await initModules()` in bot.ts before serving requests.");
  }
  return _modules;
}

export function findModuleByDomain(domain: string | undefined | null): BotModule | undefined {
  if (!domain) return undefined;
  return getAllModules().find(
    (mod) =>
      mod.manifest &&
      (mod.intent === domain ||
        mod.manifest.domain === domain ||
        mod.manifest.domainAliases?.includes(domain))
  );
}

let _cachedStage1BasePrompt: string | null = null;
let _cachedStage1Timestamp: number = 0;
const _cachedStage2BasePrompts: Record<string, string> = {};

export function buildStage1SystemPrompt(): string {
  const now = Date.now();
  if (!_cachedStage1BasePrompt || (now - _cachedStage1Timestamp > 5 * 60 * 1000)) {
    const allMods = getAllModules();
    const domainDescriptions = allMods.map(m => `- ${m.intent.padEnd(15)} -> ${m.description}`).join("\n");
    
    const examples = allMods.flatMap(m => 
      m.examples.map(e => {
        const domainVal = e.output.intent || m.intent;
        let actionVal = (e.output as any).action;
        if (!actionVal) {
          const inputLower = e.input.toLowerCase();
          if (domainVal === "chitchat" || domainVal === "greeting" || domainVal === "none") {
            actionVal = "general";
          } else if (inputLower.includes("book") || inputLower.includes("schedule") || inputLower.includes("appointment")) {
            actionVal = "book";
          } else if (inputLower.includes("buy") || inputLower.includes("order") || inputLower.includes("purchase")) {
            actionVal = "order";
          } else if (inputLower.includes("cancel")) {
            actionVal = "cancel";
          } else {
            actionVal = "search";
          }
        }
        const out = {
          domain: domainVal,
          action: actionVal
        };
        return `{"input":"${e.input}","output":${JSON.stringify(out)}}`;
      })
    ).join("\n");

    _cachedStage1BasePrompt = `You are a strict intent classifier for Medvibes, a healthcare app.
Your ONLY job is to classify the user's message into a domain and an action.
Pick EXACTLY one domain and one action from the lists below.

Output ONLY a raw JSON object — no markdown, no explanation.

JSON format:
{"domain":"<domain>","action":"<action>"}

DOMAINS (pick exactly one):
${domainDescriptions}

ACTIONS (pick exactly one):
- search
- book
- order
- cancel
- general

EXAMPLES:
${examples}
`;
    _cachedStage1Timestamp = now;
  }

  return _cachedStage1BasePrompt!;
}

export function buildStage2SystemPrompt(domain: string): string {
  if (!_cachedStage2BasePrompts[domain]) {
    const activeModule = getAllModules().find(m => m.intent === domain);
    if (!activeModule) return "";

    const rules = activeModule.manifest?.extraction?.rules || activeModule.rules || [];
    const allowedFields = activeModule.manifest?.extraction?.fields || [];
    
    const examples = activeModule.examples
      .map(e => {
        const cleanParams: any = {};
        if (e.output.parameters) {
          for (const [k, v] of Object.entries(e.output.parameters)) {
            if (v !== null && v !== undefined) {
              cleanParams[k] = v;
            }
          }
        }
        const out = {
          parameters: Object.keys(cleanParams).length > 0 ? cleanParams : null
        };
        return `{"input":"${e.input}","output":${JSON.stringify(out)}}`;
      })
      .join("\n");

    _cachedStage2BasePrompts[domain] = `You are a parameter extractor for Medvibes, a healthcare app.
Your ONLY job is to extract parameters from the user's message for the domain: "${domain}".
Only extract parameters that are explicitly present in the message. Do not make up values.

Output ONLY a raw JSON object — no markdown, no explanation.

CRITICAL EXTRACTION RULES:
${rules.map(r => "- " + r).join("\n")}
- Allowed fields for this module: ${allowedFields.join(", ") || "none"}
- Do not emit any field outside the allowed field list.
- NEVER extract relative proximity expressions (e.g. "near me", "nearby", "closest", "around me", "close to me") into locationQuery or hospitalName. Leave locationQuery as null when only relative proximity phrases are present.
- Extract locationQuery ONLY if an explicit city, town, or district name (e.g. "Kozhikode", "Kochi", "Bangalore") is stated.
- Do not make up parameter values.

EXAMPLES:
${examples}
`;
  }

  return _cachedStage2BasePrompts[domain];
}


export function getHandlersMap(): Record<string, HandlerFunction> {
  const map: Record<string, HandlerFunction> = {};
  for (const mod of getAllModules()) {
    if (mod.handler) map[mod.intent] = mod.handler;
  }
  return map;
}

export function resolveHeuristicIntent(message: string): string | null {
  const msg = message.toLowerCase().trim();

  // Modules are checked highest-priority first. Without this the winner would
  // depend on alphabetical folder order, which silently changes as modules are
  // added — e.g. teleconsultation must outrank doctor, because "video
  // consultation with a doctor" contains the generic "doctor" keyword too.
  const ranked = [...getAllModules()].sort(
    (a, b) => (b.manifest?.nlu?.keywordPriority ?? 0) - (a.manifest?.nlu?.keywordPriority ?? 0)
  );

  for (const mod of ranked) {
    const kw = mod.keywordsFn ? mod.keywordsFn() : mod.keywords;
    if (kw && kw.length > 0 && containsAny(msg, kw)) return mod.intent;
  }
  return null;
}
