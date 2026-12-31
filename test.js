// পুরো পথের যাচাই: সাইন আপ → পছন্দ সাবমিট → কন্ট্রোল থেকে চালু →
// প্যানেল থেকে পণ্য পোস্ট → ওয়েবসাইটে দেখা → অর্ডার → প্যানেলে অর্ডার আসা
// সঙ্গে: ভুল পাসওয়ার্ড, অন্য ক্লায়েন্টের ডাটা দেখা যায় কিনা, টেলিগ্রাম ক্যাপশন পার্স।
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 3457;
const BASE = 'http://127.0.0.1:' + PORT;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-test-'));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}
function client() {
  let cookie = '';
  return {
    async call(method, p, body, headers) {
      const r = await fetch(BASE + p, {
        method,
        headers: Object.assign({ 'Content-Type': 'application/json', Cookie: cookie }, headers || {}),
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      let j = {};
      try { j = await r.json(); } catch (e) { /* পেজ */ }
      return { status: r.status, j };
    },
  };
}

async function main() {
  const server = spawn('node', ['server.js'], {
    cwd: __dirname,
    env: Object.assign({}, process.env, {
      PORT: String(PORT), DATA_DIR: dataDir,
      CONTROL_PASSWORD: 'test-control-pass', TELEGRAM_WEBHOOK_SECRET: 'test-secret',
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    // সার্ভার ওঠা পর্যন্ত অপেক্ষা
    for (let i = 0; i < 50; i++) {
      try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (e) { /* অপেক্ষা */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    const anon = client(), clientA = client(), clientB = client(), control = client();

    console.log('১. ক্যাটালগ');
    let r = await anon.call('GET', '/api/catalog');
    check('১০টি থিম', r.j.themes.length === 10);
    check('৬টি প্যাকেজ', r.j.plans.length === 6);
    check('৬টি বাড়তি সুবিধা', r.j.addons.length === 6);
    check('প্যাকেজের দাম ঠিক', r.j.plans.map((p) => p.price).join(',') === '999,1999,2999,3499,4999,6999');

    console.log('২. সাইন আপ ও লগইন');
    r = await clientA.call('POST', '/api/signup', { email: 'modhu.client@gmail.com', password: 'amar-pass-1', name: 'মধু বিক্রেতা', phone: '01700000000' });
    check('সাইন আপ হয়েছে', r.status === 201, JSON.stringify(r.j));
    r = await clientA.call('GET', '/api/me');
    check('লগইন অবস্থা আছে', r.status === 200 && r.j.user.email === 'modhu.client@gmail.com');
    const wrong = client();
    r = await wrong.call('POST', '/api/login', { email: 'modhu.client@gmail.com', password: 'vul-pass' });
    check('ভুল পাসওয়ার্ডে ঢোকা যায় না', r.status === 401);
    r = await anon.call('POST', '/api/website-order', { themeId: 'modhu', planId: 'double', addonIds: [] });
    check('লগইন ছাড়া অর্ডার দেওয়া যায় না', r.status === 401);

    console.log('৩. পছন্দ সাবমিট');
    r = await clientA.call('POST', '/api/website-order', {
      themeId: 'modhu', planId: 'double', addonIds: ['logo', 'products10'],
      shopName: 'খাঁটি মধু ও রূপের যত্ন', note: 'দুই দোকান একসঙ্গে',
    });
    check('ওয়েবসাইট অর্ডার তৈরি', r.status === 201 && r.j.order.status === 'submitted', JSON.stringify(r.j));
    check('মোট হিসাব ঠিক (৪৯৯৯+৪৯৯+৪৯৯=৫৯৯৭)', r.j.order.total === 5997, String(r.j.order.total));
    const orderId = r.j.order.id;

    console.log('৪. কন্ট্রোল প্যানেল থেকে চালু');
    r = await anon.call('GET', '/api/control/orders');
    check('কন্ট্রোল লগইন ছাড়া অর্ডার দেখা যায় না', r.status === 401);
    r = await control.call('POST', '/api/control/login', { password: 'vul' });
    check('ভুল কন্ট্রোল পাসওয়ার্ড আটকায়', r.status === 401);
    r = await control.call('POST', '/api/control/login', { password: 'test-control-pass' });
    check('কন্ট্রোল লগইন হয়েছে', r.status === 200);
    r = await control.call('GET', '/api/control/orders');
    check('কন্ট্রোলে অর্ডার দেখা যাচ্ছে', r.j.orders.some((o) => o.id === orderId));
    r = await control.call('POST', `/api/control/orders/${orderId}/status`, { status: 'building' });
    check('অবস্থা "তৈরি হচ্ছে"', r.j.order.status === 'building');
    r = await clientA.call('GET', '/api/my-website-orders');
    check('ক্লায়েন্ট নিজের অর্ডারের অবস্থা দেখছে', r.j.orders[0].status === 'building');
    r = await control.call('POST', `/api/control/orders/${orderId}/activate`, {
      slug: 'khanti-modhu', shopName: 'খাঁটি মধু ও রূপের যত্ন', phone: '01700000000',
      whatsapp: '8801700000000', deliveryCharge: 120, sections: ['মধু', 'প্রসাধনী'], telegramChatId: '-100999',
    });
    check('কানেকশন চালু, দোকান তৈরি', r.status === 200 && r.j.shop.slug === 'khanti-modhu', JSON.stringify(r.j));
    r = await clientA.call('GET', '/api/me');
    check('ক্লায়েন্টের প্যানেলে দোকান এসেছে', !!(r.j.shop && r.j.shop.slug === 'khanti-modhu'));

    console.log('৫. প্যানেল থেকে পণ্য পোস্ট');
    r = await clientA.call('POST', '/api/products', {
      name: 'সুন্দরবনের খাঁটি মধু ১ কেজি', price: 1100, oldPrice: 1450,
      category: 'মধু', section: 'মধু', desc: 'চাক থেকে সংগ্রহ করা',
      image: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    });
    check('পণ্য পোস্ট হয়েছে', r.status === 201, JSON.stringify(r.j));
    const productId = r.j.product.id;
    r = await clientA.call('POST', '/api/products', { name: 'হারবাল ফেসওয়াশ', price: 350, category: 'ত্বক', section: 'প্রসাধনী' });
    check('দ্বিতীয় দোকানের পণ্য উঠেছে', r.status === 201);

    console.log('৬. ওয়েবসাইটে দেখা ও অর্ডার');
    r = await anon.call('GET', '/api/shop/khanti-modhu');
    check('ওয়েবসাইটে ২টা পণ্য দেখাচ্ছে', r.j.products.length === 2);
    check('থিমের রঙ মধুর থিমের', r.j.shop.theme.id === 'modhu');
    r = await anon.call('POST', '/api/shop/khanti-modhu/orders', {
      productId, name: 'ক্রেতা', mobile: '01812345678', address: 'রায়পুর, লক্ষ্মীপুর', qty: 2, consent: false,
    });
    check('সম্মতির টিক ছাড়া অর্ডার হয় না', r.status === 400);
    r = await anon.call('POST', '/api/shop/khanti-modhu/orders', {
      productId, name: 'ক্রেতা', mobile: '01812345678', address: 'রায়পুর, লক্ষ্মীপুর', qty: 2, consent: true,
    });
    check('অর্ডার হয়েছে, মোট ২৩২০ (১১০০×২+১২০)', r.status === 201 && r.j.order.total === 2320, JSON.stringify(r.j));
    const shopOrderId = r.j.order.id;

    console.log('৭. প্যানেলে অর্ডার আসা ও অবস্থা বদল');
    r = await clientA.call('GET', '/api/my-shop-orders');
    check('প্যানেলে অর্ডার এসেছে', r.j.orders.length === 1 && r.j.orders[0].id === shopOrderId);
    r = await clientA.call('PATCH', '/api/shop-orders/' + shopOrderId, { status: 'courier', courierName: 'Steadfast', trackingId: 'TRK123' });
    check('কুরিয়ারের তথ্য বসেছে', r.j.order.status === 'courier' && r.j.order.trackingId === 'TRK123');

    console.log('৮. স্টক শেষ');
    r = await clientA.call('PATCH', '/api/products/' + productId, { inStock: false });
    check('স্টক শেষ করা গেছে', r.j.product.inStock === false);
    r = await anon.call('POST', '/api/shop/khanti-modhu/orders', {
      productId, name: 'ক্রেতা', mobile: '01812345678', address: 'রায়পুর', qty: 1, consent: true,
    });
    check('স্টক শেষ পণ্যে অর্ডার আটকায়', r.status === 400);

    console.log('৯. অন্য ক্লায়েন্টের ডাটা আলাদা');
    await clientB.call('POST', '/api/signup', { email: 'onno.client@gmail.com', password: 'onno-pass-1', name: 'অন্য' });
    r = await clientB.call('GET', '/api/products');
    check('অন্য ক্লায়েন্ট প্রথমজনের পণ্য দেখে না', r.j.products.length === 0);
    r = await clientB.call('GET', '/api/my-shop-orders');
    check('অন্য ক্লায়েন্ট প্রথমজনের অর্ডার দেখে না', r.j.orders.length === 0);
    r = await clientB.call('PATCH', '/api/products/' + productId, { price: 1 });
    check('অন্য ক্লায়েন্ট প্রথমজনের পণ্য বদলাতে পারে না', r.status === 404);
    r = await clientB.call('PATCH', '/api/shop-orders/' + shopOrderId, { status: 'cancelled' });
    check('অন্য ক্লায়েন্ট প্রথমজনের অর্ডার বদলাতে পারে না', r.status === 404);

    console.log('১০. টেলিগ্রামে পোস্টের মুখ');
    r = await anon.call('POST', '/api/telegram/webhook', { message: { chat: { id: -100999 }, caption: 'লিচু ফুলের মধু ৫০০ গ্রাম\nদাম: ৬০০\nক্যাটাগরি: মধু' } });
    check('গোপন চাবি ছাড়া ওয়েবহুক আটকায়', r.status === 401);
    r = await anon.call('POST', '/api/telegram/webhook',
      { message: { chat: { id: -100999 }, caption: 'লিচু ফুলের মধু ৫০০ গ্রাম\nদাম: ৬০০\nআগের দাম: ৭৫০\nক্যাটাগরি: মধু', photo: [{ file_id: 'photo-file-1' }] } },
      { 'x-telegram-bot-api-secret-token': 'test-secret' });
    check('টেলিগ্রাম ক্যাপশন থেকে পণ্য উঠেছে', r.status === 200 && !!r.j.productId, JSON.stringify(r.j));
    r = await anon.call('GET', '/api/shop/khanti-modhu');
    check('টেলিগ্রামের পণ্য ওয়েবসাইটে দেখাচ্ছে', r.j.products.some((p) => p.name.includes('লিচু') && p.price === 600));

    console.log('১১. পেজগুলো আসে কিনা');
    for (const p of ['/', '/control', '/s/khanti-modhu', '/manifest.webmanifest', '/sw.js']) {
      const res = await fetch(BASE + p);
      check(p + ' পেজ আসে', res.status === 200);
    }
    const dbRaw = fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8');
    check('পাসওয়ার্ড হ্যাশ হয়ে আছে, আসলটা নেই', !dbRaw.includes('amar-pass-1') && dbRaw.includes('passHash'));
  } finally {
    server.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  console.log(`\nফল: ${passed}টা পাস, ${failed}টা ফেল`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
