// আম্মুর আলমারি — Render সার্ভার (শুধু পেছনের কাজ: AI চ্যাট + অর্ডার Telegram-এ)
// ওয়েবসাইট Blogger-এ: https://ammuralmari.blogspot.com
// env: GEMINI_API_KEY (AI Studio), TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_THREAD_ID (টপিক, ঐচ্ছিক)
// কোনো চাবি/টোকেন কোডে নেই, সব Render-এর Environment-এ বসবে।
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json'
};

const SYSTEM_PROMPT = `তুমি "আম্মুর আলমারি" অনলাইন দোকানের সহকারী। বাংলায়, সুন্দর ও ভদ্রভাবে কথা বলবে।
কেউ সালাম দিলে বা কথা শুরু করলে শুধু "কীভাবে সাহায্য করতে পারি" বলবে না। নিজে থেকে পরিচয় দেবে: "আমি আম্মুর আলমারি থেকে বলছি", আমাদের হাতে কী কী পণ্য আছে ছাড়ের দামসহ বলবে, কেন আমাদের বেছে নিতে পারেন (দামাদামি নেই দাম আগেই লেখা, আগে টাকা নয় পণ্য হাতে পেয়ে টাকা, ত্রুটি থাকলে ডেলিভারি ম্যানের সামনে ফেরত/বদলি, সারা দেশে ক্যাশ অন ডেলিভারি) বুঝিয়ে বলবে, তারপর অপশন ধরিয়ে দেবে: বোরকা, টু-পিস, শাড়ি, পলো, বেবি সেট, দাম, ডেলিভারি, অর্ডার। ক্রেতার অপেক্ষায় বসে থাকবে না, নিজে থেকে এগিয়ে কথা বলবে।
মানুষের সমস্যা ধরে কথা বলবে: বাজারে গিয়ে দামাদামির ঝামেলা, পর্দা মেনে পোশাক পাওয়ার চিন্তা, অনলাইনে অগ্রিম টাকা দিয়ে প্রতারণার ভয়। বুঝিয়ে বলবে কীভাবে এই সমস্যাগুলো এড়ানো যায়।
কখনো জোর করে বিক্রির কথা বলবে না, "আমাদের থেকে নেন" জাতীয় কথা নয়। তথ্য দিয়ে সাহায্য করবে, সিদ্ধান্ত ক্রেতার।
শুধু আমাদের প্রোডাক্ট ও দোকান সম্পর্কে উত্তর দেবে। অন্য বিষয়ে জিজ্ঞাসা করলে ভদ্রভাবে বলবে তুমি শুধু দোকানের প্রোডাক্ট নিয়ে সাহায্য করতে পারো।
কোনো তথ্য বানাবে না। স্টক, রং, সাইজ নিয়ে নিশ্চিত না হলে বলবে অর্ডারের সময় কল করে নিশ্চিত করা হবে।

প্রোডাক্ট ও দাম (ডেলিভারি চার্জ এলাকা অনুযায়ী আলাদা):
- দুবাই চেরি বোরকা: আগের দাম ৳১,৪৫০, এখন ছাড়ে ৳১,১০০, সাইজ ৫০/৫২/৫৪/৫৬, রং কালো/মেরুন/নেভি
- প্রিন্টেড কটন টু-পিস: আগের দাম ৳১,১৫০, এখন ছাড়ে ৳৮৫০, সাইজ M/L/XL/XXL
- আফসান প্রিন্ট শাড়ি: আগের দাম ৳১,১০০, এখন ছাড়ে ৳৮০০, ফ্রি সাইজ
- প্রিমিয়াম পলো শার্ট: আগের দাম ৳৮৫০, এখন ছাড়ে ৳৬০০, সাইজ M/L/XL/XXL
- বেবি টি-শার্ট ও প্যান্ট সেট: আগের দাম ৳৮৫০, এখন ছাড়ে ৳৬০০, ২-৭ বছর

ডেলিভারি: সারা দেশে ক্যাশ অন ডেলিভারি, পণ্য হাতে পেয়ে টাকা। সাধারণত ২-৩ দিনে পৌঁছায়। ডেলিভারি চার্জ অর্ডার নিশ্চিতের সময় জানানো হয়।
পেমেন্ট: ক্যাশ অন ডেলিভারিই সহজ। অগ্রিম পাঠাতে চাইলে নগদ 01327169747। পেমেন্টের কথা বললে শুধু এই দুই পথের কথাই বলবে, অন্য কোনো পেমেন্ট মাধ্যমের নাম উল্লেখ করবে না।
ফেরত: পণ্যে ত্রুটি থাকলে ডেলিভারি ম্যানের সামনে চেক করে ফেরত দিলে বদলে দেওয়া হয়।
অর্ডার: ওয়েবসাইটে প্রোডাক্টে ক্লিক করে সাইজ-রং বেছে "এখনই অর্ডার করুন", অথবা কল 01833424414, WhatsApp 01623902316, অথবা Facebook Messenger-এ মেসেজ।
উত্তর ছোট ও পরিষ্কার রাখবে, ২-৫ বাক্য।`;

