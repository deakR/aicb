import "dotenv/config";
import express, { Request, Response } from "express";
import cors from "cors";
import { z } from "zod";
import { randomUUID } from "crypto";
import { logger } from "./lib/logger.js";
import { processMessage } from "./core/processMessage.js";
import { UserLocation } from "./types.js";
import { getSpecialitiesCached, getAllPharmacies, getAllDoctors, clearAllCaches, authenticateUser, searchDoctors, getTimeSlotsForDoctor, searchMedicines, searchVaccinations, getFamilyMembers, searchLabCompanies, getLabTestsForCompany } from "./lib/medvibesApi.js";
import { initModules, getAllModules } from "./core/moduleRegistry.js";
import { CONFIG } from "./config.js";
import { saveUserSession, getUserSession, clearUserSession, getAndClearGuestPendingIntent } from "./lib/userSessionStore.js";
import { traceStorage } from "./lib/traceContext.js";
import { runWithLogContext, getLogContext, setLogContext } from "./lib/logContext.js";
import { searchLocations, reverseGeocodeLabel } from "./lib/location.js";

const app = express();
const isProduction = process.env.NODE_ENV === "production";
const configuredOrigin = process.env.CORS_ORIGIN;
app.use(cors({
  origin: configuredOrigin || (isProduction ? CONFIG.CLIENT_BASE_URL : true),
  credentials: true,
}));
app.use(express.json({ limit: "64kb" }));

// Serve the built Angular widget so the service runs as one process. Falls
// through for /api, /bot and /search, which are handled by the routes below.
app.use(express.static(CONFIG.CLIENT_DIST));

// Lightweight request metrics. Do not log query strings or request bodies.
// Each request gets its own correlation context (requestId/sessionId), which
// every logger.* call inside this request inherits automatically.
app.use((req, res, next) => {
  const startedAt = Date.now();
  const requestId = randomUUID().slice(0, 8);
  const sessionId = (req.headers["x-session-id"] as string) || (req.query.sessionId as string) || "anonymous";
  res.setHeader("X-Request-ID", requestId);
  res.once("finish", () => {
    logger.info("[HTTP]", {
      requestId,
      sessionId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Date.now() - startedAt,
    });
  });
  runWithLogContext({ requestId, sessionId }, next);
});

// don't add a dev auto-login middleware here, it bypassed every auth gate before. use /api/login


process.on("unhandledRejection", (reason) => logger.error("Unhandled rejection:", reason));
process.on("uncaughtException", (err) => logger.error("Uncaught exception:", err));

const locationSchema = z.object({
  lat: z.coerce.number().optional(),
  lng: z.coerce.number().optional(),
});

function parseLocation(lat: unknown, lng: unknown): UserLocation | undefined {
  const parsed = locationSchema.safeParse({ lat, lng });
  if (parsed.success && parsed.data.lat !== undefined && parsed.data.lng !== undefined &&
      parsed.data.lat >= -90 && parsed.data.lat <= 90 && parsed.data.lng >= -180 && parsed.data.lng <= 180) {
    return { lat: parsed.data.lat, lng: parsed.data.lng };
  }
  return undefined;
}

