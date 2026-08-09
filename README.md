# Medvibes AI Chatbot

A conversational booking assistant for the Medvibes healthcare platform. Users
book doctor appointments, video consultations, lab tests, vaccinations and
medicine orders in natural language; the bot resolves intent locally, collects
the missing details through inline forms, and completes the booking against the
Medvibes API.

Intent classification and parameter extraction run on a **local Ollama model** —
no user message is sent to a third-party LLM provider.

---

## Contents

- [Architecture](#architecture)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Project layout](#project-layout)
- [How a booking flows](#how-a-booking-flows)
- [Adding a module](#adding-a-module)
- [HTTP API](#http-api)

---

## Architecture

```
┌────────────────────┐         ┌──────────────────────┐        ┌─────────────────┐
│  Angular 22 SPA    │  /bot   │  Express 5 backend   │        │  Ollama         │
│  chat + block UI   │────────▶│  intent → flow → API │───────▶│  qwen2.5:1.5b   │
└────────────────────┘         └──────────┬───────────┘        └─────────────────┘
                                          │
                                          ▼
                               ┌──────────────────────┐
                               │  Medvibes API        │
                               │  (staging / prod)    │
                               └──────────────────────┘
```

The backend is **manifest-driven**. Each bookable domain is a folder under
`backend/src/modules/` containing two files:

| File | Responsibility |
| --- | --- |
| `manifest.ts` | Declarative config — form fields, labels, summary rows, auth rules, NLU hints |
| `index.ts` | The three imperative hooks — `search()`, `execute()`, `checkPayment()` |

A single engine, `core/genericFlow.ts`, reads the manifest and drives every step
of the conversation. There is no per-domain flow class, no per-domain routing,
and no per-domain UI code. The frontend renders whatever blocks the backend
sends, so a new module ships without touching Angular.

**Key modules**

| Path | Role |
| --- | --- |
| `core/genericFlow.ts` | Step machine: search form → results → details → confirm → execute |
| `core/intentPipeline.ts` | Two-stage NLU — stage 1 classifies domain, stage 2 extracts parameters |
| `core/moduleRegistry.ts` | Auto-discovers `modules/*/index.js` at boot, validates manifests, builds LLM prompts |
| `core/manifestValidator.ts` | Fails startup on a malformed manifest rather than at request time |
| `core/manifestSchema.ts` | Derives the zod + JSON schemas handed to the LLM from `manifest.extraction` |
| `lib/api/` | Medvibes API client, split per domain (`doctors`, `labs`, `pharmacy`, `vaccines`, `customer`) |

---

## Quick start

Follow the five steps in order. There is no service account or API key to
obtain — every booking API call runs as whichever customer is logged in through
the chat widget, and all other settings default to Medvibes staging.

### 1. Install Node.js

The Angular 22 toolchain pins its supported runtimes, so an older Node will fail
at install time rather than at runtime. You need **Node `^22.22.3`, `^24.15.0`,
or `>=26`** — Node 20 will not work.

<details>
<summary><b>Windows</b></summary>

```powershell
winget install OpenJS.NodeJS.LTS
```

Or download the LTS installer from [nodejs.org](https://nodejs.org). Reopen your
terminal afterwards so `node` lands on `PATH`.
</details>

<details>
<summary><b>Linux</b></summary>

Distro packages are usually too old. Use [nvm](https://github.com/nvm-sh/nvm):

```bash
curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
```

```bash
nvm install 22 && nvm use 22
```
</details>

<details>
<summary><b>macOS</b></summary>

```bash
brew install node@22
```
</details>

Confirm before continuing:

```bash
node -v
```

### 2. Install Ollama

Intent classification and parameter extraction run locally, so Ollama must be
installed and reachable before the backend can answer a message.

<details>
<summary><b>Windows</b></summary>

```powershell
winget install Ollama.Ollama
```

Or run the installer from [ollama.com/download](https://ollama.com/download).
It installs a background service that starts with Windows — no separate
`ollama serve` needed.
</details>

<details>
<summary><b>Linux</b></summary>

```bash
curl -fsSL https://ollama.com/install.sh | sh
```

The installer registers a systemd service. If it is not running, start it with
`sudo systemctl start ollama`, or run `ollama serve` in its own terminal.
</details>

<details>
<summary><b>macOS</b></summary>

```bash
brew install --cask ollama
```

Launch Ollama once from Applications so the background service starts.
</details>

### 3. Pull the model

This downloads roughly 1 GB and only needs doing once:

```bash
ollama pull qwen2.5:1.5b
```

Check that Ollama is serving and the model is present — this should list
`qwen2.5:1.5b`:

```bash
ollama list
```

### 4. Start the backend

From the repository root:

```bash
npm install --prefix backend
```

```bash
npm run dev --prefix backend
```

It listens on port 8030. Verify in another terminal:

```bash
curl http://localhost:8030/health
```

No `.env` is needed. Every setting has a working default pointing at Medvibes
staging, so copy the example only when you want to override something —
`cp backend/.env.example backend/.env` on Linux and macOS, or on Windows:

```powershell
Copy-Item backend\.env.example backend\.env
```

### 5. Start the frontend

In a **separate terminal**, with the backend still running:

```bash
npm install --prefix frontend
```

```bash
npm run dev --prefix frontend
```

Open `http://localhost:4200`. The dev server proxies `/bot`, `/api` and
`/search` to the backend on port 8030 (see `frontend/proxy.conf.json`), so both
processes must be running for the chat to work.

### Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Backend starts, but every message returns a fallback reply | Ollama is not reachable. Check `ollama list`; on Linux, `sudo systemctl start ollama` |
| `model "qwen2.5:1.5b" not found` | Step 3 was skipped or the pull failed — re-run `ollama pull qwen2.5:1.5b` |
| First reply is very slow, or times out | The model loads into memory on first use. On slow hardware raise `OLLAMA_TIMEOUT_MS` |
| Angular CLI refuses to install, or `npm error engine` | Node is too old — see step 1; Node 20 is not supported |
| Chat UI loads but every request 404s or 500s | The backend is not running, or not on 8030. Check `curl http://localhost:8030/health` |
| `EADDRINUSE` on 8030 | Another process holds the port. Set `PORT` in `backend/.env` |

### Production build

```bash
npm run build --prefix frontend
```

```bash
npm run build --prefix backend && npm start --prefix backend
```

Build the frontend first: the built backend serves the Angular bundle itself, so
the two run as one process on `PORT`. Set `NODE_ENV=production` for a real
deployment — see [Configuration](#configuration).

---

## Configuration

All backend settings come from environment variables — see
[`backend/.env.example`](backend/.env.example). Every one of them is optional;
the defaults below are what the app uses with no `.env` file present.

| Variable | Default | Notes |
| --- | --- | --- |
| `MEDVIBES_APP_NAME` | `MEDVIBES CUSTOMER WEBSITE` | Sent with the customer's own login request |
| `API_BASE_URL` | `https://api2.mv.staging.ndz.co.in` | Medvibes API root |
| `CLIENT_BASE_URL` | `https://mv.staging.ndz.co.in` | Used to build checkout / receipt links |
| `OLLAMA_URL` | `http://localhost:11434/api/chat` | Local inference endpoint |
| `OLLAMA_MODEL` | `qwen2.5:1.5b` | Any Ollama chat model |
| `OLLAMA_TIMEOUT_MS` | `300000` | Raise on slow hardware |
| `PORT` | `8030` | Backend listen port |
| `LOG_LEVEL` | `info` | `debug` \| `info` \| `warn` \| `error` |
| `NODE_ENV` | unset | Set to `production` when deploying — it tightens CORS to `CLIENT_BASE_URL` and disables the development admin key |
| `ADMIN_SECRET` | dev-only fallback | Guards `GET /admin/cache/clear`. Left unset under `NODE_ENV=production` the endpoint refuses every request |
| `CORS_ORIGIN` | `CLIENT_BASE_URL` in production | Only needed when the frontend is served from a different origin than the backend |

---

## Project layout

```
backend/
  src/
    bot.ts                 Express app, routes, middleware
    config.ts              Environment configuration
    core/                  Flow engine, NLU pipeline, module registry, validators
    lib/                   API clients, session store, geocoding, formatting, logging
    modules/
      _template/           Annotated reference module — copy this to start a new one
      doctor/              In-person doctor appointments
      teleconsultation/    Video consultations
      labtest/             Diagnostic tests and sample collection
      vaccine/             Vaccination bookings
      pharmacy/            Medicine orders
      bookings/ wallet/ …  Link-out modules (no booking flow)
frontend/
  src/app/
    components/blocks/     One component per block type the backend can send
    services/              Chat transport, auth, formatting helpers
```

---

## How a booking flows

1. **Message in.** `intentPipeline` classifies the domain (stage 1), then
   extracts parameters against that module's schema (stage 2). Per-module
   keyword heuristics provide a fast path and fill gaps the LLM misses.
2. **Search form.** `GenericFlow` renders `manifest.searchForm`, pre-filled with
   whatever the NLU extracted. Fields marked `searchable` gate submission.
3. **Results.** The module's `search()` calls the Medvibes API and returns an
   `object_picker` block.
4. **Details.** On selection, `manifest.selectionForm` collects what search did
   not need — date, time slot, patient, callback number.
5. **Confirmation.** `manifest.summaryMapping` renders the review rows.
6. **Execute.** The module's `execute()` creates the pending booking and returns
   a receipt with a checkout link. `checkPayment()` re-checks it later.

Every response carries `domain`, `step`, `blocks` and `flowState`; the frontend
echoes `flowState` back on the next event, so the backend stays stateless
between turns.

---

## Adding a module

Copy `backend/src/modules/_template/` to `backend/src/modules/<your-domain>/`
and edit the two files. The registry discovers it on the next boot — no
registration list to update, no frontend change.

```ts
// manifest.ts — what the flow looks like
export const AmbulanceManifest: FlowManifest = {
  domain: "ambulance_booking",          // must be globally unique
  extraction: { fields: ["locationQuery"], rules: [...] },
  searchForm: { blockTitle: "Request an Ambulance", fields: [...] },
  summaryMapping: { "Pickup": (d) => d.locationQuery },
  ui: { title: "Ambulance", icon: "🚑", quickActionLabel: "Request Ambulance" },
};
```

```ts
// index.ts — what the flow does
export const AmbulanceModule: BotModule = {
  intent: "ambulance",
  description: "User needs an ambulance.",   // feeds the stage-1 classifier
  examples: [...],                           // feeds both LLM stages
  keywords: ["ambulance", "emergency transport"],
  manifest: AmbulanceManifest,
  search: async (data) => { /* … */ },
  execute: async (data, session) => { /* … */ },
};
```

**Guardrails.** `manifestValidator.ts` runs at startup and refuses to boot on a
duplicate domain, an unknown field type, a `select` without options, or an
extraction field that no form declares. Failures are loud and immediate.

**Available field types** — `text`, `tel`, `select`, `toggle`, `stepper`,
`date_carousel`, `time_slots`, `location_autocomplete`, `patient_selector`.
Adding a new type means a component in `frontend/src/app/components/blocks/`
plus an entry in `FormFieldType` and `SUPPORTED_FIELD_TYPES`.

**Conventions the engine relies on.** Use the field ids `dateStr`, `timeSlotId`
and `patientType` for date, slot and patient fields. Several frontend bindings
key off these names rather than off `field.id`.

---

## HTTP API

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/bot` | Main chat endpoint — messages and flow events |
| `POST` | `/api/login` · `/api/logout` | Session lifecycle |
| `POST` | `/api/clear-flow` | Reset the active flow |
| `GET` | `/api/modules` | Registered modules and their UI metadata |
| `GET` | `/health` · `/ready` | Liveness and readiness probes |
| `GET` | `/search/doctors` · `/slots/:doctorId/:date` · `/specialities` · `/hospitals` | Doctor lookups |
| `GET` | `/search/lab-companies` · `/lab-tests/:companyId` | Lab lookups |
| `GET` | `/search/medicines` · `/vaccines` · `/family-members` | Catalogue lookups |
| `GET` | `/search/locations` · `/locations/reverse` | Geocoding |
| `GET` | `/admin/cache/clear` | Flush API caches |

---

## License

ISC
