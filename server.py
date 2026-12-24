#!/usr/bin/env python3
"""
মিম্বার অ্যাপ স্টোর — Telegram APK ডাউনলোড সার্ভার (শুধু Python stdlib, কোনো dependency নেই)

সিস্টেম:
  1. জুরি প্রাইভেট Telegram চ্যানেলে APK পাঠান, ক্যাপশনে #app-id (যেমন #deen-shikkha)
  2. Telegram webhook দিয়ে এই সার্ভার file_id ধরে রাখে
  3. স্টোরের ডাউনলোড লিংক সবসময় একই:  /dl/deen-shikkha
  4. কেউ ওই লিংকে চাপ দিলে সার্ভার Telegram থেকে ফাইল এনে সরাসরি ব্রাউজারে নামিয়ে দেয়
     (বটের গোপন টোকেন কখনো ব্যবহারকারীর কাছে যায় না)
  5. নতুন ভার্সনের APK পাঠালেই পুরনোটা বদলে যায় — স্টোরে কিছু বদলাতে হয় না

ম্যাপিং টিকে থাকা: Render-এর ফ্রি সার্ভার restart হলে ফাইল হারায়, তাই ম্যাপিংটা
প্রাইভেট চ্যানেলেই পিন করা মেসেজে রাখা হয়। সার্ভার চালু হলে পিন থেকে পড়ে নেয়।

পরিবেশ ভ্যারিয়েবল (Render-এ বসাতে হবে):
  BOT_TOKEN       (আবশ্যক) BotFather থেকে পাওয়া স্টোর-বটের টোকেন
  CHANNEL_ID      (ঐচ্ছিক) প্রাইভেট চ্যানেলের সংখ্যা-ID; না দিলে যেকোনো চ্যানেল পোস্ট নেবে
  WEBHOOK_SECRET  (আবশ্যক) webhook যাচাইয়ের গোপন শব্দ — না থাকলে webhook বন্ধ (403)
  PORT            Render নিজে দেয়

সীমা: Telegram Bot API দিয়ে getFile সর্বোচ্চ 20 MB ফাইলের জন্য কাজ করে।
APK বড় হলে দুই ভাগে পাঠাতে হবে, ক্যাপশনে #app-id-part1of2 ও
#app-id-part2of2 — সার্ভার দুই ভাগ জোড়া দিয়ে এক APK হিসেবে নামিয়ে দেয়।
স্টোরেজ Telegram-এই থাকে (জুরি, ২৪ ডিসেম্বর ২০২৬)।
"""
import json
import os
import re
import threading
import time
import urllib.request
import urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, unquote

BOT_TOKEN = os.environ.get("BOT_TOKEN", "").strip()
CHANNEL_ID = os.environ.get("CHANNEL_ID", "").strip()
WEBHOOK_SECRET = os.environ.get("WEBHOOK_SECRET", "").strip()
PORT = int(os.environ.get("PORT", "10000"))

API = "https://api.telegram.org/bot{token}/{method}"
FILE_API = "https://api.telegram.org/file/bot{token}/{path}"
MAPPING_MARKER = "#mimbar-app-store-mapping"

# app_id -> {"file_id":..., "file_name":..., "version_note":...}
APPS = {}
LOCK = threading.Lock()
# webhook অবস্থা (গোপন কিছু নয়) — /health-এ দেখা যায়, যাচাইয়ের জন্য
WEBHOOK_STATE = {"status": "pending"}