// this is the main chat endpoint that routes messages through the flow engine
app.all("/bot", async (req: Request, res: Response) => {
  const trace: string[] = [];
  return traceStorage.run(trace, async () => {
    try {
      let payload = req.body?.payload;
      if (!payload && req.query.payload) {
        try {
          payload = JSON.parse(req.query.payload as string);
        } catch {}
      }

      const rawMessage = req.body?.message ?? req.query.message ?? "";
      if (typeof rawMessage !== "string" || (rawMessage.trim() === "" && !payload)) {
        return res.status(400).json({ text: "Please provide a valid message." });
      }
      const message = rawMessage;
      const sessionId = (req.headers["x-session-id"] as string) || (req.query.sessionId as string) || "anonymous";

      const { requestId } = getLogContext();
      logger.info("[Bot] Chat message received", { sessionId, requestId });

      let parsedLocation: UserLocation | undefined;
      const loc = req.body?.location;
      const lat = loc?.lat ?? req.query.lat;
      const lng = loc?.lng ?? req.query.lng;
      if (lat !== undefined && lat !== null && lat !== "" && lng !== undefined && lng !== null && lng !== "") {
        parsedLocation = parseLocation(Number(lat), Number(lng));
      }
      
      const response = await processMessage(message, payload, sessionId, parsedLocation, requestId);
      const exposeTrace = process.env.DEBUG_LLM === "true" && !isProduction;
      return res.json(exposeTrace ? { ...response, trace } : response);
    } catch (err: any) {
      logger.error("Bot error:", err);
      return res.status(500).json(process.env.DEBUG_LLM === "true"
        ? { text: "An error occurred. Please try again.", trace }
        : { text: "An error occurred. Please try again." });
    }
  });
});

const ADMIN_SECRET = process.env.ADMIN_SECRET || (isProduction ? "" : "medvibes-admin");

// this clears and re-warms the API caches, requires the admin secret key
app.get("/admin/cache/clear", (req: Request, res: Response) => {
  if (!ADMIN_SECRET || req.query.key !== ADMIN_SECRET) {
    return res.status(401).json({ error: "Unauthorized. Provide the correct ?key= query parameter." });
  }
  clearAllCaches();
  getSpecialitiesCached().catch(() => {});
  getAllPharmacies().catch(() => {});
  setTimeout(() => getAllDoctors().catch(() => {}), 4000);
  logger.info("[Admin] Cache cleared and re-warming", { target: "all" });
  return res.json({ success: true, message: "All caches cleared. Re-warming in background." });
});

// used to build the quick-action buttons
app.get("/api/modules", (_req: Request, res: Response) => {
  const modules = getAllModules()
    .filter((mod) => mod.manifest?.ui?.quickActionLabel)
    .map((mod) => ({
      domain: mod.manifest!.domain,
      label: mod.manifest!.ui!.quickActionLabel,
      icon: mod.manifest!.ui!.icon || "",
      title: mod.manifest!.ui!.title,
      // Sample phrasing for the help panel. Deliberately not `query`, which the
      // quick-action buttons treat as "send this message immediately".
      example: mod.manifest!.ui!.exampleQuery || mod.examples?.[0]?.input,
    }));
  return res.json({ results: modules });
});

app.get("/health", (_req: Request, res: Response) => res.json({ ok: true }));
app.get("/ready", (_req: Request, res: Response) => res.json({ ok: true, modulesInitialized: true }));

app.get("/search/locations", async (req: Request, res: Response) => {
  const q = typeof req.query.q === "string" ? req.query.q : "";
  if (q.trim().length < 3) return res.json({ results: [] });
  return res.json({ results: await searchLocations(q) });
});

// this converts lat/lng back into a readable location label
app.get("/search/locations/reverse", async (req: Request, res: Response) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ error: "Valid latitude and longitude are required." });
  }
  return res.json({ result: { label: await reverseGeocodeLabel({ lat, lng }), lat, lng } });
});

app.post("/api/login", async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "Please provide email and password." });
    }
    const { token, userId, customerId, partnerId, name } = await authenticateUser(email, password);
    const sessionId = (req.headers["x-session-id"] as string) || "anonymous";
    
    saveUserSession(sessionId, { token, userId, customerId, partnerId, name, loggedInAt: Date.now() });
    setLogContext({ userId, sessionId });

    // Check if the user had a pending booking intent before logging in
    const pendingIntent = getAndClearGuestPendingIntent(sessionId);

    return res.json({
      success: true,
      user: { name, email, userId },
      pendingMessage: pendingIntent ?? null,   // Frontend uses this to auto-fire the message
    });
  } catch (err: any) {
    logger.warn("[API Login] Failed", { reason: err.message, sessionId: (req.headers["x-session-id"] as string) || "anonymous" });
    return res.status(401).json({ error: err.message || "Invalid credentials." });
  }
});

