import { BotModule, ExtractedParameters, BotResponse, UserLocation } from "../../types.js";
import { CONFIG } from "../../config.js";
import { getUserSession } from "../../lib/userSessionStore.js";

const WALLET_URL = `${CONFIG.CLIENT_BASE_URL}/wallet`;

export function handleWallet(_message: string, _parameters: ExtractedParameters, _location?: UserLocation, sessionId?: string): BotResponse {
  const userSession = sessionId ? getUserSession(sessionId) : undefined;

  if (!userSession) {
    return {
      text: "Your wallet is only available when you're logged in to Medvibes.",
      requiresAuth: true,
      actionCard: {
        title: "Log In to View Wallet",
        description: "Log in to your Medvibes account to view your wallet and transactions.",
        buttonText: "Log In",
        link: "#login",
        type: "auth",
      },
    };
  }

  return {
    text: "Here is your wallet and transaction history.",
    actionCard: {
      title: "My Wallet",
      description: "View your cash balance and all transactions.",
      buttonText: "Open Wallet",
      link: WALLET_URL,
      medicineName: null,
    },
  };
}

export const WalletModule: BotModule = {
  intent: "wallet",
  description: "user asks about their wallet balance or payment history.",
  examples: [],
  keywords: ["wallet", "balance", "transaction", "transactions", "pay", "cash"],
  handler: handleWallet
};