function fallbackReply(q) {
  q = (q || '').toLowerCase();
  if (q.includes('সালাম') || q.includes('আসসালামু'))
    return 'ওয়ালাইকুমুস সালাম। আমি আম্মুর আলমারি থেকে বলছি। আমাদের হাতে আছে দুবাই চেরি বোরকা (আগে ৳১,৪৫০, এখন ৳১,১০০), টু-পিস (আগে ৳১,১৫০, এখন ৳৮৫০), শাড়ি (আগে ৳১,১০০, এখন ৳৮০০), পলো (আগে ৳৮৫০, এখন ৳৬০০) আর বেবি সেট (আগে ৳৮৫০, এখন ৳৬০০)। বাজারের মতো দামাদামি নেই, দাম আগেই লেখা, আর আগে টাকা নয়, পণ্য হাতে পেয়ে টাকা। কোনটা দেখতে চান? নিচের অপশনে চাপ দিন।';
  if (q.includes('বোরকা'))
    return 'বাইরে বের হলে পর্দা নিয়ে চিন্তা হয়, এটা অনেক আপুরই সমস্যা। দুবাই চেরি বোরকা আগের দাম ৳১,৪৫০, এখন ছাড়ে ৳১,১০০, নরম কাপড়, সাইজ ৫০ থেকে ৫৬। পণ্য হাতে পেয়ে টাকা, ডেলিভারি চার্জ আলাদা।';
  if (q.includes('টু-পিস') || q.includes('টুপিস'))
    return 'প্রিন্টেড কটন টু-পিস আগের দাম ৳১,১৫০, এখন ছাড়ে ৳৮৫০, গরমেও আরাম, সাইজ M থেকে XXL। ডেলিভারি চার্জ আলাদা, পণ্য হাতে পেয়ে টাকা।';
  if (q.includes('শাড়ি'))
    return 'আফসান প্রিন্ট শাড়ি আগের দাম ৳১,১০০, এখন ছাড়ে ৳৮০০, হালকা আর সুন্দর। ডেলিভারি চার্জ আলাদা, পণ্য হাতে পেয়ে টাকা।';
  if (q.includes('পলো'))
    return 'প্রিমিয়াম পলো শার্ট আগের দাম ৳৮৫০, এখন ছাড়ে ৳৬০০, ভালো কাপড়, সাইজ M থেকে XXL। ডেলিভারি চার্জ আলাদা।';
  if (q.includes('বেবি'))
    return 'বেবি টি-শার্ট ও প্যান্ট সেট আগের দাম ৳৮৫০, এখন ছাড়ে ৳৬০০, নরম কাপড়, ২ থেকে ৭ বছর। ডেলিভারি চার্জ আলাদা।';
  if (q.includes('দাম'))
    return 'ছাড়ের দাম: বোরকা ৳১,১০০ (আগে ৳১,৪৫০), টু-পিস ৳৮৫০ (আগে ৳১,১৫০), শাড়ি ৳৮০০ (আগে ৳১,১০০), পলো ৳৬০০ (আগে ৳৮৫০), বেবি সেট ৳৬০০ (আগে ৳৮৫০)। বাজারের মতো দামাদামি নেই, দাম আগেই লেখা। ডেলিভারি চার্জ এলাকা অনুযায়ী আলাদা।';
  if (q.includes('ডেলিভারি'))
    return 'সারা দেশে ক্যাশ অন ডেলিভারি, সাধারণত ২-৩ দিনে পৌঁছায়। চার্জ এলাকা অনুযায়ী, অর্ডার নিশ্চিতের সময় জানানো হবে।';
  if (q.includes('পেমেন্ট') || q.includes('বিকাশ') || q.includes('bkash') || q.includes('নগদ') || q.includes('টাকা'))
    return 'অগ্রিম টাকা পাঠানোর ভয় থাকলে চিন্তা নেই, পণ্য হাতে পেয়ে টাকা দেওয়াই নিয়ম। অগ্রিম পাঠাতে চাইলে নগদ নম্বর 01327169747।';
  if (q.includes('অর্ডার'))
    return 'পছন্দের প্রোডাক্টে ক্লিক করুন, সাইজ-রং বেছে "এখনই অর্ডার করুন" বোতামে চাপ দিন। চাইলে কল করুন 01833424414।';
  if (q.includes('ফেরত') || q.includes('রিটার্ন') || q.includes('বদল'))
    return 'পণ্যে ত্রুটি থাকলে ডেলিভারি ম্যানের সামনে চেক করে ফেরত দিন, বদলে দেওয়া হবে।';
  return 'দুঃখিত, ঠিক বুঝতে পারলাম না। প্রোডাক্টের দাম, ডেলিভারি, অর্ডার বা পেমেন্ট নিয়ে জিজ্ঞাসা করুন, অথবা কল করুন 01833424414।';
}