app.post("/api/logout", async (req: Request, res: Response) => {
  const sessionId = (req.headers["x-session-id"] as string) || "anonymous";
  clearUserSession(sessionId);
  return res.json({ success: true });
});

// The frontend restores the signed-in user from storage, which outlives the
// server's in-memory session. It calls this on startup to find out whether the
// session is still real, so the header cannot claim a login the backend lost.
app.get("/api/session", async (req: Request, res: Response) => {
  const sessionId = (req.headers["x-session-id"] as string) || "anonymous";
  const session = getUserSession(sessionId);
  if (!session) {
    return res.status(401).json({ authenticated: false });
  }
  return res.json({
    authenticated: true,
    user: { name: session.name, userId: session.userId },
  });
});

// Called on page refresh. Flow state itself lives client-side and is echoed
// back per turn, so the only thing to reset here is activeDomain — otherwise a
// reload looks to the domain guard like the user switched domains mid-booking.
app.post("/api/clear-flow", async (req: Request, res: Response) => {
  const sessionId = (req.headers["x-session-id"] as string) || "anonymous";
  const session = getUserSession(sessionId);
  if (session?.activeDomain) {
    session.activeDomain = undefined;
    saveUserSession(sessionId, session);
    logger.info("[UserSession] Cleared active domain on refresh", { sessionId });
  }
  return res.json({ success: true });
});

app.get("/search/lab-companies", async (req: Request, res: Response) => {
  try {
    const q = (req.query.q as string) || "";
    const companies = await searchLabCompanies(q);
    return res.json({ results: companies.slice(0, 8) });
  } catch (err: any) {
    logger.error("[/search/lab-companies] failed", { error: err.message });
    return res.status(500).json({ results: [] });
  }
});

app.get("/search/lab-tests/:companyId", async (req: Request, res: Response) => {
  try {
    const companyId = parseInt(req.params.companyId as string);
    if (!companyId) return res.status(400).json({ results: [] });
    const tests = await getLabTestsForCompany(companyId);
    return res.json({ results: tests.slice(0, 40) });
  } catch (err: any) {
    logger.error("[/search/lab-tests] failed", { error: err.message });
    return res.status(500).json({ results: [] });
  }
});

app.get("/search/specialities", async (_req: Request, res: Response) => {
  try {
    const items = await getSpecialitiesCached();
    const specs = Array.from(new Set(items.map(s => s.name || s.departmentName).filter(Boolean)));
    return res.json({ results: specs.sort() });
  } catch (err: any) {
    logger.error("[/search/specialities] failed", { error: err.message });
    return res.status(500).json({ results: [] });
  }
});

app.get("/search/hospitals", async (req: Request, res: Response) => {
  try {
    const speciality = (req.query.speciality as string) || undefined;
    const doctors = await getAllDoctors();
    const filtered = speciality 
      ? doctors.filter(d => d.speciality?.toLowerCase() === speciality.toLowerCase())
      : doctors;
    const hospitals = Array.from(new Set(filtered.map(d => d.hospital).filter(Boolean)));
    return res.json({ results: hospitals.sort() });
  } catch (err: any) {
    logger.error("[/search/hospitals] failed", { error: err.message });
    return res.status(500).json({ results: [] });
  }
});

app.get("/search/doctors", async (req: Request, res: Response) => {
  try {
    const q = (req.query.q as string) || "";
    const speciality = (req.query.speciality as string) || undefined;
    const hospitalName = (req.query.hospitalName as string) || undefined;
    const doctors = await searchDoctors({ searchText: q || undefined, speciality, hospitalName });
    return res.json({ results: doctors.slice(0, 8) });
  } catch (err: any) {
    logger.error("[/search/doctors] failed", { error: err.message });
    return res.status(500).json({ results: [] });
  }
});

