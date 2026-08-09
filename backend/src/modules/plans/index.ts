import { BotModule } from "../../types.js";
import { CONFIG } from "../../config.js";

const BASE_URL = CONFIG.CLIENT_BASE_URL;

export const PlansModule: BotModule = {
  intent: "plans",
  description: "User is asking about health plans, subscriptions, or premium packages.",
  keywords: ["plans", "health plan", "subscription", "premium plan", "health packages"],
  examples: [
    {
      input: "plans",
      output: { intent: "plans", parameters: null, reply: "Explore our health plans and subscription packages." }
    }
  ],
  handler: () => ({
    text: "Explore our health plans and subscription packages.",
    actionCard: {
      title: "Health Plans",
      description: "Explore our health plans and subscription packages.",
      buttonText: "View Plans",
      link: `${BASE_URL}/plans`,
      type: "plans"
    }
  })
};
