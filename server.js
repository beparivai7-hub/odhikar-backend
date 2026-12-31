// ওয়েবসাইট ইকোসিস্টেম — MVP ব্যাকএন্ড (কোনো বাইরের প্যাকেজ ছাড়া, শুধু Node)
// ডাটা: JSON ফাইল (data/db.json)। পরে ফ্রি ডাটাবেসে যাওয়ার মতো করে স্তর আলাদা রাখা।
// গোপন জিনিস শুধু env দিয়ে: CONTROL_PASSWORD, TELEGRAM_BOT_TOKEN,
// TELEGRAM_CHAT_ID, TELEGRAM_WEBHOOK_SECRET — কোডে কখনো নয়।
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3400;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------- ক্যাটালগ: থিম, প্যাকেজ, বাড়তি সুবিধা ----------
const THEMES = [
  { id: 'poshak', name: 'পোশাকের দোকান', desc: 'বোরকা, শাড়ি, পোশাকের জন্য', c1: '#7a1f2b', c2: '#c98a5a', sample: 'আম্মুর আলমারি' },
  { id: 'modhu', name: 'মধু ও খাবার', desc: 'মধু, ঘি, খাঁটি খাবারের জন্য', c1: '#b96a00', c2: '#e8b13c', sample: 'খাঁটি মধু ঘর' },
  { id: 'prosadhoni', name: 'প্রসাধনী', desc: 'ত্বক, চুল ও সৌন্দর্যের পণ্যের জন্য', c1: '#8e3a6b', c2: '#e3a6c4', sample: 'রূপের যত্ন' },
  { id: 'islami', name: 'ইসলামিক পণ্য', desc: 'আতর, টুপি, বই ও সুন্নাহ পণ্যের জন্য', c1: '#14532d', c2: '#b9975b', sample: 'সুন্নাহ শপ' },
  { id: 'gadget', name: 'গ্যাজেট ও ইলেকট্রনিক্স', desc: 'ঘড়ি, হেডফোন, ছোট গ্যাজেটের জন্য', c1: '#172554', c2: '#38bdf8', sample: 'গ্যাজেট ঘর' },
  { id: 'juta', name: 'জুতা ও ব্যাগ', desc: 'জুতা, ব্যাগ ও ফ্যাশন পণ্যের জন্য', c1: '#3f2a1d', c2: '#c08552', sample: 'স্টাইল হাউস' },
  { id: 'baccha', name: 'বাচ্চাদের পণ্য', desc: 'বাচ্চাদের পোশাক ও খেলনার জন্য', c1: '#0e7490', c2: '#fbbf24', sample: 'ছোট্ট সোনা' },
  { id: 'ghor', name: 'ঘর সাজানো', desc: 'হোম ডেকর ও ঘরের জিনিসের জন্য', c1: '#5b4a3f', c2: '#a8b79a', sample: 'ঘরের সাজ' },
  { id: 'krishi', name: 'কৃষি ও গ্রামের পণ্য', desc: 'গুড়, চাল, শুকনো খাবারের জন্য', c1: '#3f6212', c2: '#d9a441', sample: 'গ্রামের বাজার' },
  { id: 'sadharon', name: 'সাধারণ দোকান', desc: 'সব ধরনের পণ্যের জন্য', c1: '#1f5c4d', c2: '#5aa98c', sample: 'আমার দোকান' },
];
const PLANS = [
  { id: 'landing', name: 'এক পণ্যের পেজ', price: 999, bestFor: 'একটা পণ্য নিয়েই যাঁরা কাজ করেন, তাঁদের জন্য সেরা', features: ['এক পাতায় পণ্যের সব কথা আর অর্ডার ফর্ম', 'ক্যাশ অন ডেলিভারি অর্ডার', 'WhatsApp ও কল বাটন', 'নিজের অ্যাডমিন প্যানেল'] },
  { id: 'shop', name: 'পুরো দোকান', price: 1999, bestFor: 'অনেক পণ্যের দোকানের জন্য সেরা', features: ['যত খুশি পণ্য পোস্ট করা যাবে', 'ক্যাটাগরি আর ছাড়ের দাম', 'প্রতিটা পণ্যের আলাদা লিংক', 'অর্ডার এলে প্যানেল ও জিমেইলে খবর'] },
  { id: 'smart', name: 'স্মার্ট দোকান', price: 2999, bestFor: 'সহজে পোস্ট করতে চান যাঁরা, তাঁদের জন্য সেরা', tag: 'সবচেয়ে পছন্দের', features: ['পুরো দোকানের সব সুবিধা', 'টেলিগ্রামে ছবি পাঠালেই ওয়েবসাইটে উঠবে', 'স্টক শেষ হলে এক চাপে বন্ধ', 'অর্ডারের অবস্থা আর কুরিয়ারের তথ্য'] },
  { id: 'reseller', name: 'রিসেলার দোকান', price: 3499, bestFor: 'রিসেলার ব্যবসার জন্য সেরা', features: ['আগে থেকে পণ্য সাজিয়ে দেওয়া', 'স্টক শেষ হলেই এক চাপে বন্ধ', 'টেলিগ্রামে ছবি পাঠালেই ওয়েবসাইটে উঠবে', 'অর্ডারের অবস্থা আর কুরিয়ারের তথ্য'] },
  { id: 'double', name: 'ডাবল দোকান', price: 4999, bestFor: 'দুই ব্যবসা একসঙ্গে চালান যাঁরা, তাঁদের জন্য সেরা', features: ['এক ওয়েবসাইটে দুই দোকান', 'এক দোকান থেকে আরেক দোকানে ডাকার ব্যবস্থা', 'স্মার্ট চ্যাট সহকারী', 'স্মার্ট দোকানের সব সুবিধা'] },
  { id: 'brand', name: 'ব্র্যান্ড দোকান', price: 6999, bestFor: 'নিজের ব্র্যান্ড গড়তে চান যাঁরা, তাঁদের জন্য সেরা', features: ['লোগো ও ব্যানার ডিজাইন', 'ফেসবুক পেজ সাজানো', 'ডাবল দোকানের সব সুবিধা', 'সবার আগে সাপোর্ট'] },
];
const ADDONS = [
  { id: 'logo', name: 'লোগো ও ব্যানার ডিজাইন', price: 499, desc: 'দোকানের নিজের লোগো আর কভার ব্যানার' },
  { id: 'products10', name: 'প্রথম ১০টা পণ্য সাজিয়ে দেওয়া', price: 499, desc: 'ছবি আর দাম পাঠালেই আমরা তুলে দেব' },
  { id: 'chat', name: 'স্মার্ট চ্যাট সহকারী', price: 1499, desc: 'কাস্টমারের প্রশ্নের উত্তর ওয়েবসাইটেই পাবে' },
  { id: 'fbpage', name: 'ফেসবুক পেজ সাজানো', price: 999, desc: 'পেজে ওয়েবসাইটের লিংক, কভার আর তথ্য বসানো' },
  { id: 'domain', name: 'নিজের ডোমেইন যুক্ত করা', price: 499, desc: 'আপনার কেনা ডোমেইন ওয়েবসাইটে যুক্ত করে দেওয়া' },
  { id: 'care', name: 'মাসিক যত্ন (ইচ্ছা হলে)', price: 499, desc: 'প্রতি মাসে ২০টা পণ্য তোলা আর ছোট বদল — না নিলেও চলবে' },
];
const WEBSITE_ORDER_STATUSES = ['submitted', 'verifying', 'building', 'active', 'cancelled'];
const SHOP_ORDER_STATUSES = ['new', 'confirmed', 'courier', 'delivered', 'cancelled'];