def tg(method, payload=None, timeout=30):
    """Telegram Bot API কল। ব্যর্থ হলে None।"""
    if not BOT_TOKEN:
        return None
    url = API.format(token=BOT_TOKEN, method=method)
    data = json.dumps(payload or {}).encode("utf-8")
    req = urllib.request.Request(
        url, data=data, headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        return body.get("result") if body.get("ok") else None
    except Exception:
        return None


def save_mapping_to_pin(chat_id):
    """ম্যাপিং প্রাইভেট চ্যানেলে পিন করে রাখে, যাতে restart-এর পরও টিকে থাকে।"""
    with LOCK:
        snapshot = dict(APPS)
    text = MAPPING_MARKER + "\n" + json.dumps(snapshot, ensure_ascii=False)
    msg = tg("sendMessage", {"chat_id": chat_id, "text": text,
                             "disable_notification": True})
    if msg and msg.get("message_id"):
        tg("pinChatMessage", {"chat_id": chat_id,
                              "message_id": msg["message_id"],
                              "disable_notification": True})


def set_webhook_on_startup():
    """চালু হলেই Telegram-এ webhook নিজে বসিয়ে দেয় — হাতে URL খুলতে হয় না।
    BOT_TOKEN না থাকলে কিছু করে না; ব্যর্থ হলে শুধু log, সার্ভার থামে না।
    টোকেন/secret কখনো log-এ লেখা হয় না।"""
    if not BOT_TOKEN:
        WEBHOOK_STATE["status"] = "no_token"
        print("webhook: BOT_TOKEN নেই, setWebhook করা হয়নি", flush=True)
        return
    if not WEBHOOK_SECRET:
        WEBHOOK_STATE["status"] = "no_webhook_secret"
        print("webhook: WEBHOOK_SECRET নেই, setWebhook করা হয়নি (আবশ্যক)", flush=True)
        return
    base = (os.environ.get("RENDER_EXTERNAL_URL", "").strip()
            or "https://mimbar-app-store.onrender.com").rstrip("/")
    payload = {"url": base + "/webhook",
               "allowed_updates": ["channel_post"]}
    if WEBHOOK_SECRET:
        payload["secret_token"] = WEBHOOK_SECRET
    for attempt in range(1, 4):
        try:
            result = tg("setWebhook", payload, timeout=30)
        except Exception:
            result = None
        if result:
            # সত্যিই বসেছে কিনা getWebhookInfo দিয়ে মিলিয়ে দেখে (URL শুধু)
            info = tg("getWebhookInfo", {}, timeout=30) or {}
            ok = info.get("url") == payload["url"]
            WEBHOOK_STATE["status"] = "set" if ok else "set_unverified"
            print(f"webhook: setWebhook সফল ({payload['url']}), "
                  f"getWebhookInfo মিলেছে: {ok}", flush=True)
            return
        print(f"webhook: setWebhook ব্যর্থ (চেষ্টা {attempt}/3)", flush=True)
        if attempt < 3:
            time.sleep(10)
    WEBHOOK_STATE["status"] = "failed"
    print("webhook: setWebhook শেষ পর্যন্ত ব্যর্থ — সার্ভার চলতে থাকবে, "
          "পরের restart-এ আবার চেষ্টা হবে", flush=True)


def load_mapping_from_pin():
    """চালু হওয়ার সময় পিন করা মেসেজ থেকে ম্যাপিং ফিরিয়ে আনে।"""
    if not CHANNEL_ID:
        return
    chat = tg("getChat", {"chat_id": CHANNEL_ID})
    if not chat:
        return
    pinned = chat.get("pinned_message") or {}
    text = pinned.get("text") or ""
    if MAPPING_MARKER not in text:
        return
    try:
        data = json.loads(text.split("\n", 1)[1])
        if isinstance(data, dict):
            with LOCK:
                APPS.update(data)
    except Exception:
        pass


def handle_channel_post(post):
    chat = post.get("chat") or {}
    chat_id = chat.get("id")
    if CHANNEL_ID and str(chat_id) != CHANNEL_ID:
        return
    doc = post.get("document")
    if not doc:
        return  # ম্যাপিং মেসেজ / সাধারণ লেখা উপেক্ষা
    caption = post.get("caption") or ""
    m = re.search(r"#([a-z0-9][a-z0-9_-]*)", caption.lower())
    if not m:
        # ক্যাপশনে #app-id না থাকলে চ্যানেলেই জানিয়ে দেয় কী করতে হবে
        tg("sendMessage", {
            "chat_id": chat_id,
            "text": "⚠️ এই APK-টা স্টোরে যোগ হয়নি। ক্যাপশনে অ্যাপের আইডি লিখে আবার পাঠান, "
                    "যেমন: #deen-shikkha",
        })
        return
    app_id = m.group(1)
    # বড় APK দুই ভাগে: #deen-shikkha-part1of2 / #deen-shikkha-part2of2
    part_m = re.match(r"(.+)-part(\d+)of(\d+)$", app_id)
    if part_m:
        base_id, idx, total = part_m.group(1), int(part_m.group(2)), int(part_m.group(3))
        with LOCK:
            entry = APPS.get(base_id) or {}
            parts = entry.get("parts") or [None] * total
            if len(parts) != total:
                parts = [None] * total
            parts[idx - 1] = {"file_id": doc["file_id"],
                              "file_size": doc.get("file_size") or 0}
            entry["parts"] = parts
            entry.pop("file_id", None)
            entry["caption"] = caption
            name = (doc.get("file_name") or (base_id + ".apk"))
            entry["file_name"] = re.sub(r"\.part\d+of\d+$", "", name)
            APPS[base_id] = entry
            ready = all(parts)
        save_mapping_to_pin(chat_id)
        tg("sendMessage", {
            "chat_id": chat_id,
            "text": (f"✅ {base_id} আপডেট হয়েছে (দুই ভাগ জোড়া)। ডাউনলোড লিংক: /dl/{base_id} "
                     f"(চ্যানেল ID: {chat_id})" if ready else
                     f"📦 {base_id}-এর {idx}/{total} ভাগ পেয়েছি, বাকি ভাগ পাঠান।"),
        })
        return
    file_size = doc.get("file_size") or 0
    # Bot API দিয়ে 20 MB-এর বড় ফাইল নামানো যায় না। এমন ফাইল এলে
    # আগের প্রস্তুত দুই-ভাগের সংস্করণ নষ্ট করা হবে না।
    if file_size > 20 * 1024 * 1024:
        with LOCK:
            existing = APPS.get(app_id) or {}
            ready_parts = bool(existing.get("parts")) and all(existing["parts"])
            if not ready_parts:
                APPS[app_id] = {
                    "file_id": doc["file_id"],
                    "file_size": file_size,
                    "file_name": doc.get("file_name") or (app_id + ".apk"),
                    "caption": caption,
                }
        if not ready_parts:
            save_mapping_to_pin(chat_id)
        tg("sendMessage", {
            "chat_id": chat_id,
            "text": (f"⚠️ {app_id}-এর ফাইলটি 20 MB-এর বেশি, তাই Bot API দিয়ে "
                     "সরাসরি নামানো যাবে না। একই APK দুই ভাগে পাঠান: "
                     f"#{app_id}-part1of2 এবং #{app_id}-part2of2।"),
        })
        return
    with LOCK:
        APPS[app_id] = {
            "file_id": doc["file_id"],
            "file_size": file_size,
            "file_name": doc.get("file_name") or (app_id + ".apk"),
            "caption": caption,
        }
    save_mapping_to_pin(chat_id)
    tg("sendMessage", {
        "chat_id": chat_id,
        "text": f"✅ {app_id} আপডেট হয়েছে। ডাউনলোড লিংক: /dl/{app_id} "
                f"(চ্যানেল ID: {chat_id})",
    })


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = unquote(self.path.split("?")[0])
        if path in ("/", "/health"):
            with LOCK:
                apps = sorted(APPS.keys())
                details = {}
                for app_id in apps:
                    entry = APPS.get(app_id) or {}
                    parts = entry.get("parts") or []
                    ready = (bool(parts) and all(parts)) or (
                        bool(entry.get("file_id")) and
                        (entry.get("file_size") or 0) <= 20 * 1024 * 1024)
                    details[app_id] = {
                        "ready": ready,
                        "parts": len([x for x in parts if x]),
                        "total_size": (
                            sum((x or {}).get("file_size") or 0 for x in parts)
                            if parts else entry.get("file_size") or 0),
                        "file_name": entry.get("file_name") or "",
                        "caption": entry.get("caption") or "",
                    }
            return self._send_json(200, {"ok": True, "apps": apps,
                                         "details": details,
                                         "webhook": WEBHOOK_STATE["status"]})
        if path.startswith("/dl/"):
            return self._download(path[len("/dl/"):].strip("/"))
        return self._send_json(404, {"ok": False, "error": "not found"})

    def _download(self, app_id):
        with LOCK:
            entry = dict(APPS.get(app_id) or {})
        if not entry:
            return self._send_json(404, {
                "ok": False,
                "error": "এই অ্যাপের ফাইল এখনো যোগ হয়নি",
                "app": app_id,
            })
        # এক ফাইল, অথবা দুই ভাগ জোড়া দিয়ে (প্রতি ভাগ 20 MB-এর নিচে)
        if entry.get("parts"):
            if not all(entry["parts"]):
                return self._send_json(502, {
                    "ok": False, "error": "APK-র সব ভাগ এখনো আসেনি"})
            file_ids = [p["file_id"] for p in entry["parts"]]
            total_size = sum(p.get("file_size") or 0 for p in entry["parts"])
        else:
            file_ids = [entry["file_id"]]
            total_size = entry.get("file_size") or 0
        urls = []
        for fid in file_ids:
            info = tg("getFile", {"file_id": fid})
            if not info or not info.get("file_path"):
                return self._send_json(502, {
                    "ok": False,
                    "error": "ফাইল আনা যাচ্ছে না (20 MB-এর বেশি হলে Bot API দিয়ে নামে না)",
                })
            urls.append(FILE_API.format(token=BOT_TOKEN, path=info["file_path"]))
        file_name = entry.get("file_name") or (app_id + ".apk")
        self.send_response(200)
        self.send_header("Content-Type", "application/vnd.android.package-archive")
        self.send_header(
            "Content-Disposition",
            "attachment; filename*=UTF-8''" + quote(file_name),
        )
        if total_size:
            self.send_header("Content-Length", str(total_size))
        self.end_headers()
        for url in urls:
            try:
                upstream = urllib.request.urlopen(url, timeout=60)
            except Exception:
                return
            try:
                while True:
                    chunk = upstream.read(64 * 1024)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
            except Exception:
                return
            finally:
                upstream.close()

    def do_HEAD(self):
        # HEAD: শুধু headers, ফাইল নামে না — link checker / browser probe-এ
        # 501 না দিয়ে সঠিক অবস্থা জানায়।
        path = unquote(self.path.split("?")[0])
        if path in ("/", "/health"):
            body_len = 0
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(body_len))
            self.end_headers()
            return
        if path.startswith("/dl/"):
            app_id = path[len("/dl/"):].strip("/")
            with LOCK:
                entry = dict(APPS.get(app_id) or {})
            if not entry:
                self.send_response(404)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            parts = entry.get("parts") or []
            ready = (bool(parts) and all(parts)) or (
                bool(entry.get("file_id")) and
                (entry.get("file_size") or 0) <= 20 * 1024 * 1024)
            if not ready:
                self.send_response(502)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            file_name = entry.get("file_name") or (app_id + ".apk")
            self.send_response(200)
            self.send_header("Content-Type",
                             "application/vnd.android.package-archive")
            self.send_header(
                "Content-Disposition",
                "attachment; filename*=UTF-8''" + quote(file_name),
            )
            self.end_headers()
            return
        self.send_response(404)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self):
        path = self.path.split("?")[0]
        if path != "/webhook":
            return self._send_json(404, {"ok": False})
        # WEBHOOK_SECRET বাধ্যতামূলক: না থাকলে বা না মিললে webhook বন্ধ
        if not WEBHOOK_SECRET or \
                self.headers.get("X-Telegram-Bot-Api-Secret-Token") != WEBHOOK_SECRET:
            return self._send_json(403, {"ok": False})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            update = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return self._send_json(400, {"ok": False})
        post = update.get("channel_post") or update.get("edited_channel_post")
        if post:
            threading.Thread(target=handle_channel_post, args=(post,),
                             daemon=True).start()
        return self._send_json(200, {"ok": True})


if __name__ == "__main__":
    # webhook বসানো আলাদা thread-এ — Telegram ধীর/ব্যর্থ হলেও সার্ভার চালু আটকায় না
    threading.Thread(target=set_webhook_on_startup, daemon=True).start()
    load_mapping_from_pin()
    print(f"মিম্বার অ্যাপ স্টোর সার্ভার চলছে, পোর্ট {PORT}, "
          f"অ্যাপ: {sorted(APPS.keys())}")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
