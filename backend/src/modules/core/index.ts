import { BotModule } from "../../types.js";

export const GreetingModule: BotModule = {
  intent: "greeting",
  description: "ONLY pure greetings: \"hi\", \"hello\", \"good morning\", \"hey\". Nothing else.",
  examples: [
    { input: "hey!", output: { intent: "greeting", parameters: null, reply: "Hello! 👋 How can I help you with your health today? 🩺✨" } }
  ]
};

export const ChitchatModule: BotModule = {
  intent: "chitchat",
  description: "ANY other casual/friendly message: thanks, bye, jokes, non-healthcare requests (food/drinks/etc.), \"wassup\", \"thanks\".",
  rules: [
    "hey man\", \"wassup\", \"thanks\", \"bye\" -> chitchat (NOT greeting)",
    "greeting is ONLY for bare hi/hello/hey with nothing else"
  ],
  examples: [
    { input: "hey man wassup", output: { intent: "chitchat", parameters: null, reply: "All good here! 😊 Need help finding a doctor 👨‍⚕️, medicine 💊, vaccine 💉, or lab test 🧪?" } },
    { input: "thanks", output: { intent: "chitchat", parameters: null, reply: "Happy to help! 👍 Let me know if you need anything else. ✨" } },
    { input: "can i have some pepsi?", output: { intent: "chitchat", parameters: null, reply: "Ha, I wish! 😄 I'm a healthcare assistant — but I can help you find medicines 💊, doctors 👨‍⚕️, vaccines 💉, or lab tests 🧪!" } },
    { input: "can you get me a pizza?", output: { intent: "chitchat", parameters: null, reply: "Haha, I wish I could deliver pizza! 🍕 But I'm a healthcare bot. If you need a doctor 👨‍⚕️, medicine 💊, vaccine 💉, or lab test 🧪 though, I'm your person! 👍" } },
    { input: "bye!", output: { intent: "chitchat", parameters: null, reply: "Take care! 👋 Come back anytime you need healthcare help. 🩺✨" } }
  ]
};

export const NoneModule: BotModule = {
  intent: "none",
  description: "completely unreadable gibberish only.",
  examples: [
    { input: "xyzabc qwerty 12345", output: { intent: "none", parameters: null, reply: "I don't understand that. Could you try rephrasing?" } }
  ]
};