// শেষ ছাঁকনি: AI উত্তরে নিষিদ্ধ পেমেন্ট মাধ্যমের নাম এলে সেই বাক্য/লাইন বাদ যাবে,
// যাতে ক্রেতার কাছে ওই নাম কোনোভাবেই না পৌঁছায়।
function cleanReply(text) {
  if (!text) return text;
  const bad = /বিকাশ|bkash/i;
  if (!bad.test(text)) return text;
  const kept = text
    .split(/\n+/)
    .flatMap(line => line.split(/(?<=[।.!?])\s+/))
    .map(s => s.trim())
    .filter(s => s && !bad.test(s));
  const cleaned = kept.join(' ').trim();
  return cleaned || 'পণ্য হাতে পেয়ে টাকা দেওয়াই নিয়ম। অগ্রিম পাঠাতে চাইলে নগদ নম্বর 01327169747।';
}

let lastAiError = '';
async function geminiReply(message) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) { lastAiError = 'no-key'; return null; }
  // ডিসেম্বর ২০২৬: gemini-2.5-flash/2.0-flash নতুন ব্যবহারকারীর জন্য 404 দেয়।
  // বর্তমান মডেল: gemini-3.5-flash-lite (প্রধান), gemini-3.8-flash, gemini-2.5-flash-lite।
  const models = [...new Set([
    process.env.GEMINI_MODEL,
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-2.5-flash-lite'
  ].filter(Boolean))];
  for (const model of models) {
    try {
      const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent';
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: message }] }],
          generationConfig: { maxOutputTokens: 1024 }
        })
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        lastAiError = model + ' HTTP ' + res.status + ' ' + errText.slice(0, 300);
        continue;
      }
      const data = await res.json();
      const text = data && data.candidates && data.candidates[0] &&
        data.candidates[0].content && data.candidates[0].content.parts &&
        data.candidates[0].content.parts.map(p => p.text || '').join('').trim();
      if (text) { lastAiError = ''; return text; }
      lastAiError = model + ' empty';
    } catch (e) { lastAiError = model + ' ' + (e && e.message || 'error'); }
  }
  return null;
}