app.get("/search/slots/:doctorId/:date", async (req: Request, res: Response) => {
  try {
    const doctorId = parseInt(req.params.doctorId as string);
    const date = req.params.date as string;
    const rawHospId = req.query.hospitalId as string;
    const hospitalId = rawHospId ? parseInt(rawHospId) : undefined;
    const rawConsultationType = req.query.consultationType as string;
    const isTeleConsultation = req.query.isTeleConsultation === 'true' || rawConsultationType === 'video';
    const vaccinationId = req.query.vaccinationId ? parseInt(req.query.vaccinationId as string) : undefined;
    const companyId = req.query.companyId ? parseInt(req.query.companyId as string) : undefined;
    const isVaccinationSlot = req.query.isVaccinationSlot === 'true';
    if (!doctorId || !date) return res.status(400).json({ results: [] });
    
    const sessionId = (req.headers["x-session-id"] as string) || "anonymous";
    const session = getUserSession(sessionId);
    if (!session?.token) {
      return res.status(401).json({ results: [], error: "Please log in to view available slots." });
    }

    const slots = await getTimeSlotsForDoctor(doctorId, session.token, date, hospitalId, isTeleConsultation, vaccinationId, isVaccinationSlot, companyId);
    return res.json({ results: slots });
  } catch (err: any) {
    logger.error("[/search/slots] failed", { error: err.message });
    return res.status(500).json({ results: [] });
  }
});

app.get("/search/medicines", async (req: Request, res: Response) => {
  try {
    const q = (req.query.q as string) || "";
    if (!q || q.length < 2) return res.json({ results: [] });
    const results = await searchMedicines(q);
    return res.json({ results: results.slice(0, 8) });
  } catch (err: any) {
    logger.error("[/search/medicines] failed", { error: err.message });
    return res.status(500).json({ results: [] });
  }
});

app.get("/search/vaccines", async (req: Request, res: Response) => {
  try {
    const q = (req.query.q as string) || "";
    const results = await searchVaccinations(q);
    return res.json({ results: results.slice(0, 8) });
  } catch (err: any) {
    logger.error("[/search/vaccines] failed", { error: err.message });
    return res.status(500).json({ results: [] });
  }
});

app.get("/search/family-members", async (req: Request, res: Response) => {
  try {
    const sessionId = (req.headers["x-session-id"] as string) || (req.query.sessionId as string) || "anonymous";
    const session = getUserSession(sessionId);
    if (!session || !session.token) {
      return res.status(401).json({ results: [] });
    }
    const familyMembers = await getFamilyMembers(session.token, session.customerId || 0);
    return res.json({ results: familyMembers });
  } catch (err: any) {
    logger.error("[/search/family-members] failed", { error: err.message });
    return res.status(500).json({ results: [] });
  }
});

await initModules();

app.listen(CONFIG.PORT, () => {
  logger.info("Server started", {
    env: isProduction ? "production" : "development",
    port: CONFIG.PORT,
    nodeEnv: process.env.NODE_ENV || "development",
  });

  // Warm up caches sequentially to prevent hammering the API on boot
  (async () => {
    const startTime = Date.now();
    logger.info("[Boot] Cache warm-up started");
    try {
      await getSpecialitiesCached();
      await new Promise(resolve => setTimeout(resolve, 2000));
      await getAllPharmacies();
      await new Promise(resolve => setTimeout(resolve, 2000));
      await getAllDoctors();
      await new Promise(resolve => setTimeout(resolve, 2000));
      await searchVaccinations("");
      const duration = ((Date.now() - startTime) / 1000).toFixed(1);
      logger.info("[Boot] Cache warm-up complete", { durationSec: Number(duration) });
    } catch (err: any) {
      logger.warn("[Boot] Cache warm-up finished with warnings", { error: err.message });
    }
  })();
  
  import("./core/intentPipeline.js").then((mod) => {
    mod.startOllamaKeepAlive();
  }).catch((err) => {
    logger.error("[Boot] Failed to start Ollama keep-alive", { error: err.message });
  });
});
