import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { getLogContext } from "./logContext.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Log level configuration
// Set LOG_LEVEL env var to control verbosity:
//   debug → everything (noisy internal traces)
//   info  → normal operation events (default in dev)
//   warn  → warnings + errors only (recommended for production)
//   error → errors only (silent in most cases)
const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
type LogLevel = keyof typeof LEVELS;

const isProduction = process.env.NODE_ENV === "production";
const configuredLevel = (process.env.LOG_LEVEL?.toLowerCase() ?? "info") as LogLevel;
const minLevel: number = LEVELS[configuredLevel] ?? LEVELS.info;
const fileLevelName = (process.env.LOG_FILE_LEVEL?.toLowerCase() ?? configuredLevel) as LogLevel;
const fileMinLevel: number = LEVELS[fileLevelName] ?? minLevel;

// LOG_FORMAT=json emits one JSON object per line, ready for Loki/Datadog/ELK.
// Anything else (or unset) keeps the human-readable text format for the console.
const logFormat = (process.env.LOG_FORMAT?.toLowerCase() ?? (isProduction ? "json" : "text")) as "json" | "text";

const logDir = path.join(__dirname, "../../logs");
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

const SERVICE = "aicb-backend";
const HOSTNAME = os.hostname();

function getLogFileName(): string {
  const date = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
  return path.join(logDir, `chatbot-${date}.log`);
}

function redactText(value: string): string {
  return value
    .replace(/(authorization\s*[:=]\s*bearer\s+)[^\s,]+/gi, "$1[REDACTED]")
    .replace(/((?:password|token|id_token|access_token|refresh_token|secret)\s*[:=]\s*)[^,\s}]+/gi, "$1[REDACTED]")
    .replace(/([\w.+-]+)@([\w-]+\.[\w.-]+)/g, "[REDACTED_EMAIL]")
    .replace(/\b\d{10,16}\b/g, "[REDACTED_NUMBER]");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Error);
}

function safeSerialize(value: unknown): unknown {
  if (value instanceof Error) {
    return { message: redactText(value.message), stack: redactText(value.stack || "") };
  }
  if (typeof value === "string") return redactText(value);
  if (typeof value === "bigint") return `${value.toString()}n`;
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = safeSerialize(v);
    return out;
  }
  if (Array.isArray(value)) return value.map(safeSerialize);
  return value;
}

interface LogRecord {
  time: string;
  level: string;
  msg: string;
  [key: string]: unknown;
}

// First arg is the message, remaining args are structured fields (objects) or
// trailing details (strings/errors) appended to the message. Request context
// (requestId/sessionId/userId) is merged in automatically when present.
function buildRecord(level: LogLevel, args: unknown[]): LogRecord {
  const record: LogRecord = {
    time: new Date().toISOString(),
    level: level.toUpperCase(),
    msg: "",
  };

  const [message, ...rest] = args;
  record.msg = typeof message === "string" ? message : String(message ?? "");

  for (const arg of rest) {
    if (arg instanceof Error) {
      record.err = safeSerialize(arg);
    } else if (isPlainObject(arg)) {
      Object.assign(record, safeSerialize(arg));
    } else if (arg !== undefined && arg !== null) {
      record.msg = `${record.msg} ${safeSerialize(arg)}`;
    }
  }

  const ctx = getLogContext();
  if (ctx.requestId) record.requestId = ctx.requestId;
  if (ctx.sessionId) record.sessionId = ctx.sessionId;
  if (ctx.userId) record.userId = ctx.userId;
  if (ctx.path) record.path = ctx.path;
  if (ctx.method) record.method = ctx.method;

  return record;
}

function formatMessage(level: LogLevel, args: unknown[]): string {
  const record = buildRecord(level, args);
  if (logFormat === "json") {
    return JSON.stringify({ ...record, service: SERVICE, hostname: HOSTNAME, pid: process.pid }) + "\n";
  }
  const { time, level: lvl, msg, ...fields } = record;
  const fieldStr = Object.keys(fields).length ? " " + JSON.stringify(fields) : "";
  return `[${time}] [${lvl}] ${msg}${fieldStr}\n`;
}

let fileWriteQueue = Promise.resolve();

function writeLog(level: LogLevel, args: unknown[]): void {
  const consoleEnabled = LEVELS[level] >= minLevel;
  const fileEnabled = LEVELS[level] >= fileMinLevel;
  if (!consoleEnabled && !fileEnabled) return;

  const message = formatMessage(level, args);

  if (consoleEnabled && level === "error") {
    console.error(message.trim());
  } else if (consoleEnabled) {
    console.log(message.trim());
  }

  if (fileEnabled) {
    // Queue asynchronous writes so logging does not block API requests.
    fileWriteQueue = fileWriteQueue
      .then(() => fs.promises.appendFile(getLogFileName(), message))
      .catch(() => {
        // Logging must never crash or block the application.
      });
  }
}

export const logger = {
  debug: (...args: unknown[]): void => writeLog("debug", args),
  info:  (...args: unknown[]): void => writeLog("info",  args),
  warn:  (...args: unknown[]): void => writeLog("warn",  args),
  error: (...args: unknown[]): void => writeLog("error", args),
};
