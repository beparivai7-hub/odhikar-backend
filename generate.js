// Server-side Gemini handler for Vercel, Node.js (server.js), and Netlify Functions.
// Set GEMINI_API_KEY in your hosting environment variables or .env file.

const MODELS = ["gemini-3-flash-preview", "gemini-2.5-flash"];

function cleanJsonText(raw) {
  return String(raw || "")
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

async function callGeminiModel(model, apiKey, systemInstruction, userPrompt) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 50000);

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: String(systemInstruction || "") }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.65,
            maxOutputTokens: 2048
          }
        })
      }
    );

    const data = await resp.json().catch(() => ({}));
    return { ok: resp.ok, status: resp.status, data };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function generateWithGemini(apiKey, systemInstruction, userPrompt) {
  if (!apiKey) {
    return {
      status: 500,
      body: {
        error:
          "সার্ভারে GEMINI_API_KEY সেট করা হয়নি। আপনার হোস্টিং ড্যাশবোর্ডে (Environment Variables) বা .env ফাইলে GEMINI_API_KEY যোগ করুন।"
      }
    };
  }

  let lastStatus = 500;
  let lastError = "এআই সার্ভার থেকে উত্তর পাওয়া যায়নি।";

  for (const model of MODELS) {
    try {
      const result = await callGeminiModel(model, apiKey, systemInstruction, userPrompt);
      if (result.ok) {
        const rawText = result.data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const cleaned = cleanJsonText(rawText);
        if (cleaned) {
          return { status: 200, body: { text: cleaned } };
        }
        lastError = "এআই খালি উত্তর দিয়েছে। আবার চেষ্টা করুন।";
      } else {
        lastStatus = result.status || 500;
        lastError = result.data?.error?.message || lastError;
        // Fallback to next model only on model availability/timeout/rate issues
        if (lastStatus !== 404 && lastStatus !== 429 && lastStatus < 500) {
          break;
        }
      }
    } catch (err) {
      lastStatus = err.name === "AbortError" ? 504 : 502;
      lastError = err.message || lastError;
    }
  }

  return { status: lastStatus, body: { error: lastError } };
}

async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const { systemInstruction, userPrompt } = body;

  if (!userPrompt || typeof userPrompt !== "string") {
    return res.status(400).json({ error: "পরিস্থিতির বিবরণ সঠিকভাবে পাঠানো হয়নি।" });
  }

  const result = await generateWithGemini(apiKey, systemInstruction, userPrompt);
  return res.status(result.status).json(result.body);
}

module.exports = handler;
module.exports.generateWithGemini = generateWithGemini;
