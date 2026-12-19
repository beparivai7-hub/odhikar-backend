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
  WEBHOOK_SECRET  (ঐচ্ছিক) webhook যাচাইয়ের গোপন শব্দ
  PORT            Render নিজে দেয়

সীমা: Telegram Bot API দিয়ে getFile সর্বোচ্চ 20 MB ফাইলের জন্য কাজ করে।
APK এর চেয়ে বড় হলে এই পথ চলবে না — তখন আলাদা ব্যবস্থা লাগবে।
"""
import json
import os
import re
import threading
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
    with LOCK:
        APPS[app_id] = {
            "file_id": doc["file_id"],
            "file_name": doc.get("file_name") or (app_id + ".apk"),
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
            return self._send_json(200, {"ok": True, "apps": apps})
        if path.startswith("/dl/"):
            return self._download(path[len("/dl/"):].strip("/"))
        return self._send_json(404, {"ok": False, "error": "not found"})

    def _download(self, app_id):
        with LOCK:
            entry = APPS.get(app_id)
        if not entry:
            return self._send_json(404, {
                "ok": False,
                "error": "এই অ্যাপের ফাইল এখনো যোগ হয়নি",
                "app": app_id,
            })
        info = tg("getFile", {"file_id": entry["file_id"]})
        if not info or not info.get("file_path"):
            return self._send_json(502, {
                "ok": False,
                "error": "ফাইল আনা যাচ্ছে না (20 MB-এর বেশি হলে Bot API দিয়ে নামে না)",
            })
        url = FILE_API.format(token=BOT_TOKEN, path=info["file_path"])
        try:
            upstream = urllib.request.urlopen(url, timeout=60)
        except Exception:
            return self._send_json(502, {"ok": False, "error": "ডাউনলোড ব্যর্থ"})
        file_name = entry.get("file_name") or (app_id + ".apk")
        self.send_response(200)
        self.send_header("Content-Type", "application/vnd.android.package-archive")
        self.send_header(
            "Content-Disposition",
            "attachment; filename*=UTF-8''" + quote(file_name),
        )
        length = upstream.headers.get("Content-Length")
        if length:
            self.send_header("Content-Length", length)
        self.end_headers()
        try:
            while True:
                chunk = upstream.read(64 * 1024)
                if not chunk:
                    break
                self.wfile.write(chunk)
        except Exception:
            pass
        finally:
            upstream.close()

    def do_POST(self):
        path = self.path.split("?")[0]
        if path != "/webhook":
            return self._send_json(404, {"ok": False})
        if WEBHOOK_SECRET and \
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
    load_mapping_from_pin()
    print(f"মিম্বার অ্যাপ স্টোর সার্ভার চলছে, পোর্ট {PORT}, "
          f"অ্যাপ: {sorted(APPS.keys())}")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
