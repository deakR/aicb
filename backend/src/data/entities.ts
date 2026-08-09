// Static fallback specialty definitions used for indexing and routing.

import { StaticEntity } from "../types.js";

export const STATIC_ENTITIES: StaticEntity[] = [
  // Specialists — canonical names used in response text and API matching.
  { entity: "specialist", option: "SPEC-CARDIO", names: ["cardiologist", "heart doctor", "cardiac specialist", "cardiology doctor"] },
  { entity: "specialist", option: "SPEC-DERMA", names: ["dermatologist", "skin doctor", "skin specialist"] },
  { entity: "specialist", option: "SPEC-PEDIA", names: ["pediatrician", "paediatrician", "child specialist", "child doctor", "kids doctor"] },
  { entity: "specialist", option: "SPEC-ORTHO", names: ["orthopedic", "orthopaedic", "bone doctor", "bone specialist", "joint doctor"] },
  { entity: "specialist", option: "SPEC-ENT", names: ["ent doctor", "ent", "ear nose throat", "otolaryngologist", "ear doctor", "throat doctor"] },
  { entity: "specialist", option: "SPEC-GYNO", names: ["gynecologist", "gynaecologist", "obgyn", "womens health doctor", "pregnancy doctor"] },
  { entity: "specialist", option: "SPEC-NEURO", names: ["neurologist", "brain doctor", "neuro specialist", "nerve doctor"] },
  { entity: "specialist", option: "SPEC-GASTRO", names: ["gastroenterologist", "stomach doctor", "gastro doctor", "digestive doctor"] },
  { entity: "specialist", option: "SPEC-OPHTH", names: ["ophthalmologist", "eye doctor", "eye specialist", "eye surgeon"] },
  { entity: "specialist", option: "SPEC-UROL", names: ["urologist", "urology doctor", "urinary doctor"] },
  { entity: "specialist", option: "SPEC-ONCO", names: ["oncologist", "cancer doctor", "cancer specialist", "tumor doctor"] },
  { entity: "specialist", option: "SPEC-PSYCH", names: ["psychiatrist", "mental health doctor", "psychologist", "depression doctor"] },
  { entity: "specialist", option: "SPEC-PULMO", names: ["pulmonologist", "lung doctor", "chest specialist", "asthma doctor"] },
  { entity: "specialist", option: "SPEC-RHEUM", names: ["rheumatologist", "arthritis doctor", "joint specialist", "joint pain doctor"] },
  { entity: "specialist", option: "SPEC-ENDOC", names: ["endocrinologist", "hormone doctor", "diabetes specialist", "thyroid specialist"] },
  { entity: "specialist", option: "SPEC-NEPHRO", names: ["nephrologist", "kidney doctor", "renal specialist"] },
  { entity: "specialist", option: "SPEC-HEMA", names: ["hematologist", "haematologist", "blood specialist", "blood disease doctor"] }
];

export default STATIC_ENTITIES;
