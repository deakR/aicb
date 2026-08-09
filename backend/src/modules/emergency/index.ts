import { BotModule } from "../../types.js";
import { CONFIG } from "../../config.js";

const BASE_URL = CONFIG.CLIENT_BASE_URL;

export const EmergencyModule: BotModule = {
  intent: "emergency",
  description: "User needs emergency contacts, ambulance, or urgent help.",
  keywords: ["emergency", "ambulance", "urgent help", "emergency contact"],
  examples: [
    {
      input: "emergency",
      output: { intent: "emergency", parameters: null, reply: "Find emergency contacts and urgent help." }
    }
  ],
  handler: () => ({
    text: "Find emergency contacts and urgent help.",
    actionCard: {
      title: "Emergency",
      description: "Find emergency contacts and urgent help.",
      buttonText: "Emergency Help",
      link: `${BASE_URL}/emergency-contact`,
      type: "emergency"
    }
  })
};
