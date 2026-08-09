import { BotModule } from "../../types.js";
import { CONFIG } from "../../config.js";

import { getUserSession } from "../../lib/userSessionStore.js";

const BASE_URL = CONFIG.CLIENT_BASE_URL;

export const PrescriptionModule: BotModule = {
  intent: "prescription",
  description: "User wants to view, upload, or manage their medical prescriptions.",
  keywords: ["prescription", "prescriptions", "upload prescription", "my medicines"],
  examples: [
    {
      input: "prescription",
      output: { intent: "prescription", parameters: null, reply: "You can upload and manage your prescriptions in your account." }
    }
  ],
  handler: (_message, _parameters, _location, sessionId) => {
    const userSession = sessionId ? getUserSession(sessionId) : undefined;

    if (!userSession) {
      return {
        text: "Your prescriptions are only available when you're logged in to Medvibes.",
        requiresAuth: true,
        actionCard: {
          title: "Log In to View Prescriptions",
          description: "Log in to your Medvibes account to manage and view your medical prescriptions.",
          buttonText: "Log In",
          link: "#login",
          type: "auth",
        },
      };
    }

    return {
      text: "You can upload and manage your prescriptions in your account.",
      actionCard: {
        title: "Prescriptions",
        description: "You can upload and manage your prescriptions in your account.",
        buttonText: "Manage Prescriptions",
        link: `${BASE_URL}/prescription`,
        type: "prescription"
      }
    };
  }
};
