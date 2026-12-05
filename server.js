// অধিকার (Odhikar) — Backend
// Zero-dependency Node.js server. No npm install needed.
// Run locally:  node server.js   (after setting GEMINI_API_KEY)
// API key is ONLY read from the environment — never from the app, never in code.
// Endpoints:
//   GET  /health        -> { ok: true, key: true/false }
//   POST /generate      -> { systemInstruction, userPrompt } -> { text: "..." }
//   POST /api/generate  -> same (original web app path)
const http = require("http");
const fs = require("fs");
const path = require("path");
const { generateWithGemini } = require("./generate");

function loadDotEnv() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i <= 0) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}
loadDotEnv();

// সার্ভার-পক্ষের নিরাপত্তা নিয়ম (মাস্টার প্ল্যান §১০) — ক্লায়েন্ট যা-ই পাঠাক,
// এই নিয়ম সবসময় প্রযোজ্য হবে; ক্লায়েন্টের নির্দেশ এটিকে বদলাতে পারবে না।
const SERVER_GUARDRAILS = [
  "তুমি অধিকার অ্যাপের লেখা গুছানোর সহকারী। তোমার কাজ শুধু ব্যবহারকারীর দেওয়া বক্তব্যের ভাষা ও কাঠামো গুছিয়ে দেওয়া।",
  "কঠোর নিয়ম:",
  "- ব্যবহারকারী যা বলেননি, তা ঘটনা, দাবি, প্রমাণ, নাম, তারিখ, টাকার অঙ্ক বা আইনের ধারা হিসেবে যোগ করবে না।",
  "- কাউকে আইনভঙ্গকারী, অপরাধী বা দোষী বলবে না।",
  "- নির্দিষ্ট আইনের ধারা, সময়সীমা বা অধিকার নিশ্চিতভাবে বানিয়ে বলবে না।",
  "- ব্যবহারকারীর হয়ে অভিযোগ জমা দেবে না, বার্তা পাঠাবে না।",
  "- মূল বক্তব্যের অর্থ বদলাবে না; শুধু বানান, বিরামচিহ্ন, বাক্য গঠন ও ধারাবাহিকতা ঠিক করবে।",
  'উত্তর সবসময় JSON হবে: {"draft": "গুছানো লেখা", "changes": ["কী বদলানো হয়েছে", ...]}।'
].join("\n");

function buildSystemInstruction(clientInstruction) {
  const extra = typeof clientInstruction === "string" ? clientInstruction.trim() : "";
  return extra ? SERVER_GUARDRAILS + "\n\nব্যবহারকারীর অনুরোধের প্রসঙ্গ:\n" + extra : SERVER_GUARDRAILS;
}

// সাধারণ rate limit — এক IP থেকে ১৫ মিনিটে সর্বোচ্চ ২০টি অনুরোধ।
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const rateMap = new Map();
function isRateLimited(ip) {
  const now = Date.now();
  const rec = rateMap.get(ip);
  if (!rec || now > rec.resetAt) {
    rateMap.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  rec.count += 1;
  return rec.count > RATE_LIMIT;
}

const PORT = Number(process.env.PORT) || 3000;

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 1024 * 1024) { reject(new Error("Payload too large")); req.destroy(); }
    });
    req.on("end", () => { try { resolve(JSON.parse(data || "{}")); } catch { reject(new Error("Invalid JSON")); } });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }

  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);

  if (urlPath === "/health" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(JSON.stringify({ ok: true, key: Boolean((process.env.GEMINI_API_KEY || "").trim()) }));
  }

  if ((urlPath === "/generate" || urlPath === "/api/generate") && req.method === "POST") {
    try {
      const ip = req.socket.remoteAddress || "unknown";
      if (isRateLimited(ip)) {
        res.writeHead(429, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ error: "অনেক বেশি অনুরোধ হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" }));
      }
      const { systemInstruction, userPrompt } = await readJsonBody(req);
      if (!userPrompt || typeof userPrompt !== "string") {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ error: "পরিস্থিতির বিবরণ সঠিকভাবে পাঠানো হয়নি।" }));
      }
      if (userPrompt.length > 8000) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ error: "লেখাটি অনেক বড়। ৮০০০ অক্ষরের মধ্যে লিখুন।" }));
      }
      const apiKey = (process.env.GEMINI_API_KEY || "").trim();
      const result = await generateWithGemini(apiKey, buildSystemInstruction(systemInstruction), userPrompt);
      res.writeHead(result.status, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify(result.body));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ error: err.message || "Bad request" }));
    }
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: "Not found. Use POST /generate or GET /health." }));
});

server.listen(PORT, () => {
  console.log(`Odhikar backend running at http://localhost:${PORT}`);
  console.log(`GEMINI_API_KEY loaded: ${process.env.GEMINI_API_KEY ? "YES" : "NO (set GEMINI_API_KEY in .env)"}`);
});
