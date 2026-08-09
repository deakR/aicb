import { UserSession } from "./lib/userSessionStore.js";
import { z } from "zod";

// Low-Code Module Manifest System
// A SummaryField is either a plain data key (string) or a function that
// receives the full flowState and returns a display string.
export type SummaryField = string | ((data: Record<string, any>) => string);

/** Which payment API a pending reservation is re-checked against. */
export type PaymentKind = "appointment" | "sale_order" | "lab_receipt";

export interface FlowManifestForm {
  blockTitle: string;
  submitLabel: string;
  submitStep?: string; // Optional override for step routing (e.g. "select_slot")
  cancelStep?: string; // Optional override for cancel routing (e.g. "initial_search")
  /** Domain-specific message shown when a search is submitted with no searchable field filled in. */
  emptyQueryError?: string;
  fields: FormField[];
  /** If true, a "← Change Selection" back button is rendered on the form */
  canGoBack?: boolean;
  /** If present, triggers live slot fetching (time_slots field type) */
  slotDataSource?: {
    endpoint: string;
    /** flowState keys to interpolate into endpoint params, e.g. ["doctorId", "dateStr"] */
    paramsFrom: string[];
  };
}

export interface FlowManifestExtraction {
  /** Parameter names the LLM may extract for this module. */
  fields: string[];
  /** Domain-specific extraction constraints shown to the LLM. */
  rules?: string[];
}

// presentation labels for the chat wizard, sent with every response so the UI never branches on domain strings
export interface FlowManifestUi {
  /** Wizard card heading, e.g. "Doctor Appointment". */
  title: string;
  /** Emoji shown on the quick-action chip, e.g. "🚑". */
  icon?: string;
  /** Label for the object_picker step, e.g. "Select Ambulance". */
  pickerStepLabel?: string;
  /** Label for the post-selection details/slot step. */
  detailsStepLabel?: string;
  /** Expected total wizard steps, used to size the stepper before the flow ends. */
  expectedSteps?: number;
  /** Text of the home-screen quick-action button. Omit for no button. */
  quickActionLabel?: string;
  /** Sample phrasing shown in the help panel. Must name records that really
   *  exist in the catalogue, since tapping it runs the query for real. Falls
   *  back to the module's first LLM example when unset. */
  exampleQuery?: string;
}

// per-module NLU config, keeps a module's language handling inside its own folder instead of intentPipeline.ts
export interface FlowManifestNlu {
  // exact user messages that route straight to this module, skipping the LLM
  quickActionPhrases?: string[];
  // tie-breaker when a message matches multiple modules' keywords, higher wins, defaults to 0
  keywordPriority?: number;
  // regex/keyword backup extraction after the LLM, can only fill gaps, never overwrite
  heuristics?: (rawMessage: string, params: Record<string, any>) => Record<string, any>;
  // resolves extracted values against live reference data, runs after heuristics
  normalize?: (rawMessage: string, params: Record<string, any>) => Promise<Record<string, any>>;
}

export interface FlowManifest {
  /** The canonical domain string used in FlowEventPayload (e.g. "dentist_booking") */
  domain: string;
  /** Extra domain aliases the dispatcher should also match (e.g. ["dentist", "dental"]) */
  domainAliases?: string[];

  // Auth
  // Each level should mirror the first step whose upstream API needs a customer
  // token, so a guest is never stopped earlier than the API would stop them.
  /** Block all guests — even search requires login */
  requiresAuth?: boolean;
  /** Guests can search/browse but must log in to select or confirm */
  requiresAuthToBook?: boolean;
  /** Guests can search, select and fill details; only the final confirm needs login */
  requiresAuthToConfirm?: boolean;
  /**
   * For modules whose search is only partly public: return true when *this*
   * particular query would hit a token-only endpoint, so the guest gets the
   * usual login prompt (with their message replayed after login) instead of a
   * raw upstream 401.
   */
  searchRequiresAuth?: (data: Record<string, any>) => boolean;
  authPrompt?: string;
  authButtonLabel?: string;

  // Step 1: Search form
  searchForm: FlowManifestForm;

  // if true, GPS location is never auto-injected into locationQuery (e.g. teleconsultation)
  skipLocationAutofill?: boolean;

  /** Optional dynamic option providers for select fields, keyed by field id. */
  optionLoaders?: Record<string, (data: Record<string, any>) => Promise<FormFieldOption[]>>;

  /** Source of truth for the LLM extraction contract. */
  extraction?: FlowManifestExtraction;

