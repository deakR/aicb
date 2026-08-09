import { BotModule } from "../../types.js";
import { CONFIG } from "../../config.js";

const BASE_URL = CONFIG.CLIENT_BASE_URL;

export const BloodbankModule: BotModule = {
  intent: "bloodbank",
  description: "User is looking for a blood bank, blood donation, or needs blood.",
  keywords: ["blood bank", "blood donor", "need blood", "donate blood"],
  examples: [
    {
      input: "blood bank",
      output: { intent: "bloodbank", parameters: null, reply: "Find nearby blood banks or register as a donor." }
    }
  ],
  handler: () => ({
    text: "Find nearby blood banks or register as a donor.",
    actionCard: {
      title: "Blood Bank",
      description: "Find nearby blood banks or register as a donor.",
      buttonText: "Go to Blood Bank",
      link: `${BASE_URL}/blood-bank`,
      type: "bloodbank"
    }
  })
};
