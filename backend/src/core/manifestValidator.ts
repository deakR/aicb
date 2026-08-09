import { FlowManifest, FormFieldType } from "../types.js";

const SUPPORTED_FIELD_TYPES: FormFieldType[] = [
  "text",
  "select",
  "toggle",
  "location_autocomplete",
  "date_carousel",
  "time_slots",
  "stepper",
  "patient_selector",
  "tel",
];

function validateFields(domain: string, formName: string, fields: any[], optionLoaders?: Record<string, unknown>): void {
  const ids = new Set<string>();
  for (const field of fields) {
    if (!field.id || typeof field.id !== "string") {
      throw new Error(`[Manifest:${domain}] ${formName} contains a field without a string id.`);
    }
    if (ids.has(field.id)) {
      throw new Error(`[Manifest:${domain}] ${formName} contains duplicate field id "${field.id}".`);
    }
    ids.add(field.id);

    if (!SUPPORTED_FIELD_TYPES.includes(field.type)) {
      throw new Error(`[Manifest:${domain}] field "${field.id}" uses unsupported type "${field.type}".`);
    }
    const hasDynamicOptions = typeof optionLoaders?.[field.id] === "function";
    if ((field.type === "select" || field.type === "toggle") && (!Array.isArray(field.options) || field.options.length === 0) && !hasDynamicOptions) {
      throw new Error(`[Manifest:${domain}] field "${field.id}" requires options.`);
    }
    if (field.validation?.minLength !== undefined && field.validation.minLength < 0) {
      throw new Error(`[Manifest:${domain}] field "${field.id}" has an invalid minLength.`);
    }
  }
}

export function validateFlowManifest(manifest: FlowManifest): void {
  if (!manifest.domain) throw new Error("Manifest is missing domain.");
  if (!manifest.searchForm) throw new Error(`[Manifest:${manifest.domain}] is missing searchForm.`);
  if (!manifest.summaryMapping || Object.keys(manifest.summaryMapping).length === 0) {
    throw new Error(`[Manifest:${manifest.domain}] is missing summaryMapping.`);
  }

  validateFields(manifest.domain, "searchForm", manifest.searchForm.fields, manifest.optionLoaders);
  if (manifest.selectionForm) {
    validateFields(manifest.domain, "selectionForm", manifest.selectionForm.fields);
  }

  for (const field of manifest.searchForm.fields) {
    if (field.searchable && field.type !== "text" && field.type !== "select" && field.type !== "location_autocomplete") {
      throw new Error(`[Manifest:${manifest.domain}] searchable field "${field.id}" must be text, select, or location_autocomplete.`);
    }
  }
}

/** Return every field the flow can collect, including the post-selection form. */
export function getManifestFieldIds(manifest: FlowManifest): Set<string> {
  const ids = new Set(manifest.searchForm.fields.map((field) => field.id));
  for (const field of manifest.selectionForm?.fields || []) ids.add(field.id);
  return ids;
}

/** Keep the LLM extraction schema tied to the manifest form contract. */
export function validateManifestExtractionContract(manifest: FlowManifest, jsonSchema: any): void {
  const fieldIds = getManifestFieldIds(manifest);
  const extractionFields = manifest.extraction?.fields || Object.keys(jsonSchema?.properties || {});
  const unknown = extractionFields.filter((key) => !fieldIds.has(key));
  if (unknown.length > 0) {
    throw new Error(
      `[Manifest:${manifest.domain}] extraction fields are not declared by its forms: ${unknown.join(", ")}. ` +
      "Add the field to a manifest form or remove it from the extraction schema."
    );
  }

  if (jsonSchema?.properties) {
    const schemaFields = Object.keys(jsonSchema.properties);
    const undeclared = schemaFields.filter((key) => !extractionFields.includes(key));
    if (undeclared.length > 0) {
      throw new Error(
        `[Manifest:${manifest.domain}] extraction schema fields are not declared in manifest.extraction.fields: ${undeclared.join(", ")}.`
      );
    }
  }
}

// keeps only fields the manifest's forms declare — checked against the forms, not extraction.fields,
// since locationQuery/dateStr are filled by pipeline-wide passes regardless of what the LLM was asked to extract
export function restrictParametersToManifest(
  manifest: FlowManifest,
  parameters: Record<string, any>
): Record<string, any> {
  const acceptedFields = getManifestFieldIds(manifest);
  return Object.fromEntries(
    Object.entries(parameters).filter(([key]) => acceptedFields.has(key))
  );
}
