

const express = require("express");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const app = express();

app.use(express.json({ limit: "1mb" }));

const API_KEY = process.env.GEMINI_API_KEY;

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "JARVIS MONEY AI Backend Online"
  });
});

app.post("/task", async (req, res) => {
  try {
    const task = req.body.task;

    if (!task || typeof task !== "string") {
      return res.status(400).json({
        success: false,
        error: "Valid task is required"
      });
    }

    if (!API_KEY) {
      return res.status(500).json({
        success: false,
        error: "Gemini API key is missing"
      });
    }

    const genAI = new GoogleGenerativeAI(API_KEY);

    const model = genAI.getGenerativeModel({
      model: "gemini-2.5-flash"
    });

    const result = await model.generateContent(
      `You are JARVIS MONEY AI.
      Help the user complete digital tasks.
      Give practical step-by-step solutions.
      Never claim a task is completed unless verified.
      Never make payments, financial transactions,
      or external commitments without approval.

      User task: ${task}`
    );

    res.json({
      success: true,
      response: result.response.text()
    });

  } catch (error) {
    console.error("AI ERROR:", error.message);

    res.status(500).json({
      success: false,
      error: "AI task processing failed"
    });
  }
});

const PORT = process.env.PORT || 10000;

app.listen(PORT, "0.0.0.0", () => {
  console.log("JARVIS MONEY AI running on port " + PORT);
});
