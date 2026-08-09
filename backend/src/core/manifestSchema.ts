import { z } from "zod";
import { FlowManifest, FormFieldType } from "../types.js";

function findFieldType(manifest: FlowManifest, fieldId: string): FormFieldType | undefined {
  return (
    manifest.searchForm.fields.find((f) => f.id === fieldId)?.type ??
    manifest.selectionForm?.fields.find((f) => f.id === fieldId)?.type
  );
}

function fieldTypeToZod(type: FormFieldType | undefined): z.ZodTypeAny {
  if (type === "stepper") return z.number().nullable().optional().catch(null);
  return z.string().nullable().optional().catch(null);
}

function fieldTypeToJsonSchema(type: FormFieldType | undefined): any {
  return type === "stepper" ? { type: ["number", "null"] } : { type: ["string", "null"] };
}

export function deriveParameterSchema(manifest: FlowManifest): { zodSchema: z.ZodObject<any>; jsonSchema: any } {
  const fields = manifest.extraction?.fields ?? [];
  const shape: Record<string, z.ZodTypeAny> = {};
  const properties: Record<string, any> = {};

  for (const fieldId of fields) {
    const type = findFieldType(manifest, fieldId);
    shape[fieldId] = fieldTypeToZod(type);
    properties[fieldId] = fieldTypeToJsonSchema(type);
  }

  return {
    zodSchema: z.object(shape),
    jsonSchema: {
      type: "object",
      properties,
      required: fields,
    },
  };
}
