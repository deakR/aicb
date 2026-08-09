import { BotModule } from "../../types.js";
import { CONFIG } from "../../config.js";

import { getUserSession } from "../../lib/userSessionStore.js";

const BASE_URL = CONFIG.CLIENT_BASE_URL;

export const HistoryModule: BotModule = {
  intent: "history",
  description: "User wants to view their past appointments, booking history, or lab orders.",
  keywords: ["bookings", "booking history", "my appointments", "past orders", "my orders", "history"],
  examples: [
    {
      input: "bookings",
      output: { intent: "history", parameters: null, reply: null }
    }
  ],
  handler: (_message, _parameters, _location, sessionId) => {
    const userSession = sessionId ? getUserSession(sessionId) : undefined;

    if (!userSession) {
      return {
        text: "Your booking history is only available when you're logged in to Medvibes.",
        requiresAuth: true,
        actionCard: {
          title: "Log In to View History",
          description: "Log in to your Medvibes account to view your past appointments and orders.",
          buttonText: "Log In",
          link: "#login",
          type: "auth",
        },
      };
    }

    return {
      text: "View all your past appointments and orders here.",
      actionCard: {
        title: "Booking History",
        description: "View all your past appointments and orders here.",
        buttonText: "View History",
        link: `${BASE_URL}/booking-history`,
        type: "history"
      }
    };
  }
};
