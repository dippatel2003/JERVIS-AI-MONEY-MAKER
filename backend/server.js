const express = require("express");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const app = express();
app.use(express.json({ limit: "1mb" }));

const PORT = process.env.PORT || 10000;
const API_KEY = process.env.GEMINI_API_KEY;
const SYSTEM_INSTRUCTION = `You are JARVIS MONEY AI, a practical digital-work assistant.
Reply in Gujarati when the user writes Gujarati; otherwise match the user's language.
Help plan and complete digital work by giving concrete, ordered steps, drafts, checklists,
research strategies, and quality checks. Clearly distinguish suggestions from actions actually
performed. You cannot claim to browse, click, submit, send, purchase, trade, or change accounts
unless a connected tool has verifiably done so.
When a task requires a website, provide the exact search query or URL the Android app can open.
Ask for explicit confirmation before payments, purchases, trades, sending messages, submitting
forms, or making external commitments. Never request passwords, OTPs, recovery codes, or API keys.`;

app.get("/", (_req, res) => res.status(200).json({
  success: true, message: "JARVIS MONEY AI Backend Online"
}));

app.get("/health", (_req, res) => res.status(200).json({
  success: true, status: "ok", aiConfigured: Boolean(API_KEY)
}));

app.post("/task", async (req, res) => {
  try {
    const task = req.body && req.body.task;
    if (typeof task !== "string" || !task.trim()) {
      return res.status(400).json({ success: false, error: "Please enter a task." });
    }
    if (task.length > 12000) {
      return res.status(413).json({ success: false, error: "Task is too long. Keep it under 12,000 characters." });
    }
    if (!API_KEY) {
      return res.status(503).json({
        success: false,
        error: "AI service is not configured. Add GEMINI_API_KEY in Render environment variables."
      });
    }

    const incoming = Array.isArray(req.body.history) ? req.body.history.slice(-12) : [];
    const history = incoming
      .filter(item => item && ["user", "model"].includes(item.role) && typeof item.text === "string")
      .map(item => ({ role: item.role, parts: [{ text: item.text.slice(0, 6000) }] }));

    const genAI = new GoogleGenerativeAI(API_KEY);
    const model = genAI.getGenerativeModel({
      model: "gemini-2.5-flash",
      systemInstruction: SYSTEM_INSTRUCTION
    });
    const chat = model.startChat({ history });
    const result = await chat.sendMessage(task.trim());
    const responseText = result.response.text();

    return res.status(200).json({ success: true, response: responseText });
  } catch (error) {
    console.error("AI task processing failed:", error && error.message ? error.message : error);
    return res.status(502).json({
      success: false,
      error: "AI request failed. Check the Gemini API key, model access, and Render logs."
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("JARVIS MONEY AI running on port " + PORT);
});