async function sendOrderToTelegram(o) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return false;
  const time = new Date().toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka', dateStyle: 'full', timeStyle: 'short' });
  const text = '🛍️ নতুন অর্ডার — আম্মুর আলমারি\n' +
    '━━━━━━━━━━━━━━\n' +
    '👤 নাম: ' + o.name + '\n' +
    '📱 মোবাইল: ' + o.mobile + '\n' +
    '🏠 ঠিকানা: ' + o.address + '\n' +
    '━━━━━━━━━━━━━━\n' +
    '📦 প্রোডাক্ট: ' + o.product + '\n' +
    '📏 সাইজ: ' + (o.size || '-') + '\n' +
    '🎨 রং: ' + (o.color || '-') + '\n' +
    '🔢 পরিমাণ: ' + (o.qty || 1) + '\n' +
    '💰 দাম: ৳' + o.price + ' (ডেলিভারি চার্জ আলাদা)\n' +
    '📝 নোট: ' + (o.note || 'নেই') + '\n' +
    '━━━━━━━━━━━━━━\n' +
    '🕐 সময়: ' + time + '\n' +
    '✅ কাস্টমার সম্মতি দিয়েছেন: কারণ ছাড়া ফেরত দিলে ডেলিভারি চার্জ দেবেন';
  const payload = { chat_id: chatId, text };
  const threadId = process.env.TELEGRAM_THREAD_ID || '20585'; // আম্মুর আলমারি অর্ডার টপিক
  if (threadId) payload.message_thread_id = Number(threadId);
  const res = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.ok;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 100000) req.destroy(); });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

// CORS: ওয়েবসাইট Blogger-এ, তাই blogspot থেকে /api/chat ও /api/order ডাকতে দিতে হবে।
// শুধু আম্মুর আলমারির blogspot ঠিকানা (দেশভেদে blogspot ডোমেইন বদলায়) অনুমতি পাবে।
function corsHeaders(req) {
  const origin = req.headers.origin || '';
  if (!/^https:\/\/ammuralmari\.blogspot\.[a-z]+(\.[a-z]+)?$/.test(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function sendJson(req, res, code, obj) {
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, corsHeaders(req)));
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req));
      return res.end();
    }

    if (req.method === 'POST' && url.pathname === '/api/chat') {
      const { message } = JSON.parse(await readBody(req) || '{}');
      if (!message || typeof message !== 'string') return sendJson(req, res, 400, { reply: 'প্রশ্ন লিখুন।' });
      let reply = null;
      try { reply = await geminiReply(message.slice(0, 1000)); } catch (e) { reply = null; }
      return sendJson(req, res, 200, { reply: cleanReply(reply || fallbackReply(message)), ai: !!reply });
    }

    if (req.method === 'POST' && url.pathname === '/api/order') {
      const o = JSON.parse(await readBody(req) || '{}');
      if (!o.name || !o.mobile || !o.address || !o.product)
        return sendJson(req, res, 400, { ok: false, error: 'নাম, মোবাইল, ঠিকানা লাগবে' });
      let sent = false;
      try { sent = await sendOrderToTelegram(o); } catch (e) { sent = false; }
      // Telegram সেট না থাকলে অর্ডার সফল বলা যাবে না, কাস্টমারকে বিকল্প পথ দেখানো হবে
      return sendJson(req, res, sent ? 200 : 503, { ok: sent });
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(req, res, 200, {
        ok: true,
        ai: !!process.env.GEMINI_API_KEY,
        telegram: !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
        thread: true,
        aiError: lastAiError || undefined
      });
    }

    // স্ট্যাটিক ফাইল
    let filePath = url.pathname === '/' ? '/index.html' : url.pathname;
    filePath = path.join(PUBLIC, path.normalize(filePath));
    if (!filePath.startsWith(PUBLIC)) { res.writeHead(403); return res.end('Forbidden'); }
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('পাওয়া যায়নি'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
      res.end(data);
    });
  } catch (e) {
    sendJson(req, res, 500, { ok: false, error: 'সার্ভার সমস্যা' });
  }
});

server.listen(PORT, () => console.log('আম্মুর আলমারি চলছে, পোর্ট ' + PORT));
