"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Check, Loader2, MessageCirclePlus, Send, Sparkles, WifiOff, X } from "lucide-react";
import { errorText, supabase } from "@/lib/supabase";
import { useLocations } from "./ui";
import { PhotoPicker, uploadItemPhoto } from "./PhotoPicker";
import { t } from "@/lib/i18n";

interface Proposal {
  type: "assign_location" | "move_location" | "set_location_qty" | "review_day" | "add_new_item" | "set_sections";
  summary?: string;
  itmcode?: string;
  location?: string;
  from?: string;
  to?: string;
  qty?: number;
  whsno?: string;
  day?: string;
  note?: string;
  name?: string;
  item_type?: string;
  color?: string;
  size?: string;
  sections?: string[];
}
interface Msg {
  id: number;
  role: "user" | "assistant";
  content: string;
  status: "pending" | "working" | "done" | "error";
  proposal: Proposal | null;
  proposal_status: "proposed" | "confirmed" | "cancelled" | "failed" | null;
}

const SUGGEST = [t("كم عندنا من بنطلون 2ح ووين مكانه؟"), t("كم بعنا اليوم؟"), t("وش الأصناف اللي ما لها موقع؟"), t("سجّل صنف جديد: قميص أبيض مقاس L عدد 10")];

function newConversation() {
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  try {
    sessionStorage.setItem("assistant-conv", id);
  } catch {}
  return id;
}

/** tiny renderer for the model's answers: **bold**, "- " bullets, line breaks */
function Rich({ text }: { text: string }) {
  return (
    <div className="space-y-1">
      {text.split("\n").map((line, i) => {
        const bullet = /^\s*[-•*]\s+/.test(line);
        const body = line.replace(/^\s*[-•*]\s+/, "");
        const parts = body.split(/(\*\*[^*]+\*\*)/g).map((p, j) =>
          p.startsWith("**") && p.endsWith("**") ? <b key={j}>{p.slice(2, -2)}</b> : <span key={j}>{p}</span>,
        );
        if (!body.trim()) return <div key={i} className="h-1" />;
        return bullet ? (
          <div key={i} className="flex gap-2">
            <span className="text-clay">•</span>
            <span>{parts}</span>
          </div>
        ) : (
          <div key={i}>{parts}</div>
        );
      })}
    </div>
  );
}

