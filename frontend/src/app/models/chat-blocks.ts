// Hand-kept mirror of the backend's ChatBlock/FormField/ObjectPickerItem contract
// (backend/src/types.ts) — no shared package, so a backend shape change needs a matching edit here.

type FormFieldType =
  | 'text'
  | 'select'
  | 'toggle'
  | 'location_autocomplete'
  | 'date_carousel'
  | 'time_slots'
  | 'stepper'
  | 'patient_selector'
  | 'tel';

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
  dependentSelector?: {
    triggerValue: string;
    idFields: string[];
  };
}

export interface ObjectPickerItem {
  id: string | number;
  title: string;
  subtitle?: string;
  badge?: string;
  imageUrl?: string | null;
  rating?: number;
  price?: number;
  payload: Record<string, any>;
  /** Absolute link to the item's page on the main site. Opened in a new tab. */
  linkUrl?: string;
  linkLabel?: string;
  /** Not currently sent by any backend module — kept optional since
   *  object-picker-block.ts already checks for it defensively. */
  rxRequired?: boolean;
  isPrescriptionRequired?: boolean;
}

export interface ChatBlockDataSource {
  kind: 'api';
  endpoint: string;
  params: Record<string, any>;
}

export type ChatBlockType =
  | 'fill_form'
  | 'object_picker'
  | 'confirmation'
  | 'success_receipt'
  | 'auth_required';

export interface ChatBlock {
  type: ChatBlockType;
  objectType?: string;
  items?: ObjectPickerItem[];
  fields?: FormField[];
  submitLabel?: string;
  formType?: string;
  dataSource?: ChatBlockDataSource;
  submitStep?: string;
  submitAction?: string;
  cancelStep?: string;
  cancelAction?: string;
  cancelDomain?: string;
  confirmStep?: string;
  confirmAction?: string;
  blockTitle?: string;
  canGoBack?: boolean;
  canCancel?: boolean;
  emptyQueryError?: string;
  summary?: Record<string, string>;
  confirmLabel?: string;
  cancelLabel?: string;
  receiptLines?: Array<{ label: string; value: string }>;
  actionLink?: { label: string; url: string };
  statusLink?: { label: string; payload: Record<string, any> };
  authPrompt?: string;
  authButtonLabel?: string;
}

/** flow_event payload sent back to the backend on every button/form interaction. */
export interface FlowEventPayload {
  type: 'flow_event';
  domain: string;
  step: string;
  action: string;
  data: Record<string, any>;
  // frontend-only flag, never read by the backend — tells ChatService to start a fresh wizard
  // card rather than append, since Cancel's response looks identical on the wire to a normal load
  resetsJourney?: boolean;
}

// wizard labels from the backend module manifest, rendered verbatim so a new booking module
// needs no frontend changes to label its steps
export interface FlowUi {
  title: string;
  icon?: string;
  pickerStepLabel?: string;
  detailsStepLabel?: string;
  expectedSteps?: number;
  quickActionLabel?: string;
}

export interface Message {
  id: string; // stable unique id for precise in-place bubble updates
  sender: 'bot' | 'user';
  text: string;
  actionCard?: any;
  intent?: string;
  suggestion?: string | null;
  requiresAuth?: boolean;
  pendingMessage?: string | null;
  rawLlm?: any;
  domain?: string;
  step?: string;
  blocks?: ChatBlock[];
  flowState?: any;
  ui?: FlowUi;
  journeyPages?: Message[];
  journeyPageIndex?: number;
}
