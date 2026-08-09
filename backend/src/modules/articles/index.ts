import { BotModule } from "../../types.js";
import { CONFIG } from "../../config.js";

const BASE_URL = CONFIG.CLIENT_BASE_URL;

export const ArticlesModule: BotModule = {
  intent: "articles",
  description: "User wants to read health articles, news, or health tips.",
  keywords: ["articles", "health articles", "read news", "health tips", "news"],
  examples: [
    {
      input: "articles",
      output: { intent: "articles", parameters: null, reply: "Read the latest health articles, news, and tips." }
    }
  ],
  handler: () => ({
    text: "Read the latest health articles, news, and tips.",
    actionCard: {
      title: "Health Articles",
      description: "Read the latest health articles, news, and tips.",
      buttonText: "Read Articles",
      link: `${BASE_URL}/news-and-articles/all-articles`,
      type: "articles"
    }
  })
};
