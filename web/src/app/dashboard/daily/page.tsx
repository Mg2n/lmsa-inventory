"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronLeft, ChevronRight, Clock, Package, Receipt, RotateCcw, TrendingUp, Undo2 } from "lucide-react";
import { RequireStaff, useAuth } from "@/components/AuthProvider";
import { NoSalesNote } from "@/components/NoSalesNote";
import { Toast, useToast } from "@/components/ui";
import { errorText, supabase } from "@/lib/supabase";
import { businessToday, fmtPrice, fmtQty } from "@/lib/format";
import { t } from "@/lib/i18n";

interface DayBranch {
  brnid: string;
  whsno: string;
  name: string | null;
  sales_net: number;
  sales_bills: number;
  returns_net: number;
  return_bills: number;
  qty: number;
  discount: number;
  cost: number | null;
  profit: number | null;
  revenue_ex_tax: number | null;
  cancelled: number;
  first_at: string | null;
  last_at: string | null;
  review: { by: string | null; at: string; note: string | null } | null;
}

const TZ = "Asia/Riyadh";
const storeDay = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00+03:00`);
  d.setUTCDate(d.getUTCDate() + n);
  return storeDay(d);
}
const fmtTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "—";
const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00+03:00`).toLocaleDateString("ar-SA-u-ca-gregory", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" });

export default function DailyPage() {
  return (
    <RequireStaff admin>
      <Daily />
    </RequireStaff>
  );
}

function Daily() {
  const today = businessToday(); // calendar day in store time
  const [day, setDay] = useState(today);
  const [rows, setRows] = useState<DayBranch[] | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const { profile } = useAuth();

  const load = useCallback(async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc("sales_daily", { p_day: day });
    setBusy(false);
    if (error) return toast.show(errorText(error), "error");
    setRows(((data as DayBranch[]) ?? []).filter((r) => r.whsno === profile?.whsno));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, profile?.whsno]);

  useEffect(() => {
    load();
  }, [load]);

  async function setReviewed(r: DayBranch, reviewed: boolean) {
    const note = reviewed ? prompt("ملاحظة على مراجعة اليوم (اختياري)") ?? "" : "";
    const { error } = await supabase.rpc("set_day_review", { p_brnid: r.brnid, p_whsno: r.whsno, p_day: day, p_reviewed: reviewed, p_note: note });
    if (error) return toast.show(errorText(error), "error");
    toast.show(reviewed ? t("تم تسجيل المراجعة") : t("أُلغيت المراجعة"));
    load();
  }

  // net = sales minus returns (returns are stored as positive amounts on document type 108)
  const net = (r: DayBranch) => Number(r.sales_net) - Number(r.returns_net);
  const total = (rows ?? []).reduce((a, r) => a + net(r), 0);
  const reviewed = (rows ?? []).filter((r) => r.review).length;

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <NoSalesNote whsno={profile?.whsno ?? ""} />
      <div className="card flex flex-wrap items-center gap-3">
        <button className="btn-soft px-3" onClick={() => setDay(addDays(day, -1))} aria-label={t("اليوم السابق")}>
          <ChevronRight size={18} /> {t("السابق")}
        </button>
        <input type="date" className="input ltr w-auto" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <button className="btn-soft" disabled={day >= today} onClick={() => setDay(addDays(day, 1))} aria-label={t("اليوم التالي")}>
          {t("التالي")} <ChevronLeft size={18} />
        </button>
        {day !== today && (
          <button className="btn-soft" onClick={() => setDay(today)}>
            {t("اليوم")}
          </button>
        )}
        <div className="ms-auto text-start">
          <div className="font-bold">{dayLabel(day)}</div>
          <div className="text-sm text-muted">
            {t("صافي اليوم بعد المرتجعات")} <b className="ltr text-ink">{fmtPrice(total)}</b> {t("· تمت مراجعة")} {reviewed} {t("من")} {rows?.length ?? 0}
          </div>
        </div>
      </div>

      {busy && !rows && <p className="card text-muted">{t("جارٍ التحميل…")}</p>}
      {rows && rows.length === 0 && <p className="card text-center text-muted">{t("لا توجد فواتير في هذا اليوم.")}</p>}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {(rows ?? []).map((r) => (
          <div key={`${r.brnid}|${r.whsno}`} className={`card space-y-3 ${r.review ? "border-olive" : ""}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-lg font-bold">{r.name ?? t("مستودع {n}", { n: r.whsno })}</div>
                <div className="text-sm text-muted">
                  {t("مستودع")} <span className="ltr">{r.whsno}</span> {t("· من")} <span className="ltr">{fmtTime(r.first_at)}</span> {t("إلى")}{" "}
                  <span className="ltr">{fmtTime(r.last_at)}</span>
                </div>
              </div>
              {r.review ? (
                <span className="chip bg-olive-soft/90 text-olive"><CheckCircle2 size={14} /> {t("تمت المراجعة")}</span>
              ) : (
                <span className="chip bg-amber-soft/90 text-amber"><Clock size={14} /> {t("بانتظار المراجعة")}</span>
              )}
            </div>

            <div className="rounded-3xl bg-gradient-to-b from-olive-soft/95 to-olive-soft/60 p-4 text-center">
              <div className="text-sm text-muted">{t("الصافي بعد المرتجعات (شامل الضريبة)")}</div>
              <div className="ltr text-4xl font-bold text-olive">{fmtPrice(net(r))}</div>
              <div className="mt-1 text-sm text-muted">
                {t("مبيعات")} <b className="ltr text-ink">{fmtPrice(r.sales_net)}</b>
                {" − "}{t("مرتجعات")} <b className={`ltr ${Number(r.returns_net) ? "text-danger" : "text-ink"}`}>{fmtPrice(r.returns_net)}</b>
              </div>
            </div>
            {r.profit != null && (
              <div className="flex items-center justify-between rounded-2xl border border-white/70 bg-white/60 px-4 py-2.5">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-clay-dark"><TrendingUp size={17} /> {t("الربح (قبل الضريبة)")}</span>
                <span className="ltr text-lg font-bold">
                  {fmtPrice(r.profit)}
                  {r.revenue_ex_tax ? <span className="ms-2 text-sm font-semibold text-muted">{Math.round((100 * Number(r.profit)) / Number(r.revenue_ex_tax))}%</span> : null}
                </span>
              </div>
            )}
            <div className="grid grid-cols-3 gap-2 text-center text-sm">
              <div className="rounded-2xl bg-white/55 p-2">
                <div className="flex items-center justify-center gap-1 text-muted"><Receipt size={14} /> {t("فواتير")}</div>
                <div className="ltr text-xl font-bold">{fmtQty(r.sales_bills)}</div>
              </div>
              <div className="rounded-2xl bg-white/55 p-2">
                <div className="flex items-center justify-center gap-1 text-muted"><Package size={14} /> {t("قطع")}</div>
                <div className="ltr text-xl font-bold">{fmtQty(r.qty)}</div>
              </div>
              <div className={`rounded-2xl p-2 ${r.return_bills ? "bg-danger-soft/90" : "bg-white/55"}`}>
                <div className="flex items-center justify-center gap-1 text-muted"><Undo2 size={14} /> {t("مرتجعات")}</div>
                <div className={`ltr text-xl font-bold ${r.return_bills ? "text-danger" : ""}`}>{fmtQty(r.return_bills)}</div>
              </div>
            </div>
            {(Number(r.discount) > 0 || r.cancelled > 0 || r.return_bills > 0) && (
              <div className="flex flex-wrap gap-2 text-xs">
                {Number(r.discount) > 0 && <span className="chip bg-sand text-muted">{t("خصومات")} <b className="ltr">{fmtPrice(r.discount)}</b></span>}
                {r.return_bills > 0 && <span className="chip bg-danger-soft text-danger">{t("قيمة المرتجعات")} <b className="ltr">{fmtPrice(r.returns_net)}</b></span>}
                {r.cancelled > 0 && <span className="chip bg-sand text-muted">{t("ملغاة")} <b className="ltr">{r.cancelled}</b></span>}
              </div>
            )}
            {r.review && (
              <p className="text-xs text-muted">
                {t("راجعها")} {r.review.by ?? "—"} · <span className="ltr">{new Date(r.review.at).toLocaleString("en-GB", { timeZone: TZ, dateStyle: "short", timeStyle: "short" })}</span>
                {r.review.note && <> — {r.review.note}</>}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Link href={`/dashboard/sales/?day=${day}&whs=${encodeURIComponent(r.whsno)}`} className="btn-soft">
                <Receipt size={17} /> {t("كل فواتير اليوم")}
              </Link>
              {r.review ? (
                <button className="btn-soft" onClick={() => setReviewed(r, false)}>
                  <RotateCcw size={17} /> {t("إلغاء المراجعة")}
                </button>
              ) : (
                <button className="btn-primary" onClick={() => setReviewed(r, true)}>
                  <CheckCircle2 size={17} /> {t("تمت المراجعة")}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