  /** Wizard labels shown by the frontend. See FlowManifestUi. */
  ui?: FlowManifestUi;

  /** Fast paths and gap-filling extraction owned by this module. See FlowManifestNlu. */
  nlu?: FlowManifestNlu;

  // which payment API a pending reservation is re-checked against
  paymentKind?: PaymentKind;

  // Step 3 (optional): Details / slot form after object picker selection
  selectionForm?: FlowManifestForm;

  // Step 4: Confirmation
  /** Maps confirmation row labels to flowState keys or transform functions */
  summaryMapping: Record<string, SummaryField>;
  confirmationTitle?: string;
  confirmationStep?: string;
  confirmLabel?: string;
  cancelLabel?: string;

  // Object picker config
  /** Label shown on object picker items (e.g. "medicine", "doctor") */
  objectType?: string;

  // NLU search query extraction
  /** flowState / NLU parameter keys to try (in order) as the search query */
  searchQueryFields?: string[];

  // Optional hooks for data transformation
  hooks?: {
    /** Called after user selects an item from the object picker. Return enriched data. */
    onSelected?: (data: Record<string, any>) => Record<string, any>;
    /** Returns dynamic bot text for the selection form step */
    selectionText?: (data: Record<string, any>) => string;
    /** Returns dynamic bot text for the confirmation step */
    confirmationText?: (data: Record<string, any>) => string;
  };

  // escape hatch: step name -> async handler, GenericFlow delegates entirely to it if the step matches
  customSteps?: Record<
    string,
    (
      event: FlowEventPayload,
      data: Record<string, any>,
      userSession: UserSession | undefined,
      location?: UserLocation,
      rawMessage?: string,
      sessionId?: string
    ) => Promise<BotResponse>
  >;
}

export type FlowStep = string;

export interface FlowEventPayload {
  type: "flow_event";
  domain: string;
  step: FlowStep;
  action: string;
  data?: Record<string, any>;
  [key: string]: any;
}

export type ActionPayload = FlowEventPayload;

export interface ActionCard {
  title: string;
  description: string;
  buttonText?: string;
  link?: string;
  payload?: ActionPayload;
  medicineName?: string | null;
  imageUrl?: string | null;
  type?: string;
  badge?: string;
  rating?: number;
  doctorName?: string | null;
  slotDate?: string | null;
  storefrontLink?: string;
}

export interface UserLocation {
  lat: number;
  lng: number;
}

// parameters the NLU layer extracts from a user message. named fields are for editor autocomplete
// only — the index signature is what matters, new modules add fields without editing this type
export interface ExtractedParameters {
  doctorName?: string | null;
  speciality?: string | null;
  hospitalName?: string | null;
  pharmacyName?: string | null;
  medicineName?: string | null;
  vaccineType?: string | null;
  labName?: string | null;
  labTestName?: string | null;
  locationQuery?: string | null;
  dateStr?: string | null;
  [key: string]: any;
}

export type FormFieldType =
  | "text"
  | "select"
  | "toggle"
  | "location_autocomplete"
  | "date_carousel"
  | "time_slots"
  | "stepper"
  | "patient_selector"
  | "tel";

export interface FormFieldOption {
  label: string;
  value: string | number;
}

export interface FormField {
  id: string;
  type: FormFieldType;
  label: string;
  placeholder?: string;
  icon?: string;
  required?: boolean;
  /** Marks a field as valid search input for a search form. */
  searchable?: boolean;
  validation?: {
    minLength?: number;
    maxLength?: number;
  };
  defaultValue?: any;
  options?: FormFieldOption[];
  min?: number;
  max?: number;
  dependsOn?: string[];
  showIf?: {
    selectedItemKey?: string;
    fieldId?: string;
    fieldValue?: any;
  };
  // marks this field as gating a dependent selection (e.g. patient_selector requiring an idField)
  dependentSelector?: {
    triggerValue: string;
    idFields: string[];
  };
}

export type ChatBlockType =
  | "fill_form"
  | "object_picker"
  | "confirmation"
  | "success_receipt"
  | "auth_required";

export interface ObjectPickerItem {
  id: string | number;
  title: string;
  subtitle?: string;
  badge?: string;
  imageUrl?: string | null;
  rating?: number;
  price?: number;
  payload: Record<string, any>;
  // Absolute link to the item's page on the main site (doctor profile, product
  // page). Opened in a new tab so the chat session is never navigated away.
  linkUrl?: string;
  linkLabel?: string;
}

