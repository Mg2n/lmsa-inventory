"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, PackagePlus, Plus, XCircle } from "lucide-react";
import { Toast, useToast } from "@/components/ui";
import { errorText, supabase } from "@/lib/supabase";
import { PhotoPicker, photoUrls, uploadItemPhoto } from "@/components/PhotoPicker";
import { fmtQty } from "@/lib/format";
import { t } from "@/lib/i18n";

interface NewItem {
  id: number;
  name: string;
  item_type: string | null;
  color: string | null;
  size: string | null;
  qty: number | null;
  note: string | null;
  status: "waiting" | "entered" | "cancelled";
  matched_itmcode: string | null;
  photo_path: string;
  created_at: string;
}

const EMPTY = { name: "", type: "", color: "", size: "", qty: "", note: "" };

/** Products waiting to be entered in Spark Tech (the app never writes to Spark Tech). */
export default function NewItemsPage() {
  const toast = useToast();
  const [items, setItems] = useState<NewItem[]>([]);
  const [tab, setTab] = useState<"waiting" | "done">("waiting");
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    supabase
      .from("new_items")
      .select("*")
      .order("id", { ascending: false })
      .limit(300)
      .then(async ({ data }) => {
        const list = (data as NewItem[]) ?? [];
        setItems(list);
        setUrls(await photoUrls(list.map((i) => i.photo_path)));
      });
  }, []);
  useEffect(load, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    if (!photo) return toast.show(t("صورة الصنف مطلوبة"), "error");
    setBusy(true);
    try {
      const path = await uploadItemPhoto(photo);
      const { error } = await supabase.rpc("add_new_item", {
        p_name: form.name, p_photo_path: path, p_type: form.type || null, p_color: form.color || null, p_size: form.size || null,
        p_qty: form.qty ? Number(form.qty) : null, p_note: form.note || null,
      });
      if (error) throw error;
    } catch (err) {
      setBusy(false);
      return toast.show(errorText(err), "error");
    }
    setBusy(false);
    toast.show(t("أُضيف إلى القائمة"));
    setForm(EMPTY);
    setPhoto(null);
    load();
  }

  async function setStatus(it: NewItem, status: "entered" | "cancelled" | "waiting") {
    const code = status === "entered" ? prompt("رقم الصنف في سبارك تك (اختياري)") ?? "" : "";
    const { error } = await supabase.rpc("set_new_item_status", { p_id: it.id, p_status: status, p_itmcode: code || null });
    if (error) return toast.show(errorText(error), "error");
    load();
  }

  const shown = items.filter((i) => (tab === "waiting" ? i.status === "waiting" : i.status !== "waiting"));

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
      <Toast message={toast.message} tone={toast.tone} />
      <div className="space-y-3">
        <div className="glass inline-flex gap-1 rounded-2xl p-1 text-sm">
          {(["waiting", "done"] as const).map((tb) => (
            <button key={tb} onClick={() => setTab(tb)} className={`rounded-xl px-4 py-2 font-semibold ${tab === tb ? "bg-white/90 shadow" : "text-muted"}`}>
              {tb === "waiting" ? t("بانتظار الإدخال ({n})", { n: items.filter((i) => i.status === "waiting").length }) : t("تم / ملغى")}
            </button>
          ))}
        </div>
        {shown.length === 0 && <p className="card text-center text-muted">{t("لا توجد أصناف هنا.")}</p>}
        {shown.map((it) => (
          <div key={it.id} className="card flex flex-wrap items-center gap-3 p-4">
            {urls[it.photo_path] ? (
              <a href={urls[it.photo_path]} target="_blank" rel="noreferrer" className="shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urls[it.photo_path]} alt={it.name} className="h-16 w-16 rounded-2xl object-cover shadow-sm" />
              </a>
            ) : (
              <div className="icon-tile h-16 w-16 bg-amber-soft text-amber">
                <PackagePlus size={22} />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="font-bold">{it.name}</div>
              <div className="flex flex-wrap gap-1.5 text-xs text-muted">
                {it.item_type && <span className="chip bg-sand">{it.item_type}</span>}
                {it.color && <span className="chip bg-sand">{it.color}</span>}
                {it.size && <span className="chip bg-sand">{t("مقاس")} <b className="ltr">{it.size}</b></span>}
                {it.qty != null && <span className="chip bg-sand">{t("العدد")} <b className="ltr">{fmtQty(it.qty)}</b></span>}
                {it.matched_itmcode && <span className="chip bg-olive-soft text-olive">{t("صنف")} <b className="ltr">{it.matched_itmcode}</b></span>}
                <span className="ltr">{new Date(it.created_at).toLocaleString("en-GB", { timeZone: "Asia/Riyadh", dateStyle: "short", timeStyle: "short" })}</span>
              </div>
              {it.note && <div className="mt-1 text-sm text-muted">{it.note}</div>}
            </div>
            {it.status === "waiting" ? (
              <div className="flex gap-2">
                <button className="btn-olive py-2" onClick={() => setStatus(it, "entered")}>
                  <CheckCircle2 size={16} /> {t("تم إدخاله")}
                </button>
                <button className="btn-soft py-2" onClick={() => setStatus(it, "cancelled")} aria-label={t("إلغاء")}>
                  <XCircle size={16} />
                </button>
              </div>
            ) : (
              <span className={`chip ${it.status === "entered" ? "bg-olive-soft text-olive" : "bg-sand text-muted"}`}>
                {it.status === "entered" ? t("تم الإدخال في سبارك تك") : t("ملغى")}
              </span>
            )}
          </div>
        ))}
      </div>

      <form className="card h-fit space-y-3" onSubmit={add}>
        <h2 className="flex items-center gap-2 font-bold">
          <Plus size={18} className="text-clay" /> {t("صنف جديد")}
        </h2>
        <p className="text-sm text-muted">{t("يُسجَّل هنا حتى يدخله الكاشير في سبارك تك، ثم اضغط «تم إدخاله».")}</p>
        <PhotoPicker file={photo} onChange={setPhoto} />
        <input className="input" required placeholder={t("الاسم")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <div className="grid grid-cols-2 gap-2">
          <input className="input" placeholder={t("النوع")} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} />
          <input className="input" placeholder={t("اللون")} value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
          <input className="input ltr text-start" placeholder={t("المقاس")} value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} />
          <input className="input ltr text-start" inputMode="numeric" placeholder={t("العدد")} value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value.replace(/[^0-9.]/g, "") })} />
        </div>
        <input className="input" placeholder={t("ملاحظة")} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        <button className="btn-primary w-full" disabled={busy || !photo}>
          <Plus size={18} /> {busy ? t("جارٍ الرفع…") : t("إضافة إلى القائمة")}
        </button>
      </form>
    </div>
  );
}