// ---------- ডাটা স্তর (পরে ডাটাবেসে বদলানো যাবে) ----------
let db = { users: [], sessions: [], websiteOrders: [], shops: [], products: [], shopOrders: [] };
function loadDb() {
  try { db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))); } catch (e) { /* নতুন শুরু */ }
}
let saveTimer = null;
function saveDb() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, DB_FILE);
  }, 30);
}
loadDb();

// ---------- সাহায্যকারী ----------
const id = () => crypto.randomBytes(9).toString('hex');
const now = () => new Date().toISOString();
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function checkPassword(pw, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const calc = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(calc, Buffer.from(hash, 'hex'));
}
function sendJson(res, code, obj, headers) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {}));
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 4 * 1024 * 1024) { reject(new Error('too-large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(new Error('bad-json')); }
    });
    req.on('error', reject);
  });
}
function cookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function makeSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions.push({ tokenHash: sha(token), userId, expires: Date.now() + 30 * 24 * 3600 * 1000 });
  saveDb();
  return token;
}
function sessionUser(req) {
  const token = cookies(req).eco_session;
  if (!token) return null;
  const s = db.sessions.find((x) => x.tokenHash === sha(token) && x.expires > Date.now());
  return s ? db.users.find((u) => u.id === s.userId) || null : null;
}
const sessionCookie = (token) => `eco_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 3600}`;
function isControl(req) {
  const pw = process.env.CONTROL_PASSWORD;
  if (!pw) return false;
  const token = cookies(req).eco_control;
  return !!token && token === sha('control:' + pw);
}
// লগইন চেষ্টার সীমা (সাধারণ সুরক্ষা)
const loginFails = new Map();
function loginBlocked(key) {
  const r = loginFails.get(key);
  return r && r.count >= 8 && Date.now() - r.at < 10 * 60 * 1000;
}
function loginFailed(key) {
  const r = loginFails.get(key) || { count: 0, at: Date.now() };
  if (Date.now() - r.at > 10 * 60 * 1000) { r.count = 0; r.at = Date.now(); }
  r.count++; loginFails.set(key, r);
}
const clean = (v, max) => String(v == null ? '' : v).trim().slice(0, max || 300);
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0; };
function publicUser(u) { return { id: u.id, email: u.email, name: u.name, phone: u.phone }; }
function shopOf(userId) { return db.shops.find((s) => s.ownerId === userId) || null; }
function publicShop(s) {
  const theme = THEMES.find((t) => t.id === s.themeId) || THEMES[9];
  return { id: s.id, slug: s.slug, name: s.name, theme, planId: s.planId, phone: s.phone, whatsapp: s.whatsapp, deliveryCharge: s.deliveryCharge, sections: s.sections || [] };
}

