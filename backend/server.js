const express = require("express");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const app = express();
app.use(express.json({ limit: "1mb" }));

const PORT = process.env.PORT || 10000;
const API_KEY = process.env.GEMINI_API_KEY;

app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "JARVIS MONEY AI Backend Online"
  });
});

app.get("/health", (req, res) => {
  res.status(200).json({ success: true, status: "ok" });
});

app.post("/task", async (req, res) => {
  try {
    const task = req.body && req.body.task;

    if (typeof task !== "string" || !task.trim()) {
      return res.status(400).json({
        success: false,
        error: "Please enter a task."
      });
    }

    if (task.length > 12000) {
      return res.status(413).json({
        success: false,
        error: "Task is too long. Please keep it under 12,000 characters."
      });
    }

    if (!API_KEY) {
      console.error("GEMINI_API_KEY environment variable is missing.");
      return res.status(503).json({
        success: false,
        error: "AI service is not configured. Add GEMINI_API_KEY in the hosting environment."
      });
    }

    const genAI = new GoogleGenerativeAI(API_KEY);
    const model = genAI.getGenerativeModel({
      model: "gemini-2.5-flash",
      systemInstruction: `You are JARVIS MONEY AI, a careful and useful digital assistant.
Respond in Gujarati when the user writes Gujarati; otherwise use the user's language.
Give clear, practical steps and be honest about limitations.
Never claim you performed an action unless the system actually verified it.
You may research, draft, organize, analyze, and explain digital work.
Do not make payments, transfers, trades, purchases, submit forms, send messages,
change account settings, or make external commitments without the user's explicit approval.
Never ask the user to reveal passwords, OTPs, recovery codes, or private API keys.`
    });

    const result = await model.generateContent(task.trim());
    const responseText = result.response.text();

    return res.status(200).json({
      success: true,
      response: responseText
    });
  } catch (error) {
    console.error("AI task processing failed:", error && error.message ? error.message : error);
    return res.status(502).json({
      success: false,
      error: "AI task processing failed. Please check the Gemini API key, model access, and server logs."
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("JARVIS MONEY AI running on port " + PORT);
});
