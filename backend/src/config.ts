import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

export const CONFIG = {
  PORT: process.env.PORT || 8030,
  // Angular's application builder emits the SPA into a browser/ subfolder.
  CLIENT_DIST: process.env.CLIENT_DIST || path.resolve(moduleDir, "../../frontend/dist/angular-app/browser"),
  OLLAMA_URL: process.env.OLLAMA_URL || "http://localhost:11434/api/chat",
  OLLAMA_MODEL: process.env.OLLAMA_MODEL || "qwen2.5:3b",
  OLLAMA_TIMEOUT_MS: parseInt(process.env.OLLAMA_TIMEOUT_MS || "300000", 10), 
  API_BASE_URL: process.env.API_BASE_URL || "https://api2.mv.staging.ndz.co.in",
  CLIENT_BASE_URL: process.env.CLIENT_BASE_URL || "https://mv.staging.ndz.co.in",
  AUTH_APP_NAME: process.env.MEDVIBES_APP_NAME || "MEDVIBES CUSTOMER WEBSITE",
};