export function Assistant({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [conv, setConv] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [online, setOnline] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [photos, setPhotos] = useState<Record<number, File | null>>({});
  const { locations } = useLocations();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let id: string | null = null;
    try {
      id = sessionStorage.getItem("assistant-conv");
    } catch {}
    setConv(id ?? newConversation());
  }, []);

  const load = useCallback(async () => {
    if (!conv) return;
    const { data } = await supabase
      .from("assistant_messages")
      .select("id,role,content,status,proposal,proposal_status")
      .eq("conversation_id", conv)
      .order("id");
    setMsgs((data as Msg[]) ?? []);
  }, [conv]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  // poll while a question is waiting for its answer
  const waiting = msgs.some((m) => m.role === "user" && (m.status === "pending" || m.status === "working"));
  useEffect(() => {
    if (!open || !waiting) return;
    const iv = setInterval(load, 1500);
    return () => clearInterval(iv);
  }, [open, waiting, load]);

  useEffect(() => {
    if (!open) return;
    const check = () => supabase.rpc("assistant_online").then(({ data }) => setOnline(Boolean((data as { online?: boolean } | null)?.online)));
    check();
    const iv2 = setInterval(check, 30000);
    return () => clearInterval(iv2);
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs.length, waiting]);

  async function send(q?: string) {
    const value = (q ?? text).trim();
    if (!value || !conv) return;
    setErr(null);
    setText("");
    const { error } = await supabase.rpc("assistant_ask", { p_conversation: conv, p_text: value });
    if (error) setErr(errorText(error));
    load();
  }

  const locId = (code?: string) => locations.find((l) => l.code === (code ?? "").toUpperCase())?.id;

  async function confirm(m: Msg) {
    const p = m.proposal!;
    setBusy(m.id);
    setErr(null);
    let error: { message: string } | null = null;
    const qty = Number(p.qty ?? 0);
    if (p.type === "assign_location" || p.type === "set_location_qty") {
      const id = locId(p.location);
      if (!id) error = { message: t("لا يوجد رف بالرمز {code}", { code: p.location ?? "" }) };
      else if (p.type === "assign_location")
        ({ error } = await supabase.rpc("add_product_location", { p_itmcode: p.itmcode, p_location_id: id, p_delta: qty, p_reason: "assistant" }));
      else ({ error } = await supabase.rpc("set_product_location", { p_itmcode: p.itmcode, p_location_id: id, p_qty: qty, p_reason: "assistant" }));
    } else if (p.type === "move_location") {
      const from = locId(p.from), to = locId(p.to);
      if (!from || !to) error = { message: t("رمز رف غير صحيح") };
      else ({ error } = await supabase.rpc("move_product_location", { p_itmcode: p.itmcode, p_from: from, p_to: to, p_qty: p.qty ?? null, p_reason: "assistant" }));
    } else if (p.type === "review_day") {
      ({ error } = await supabase.rpc("set_day_review", { p_brnid: "1", p_whsno: p.whsno, p_day: p.day, p_reviewed: true, p_note: p.note ?? null }));
    } else if (p.type === "add_new_item") {
      const file = photos[m.id];
      if (!file) error = { message: t("صورة الصنف مطلوبة") };
      else {
        try {
          const path = await uploadItemPhoto(file);
          ({ error } = await supabase.rpc("add_new_item", {
            p_name: p.name, p_photo_path: path, p_type: p.item_type ?? null, p_color: p.color ?? null, p_size: p.size ?? null,
            p_qty: p.qty ?? null, p_note: p.note ?? null,
          }));
        } catch (e) {
          error = { message: errorText(e) };
        }
      }
      if (error && !file) {
        setErr(error.message);
        setBusy(null);
        return; // keep the card open so they can add the photo
      }
    } else if (p.type === "set_sections") {
      ({ error } = await supabase.rpc("set_product_sections", { p_itmcode: p.itmcode, p_sections: p.sections ?? [] }));
    }
    await supabase.rpc("assistant_proposal_done", { p_msg: m.id, p_status: error ? "failed" : "confirmed" });
    if (error) setErr(errorText(error));
    setBusy(null);
    load();
  }

  async function cancel(m: Msg) {
    await supabase.rpc("assistant_proposal_done", { p_msg: m.id, p_status: "cancelled" });
    load();
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className={`no-print fixed z-30 grid h-14 w-14 place-items-center rounded-full bg-clay text-onaccent shadow-[0_10px_28px_rgba(194,103,74,0.4)] transition hover:scale-105 ${className}`}
        aria-label="LmsaAI"
        title="LmsaAI"
      >
        <Sparkles size={24} />
      </button>

      {open && (
        <div className="no-print fixed inset-0 z-50 flex justify-end bg-scrim/40 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <div
            className="glass flex h-full w-full flex-col bg-white/80 sm:m-3 sm:h-[calc(100%-1.5rem)] sm:max-w-md sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="flex items-center gap-3 border-b border-white/70 px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
              <div className="icon-tile bg-clay text-onaccent">
                <Bot size={20} />
              </div>
              <div className="min-w-0">
                <div className="font-bold ltr text-start">LmsaAI</div>
                <div className={`flex items-center gap-1 text-xs ${online === false ? "text-danger" : "text-muted"}`}>
                  {online === false ? (
                    <>
                      <WifiOff size={12} /> {t("غير متصل — جهاز المساعد مطفأ")}
                    </>
                  ) : (
                    <>
                      <span className={`h-2 w-2 rounded-full ${online ? "bg-olive" : "bg-line"}`} /> {t("يعمل محلياً على جهاز المالك · بالعربي")}
                    </>
                  )}
                </div>
              </div>
              <button
                className="ms-auto grid h-9 w-9 place-items-center rounded-xl bg-white/70 text-muted"
                onClick={() => {
                  setConv(newConversation());
                  setMsgs([]);
                }}
                title={t("محادثة جديدة")}
                aria-label={t("محادثة جديدة")}
              >
                <MessageCirclePlus size={18} />
              </button>
              <button className="grid h-9 w-9 place-items-center rounded-xl bg-white/70 text-muted" onClick={() => setOpen(false)} aria-label={t("إغلاق")}>
                <X size={18} />
              </button>
            </header>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {msgs.length === 0 && (
                <div className="space-y-3 pt-6 text-center">
                  <Sparkles size={34} className="mx-auto text-clay" />
                  <div className="ltr text-xl font-bold">LmsaAI</div>
                  <p className="text-muted">{t("اسأل عن صنف، باركود، رف، مبيعات اليوم… أو اطلب تعديلاً وسأجهّزه لك لتؤكده.")}</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {SUGGEST.map((s) => (
                      <button key={s} onClick={() => send(s)} className="rounded-2xl bg-white/70 px-3 py-2 text-sm hover:bg-white">
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {msgs.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="ms-10 rounded-3xl rounded-se-md bg-clay px-4 py-2.5 text-onaccent">
                    {m.content}
                  </div>
                ) : (
                  <div key={m.id} className="me-6 space-y-2">
                    <div className={`rounded-3xl rounded-ss-md px-4 py-3 ${m.status === "error" ? "bg-danger-soft/90 text-danger" : "bg-white/85"}`}>
                      <Rich text={m.content} />
                    </div>
                    {m.proposal && (
                      <div className="rounded-3xl border border-clay/30 bg-clay-soft/70 p-3">
                        <div className="mb-2 text-sm font-semibold text-clay-dark">{t("تعديل مقترح")}</div>
                        <div className="text-sm">{m.proposal.summary}</div>
                        {m.proposal_status === "proposed" && m.proposal.type === "add_new_item" && (
                          <div className="mt-3">
                            <PhotoPicker compact file={photos[m.id] ?? null} onChange={(f) => setPhotos((x) => ({ ...x, [m.id]: f }))} />
                          </div>
                        )}
                        {m.proposal_status === "proposed" ? (
                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <button
                              className="btn-primary py-2"
                              disabled={busy === m.id || (m.proposal.type === "add_new_item" && !photos[m.id])}
                              onClick={() => confirm(m)}
                            >
                              {busy === m.id ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} {t("تأكيد")}
                            </button>
                            <button className="btn-soft py-2" disabled={busy === m.id} onClick={() => cancel(m)}>
                              {t("إلغاء")}
                            </button>
                          </div>
                        ) : (
                          <div className={`mt-2 text-sm font-semibold ${m.proposal_status === "confirmed" ? "text-olive" : m.proposal_status === "failed" ? "text-danger" : "text-muted"}`}>
                            {m.proposal_status === "confirmed" ? t("✓ تم التنفيذ") : m.proposal_status === "failed" ? t("تعذّر التنفيذ") : t("أُلغي")}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ),
              )}
              {waiting && (
                <div className="me-6 flex items-center gap-2 rounded-3xl bg-white/70 px-4 py-3 text-sm text-muted">
                  <Loader2 size={16} className="animate-spin" /> {t("يفكّر…")}{online === false && t(" (المساعد غير متصل، سيجيب عند تشغيل جهازه)")}
                </div>
              )}
              {err && <div className="rounded-2xl bg-danger-soft px-3 py-2 text-sm text-danger">{err}</div>}
              <div ref={endRef} />
            </div>

            <form
              className="flex gap-2 border-t border-white/70 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
            >
              <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("اكتب سؤالك…")} enterKeyHint="send" />
              <button className="btn-primary shrink-0 px-4" disabled={!text.trim()} aria-label={t("إرسال")}>
                <Send size={18} />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
