import { BotModule } from "../../types.js";
import { CONFIG } from "../../config.js";

const BASE_URL = CONFIG.CLIENT_BASE_URL;

export const HospitalsModule: BotModule = {
  intent: "hospitals",
  description: "User wants to browse hospitals or clinics near them.",
  keywords: ["hospitals", "hospital", "clinics", "clinic", "find hospital", "nearby clinic", "hospital near me"],
  examples: [
    {
      input: "hospitals",
      output: { intent: "hospitals", parameters: null, reply: "Browse and find hospitals or clinics near you." }
    }
  ],
  handler: () => ({
    text: "Browse and find hospitals or clinics near you.",
    actionCard: {
      title: "Hospitals & Clinics",
      description: "Browse and find hospitals or clinics near you.",
      buttonText: "Find Hospitals",
      link: `${BASE_URL}/hospitals-clinics`,
      type: "hospitals"
    }
  })
};