export interface ChatBlockDataSource {
  kind: "api";
  endpoint: string;
  params: Record<string, any>;
}

export interface ChatBlock {
  type: ChatBlockType;
  objectType?: string;
  items?: ObjectPickerItem[];
  fields?: FormField[];
  submitLabel?: string;
  formType?: string;
  dataSource?: ChatBlockDataSource;
  // Schema-driven routing — frontend reads these instead of deriving step from if-else
  submitStep?: string;   // step to send when form is submitted
  submitAction?: string; // action to send when form is submitted (default: "submitted")
  cancelStep?: string;   // step to send when cancel/back is pressed
  cancelAction?: string; // action to send when cancel/back is pressed (default: "cancelled")
  cancelDomain?: string; // domain to send on cancel (if different from current)
  confirmStep?: string;   // step to send when confirm is pressed (overrides the page's own step — needed when that step gets overwritten, e.g. execution-error retries)
  confirmAction?: string; // action to send when confirm is pressed (default: "confirmed")
  blockTitle?: string;   // dynamic title for confirmation/form block header
  canGoBack?: boolean;   // if true, fill_form renders a "← Back" link
  canCancel?: boolean;
  emptyQueryError?: string; // shown when a search form is submitted with no searchable field filled in
  summary?: Record<string, string>;
  confirmLabel?: string;
  cancelLabel?: string;
  receiptLines?: Array<{ label: string; value: string }>;
  actionLink?: { label: string; url: string };
  statusLink?: { label: string; payload: Record<string, any> };
  authPrompt?: string;
  authButtonLabel?: string;
}



export interface FlowState {
  [key: string]: any;
}

export interface BotResponse {
  text: string;
  actionCard?: ActionCard;
  suggestion?: string | null;
  requiresAuth?: boolean;
  pendingMessage?: string;
  rawLlm?: {
    intent: string | null;
    action?: string | null;
    parameters: ExtractedParameters | null;
    reply: string | null;
  } | null;
  intent?: string;
  domain?: string;
  step?: FlowStep;
  blocks?: ChatBlock[];
  flowState?: FlowState;
  isSuccess?: boolean; // explicit flag — avoids unreliable text-scanning for success animation
  messageId?: string;  // stable id used by frontend for precise in-place bubble updates
  /** Wizard labels from the active manifest, so the UI never guesses from the domain string. */
  ui?: FlowManifestUi;
}

export interface TimeSlot {
  id: number;
  slotsId: number;
  doctorId: number;
  hospitalId: number;
  doctorPartnerId?: number;
  hospitalCompanyId?: number;
  startTime: string;
  bookingDate: string;
  status: string;
  consultationFee?: number;
}

export interface Doctor {
  id: number;
  partnerId?: number;
  companyId?: number;
  hospitalId?: number;
  name: string;
  speciality: string;
  department: string;
  hospital: string;
  district: string;
  imageUrl: string | null;
  profileUrl: string;
  distance?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  consultationFee?: number;
  rating?: number;
  isAvailableToday?: boolean;
  qualification?: string;
  experience?: string;
}

export interface StaticEntity {
  entity: string;
  option: string;
  names: string[];
}

export interface UnderstandResponse {
  intent: string | null;
  parameters: ExtractedParameters | null;
  reply: string | null;
}

export type HandlerFunction = (
  message: string,
  parameters: ExtractedParameters,
  location?: UserLocation,
  sessionId?: string
) => Promise<BotResponse> | BotResponse;

export interface IntentExample {
  input: string;
  output: UnderstandResponse;
}

export interface BotModule {
  intent: string;
  description: string;
  rules?: string[];
  examples: IntentExample[];
  aliases?: string[];
  handler?: HandlerFunction;
  // Required for all non-conversational modules (pharmacy, labtest, etc)
  keywords?: string[];
  keywordsFn?: () => string[];
  prefill?: (parameters: ExtractedParameters | null) => Record<string, any>;
  search?: (data: any, session?: UserSession, location?: UserLocation) => Promise<BotResponse>;
  execute?: (data: any, session: UserSession) => Promise<BotResponse | any>;
  checkPayment?: (data: any, session: UserSession) => Promise<BotResponse>;
  // NLU Stage 2 Schemas:
  parameterSchema?: z.ZodObject<any>;
  parameterJsonSchema?: any;
  // if present, GenericFlow drives this module automatically, no custom Flow class needed
  manifest?: FlowManifest;
}
