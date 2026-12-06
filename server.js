// অধিকার (Odhikar) — Backend
// Zero-dependency Node.js server. No npm install needed.
// Run locally:  node server.js   (after setting GEMINI_API_KEY)
// API key is ONLY read from the environment — never from the app, never in code.
// Endpoints:
//   GET  /health        -> { ok: true, key: true/false }
//   POST /generate      -> { systemInstruction, userPrompt } -> { text: "..." }
//   POST /api/generate  -> same (original web app path)
//   POST /save          -> { filename, mime, data(base64) } -> { ok, url, file, expiresIn }
//   GET  /s/<id>        -> শেয়ার/প্রিভিউ পাতা (Open Graph ট্যাগসহ) — লিংক শেয়ার করলে ছবিসহ কার্ড দেখায়
//   GET  /f/<id>        -> serves a file saved via /save (24 h, then gone)
const http = require("http");
const crypto = require("crypto");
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

function readJsonBody(req, maxBytes) {
  const limit = maxBytes || 1024 * 1024;
  return new Promise((resolve, reject) => {
    let data = "";
    let failed = false;
    req.on("data", (c) => {
      if (failed) return;
      data += c;
      if (data.length > limit) {
        failed = true;
        const err = new Error("Payload too large");
        err.status = 413;
        reject(err);
        req.destroy();
      }
    });
    req.on("end", () => {
      if (failed) return;
      try { resolve(JSON.parse(data || "{}")); } catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

// ---- /save: তৈরি ফাইলের অস্থায়ী https লিংক ----
// অ্যাপের ডাউনলোড WebView-এ blob: লিংক দিয়ে হয় না (WebView-এর নিজের
// ডাউনলোড ম্যানেজার নেই, blob: ডাউনলোড করা যায় না)। তাই তৈরি ফাইলটি
// (JPEG ছবি / PDF) এখানে ২৪ ঘণ্টার জন্য রেখে আসল https লিংক দেওয়া হয় —
// https লিংকই WebView/ব্রাউজার ডাউনলোড করতে পারে। ফাইল শুধু মেমরিতে
// থাকে, ডিস্কে কিছু লেখা হয় না; ফাইলের কনটেন্ট কখনো লগ হয় না।
// /save দুটি লিংক দেয়: url = /s/<id> শেয়ার/প্রিভিউ পাতা (Open Graph
// ট্যাগসহ — WhatsApp/Telegram/Facebook-এ ছবিসহ কার্ড দেখায়), file =
// /f/<id> সরাসরি ডাউনলোড লিংক।
const SAVE_TTL_MS = 24 * 60 * 60 * 1000;        // মেয়াদ ২৪ ঘণ্টা
const SAVE_TTL_SECONDS = 24 * 60 * 60;          // 86400
const SAVE_MAX_FILES = 20;                   // সর্বোচ্চ ২০টি ফাইল
const SAVE_MAX_BYTES = 2 * 1024 * 1024;      // ডিকোড করে সর্বোচ্চ ~২ MB
const SAVE_MAX_BODY = 4 * 1024 * 1024;       // base64 + JSON মিলিয়ে সর্বোচ্চ ~৪ MB
const SAVE_ALLOWED_MIME = new Set(["image/jpeg", "application/pdf"]);
const saveStore = new Map(); // id -> { buf, mime, filename, expiresAt }

// ছোট URL-safe আইডি — ৬ বাইট base64url = ৮ অক্ষর (যেমন "aB3x9QzT")
function makeShortId() {
  let id;
  do { id = crypto.randomBytes(6).toString("base64url"); } while (saveStore.has(id));
  return id;
}

// পুরনো ৩২-অক্ষরের hex আইডি ও নতুন ৮-অক্ষরের আইডি — দুটোই চলে
function lookupSave(id) {
  if (!/^[A-Za-z0-9_-]{8}$/.test(id) && !/^[0-9a-f]{32}$/.test(id)) return undefined;
  return saveStore.get(id);
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function saveCleanup() {
  const now = Date.now();
  for (const [id, f] of saveStore) {
    if (f.expiresAt <= now) saveStore.delete(id);
  }
  // সবচেয়ে পুরনো ফাইল বাদ দিয়ে সর্বোচ্চ সংখ্যা বজায় রাখা
  while (saveStore.size > SAVE_MAX_FILES) {
    let oldestId = null;
    let oldestAt = Infinity;
    for (const [id, f] of saveStore) {
      if (f.expiresAt < oldestAt) { oldestAt = f.expiresAt; oldestId = id; }
    }
    if (!oldestId) break;
    saveStore.delete(oldestId);
  }
}

function sanitizeFilename(name) {
  let s = String(name || "file").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim();
  if (!s || s === "." || s === "..") s = "file";
  if (s.length > 100) s = s.slice(0, 100);
  return s;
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

  // ---- POST /save: তৈরি ফাইল জমা দিয়ে অস্থায়ী https লিংক নেওয়া ----
  if (urlPath === "/save" && req.method === "POST") {
    try {
      const ip = req.socket.remoteAddress || "unknown";
      if (isRateLimited(ip)) {
        res.writeHead(429, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ error: "অনেক বেশি অনুরোধ হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" }));
      }
      const { filename, mime, data } = await readJsonBody(req, SAVE_MAX_BODY);
      if (!data || typeof data !== "string" || !mime || typeof mime !== "string" || !SAVE_ALLOWED_MIME.has(mime)) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ error: "ফাইলের ধরন বা তথ্য সঠিক নয়। শুধু JPEG ছবি বা PDF পাঠানো যায়।" }));
      }
      const clean = data.replace(/\s/g, "");
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 !== 0) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ error: "ফাইলের তথ্য সঠিক base64 নয়।" }));
      }
      const buf = Buffer.from(clean, "base64");
      if (buf.length === 0) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ error: "ফাইলটি খালি।" }));
      }
      if (buf.length > SAVE_MAX_BYTES) {
        res.writeHead(413, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ error: "ফাইলটি অনেক বড়। সর্বোচ্চ ২ MB পর্যন্ত পাঠানো যায়।" }));
      }
      // ফাইলের আসল ধরন যাচাই (JPEG: FF D8 FF; PDF: %PDF) — mime মিথ্যা বললেও ধরা পড়বে
      const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
      const isPdf = buf.slice(0, 4).toString("latin1") === "%PDF";
      if ((mime === "image/jpeg" && !isJpeg) || (mime === "application/pdf" && !isPdf)) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ error: "ফাইলের ধরনের সঙ্গে এর ভেতরের তথ্য মিলছে না।" }));
      }
      saveCleanup();
      const id = makeShortId();
      saveStore.set(id, {
        buf,
        mime,
        filename: sanitizeFilename(filename),
        expiresAt: Date.now() + SAVE_TTL_MS
      });
      saveCleanup();
      const base = (process.env.PUBLIC_BASE_URL || "https://odhikar-backend-bxvf.onrender.com").replace(/\/+$/, "");
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ ok: true, url: base + "/s/" + id, file: base + "/f/" + id, expiresIn: SAVE_TTL_SECONDS }));
    } catch (err) {
      const status = err.status === 413 ? 413 : 400;
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ error: err.message || "Bad request" }));
    }
  }

  // ---- GET /s/<id>: শেয়ার/প্রিভিউ পাতা (Open Graph ট্যাগসহ) ----
  // WhatsApp/Telegram/Facebook-এ এই লিংক শেয়ার করলে ছবিসহ কার্ড দেখায়।
  // পাতায় ছবিটা দেখা যায় আর "ডাউনলোড করুন" বোতামে /f/<id> খোলে।
  if (urlPath.startsWith("/s/") && req.method === "GET") {
    saveCleanup();
    const id = urlPath.slice(3);
    const f = lookupSave(id);
    if (!f) {
      res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
      return res.end("<!DOCTYPE html><html lang=\"bn\"><head><meta charset=\"utf-8\"><title>পাওয়া যায়নি — কাগজ</title></head><body style=\"font-family:sans-serif;text-align:center;padding:40px\"><h1>ফাইলটি পাওয়া যায়নি</h1><p>লিংকটির মেয়াদ শেষ হয়েছে বা ফাইলটি আর নেই।</p></body></html>");
    }
    const base = (process.env.PUBLIC_BASE_URL || "https://odhikar-backend-bxvf.onrender.com").replace(/\/+$/, "");
    const fileUrl = base + "/f/" + id;
    const name = escapeHtml(f.filename);
    const preview = f.mime === "image/jpeg"
      ? "<img src=\"" + fileUrl + "\" alt=\"" + name + "\" style=\"max-width:100%;border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,.2)\">"
      : "<p style=\"font-size:48px;margin:8px 0\">📄</p><p>" + name + " (PDF)</p>";
    const html = "<!DOCTYPE html><html lang=\"bn\"><head><meta charset=\"utf-8\">"
      + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
      + "<title>" + name + " — কাগজ</title>"
      + "<meta property=\"og:title\" content=\"" + name + "\">"
      + "<meta property=\"og:description\" content=\"কাগজ অ্যাপে তৈরি\">"
      + "<meta property=\"og:image\" content=\"" + fileUrl + "\">"
      + "<meta property=\"og:type\" content=\"website\">"
      + "<meta property=\"og:url\" content=\"" + base + "/s/" + id + "\">"
      + "</head><body style=\"font-family:sans-serif;text-align:center;padding:24px;max-width:640px;margin:0 auto\">"
      + "<h1 style=\"font-size:20px\">" + name + "</h1>"
      + preview
      + "<p><a href=\"" + fileUrl + "\" download style=\"display:inline-block;margin-top:20px;padding:12px 28px;background:#0f766e;color:#fff;border-radius:10px;text-decoration:none;font-size:18px\">ডাউনলোড করুন</a></p>"
      + "<p style=\"color:#666;font-size:14px\">কাগজ অ্যাপে তৈরি</p>"
      + "</body></html>";
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(html);
  }

  // ---- GET /f/<id>: জমা দেওয়া ফাইল ডাউনলোড করা ----
  // ছবি inline দেওয়া হয় (ব্রাউজার/চ্যাটে সরাসরি দেখায়), PDF attachment থাকে।
  if (urlPath.startsWith("/f/") && req.method === "GET") {
    saveCleanup();
    const id = urlPath.slice(3);
    const f = lookupSave(id);
    if (!f) {
      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ error: "ফাইলটি পাওয়া যায়নি বা মেয়াদ শেষ হয়েছে।" }));
    }
    const asciiName = f.filename.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "_");
    const disp = f.mime === "image/jpeg"
      ? "inline; filename=\"" + asciiName + "\"; filename*=UTF-8''" + encodeURIComponent(f.filename)
      : 'attachment; filename="' + asciiName + '"; filename*=UTF-8\'\'' + encodeURIComponent(f.filename);
    res.writeHead(200, {
      "Content-Type": f.mime,
      "Content-Disposition": disp,
      "Content-Length": f.buf.length,
      "Cache-Control": "no-store"
    });
    return res.end(f.buf);
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: "Not found. Use POST /generate, POST /save, GET /s/<id> or GET /health." }));
});

server.listen(PORT, () => {
  console.log(`Odhikar backend running at http://localhost:${PORT}`);
  console.log(`GEMINI_API_KEY loaded: ${process.env.GEMINI_API_KEY ? "YES" : "NO (set GEMINI_API_KEY in .env)"}`);
});
