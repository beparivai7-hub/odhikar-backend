# অধিকার — Backend (বাংলা গাইড)

এই ব্যাকএন্ডটাই অধিকার ওয়েবসাইটের AI-কে চালায়। API Key শুধু সার্ভারের
environment-এ থাকে — অ্যাপের ভিতরে, কোডে বা ইউজারের সামনে কোথাও কী দেখা যায় না।

## ফাইলগুলো
- `server.js` — সার্ভার (কোনো npm install লাগে না, শুধু Node 18+)
- `generate.js` — Gemini-কে কল করার কোড
- `.env.example` — `.env` বানানোর নমুনা
- `render.yaml` — Render-এ ফ্রি হোস্টিংয়ের সেটিংস

## এন্ডপয়েন্ট
- `GET /health` — সার্ভার চলছে কিনা + কী বসানো আছে কিনা
- `POST /generate` — `{ systemInstruction, userPrompt }` পাঠালে `{ text }` ফেরত দেয়
- `POST /api/generate` — একই কাজ (আগের ওয়েব অ্যাপের পথ)

## নিজের কম্পিউটারে চালানো
1. `.env.example` কপি করে `.env` বানান, ভিতরে `GEMINI_API_KEY=আপনার_কী` বসান।
   কী পাবেন ফ্রিতে: https://aistudio.google.com/apikey
2. টার্মিনালে: `node server.js`
3. ব্রাউজারে খুলুন: `http://localhost:3000/health` — `{"ok":true,"key":true}` দেখালে ঠিক আছে।

## Render-এ ফ্রি হোস্ট করা (তুমি যেটা করবে)
1. এই ফোল্ডারটা GitHub-এ আপলোড করুন (নতুন repo, শুধু এই ৫টা ফাইল)।
2. https://dashboard.render.com → New → Web Service → ওই repo বেছে নিন।
3. Build Command: `echo "no build needed"` — Start Command: `node server.js`
4. Environment Variables-এ যোগ করুন: Key `GEMINI_API_KEY`, Value আপনার Gemini কী।
5. Deploy করুন। লিংক পাবেন যেমন: `https://odhikar-backend.onrender.com`
6. ওই লিংকটাই অধিকার ওয়েবসাইটের `API_BASE` — ওয়েবসাইট হোস্ট করার সময়
   `window.ADHIKAAR_ENV = { API_BASE: "https://odhikar-backend.onrender.com" }`
   বসিয়ে দিলেই অ্যাপ AI দিয়ে খসড়া তৈরি করবে। ব্যাকএন্ড না বসানো পর্যন্ত
   অ্যাপ নিজস্ব পদ্ধতিতে খসড়া তৈরি করবে।

## সতর্কতা
- আসল API Key কখনো GitHub-এ, চ্যাটে বা কোডে লিখবেন না — শুধু হোস্টিংয়ের
  Environment Variables-এ বসান।
- ফ্রি Render সার্ভার প্রথম কলে একটু দেরি করতে পারে (ঘুমিয়ে থাকে), এটা স্বাভাবিক।