// ---------- টেলিগ্রাম সংযোগের মুখ (env থাকলেই চলবে, না থাকলে চুপচাপ বাদ) ----------
async function telegramNotify(text, chatId) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = chatId || process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return false;
  try {
    const r = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text }),
    });
    return r.ok;
  } catch (e) { return false; }
}
// ছবি টেলিগ্রাম স্টোরেজে রাখার মুখ: env থাকলে প্রাইভেট চ্যানেলে পাঠিয়ে file_id ফেরত,
// না থাকলে null (তখন ছবি ডাটাতেই থাকে)। টোকেন কখনো ক্লায়েন্টের কাছে যায় না।
async function telegramStorePhoto(dataUrl) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_STORAGE_CHAT_ID;
  if (!token || !chat || !dataUrl) return null;
  try {
    const m = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(dataUrl);
    if (!m) return null;
    const form = new FormData();
    form.append('chat_id', chat);
    form.append('photo', new Blob([Buffer.from(m[2], 'base64')], { type: m[1] }), 'product.jpg');
    const r = await fetch('https://api.telegram.org/bot' + token + '/sendPhoto', { method: 'POST', body: form });
    const j = await r.json();
    const photos = j && j.result && j.result.photo;
    return photos && photos.length ? photos[photos.length - 1].file_id : null;
  } catch (e) { return null; }
}

