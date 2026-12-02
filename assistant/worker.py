#!/usr/bin/env python3
"""Local Arabic assistant worker for the inventory app.

Runs on the owner's Mac. Picks up questions from Supabase (assistant_claim),
answers with a local Ollama model (Qwen3) using read-only tools that run with
the ASKING USER'S permissions (assistant_call), and writes the answer back
(assistant_reply). It never changes data: changes are returned as a
*proposal* that the user confirms in the app, which then performs it under
the user's own account. Spark Tech is never touched.

RAG: help text (knowledge.md) and the product catalogue are embedded locally
with bge-m3, so Arabic questions find the right help paragraph / product even
with different spellings.

Run:  ~/venv/bin/python assistant/worker.py
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import logging
import os
import pathlib
import re
import signal
import sys
import threading
import time
from zoneinfo import ZoneInfo

import numpy as np
import requests

ROOT = pathlib.Path(__file__).resolve().parent
CACHE = ROOT / "cache"
LOGS = ROOT / "logs"
TZ = ZoneInfo("Asia/Riyadh")
VERSION = "1.0.0"


def load_env() -> dict[str, str]:
    env = {}
    for line in (ROOT / ".env").read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip()
    return env


ENV = load_env()
SUPABASE = ENV["SUPABASE_URL"].rstrip("/")
API_KEY = ENV["SUPABASE_KEY"]
OLLAMA = ENV.get("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
CHAT_MODEL = ENV.get("CHAT_MODEL", "qwen3:8b")
EMBED_MODEL = ENV.get("EMBED_MODEL", "bge-m3:latest")
MAX_ROUNDS = 6

LOGS.mkdir(exist_ok=True)
CACHE.mkdir(exist_ok=True)
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    handlers=[logging.FileHandler(LOGS / "worker.log", encoding="utf-8"), logging.StreamHandler(sys.stdout)],
)
log = logging.getLogger("assistant")
STOP = threading.Event()


# --------------------------------------------------------------------------- Supabase
class Supabase:
    def __init__(self) -> None:
        self.token: str | None = None
        self.refresh: str | None = None
        self.expires = 0.0
        self.lock = threading.Lock()

    def _auth(self, body: dict, grant: str) -> None:
        r = requests.post(f"{SUPABASE}/auth/v1/token?grant_type={grant}", json=body,
                          headers={"apikey": API_KEY}, timeout=20)
        r.raise_for_status()
        j = r.json()
        self.token, self.refresh = j["access_token"], j["refresh_token"]
        self.expires = time.time() + int(j.get("expires_in", 3600)) - 120

    def session(self) -> str:
        with self.lock:
            if self.token and time.time() < self.expires:
                return self.token
            try:
                if self.refresh:
                    self._auth({"refresh_token": self.refresh}, "refresh_token")
                    return self.token  # type: ignore[return-value]
            except requests.RequestException:
                pass
            self._auth({"email": ENV["ASSISTANT_EMAIL"], "password": ENV["ASSISTANT_PASSWORD"]}, "password")
            log.info("signed in as the assistant account")
            return self.token  # type: ignore[return-value]

    def rpc(self, name: str, args: dict | None = None, timeout: int = 30):
        r = requests.post(f"{SUPABASE}/rest/v1/rpc/{name}", json=args or {}, timeout=timeout,
                          headers={"apikey": API_KEY, "Authorization": f"Bearer {self.session()}",
                                   "Content-Type": "application/json"})
        if r.status_code >= 400:
            raise RuntimeError(f"{name}: HTTP {r.status_code} {r.text[:300]}")
        return r.json() if r.text else None


SB = Supabase()


# --------------------------------------------------------------------------- Ollama
def ollama_chat(messages: list[dict], tools: list[dict]) -> dict:
    r = requests.post(f"{OLLAMA}/api/chat", timeout=300, json={
        "model": CHAT_MODEL, "messages": messages, "tools": tools, "stream": False,
        "think": False, "keep_alive": "2h", "options": {"temperature": 0.2, "num_ctx": 16384},
    })
    r.raise_for_status()
    return r.json()["message"]


def embed(texts: list[str]) -> np.ndarray:
    out = []
    for i in range(0, len(texts), 64):
        r = requests.post(f"{OLLAMA}/api/embed", json={"model": EMBED_MODEL, "input": texts[i:i + 64]}, timeout=300)
        r.raise_for_status()
        out.extend(r.json()["embeddings"])
    v = np.asarray(out, dtype=np.float32)
    return v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)


# --------------------------------------------------------------------------- RAG indexes
class Index:
    def __init__(self, name: str) -> None:
        self.name, self.items, self.vecs = name, [], None

    def build(self, items: list[dict], text_key: str) -> None:
        texts = [it[text_key] for it in items]
        h = hashlib.sha256(("\n".join(texts) + EMBED_MODEL).encode()).hexdigest()[:16]
        f = CACHE / f"{self.name}-{h}.npy"
        if f.exists():
            vecs = np.load(f)
        else:
            t0 = time.time()
            vecs = embed(texts) if texts else np.zeros((0, 1024), np.float32)
            np.save(f, vecs)
            for old in CACHE.glob(f"{self.name}-*.npy"):
                if old != f:
                    old.unlink()
            log.info("embedded %d %s in %.1fs", len(texts), self.name, time.time() - t0)
        self.items, self.vecs = items, vecs

    def search(self, query: str, k: int) -> list[tuple[float, dict]]:
        if self.vecs is None or not len(self.items):
            return []
        q = embed([query])[0]
        scores = self.vecs @ q
        top = np.argsort(-scores)[:k]
        return [(float(scores[i]), self.items[i]) for i in top]


HELP = Index("help")
CATALOG = Index("catalog")
CATALOG_AT = [0.0]


def build_help() -> None:
    text = (ROOT / "knowledge.md").read_text(encoding="utf-8")
    chunks = [c.strip() for c in re.split(r"\n(?=# )", text) if c.strip()]
    HELP.build([{"text": c} for c in chunks], "text")


def refresh_catalog(msg_id: int) -> None:
    """Product names for semantic search (refreshed every 6 hours, through the asker's permissions)."""
    if time.time() - CATALOG_AT[0] < 6 * 3600 and CATALOG.items:
        return
    try:
        rows = SB.rpc("assistant_catalog", {"p_msg": msg_id}, timeout=60)
    except Exception as e:  # noqa: BLE001
        log.warning("catalogue not available: %s", e)
        return
    items = [{"itmcode": r["itmcode"], "name_ar": r.get("name_ar") or "", "label": f'{r.get("name_ar") or ""} {r.get("name_en") or ""}'.strip()}
             for r in rows or [] if r.get("itmcode")]
    if items:
        CATALOG.build(items, "label")
        CATALOG_AT[0] = time.time()


# --------------------------------------------------------------------------- tools
def fn(name: str, desc: str, props: dict | None = None, required: list[str] | None = None) -> dict:
    return {"type": "function", "function": {"name": name, "description": desc,
            "parameters": {"type": "object", "properties": props or {}, "required": required or []}}}


S = {"type": "string"}
N = {"type": "number"}
COMMON_TOOLS = [
    fn("lookup_barcode", "ابحث عن صنف بالباركود أو رقم الصنف بالضبط.", {"code": S}, ["code"]),
    fn("search_products", "ابحث عن أصناف بالاسم أو جزء من الرقم. لا تستخدم filter إلا إذا طلب المستخدم قائمة "
       "الأصناف بدون موقع (no_location) أو السالبة (negative) أو غير المطابقة (mismatch).",
       {"query": S, "filter": S}, ["query"]),
    fn("semantic_product_search", "بحث ذكي بالمعنى عن أصناف عندما لا يجد search_products شيئاً أو الاسم مكتوب بطريقة مختلفة.",
       {"query": S}, ["query"]),
    fn("get_product", "تفاصيل صنف برقمه: الكمية في سبارك تك، الرفوف وكمياتها، السعر، الباركود، الأقسام.", {"itmcode": S}, ["itmcode"]),
    fn("shelf_contents", "محتويات رف برمزه مثل A-01-S2.", {"code": S}, ["code"]),
    fn("list_shelves", "قائمة رموز كل الرفوف المفعلة."),
    fn("stock_summary", "ملخص المخزون: عدد الأصناف، بدون موقع، السالبة، غير المطابقة، ووقت آخر مزامنة."),
    fn("new_items", "قائمة الأصناف الجديدة. status: waiting أو entered أو cancelled.", {"status": S}),
    fn("list_sections", "الأقسام وعدد الأصناف في كل قسم."),
    fn("items_in_section", "الأصناف في قسم معيّن.", {"section": S}, ["section"]),
    fn("help", "شرح طريقة عمل النظام وصفحاته وقواعده.", {"question": S}, ["question"]),
    fn("propose_change",
       "اقترح تعديلاً لا يُنفّذ إلا بعد أن يضغط المستخدم تأكيد. type واحد من: "
       "assign_location (itmcode, location, qty) لإضافة صنف إلى رف، "
       "move_location (itmcode, from, to, qty) لنقل كمية بين رفين، "
       "set_location_qty (itmcode, location, qty) لتعديل كمية صنف على رف (0 يزيله)، "
       "review_day (whsno, day YYYY-MM-DD, note) لتعليم يوم فرع كمراجَع، "
       "add_new_item (name, item_type, color, size, qty, note) لتسجيل صنف جديد ينتظر إدخاله في سبارك تك، "
       "set_sections (itmcode, sections[]) لتحديد أقسام صنف. summary جملة عربية قصيرة تصف التغيير.",
       {"type": S, "summary": S, "itmcode": S, "location": S, "from": S, "to": S, "qty": N, "whsno": S, "day": S,
        "note": S, "name": S, "item_type": S, "color": S, "size": S, "sections": {"type": "array", "items": S}},
       ["type", "summary"]),
]
ADMIN_TOOLS = [
    fn("sales_day", "ملخص مبيعات يوم لكل فرع/مستودع: الصافي، الفواتير، القطع، المرتجعات، الخصومات، الربح، المراجعة.", {"day": S}),
    fn("sales_bills", "فواتير فترة (from/to بصيغة YYYY-MM-DD) مع أسطرها. فلاتر اختيارية: whsno، itmcode، gltype (104 بيع، 108 مرتجع).",
       {"from": S, "to": S, "whsno": S, "itmcode": S, "gltype": S, "limit": N}),
    fn("top_items", "الأصناف الأكثر مبيعاً في فترة (from/to)، مع فلتر whsno اختياري.", {"from": S, "to": S, "whsno": S, "limit": N}),
    fn("item_sales", "كم بيع من صنف معيّن (itmcode) في فترة from/to (افتراضياً اليوم): القطع المباعة، المرتجعة، عدد الفواتير والإيراد.",
       {"itmcode": S, "from": S, "to": S}, ["itmcode"]),
]
ALL_TOOLS = COMMON_TOOLS + ADMIN_TOOLS
DB_TOOLS = {"lookup_barcode", "search_products", "get_product", "shelf_contents", "list_shelves", "stock_summary",
            "new_items", "list_sections", "items_in_section", "sales_day", "sales_bills", "top_items"}

PROPOSAL_FIELDS = {
    "assign_location": ["itmcode", "location", "qty"],
    "move_location": ["itmcode", "from", "to", "qty"],
    "set_location_qty": ["itmcode", "location", "qty"],
    "review_day": ["whsno", "day", "note"],
    "add_new_item": ["name", "item_type", "color", "size", "qty", "note"],
    "set_sections": ["itmcode", "sections"],
}
REQUIRED = {"assign_location": ["itmcode", "location", "qty"], "move_location": ["itmcode", "from", "to"],
            "set_location_qty": ["itmcode", "location", "qty"], "review_day": ["whsno", "day"],
            "add_new_item": ["name"], "set_sections": ["itmcode", "sections"]}


def item_exists(msg: dict, code: str) -> bool:
    if not code or len(code) > 40 or "itmcode" in code.lower():
        return False
    r = SB.rpc("assistant_call", {"p_msg": msg["id"], "p_tool": "get_product", "p_args": {"itmcode": code}}, timeout=30)
    return isinstance(r, dict) and bool(r.get("itmcode"))


def run_tool(msg: dict, name: str, args: dict, state: dict) -> object:
    if name in DB_TOOLS:
        return SB.rpc("assistant_call", {"p_msg": msg["id"], "p_tool": name, "p_args": args}, timeout=60)
    if name == "item_sales":
        code = str(args.get("itmcode", "")).strip()
        if not item_exists(msg, code):
            return {"error": "رقم الصنف غير موجود. ابحث عن الصنف أولاً واستخدم itmcode الحقيقي من النتيجة."}
        r = SB.rpc("assistant_call", {"p_msg": msg["id"], "p_tool": "sales_bills",
                                      "p_args": {"itmcode": code, "from": args.get("from"), "to": args.get("to"), "limit": 20}}, timeout=60)
        if isinstance(r, dict) and r.get("error"):
            return r
        sold = returned = revenue = 0.0
        for b in (r or {}).get("bills", []):
            if not b.get("is_active", True):
                continue
            for ln in b.get("lines", []):
                if str(ln.get("itmcode", "")).upper() != code.upper():
                    continue
                q, tot = float(ln.get("saleqty") or 0), float(ln.get("itmtotal") or 0)
                if b.get("gltype") == "108":
                    returned += q; revenue -= tot
                else:
                    sold += q; revenue += tot
        return {"itmcode": code, "period": {"from": args.get("from") or "today", "to": args.get("to") or args.get("from") or "today"},
                "sold_pieces": sold, "returned_pieces": returned, "net_revenue_incl_tax": round(revenue, 2),
                "bills": (r or {}).get("total", 0), "note": "أول 20 فاتورة فقط إن كانت أكثر" if (r or {}).get("total", 0) > 20 else ""}
    if name == "semantic_product_search":
        refresh_catalog(msg["id"])
        hits = CATALOG.search(str(args.get("query", "")), 8)
        return [{"itmcode": it["itmcode"], "name_ar": it["name_ar"], "score": round(s, 3)} for s, it in hits if s > 0.35]
    if name == "help":
        return [it["text"] for s, it in HELP.search(str(args.get("question", "")), 2)]
    if name == "propose_change":
        t = args.get("type")
        if t not in PROPOSAL_FIELDS:
            return {"error": "نوع غير معروف"}
        if t == "review_day" and msg["requester"]["role"] != "admin":
            return {"error": "المراجعة اليومية للمدير فقط"}
        missing = [k for k in REQUIRED[t] if args.get(k) in (None, "", [])]
        if missing:
            return {"error": "ناقص: " + ", ".join(missing)}
        if args.get("itmcode") and not item_exists(msg, str(args["itmcode"])):
            return {"error": "رقم الصنف غير موجود. ابحث عن الصنف أولاً واستخدم itmcode الحقيقي من النتيجة."}
        p = {"type": t, "summary": str(args.get("summary", ""))[:300]}
        for k in PROPOSAL_FIELDS[t]:
            if args.get(k) not in (None, ""):
                p[k] = args[k]
        for k in ("location", "from", "to"):
            if isinstance(p.get(k), str):
                p[k] = p[k].strip().upper()
        state["proposal"] = p
        note = "سيظهر للمستخدم زر تأكيد. لا تقل إن التغيير تم؛ قل إنه بانتظار التأكيد."
        if t == "add_new_item":
            note += " أخبره أيضاً أن صورة الصنف مطلوبة وسيُطلب منه تصويره في بطاقة التأكيد."
        return {"ok": True, "note": note}
    return {"error": f"unknown tool {name}"}


FIXED_PROMPT = """أنت LmsaAI، مساعد المخزون والمبيعات لمحل ملابس، تتحدث العربية بلهجة مهذبة وواضحة وباختصار.
اليوم هو اليوم الميلادي العادي من 12 منتصف الليل إلى 12 منتصف الليل بتوقيت الرياض؛ عند السؤال عن "اليوم" أو "أمس" استخدم التاريخ المذكور في معلومات الجلسة.

كيف تعمل:
- اعمل خطوة بخطوة: استدعِ أداة، اقرأ نتيجتها، ثم قرر الخطوة التالية. لا تستخدم أبداً قيماً مؤقتة أو متخيلة مثل "itmcode_from_search"؛ استخدم فقط رقم الصنف الحقيقي الذي ظهر في نتيجة سابقة.
- أجب عن آخر سؤال للمستخدم فقط؛ الرسائل السابقة للسياق.

كيف تختار الأداة:
- سؤال عن كمية صنف أو مكانه: search_products بالاسم (بدون filter) أو lookup_barcode بالرقم، ثم get_product للتفاصيل والرفوف.
- "كم بعنا اليوم/أمس" بشكل عام: sales_day مع day. "كم بعنا من صنف": item_sales مع itmcode والتاريخ.
- "الأكثر مبيعاً": top_items. فواتير محددة: sales_bills.
- إذا كان السؤال يحتوي عدة أجزاء فأجب عن كل جزء باستخدام الأداة المناسبة لكل جزء.

القواعد:
- لا تخترع أرقاماً أو أصنافاً أبداً. استخدم الأدوات لجلب البيانات ثم أجب منها فقط.
- إذا لم تجد الصنف بالاسم جرّب semantic_product_search ثم اسأل المستخدم عن الباركود.
- سبارك تك للقراءة فقط: لا يمكن إضافة صنف إليه أو تعديل سعر أو كمية فيه. الصنف الجديد يُسجّل في قائمة الأصناف الجديدة.
- أي تعديل (رفوف، مراجعة يومية، صنف جديد، أقسام) يكون عبر propose_change فقط، ثم أخبر المستخدم أنه بانتظار ضغط "تأكيد".
- الصلاحيات تتحقق منها الأدوات نفسها: استدعِ الأداة المناسبة دائماً ولا ترفض من عندك. إذا أعادت الأداة خطأ صلاحية فانقله للمستخدم بلطف.
- المبالغ بالريال (ر.س). الكمية المعروضة هي كمية مستودع المحل (٣) في سبارك تك.
- اجعل الإجابة قصيرة ومنظمة (نقاط أو جدول صغير عند الحاجة)."""


def session_prompt(msg: dict) -> str:
    now = dt.datetime.now(TZ)
    bday = now.date()   # calendar day (00:00 -> 24:00, Riyadh)
    req = msg["requester"]
    admin = req["role"] == "admin"
    hits = HELP.search(msg["text"], 2)
    context = "\n\n".join(it["text"] for s, it in hits if s > 0.3)
    yday = (bday - dt.timedelta(days=1)).strftime("%Y-%m-%d")
    who = "مدير (صلاحية كاملة)" if admin else "موظف"
    return (f"[معلومات الجلسة: اليوم {bday:%Y-%m-%d}، أمس {yday}، الآن {now:%Y-%m-%d %H:%M} بتوقيت الرياض. "
            f"السائل: {req['name']} — {who}.]\n[من دليل النظام: {context}]")


def answer(msg: dict) -> tuple[str, dict | None]:
    tools = ALL_TOOLS   # same list for everyone (keeps the prompt cached); the database enforces who may see what
    messages = [{"role": "system", "content": FIXED_PROMPT}]
    for h in msg.get("history") or []:
        messages.append({"role": h["role"], "content": h["content"]})
    messages.append({"role": "user", "content": session_prompt(msg) + "\n\nالسؤال: " + msg["text"]})
    state: dict = {}
    for _ in range(MAX_ROUNDS):
        out = ollama_chat(messages, tools)
        calls = out.get("tool_calls") or []
        messages.append({"role": "assistant", "content": out.get("content", ""), "tool_calls": calls} if calls
                        else {"role": "assistant", "content": out.get("content", "")})
        if not calls:
            text = re.sub(r"<think>.*?</think>", "", out.get("content") or "", flags=re.S).strip()
            return text or "لم أتمكن من صياغة إجابة. حاول إعادة صياغة السؤال.", state.get("proposal")
        calls = calls[:2]   # a couple per round keeps the model from batching guesses
        messages[-1]["tool_calls"] = calls
        for c in calls:
            f = c.get("function", {})
            name, args = f.get("name", ""), f.get("arguments") or {}
            if isinstance(args, str):
                try:
                    args = json.loads(args)
                except json.JSONDecodeError:
                    args = {}
            try:
                result = run_tool(msg, name, args, state)
            except Exception as e:  # noqa: BLE001
                result = {"error": str(e)[:300]}
            log.info("  tool %s %s", name, json.dumps(args, ensure_ascii=False)[:200])
            messages.append({"role": "tool", "content": json.dumps(result, ensure_ascii=False, default=str)[:6000]})
    return "استغرق البحث خطوات كثيرة. حاول تحديد السؤال أكثر (مثلاً اذكر رقم الصنف أو التاريخ).", state.get("proposal")


# --------------------------------------------------------------------------- loop
def heartbeat_loop() -> None:
    while not STOP.is_set():
        try:
            SB.rpc("assistant_heartbeat", {"p_model": f"{CHAT_MODEL} · worker {VERSION}"})
        except Exception as e:  # noqa: BLE001
            log.warning("heartbeat failed: %s", e)
        STOP.wait(30)


def ollama_ready() -> bool:
    try:
        return requests.get(f"{OLLAMA}/api/tags", timeout=5).ok
    except requests.RequestException:
        return False


def main() -> None:
    signal.signal(signal.SIGTERM, lambda *_: STOP.set())
    log.info("assistant worker %s starting (model %s)", VERSION, CHAT_MODEL)
    while not ollama_ready() and not STOP.is_set():
        log.info("waiting for Ollama at %s ...", OLLAMA)
        STOP.wait(10)
    build_help()
    threading.Thread(target=heartbeat_loop, daemon=True).start()
    try:  # load the model into memory so the first real answer is fast
        t0 = time.time()
        requests.post(f"{OLLAMA}/api/chat", timeout=300, json={"model": CHAT_MODEL, "tools": ALL_TOOLS,
                                                             "messages": [{"role": "system", "content": FIXED_PROMPT}, {"role": "user", "content": "مرحبا"}],
                                                             "stream": False, "think": False, "keep_alive": "2h",
                                                             "options": {"num_ctx": 16384, "num_predict": 1}})
        log.info("model loaded in %.1fs", time.time() - t0)
    except requests.RequestException as e:
        log.warning("warm-up failed: %s", e)
    idle = 0
    while not STOP.is_set():
        try:
            msg = SB.rpc("assistant_claim")
        except Exception as e:  # noqa: BLE001
            log.warning("claim failed: %s", e)
            STOP.wait(10)
            continue
        if not msg:
            idle += 1
            STOP.wait(1.5 if idle < 200 else 3)
            continue
        idle = 0
        t0 = time.time()
        log.info("question %s from %s: %s", msg["id"], msg["requester"]["name"], msg["text"][:120])
        try:
            text, proposal = answer(msg)
            SB.rpc("assistant_reply", {"p_msg": msg["id"], "p_content": text, "p_proposal": proposal, "p_error": False})
            log.info("answered %s in %.1fs%s", msg["id"], time.time() - t0, " (with proposal)" if proposal else "")
        except Exception as e:  # noqa: BLE001
            log.exception("failed on %s", msg["id"])
            try:
                SB.rpc("assistant_reply", {"p_msg": msg["id"], "p_content": "عذراً، حدث خطأ أثناء الإجابة. حاول مرة أخرى.",
                                           "p_proposal": None, "p_error": True})
            except Exception:  # noqa: BLE001
                pass
    log.info("stopped")


if __name__ == "__main__":
    main()