// ---------- API ----------
async function api(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  const body = (method === 'POST' || method === 'PATCH' || method === 'PUT') ? await readBody(req) : {};
  const user = sessionUser(req);

  if (p === '/api/health') return sendJson(res, 200, { ok: true, telegram: !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID), control: !!process.env.CONTROL_PASSWORD });
  if (p === '/api/catalog') return sendJson(res, 200, { themes: THEMES, plans: PLANS, addons: ADDONS });

  if (p === '/api/signup' && method === 'POST') {
    const email = clean(body.email, 120).toLowerCase();
    const password = String(body.password || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return sendJson(res, 400, { error: 'সঠিক জিমেইল দিন' });
    if (password.length < 6) return sendJson(res, 400, { error: 'পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে' });
    if (db.users.some((u) => u.email === email)) return sendJson(res, 409, { error: 'এই জিমেইলে আগেই অ্যাকাউন্ট আছে, লগইন করুন' });
    const u = { id: id(), email, name: clean(body.name, 80), phone: clean(body.phone, 30), passHash: hashPassword(password), createdAt: now() };
    db.users.push(u); saveDb();
    return sendJson(res, 201, { user: publicUser(u) }, { 'Set-Cookie': sessionCookie(makeSession(u.id)) });
  }
  if (p === '/api/login' && method === 'POST') {
    const email = clean(body.email, 120).toLowerCase();
    if (loginBlocked(email)) return sendJson(res, 429, { error: 'অনেকবার ভুল হয়েছে, কিছুক্ষণ পরে আবার চেষ্টা করুন' });
    const u = db.users.find((x) => x.email === email);
    if (!u || !checkPassword(String(body.password || ''), u.passHash)) { loginFailed(email); return sendJson(res, 401, { error: 'জিমেইল বা পাসওয়ার্ড মেলেনি' }); }
    loginFails.delete(email);
    return sendJson(res, 200, { user: publicUser(u) }, { 'Set-Cookie': sessionCookie(makeSession(u.id)) });
  }
  if (p === '/api/logout' && method === 'POST') {
    const token = cookies(req).eco_session;
    if (token) { db.sessions = db.sessions.filter((s) => s.tokenHash !== sha(token)); saveDb(); }
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'eco_session=; Path=/; HttpOnly; Max-Age=0' });
  }
  if (p === '/api/me') {
    if (!user) return sendJson(res, 401, { error: 'লগইন করুন' });
    const shop = shopOf(user.id);
    return sendJson(res, 200, { user: publicUser(user), shop: shop ? publicShop(shop) : null });
  }

  // ----- ওয়েবসাইটের অর্ডার (ক্লায়েন্টের পছন্দ) -----
  if (p === '/api/website-order' && method === 'POST') {
    if (!user) return sendJson(res, 401, { error: 'আগে লগইন করুন' });
    const theme = THEMES.find((t) => t.id === body.themeId);
    const plan = PLANS.find((x) => x.id === body.planId);
    if (!theme || !plan) return sendJson(res, 400, { error: 'থিম আর প্যাকেজ বেছে নিন' });
    const addonIds = Array.isArray(body.addonIds) ? body.addonIds.filter((a) => ADDONS.some((x) => x.id === a)) : [];
    const total = plan.price + addonIds.reduce((s, a) => s + ADDONS.find((x) => x.id === a).price, 0);
    const order = {
      id: id(), userId: user.id, email: user.email, themeId: theme.id, planId: plan.id, addonIds,
      shopName: clean(body.shopName, 80), note: clean(body.note, 500), total,
      status: 'submitted', createdAt: now(), history: [{ status: 'submitted', at: now() }],
    };
    db.websiteOrders.push(order); saveDb();
    telegramNotify(`নতুন ওয়েবসাইট অর্ডার\nজিমেইল: ${user.email}\nদোকান: ${order.shopName || '-'}\nথিম: ${theme.name}\nপ্যাকেজ: ${plan.name}\nমোট: ${total} টাকা`);
    return sendJson(res, 201, { order });
  }
  if (p === '/api/my-website-orders') {
    if (!user) return sendJson(res, 401, { error: 'লগইন করুন' });
    return sendJson(res, 200, { orders: db.websiteOrders.filter((o) => o.userId === user.id).slice().reverse() });
  }

  // ----- আমাদের কন্ট্রোল প্যানেল -----
  if (p === '/api/control/login' && method === 'POST') {
    const pw = process.env.CONTROL_PASSWORD;
    if (!pw) return sendJson(res, 503, { error: 'কন্ট্রোল পাসওয়ার্ড সেট করা নেই (CONTROL_PASSWORD env)' });
    if (loginBlocked('control')) return sendJson(res, 429, { error: 'অনেকবার ভুল হয়েছে' });
    if (String(body.password || '') !== pw) { loginFailed('control'); return sendJson(res, 401, { error: 'পাসওয়ার্ড মেলেনি' }); }
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': `eco_control=${sha('control:' + pw)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${12 * 3600}` });
  }
  if (p.startsWith('/api/control/')) {
    if (!isControl(req)) return sendJson(res, 401, { error: 'কন্ট্রোল লগইন করুন' });
    if (p === '/api/control/orders') {
      return sendJson(res, 200, { orders: db.websiteOrders.slice().reverse(), shops: db.shops.map(publicShop) });
    }
    const mStatus = /^\/api\/control\/orders\/([\w-]+)\/status$/.exec(p);
    if (mStatus && method === 'POST') {
      const o = db.websiteOrders.find((x) => x.id === mStatus[1]);
      if (!o) return sendJson(res, 404, { error: 'অর্ডার পাওয়া যায়নি' });
      if (!WEBSITE_ORDER_STATUSES.includes(body.status)) return sendJson(res, 400, { error: 'অবস্থা ঠিক নয়' });
      o.status = body.status; o.history.push({ status: body.status, at: now() }); saveDb();
      return sendJson(res, 200, { order: o });
    }
    const mAct = /^\/api\/control\/orders\/([\w-]+)\/activate$/.exec(p);
    if (mAct && method === 'POST') {
      const o = db.websiteOrders.find((x) => x.id === mAct[1]);
      if (!o) return sendJson(res, 404, { error: 'অর্ডার পাওয়া যায়নি' });
      const slug = clean(body.slug, 40).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '');
      if (!slug) return sendJson(res, 400, { error: 'ওয়েবসাইটের ঠিকানা (ইংরেজিতে) দিন' });
      if (db.shops.some((s) => s.slug === slug && s.ownerId !== o.userId)) return sendJson(res, 409, { error: 'এই ঠিকানা আগেই নেওয়া আছে' });
      let shop = shopOf(o.userId);
      if (!shop) {
        shop = { id: id(), ownerId: o.userId, createdAt: now(), sections: [] };
        db.shops.push(shop);
      }
      shop.slug = slug;
      shop.name = clean(body.shopName, 80) || o.shopName || 'আমার দোকান';
      shop.themeId = o.themeId; shop.planId = o.planId;
      shop.phone = clean(body.phone, 30); shop.whatsapp = clean(body.whatsapp, 30);
      shop.deliveryCharge = num(body.deliveryCharge) || 120;
      shop.telegramChatId = clean(body.telegramChatId, 40);
      shop.sections = Array.isArray(body.sections) ? body.sections.map((s) => clean(s, 40)).filter(Boolean).slice(0, 4) : (shop.sections || []);
      o.status = 'active'; o.shopSlug = slug; o.history.push({ status: 'active', at: now() });
      saveDb();
      telegramNotify(`ওয়েবসাইট চালু হয়েছে: ${shop.name} (/s/${slug}) — ${o.email}`, shop.telegramChatId || undefined);
      return sendJson(res, 200, { order: o, shop: publicShop(shop) });
    }
    return sendJson(res, 404, { error: 'পাওয়া যায়নি' });
  }

  // ----- ক্লায়েন্ট অ্যাডমিন প্যানেল: নিজের দোকান -----
  if (p === '/api/my-shop' && method === 'PATCH') {
    if (!user) return sendJson(res, 401, { error: 'লগইন করুন' });
    const shop = shopOf(user.id);
    if (!shop) return sendJson(res, 404, { error: 'আপনার ওয়েবসাইট এখনো চালু হয়নি' });
    if (body.name !== undefined) shop.name = clean(body.name, 80) || shop.name;
    if (body.phone !== undefined) shop.phone = clean(body.phone, 30);
    if (body.whatsapp !== undefined) shop.whatsapp = clean(body.whatsapp, 30);
    if (body.deliveryCharge !== undefined) shop.deliveryCharge = num(body.deliveryCharge);
    if (Array.isArray(body.sections)) shop.sections = body.sections.map((s) => clean(s, 40)).filter(Boolean).slice(0, 4);
    saveDb();
    return sendJson(res, 200, { shop: publicShop(shop) });
  }
  if (p === '/api/products' && method === 'GET') {
    if (!user) return sendJson(res, 401, { error: 'লগইন করুন' });
    const shop = shopOf(user.id);
    if (!shop) return sendJson(res, 200, { products: [] });
    return sendJson(res, 200, { products: db.products.filter((x) => x.shopId === shop.id).slice().reverse() });
  }
  if (p === '/api/products' && method === 'POST') {
    if (!user) return sendJson(res, 401, { error: 'লগইন করুন' });
    const shop = shopOf(user.id);
    if (!shop) return sendJson(res, 404, { error: 'আপনার ওয়েবসাইট এখনো চালু হয়নি' });
    const name = clean(body.name, 120);
    const price = num(body.price);
    if (!name || !price) return sendJson(res, 400, { error: 'পণ্যের নাম আর দাম দিন' });
    let image = '';
    if (typeof body.image === 'string' && body.image.startsWith('data:image/')) {
      if (body.image.length > 2.5 * 1024 * 1024) return sendJson(res, 400, { error: 'ছবি বেশি বড়, ছোট ছবি দিন' });
      image = body.image;
    }
    const product = {
      id: id(), shopId: shop.id, name, price, oldPrice: num(body.oldPrice),
      category: clean(body.category, 60), section: clean(body.section, 40),
      desc: clean(body.desc, 1000), image, telegramFileId: null,
      inStock: body.inStock !== false, createdAt: now(),
    };
    db.products.push(product); saveDb();
    telegramStorePhoto(image).then((fid) => { if (fid) { product.telegramFileId = fid; saveDb(); } });
    return sendJson(res, 201, { product });
  }
  const mProd = /^\/api\/products\/([\w-]+)$/.exec(p);
  if (mProd && (method === 'PATCH' || method === 'DELETE')) {
    if (!user) return sendJson(res, 401, { error: 'লগইন করুন' });
    const shop = shopOf(user.id);
    const product = db.products.find((x) => x.id === mProd[1] && shop && x.shopId === shop.id);
    if (!product) return sendJson(res, 404, { error: 'পণ্য পাওয়া যায়নি' });
    if (method === 'DELETE') {
      db.products = db.products.filter((x) => x.id !== product.id); saveDb();
      return sendJson(res, 200, { ok: true });
    }
    if (body.name !== undefined) product.name = clean(body.name, 120) || product.name;
    if (body.price !== undefined) product.price = num(body.price) || product.price;
    if (body.oldPrice !== undefined) product.oldPrice = num(body.oldPrice);
    if (body.category !== undefined) product.category = clean(body.category, 60);
    if (body.section !== undefined) product.section = clean(body.section, 40);
    if (body.desc !== undefined) product.desc = clean(body.desc, 1000);
    if (body.inStock !== undefined) product.inStock = !!body.inStock;
    saveDb();
    return sendJson(res, 200, { product });
  }
  if (p === '/api/my-shop-orders') {
    if (!user) return sendJson(res, 401, { error: 'লগইন করুন' });
    const shop = shopOf(user.id);
    if (!shop) return sendJson(res, 200, { orders: [] });
    return sendJson(res, 200, { orders: db.shopOrders.filter((o) => o.shopId === shop.id).slice().reverse() });
  }
  const mShopOrder = /^\/api\/shop-orders\/([\w-]+)$/.exec(p);
  if (mShopOrder && method === 'PATCH') {
    if (!user) return sendJson(res, 401, { error: 'লগইন করুন' });
    const shop = shopOf(user.id);
    const order = db.shopOrders.find((o) => o.id === mShopOrder[1] && shop && o.shopId === shop.id);
    if (!order) return sendJson(res, 404, { error: 'অর্ডার পাওয়া যায়নি' });
    if (body.status !== undefined) {
      if (!SHOP_ORDER_STATUSES.includes(body.status)) return sendJson(res, 400, { error: 'অবস্থা ঠিক নয়' });
      order.status = body.status;
    }
    if (body.courierName !== undefined) order.courierName = clean(body.courierName, 60);
    if (body.trackingId !== undefined) order.trackingId = clean(body.trackingId, 80);
    order.updatedAt = now(); saveDb();
    return sendJson(res, 200, { order });
  }

  // ----- দোকানের পাবলিক ওয়েবসাইট -----
  const mShop = /^\/api\/shop\/([a-z0-9-]+)$/.exec(p);
  if (mShop && method === 'GET') {
    const shop = db.shops.find((s) => s.slug === mShop[1]);
    if (!shop) return sendJson(res, 404, { error: 'দোকান পাওয়া যায়নি' });
    return sendJson(res, 200, { shop: publicShop(shop), products: db.products.filter((x) => x.shopId === shop.id).slice().reverse() });
  }
  const mShopOrderNew = /^\/api\/shop\/([a-z0-9-]+)\/orders$/.exec(p);
  if (mShopOrderNew && method === 'POST') {
    const shop = db.shops.find((s) => s.slug === mShopOrderNew[1]);
    if (!shop) return sendJson(res, 404, { error: 'দোকান পাওয়া যায়নি' });
    const product = db.products.find((x) => x.id === body.productId && x.shopId === shop.id);
    if (!product) return sendJson(res, 404, { error: 'পণ্য পাওয়া যায়নি' });
    if (!product.inStock) return sendJson(res, 400, { error: 'দুঃখিত, এই পণ্যের স্টক শেষ' });
    const name = clean(body.name, 80), mobile = clean(body.mobile, 30), address = clean(body.address, 300);
    if (!name || mobile.replace(/\D/g, '').length < 10 || !address) return sendJson(res, 400, { error: 'নাম, সঠিক মোবাইল নম্বর আর ঠিকানা দিন' });
    if (body.consent !== true) return sendJson(res, 400, { error: 'নিশ্চিত করে টিক দিন' });
    const qty = Math.min(20, Math.max(1, num(body.qty) || 1));
    const order = {
      id: id(), shopId: shop.id, productId: product.id, productName: product.name,
      price: product.price, qty, deliveryCharge: shop.deliveryCharge,
      total: product.price * qty + shop.deliveryCharge,
      name, mobile, address, note: clean(body.note, 300),
      status: 'new', courierName: '', trackingId: '', createdAt: now(),
    };
    db.shopOrders.push(order); saveDb();
    telegramNotify(`নতুন অর্ডার — ${shop.name}\nপণ্য: ${product.name} × ${qty}\nমোট: ${order.total} টাকা (ডেলিভারিসহ)\nনাম: ${name}\nমোবাইল: ${mobile}\nঠিকানা: ${address}`, shop.telegramChatId || undefined);
    return sendJson(res, 201, { order: { id: order.id, productName: order.productName, qty, total: order.total } });
  }

  // ----- টেলিগ্রাম বটের মুখ: গ্রুপে ছবি+ক্যাপশন পাঠালে পণ্য উঠবে -----
  // ক্যাপশনের ধরন: প্রথম লাইন পণ্যের নাম, তারপর দাম: ১১০০ / আগের দাম: ১৪৫০ / ক্যাটাগরি: মধু
  if (p === '/api/telegram/webhook' && method === 'POST') {
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!secret || req.headers['x-telegram-bot-api-secret-token'] !== secret) return sendJson(res, 401, { error: 'না' });
    const msg = body.message || body.channel_post || {};
    const chatId = msg.chat && String(msg.chat.id);
    const shop = db.shops.find((s) => s.telegramChatId && s.telegramChatId === chatId);
    if (!shop) return sendJson(res, 200, { ok: true, ignored: 'shop-not-linked' });
    const caption = String(msg.caption || msg.text || '');
    const lines = caption.split('\n').map((l) => l.trim()).filter(Boolean);
    const name = lines[0] || '';
    const get = (keys) => {
      for (const line of lines.slice(1)) {
        for (const k of keys) if (line.startsWith(k)) return line.slice(k.length).replace(/^[:：]\s*/, '').trim();
      }
      return '';
    };
    const toNum = (s) => num(String(s).replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/[^\d]/g, ''));
    const price = toNum(get(['দাম', 'price', 'Price']));
    if (!name || !price) {
      telegramNotify('পণ্য বুঝতে পারিনি। এইভাবে পাঠান:\nপণ্যের নাম\nদাম: ১১০০\nআগের দাম: ১৪৫০\nক্যাটাগরি: মধু', chatId);
      return sendJson(res, 200, { ok: true, ignored: 'bad-caption' });
    }
    const photos = msg.photo || [];
    const product = {
      id: id(), shopId: shop.id, name: clean(name, 120), price,
      oldPrice: toNum(get(['আগের দাম', 'old'])), category: clean(get(['ক্যাটাগরি', 'category']), 60),
      section: clean(get(['দোকান', 'section']), 40), desc: '', image: '',
      telegramFileId: photos.length ? photos[photos.length - 1].file_id : null,
      inStock: true, createdAt: now(), viaTelegram: true,
    };
    db.products.push(product); saveDb();
    telegramNotify(`ওয়েবসাইটে উঠেছে: ${product.name} — ${price} টাকা`, chatId);
    return sendJson(res, 200, { ok: true, productId: product.id });
  }

  return sendJson(res, 404, { error: 'পাওয়া যায়নি' });
}

// ---------- পেজ পরিবেশন ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    let file = null;
    if (url.pathname === '/' || url.pathname === '/index.html') file = 'index.html';
    else if (url.pathname === '/control') file = 'control.html';
    else if (/^\/s\/[a-z0-9-]+$/.test(url.pathname)) file = 'shop.html';
    else if (/^\/[\w.-]+$/.test(url.pathname)) file = url.pathname.slice(1);
    if (file) {
      const full = path.join(PUBLIC_DIR, path.basename(file));
      if (fs.existsSync(full)) {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        return res.end(fs.readFileSync(full));
      }
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('পাওয়া যায়নি');
  } catch (e) {
    if (e.message === 'too-large') return sendJson(res, 413, { error: 'ফাইল বেশি বড়' });
    if (e.message === 'bad-json') return sendJson(res, 400, { error: 'তথ্য ঠিক নয়' });
    console.error(e);
    sendJson(res, 500, { error: 'সার্ভারে সমস্যা হয়েছে' });
  }
});
if (require.main === module) {
  server.listen(PORT, () => console.log('ওয়েবসাইট ইকোসিস্টেম চলছে, পোর্ট ' + PORT));
}
module.exports = { server, THEMES, PLANS, ADDONS };
