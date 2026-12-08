"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpLeft,
  ArrowUpRight,
  CalendarCheck,
  CalendarDays,
  Layers,
  MapPinOff,
  PackagePlus,
  Receipt,
  ScanLine,
  Sparkles,
  TrendingDown,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { AreaChart, Delta, Donut, Heatmap, MiniBars, Sparkline } from "@/components/charts";
import { businessToday, fmtPrice, fmtQty } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { isEn, t } from "@/lib/i18n";

type Period = "7d" | "30d" | "90d" | "12m";
interface Kpis {
  sales_net?: number;
  returns_net?: number;
  bills?: number;
  return_bills?: number;
  qty?: number;
  discount?: number;
}
interface Overview {
  days: number;
  grain: "day" | "month";
  cur: Kpis;
  prev: Kpis;
  series: { d: string; net: number; bills: number; qty: number }[];
  heat: { dow: number; hr: number; bills: number }[];
  top_items: { itmcode: string; name: string; qty: number; net: number }[];
  warehouses: { whsno: string; name: string | null; net: number; bills: number }[];
}
interface Bill {
  gltype: string;
  vouno: string;
  voudate: string;
  whs_name: string | null;
  whsno: string | null;
  invqty: number;
  invnetamt: number;
  is_active: boolean;
}

const Arrow = isEn ? ArrowUpRight : ArrowUpLeft;
const locale = isEn ? "en-GB" : "ar-SA-u-nu-latn";

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function range(p: Period): [string, string] {
  const to = businessToday();
  if (p === "12m") {
    const d = new Date(`${to}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 11, 1);
    return [d.toISOString().slice(0, 10), to];
  }
  const n = p === "7d" ? 7 : p === "30d" ? 30 : 90;
  return [addDays(to, -(n - 1)), to];
}
/** Arabic uses 12-hour time (7 م), English keeps 24-hour (19:00) */
const fmtHour = (h: number) => (isEn ? `${h}:00` : `${h % 12 || 12} ${h < 12 ? "ص" : "م"}`);
const longDays = [0, 1, 2, 3, 4, 5, 6].map((d) => new Date(Date.UTC(2024, 0, 7 + d)).toLocaleDateString(isEn ? "en-GB" : "ar-SA-u-nu-latn", { weekday: "long", timeZone: "UTC" }));
const net = (k: Kpis) => Number(k.sales_net ?? 0) - Number(k.returns_net ?? 0);
const avg = (k: Kpis) => (k.bills ? Number(k.sales_net ?? 0) / k.bills : 0);

/** fill missing days / months with zeros so the chart has a point per bucket */
function fill(o: Overview, from: string, to: string) {
  const by = new Map(o.series.map((s) => [s.d.slice(0, o.grain === "month" ? 7 : 10), s]));
  const out: { key: string; net: number; bills: number; qty: number }[] = [];
  if (o.grain === "month") {
    const d = new Date(`${from.slice(0, 7)}-01T12:00:00Z`);
    while (d.toISOString().slice(0, 7) <= to.slice(0, 7)) {
      const k = d.toISOString().slice(0, 7);
      const s = by.get(k);
      out.push({ key: k, net: Number(s?.net ?? 0), bills: Number(s?.bills ?? 0), qty: Number(s?.qty ?? 0) });
      d.setUTCMonth(d.getUTCMonth() + 1);
    }
  } else {
    for (let k = from; k <= to; k = addDays(k, 1)) {
      const s = by.get(k);
      out.push({ key: k, net: Number(s?.net ?? 0), bills: Number(s?.bills ?? 0), qty: Number(s?.qty ?? 0) });
    }
  }
  return out;
}
function label(key: string, grain: "day" | "month", days: number) {
  const d = new Date(`${key.length === 7 ? `${key}-01` : key}T12:00:00Z`);
  if (grain === "month") return d.toLocaleDateString(locale, { month: "short", timeZone: "UTC" });
  if (days <= 7) return d.toLocaleDateString(locale, { weekday: "short", timeZone: "UTC" });
  return d.toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" });
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-xl border border-line bg-sand/60 p-0.5">
      {options.map(([v, l]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={`rounded-[10px] px-3 py-1.5 text-sm transition ${v === value ? "bg-card font-medium text-ink shadow-(--shadow)" : "text-muted hover:text-ink"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function Panel({ title, action, children, className = "" }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`panel ${className}`}>
      <div className="panel-head">
        <h2 className="text-base">{title}</h2>
        <div className="ms-auto flex items-center gap-2">{action}</div>
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

function Kpi({ label, value, delta, children }: { label: string; value: string; delta?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="tile flex min-w-0 flex-col gap-1">
      <div className="text-sm text-muted">{label}</div>
      <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-0.5">
        <div className="ltr whitespace-nowrap text-xl font-semibold tracking-tight sm:text-2xl">{value}</div>
        {delta}
      </div>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function Quick({ href, icon: Icon, label, tone }: { href: string; icon: LucideIcon; label: string; tone: string }) {
  return (
    <Link href={href} className="glass group flex flex-col items-start gap-4 rounded-2xl p-4 transition hover:-translate-y-0.5">
      <span className={`icon-tile h-10 w-10 ${tone}`}>
        <Icon size={19} />
      </span>
      <span className="text-sm font-medium">{label}</span>
    </Link>
  );
}

export default function OverviewPage() {
  const { isAdmin, profile } = useAuth();
  const who = profile?.full_name || profile?.email?.replace(/@.*/, "") || "";
  const [period, setPeriod] = useState<Period>("30d");
  const [whs, setWhs] = useState("");
  const [warehouses, setWarehouses] = useState<{ whsno: string; name: string | null }[]>([]);
  const [data, setData] = useState<Overview | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [bills, setBills] = useState<{ total: number; net: number; bills: Bill[] } | null>(null);
  const [cell, setCell] = useState<{ dow: number; hr: number } | null>(null);
  const [from, to] = useMemo(() => range(period), [period]);

  useEffect(() => {
    supabase.rpc("product_counts").then(({ data }) => setCounts((data as Record<string, number>) ?? {}));
    if (!isAdmin) return;
    supabase.rpc("sales_warehouses").then(({ data }) => setWarehouses((data as { whsno: string; name: string | null }[]) ?? []));
  }, [isAdmin]);

  // bills section: the whole period, or one weekday + hour picked on the peak-hours grid
  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    setBills(null);
    supabase
      .rpc("sales_bills_at", { p_from: from, p_to: to, p_dow: cell?.dow ?? null, p_hr: cell?.hr ?? null, p_whsno: whs || null, p_limit: cell ? 300 : 8 })
      .then(({ data }) => alive && setBills((data as { total: number; net: number; bills: Bill[] }) ?? { total: 0, net: 0, bills: [] }));
    return () => {
      alive = false;
    };
  }, [from, to, whs, cell, isAdmin]);

  // a new period / branch clears the picked square
  useEffect(() => setCell(null), [from, to, whs]);

  const pick = (dow: number, hr: number) => {
    setCell((c) => (c?.dow === dow && c?.hr === hr ? null : { dow, hr }));
    setTimeout(() => document.getElementById("bills")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    setData(null);
    supabase.rpc("sales_overview", { p_from: from, p_to: to, p_whsno: whs || null }).then(({ data }) => alive && setData(data as Overview));
    return () => {
      alive = false;
    };
  }, [from, to, whs, isAdmin]);

  const series = useMemo(() => (data ? fill(data, from, to) : []), [data, from, to]);
  const cur = data?.cur ?? {};
  const prev = data?.prev ?? {};
  const attention = (counts.negative ?? 0) + (counts.below_reorder ?? 0);
  const located = counts.all ? 1 - (counts.no_location ?? 0) / counts.all : 0;
  const returnRate = cur.sales_net ? Number(cur.returns_net ?? 0) / Number(cur.sales_net) : 0;
  const topMax = Math.max(1, ...(data?.top_items ?? []).map((i) => Number(i.qty)));
  const days = useMemo(() => [0, 1, 2, 3, 4, 5, 6].map((d) => new Date(Date.UTC(2024, 0, 7 + d)).toLocaleDateString(locale, { weekday: "short", timeZone: "UTC" })), []);
  const hours = useMemo(() => {
    const hs = (data?.heat ?? []).map((c) => c.hr);
    const lo = hs.length ? Math.min(...hs) : 9;
    const hi = hs.length ? Math.max(...hs) : 23;
    return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  }, [data]);
  const periodBillsLabel: Record<Period, string> = {
    "7d": t("عرض فواتير الأسبوع"),
    "30d": t("عرض فواتير الشهر"),
    "90d": t("عرض فواتير ٣ أشهر"),
    "12m": t("عرض فواتير السنة"),
  };
  const periodLabel: [Period, string][] = [
    ["7d", t("أسبوع")],
    ["30d", t("شهر")],
    ["90d", t("٣ أشهر")],
    ["12m", t("سنة")],
  ];

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* hero + quick actions */}
      <div className="grid gap-4 lg:grid-cols-12 lg:gap-6">
        <div className="relative overflow-hidden rounded-2xl bg-side p-5 text-side-ink dark:border dark:border-line lg:col-span-7 lg:p-6">
          <div className="pointer-events-none absolute -end-16 -top-20 h-56 w-56 rounded-full bg-clay/25 blur-3xl" />
          <div className="relative flex items-start gap-4">
            <span className="icon-tile h-11 w-11 bg-side-2 text-clay">
              <Sparkles size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-lg font-semibold">{t("مرحباً، {name}", { name: who })}</div>
              <div className="mt-0.5 text-sm text-side-muted">
                {attention ? t("{n} صنف يحتاج انتباهك (سالب أو تحت حد الطلب)", { n: fmtQty(attention) }) : t("كل الأصناف بحالة جيدة")}
              </div>
            </div>
            <Link href="/dashboard/items/?filter=negative" className="shrink-0 rounded-xl bg-side-2 px-3.5 py-2 text-sm font-medium hover:bg-white/10">
              {t("مراجعة")}
            </Link>
          </div>
          {isAdmin && data && (
            <div className="relative mt-6 grid grid-cols-2 gap-4 border-t border-white/10 pt-5 sm:grid-cols-3">
              <div>
                <div className="text-xs text-side-muted">{t("صافي المبيعات")}</div>
                <div className="ltr mt-1 whitespace-nowrap text-start text-xl font-semibold sm:text-2xl">{fmtPrice(net(cur))}</div>
              </div>
              <div>
                <div className="text-xs text-side-muted">{t("فواتير")}</div>
                <div className="ltr mt-1 text-start text-2xl font-semibold">{fmtQty(cur.bills)}</div>
              </div>
              <div className="hidden sm:block">
                <div className="text-xs text-side-muted">{t("القطع المباعة")}</div>
                <div className="ltr mt-1 text-start text-2xl font-semibold">{fmtQty(cur.qty)}</div>
              </div>
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 lg:col-span-5 lg:gap-4">
          <Quick href="/scan/" icon={ScanLine} label={t("مسح صنف")} tone="bg-clay-soft text-clay" />
          <Quick href="/dashboard/new-items/" icon={PackagePlus} label={t("صنف جديد")} tone="bg-olive-soft text-olive" />
          <Quick href="/scan/setup/" icon={Layers} label={t("تجهيز الرفوف")} tone="bg-amber-soft text-amber" />
          {isAdmin ? (
            <Quick href="/dashboard/daily/" icon={CalendarCheck} label={t("المراجعة اليومية")} tone="bg-sand text-ink" />
          ) : (
            <Quick href="/dashboard/locations/" icon={CalendarDays} label={t("المواقع والملصقات")} tone="bg-sand text-ink" />
          )}
        </div>
      </div>

      {isAdmin && (
        <>
          {/* filters */}
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="me-auto text-lg">{t("نشاط المبيعات")}</h2>
            {warehouses.length > 1 && (
              <select className="input w-auto py-2 text-sm" value={whs} onChange={(e) => setWhs(e.target.value)}>
                <option value="">{t("كل الفروع")}</option>
                {warehouses.map((w) => (
                  <option key={w.whsno} value={w.whsno}>
                    {w.name ?? t("مستودع {n}", { n: w.whsno })}
                  </option>
                ))}
              </select>
            )}
            <Seg value={period} options={periodLabel} onChange={setPeriod} />
          </div>

          {/* KPI tiles */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            <Kpi label={t("صافي المبيعات")} value={data ? fmtPrice(net(cur)) : "—"} delta={data && <Delta cur={net(cur)} prev={net(prev)} />}>
              <Sparkline values={series.map((s) => s.net)} />
            </Kpi>
            <Kpi label={t("عدد الفواتير")} value={data ? fmtQty(cur.bills) : "—"} delta={data && <Delta cur={Number(cur.bills ?? 0)} prev={Number(prev.bills ?? 0)} />}>
              <MiniBars values={series.slice(-24).map((s) => s.bills)} className="h-10 w-full" />
            </Kpi>
            <Kpi label={t("متوسط الفاتورة")} value={data ? fmtPrice(avg(cur)) : "—"} delta={data && <Delta cur={avg(cur)} prev={avg(prev)} />}>
              <Sparkline values={series.map((s) => (s.bills ? s.net / s.bills : 0))} color="var(--amber)" />
            </Kpi>
            <Kpi label={t("نسبة المرتجعات")} value={data ? `${(returnRate * 100).toFixed(1)}%` : "—"} delta={data && <Delta cur={Number(cur.returns_net ?? 0)} prev={Number(prev.returns_net ?? 0)} invert />}>
              <div className="flex items-center justify-between text-xs text-muted">
                <span>
                  {fmtQty(cur.return_bills)} {t("مرتجع")}
                </span>
                <span className="ltr">{fmtPrice(cur.returns_net)}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sand">
                <div className="h-full rounded-full bg-danger" style={{ width: `${Math.min(100, returnRate * 100 * 5)}%` }} />
              </div>
            </Kpi>
          </div>

          {/* trend + top items */}
          <div className="grid gap-4 lg:grid-cols-12 lg:gap-6">
            <Panel
              title={t("صافي المبيعات عبر الزمن")}
              className="lg:col-span-8"
              action={
                <span className="flex items-center gap-1.5 text-xs text-muted">
                  <span className="h-2 w-2 rounded-full bg-clay" /> {t("صافي")}
                  <span className="ms-2 h-2 w-2 rounded-sm bg-ink/20" /> {t("فواتير")}
                </span>
              }
            >
              {data ? (
                <AreaChart
                  data={series.map((s) => ({ label: label(s.key, data.grain, data.days), value: s.net, sub: s.bills }))}
                  format={(n) => fmtPrice(n)}
                  second={{ label: t("فواتير"), format: (n) => fmtQty(n) }}
                  height={260}
                />
              ) : (
                <div className="h-[260px] animate-pulse rounded-xl bg-sand/60" />
              )}
            </Panel>

            <Panel title={t("الأكثر مبيعاً")} className="lg:col-span-4" action={<Link href="/dashboard/sales/" className="text-sm text-clay">{t("الكل")}</Link>}>
              <div className="space-y-4">
                {(data?.top_items ?? []).map((it, i) => (
                  <div key={it.itmcode}>
                    <div className="flex items-baseline gap-2 text-sm">
                      <span className="ltr w-4 shrink-0 text-muted">{i + 1}</span>
                      <span className="truncate font-medium">{it.name}</span>
                      <span className="ltr ms-auto shrink-0 font-semibold">{fmtQty(it.qty)}</span>
                    </div>
                    <div className="ms-6 mt-1.5 h-1.5 overflow-hidden rounded-full bg-sand">
                      <div className="h-full rounded-full bg-clay" style={{ width: `${(Number(it.qty) / topMax) * 100}%`, opacity: 1 - i * 0.08 }} />
                    </div>
                  </div>
                ))}
                {data && data.top_items.length === 0 && <p className="text-sm text-muted">{t("لا توجد مبيعات في هذه الفترة")}</p>}
                {!data && Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-7 animate-pulse rounded-lg bg-sand/60" />)}
              </div>
            </Panel>
          </div>

          {/* peak hours + stock health */}
          <div className="grid gap-4 lg:grid-cols-12 lg:gap-6">
            <Panel
              title={t("أوقات الذروة")}
              className="lg:col-span-7"
              action={
                <span className="flex items-center gap-1 text-xs text-muted">
                  {t("أقل")}
                  {[0.15, 0.4, 0.7, 1].map((a) => (
                    <span key={a} className="h-3 w-3 rounded-[3px]" style={{ background: `color-mix(in oklab, var(--clay) ${a * 100}%, var(--sand))` }} />
                  ))}
                  {t("أكثر")}
                </span>
              }
            >
              <Heatmap cells={data?.heat ?? []} days={days} hours={hours} valueLabel={t("فواتير")} hourLabel={fmtHour} rtl={!isEn} selected={cell} onPick={pick} />
              <p className="mt-3 text-xs text-muted">{t("اضغط على أي مربع لعرض فواتيره")}</p>
            </Panel>
            <StockHealth counts={counts} located={located} className="lg:col-span-5" />
          </div>

          {/* bills: the period, or the picked weekday + hour */}
          <div id="bills" className="scroll-mt-24" />
          <Panel
            title={cell ? t("فواتير {day} الساعة {hour}", { day: longDays[cell.dow], hour: fmtHour(cell.hr) }) : t("فواتير الفترة")}
            action={
              <>
                {bills && (
                  <span className="hidden text-sm text-muted sm:inline">
                    {t("{n} فاتورة", { n: fmtQty(bills.total) })} · <span className="ltr">{fmtPrice(bills.net)}</span>
                  </span>
                )}
                {cell ? (
                  <button onClick={() => setCell(null)} className="btn-primary px-3 py-1.5 text-sm">
                    {periodBillsLabel[period]}
                  </button>
                ) : (
                  <Link href="/dashboard/sales/" className="text-sm text-clay">
                    {t("سجل المبيعات")}
                  </Link>
                )}
              </>
            }
          >
            <div className="-mx-4 -my-4 max-h-[560px] overflow-auto sm:-mx-5 sm:-my-5">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-cream/70 text-muted">
                  <tr>
                    <th className="px-5 py-3 text-start font-normal">{t("المستند")}</th>
                    <th className="px-3 py-3 text-start font-normal">{t("التاريخ")}</th>
                    <th className="px-3 py-3 text-start font-normal">{t("الفرع / المستودع")}</th>
                    <th className="px-3 py-3 text-center font-normal">{t("القطع")}</th>
                    <th className="px-3 py-3 text-start font-normal">{t("الحالة")}</th>
                    <th className="px-5 py-3 text-end font-normal">{t("الصافي")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(bills?.bills ?? []).map((b) => {
                    const ret = b.gltype === "108";
                    return (
                      <tr key={`${b.gltype}-${b.vouno}`} className="border-t border-line">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <span className={`icon-tile h-9 w-9 ${ret ? "bg-danger-soft text-danger" : "bg-clay-soft text-clay"}`}>
                              {ret ? <TrendingDown size={16} /> : <Receipt size={16} />}
                            </span>
                            <span className="ltr font-medium">#{b.vouno}</span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-start text-muted">
                          {new Date(b.voudate).toLocaleString(locale, { timeZone: "Asia/Riyadh", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                        </td>
                        <td className="px-3 py-3">{b.whs_name ?? b.whsno ?? "—"}</td>
                        <td className="px-3 py-3 text-center">
                          <span className="ltr pill border-line bg-sand text-ink">{fmtQty(b.invqty)}</span>
                        </td>
                        <td className="px-3 py-3">
                          {!b.is_active ? (
                            <span className="pill border-line bg-sand text-muted">{t("ملغاة")}</span>
                          ) : ret ? (
                            <span className="pill border-danger/25 bg-danger-soft text-danger">{t("مرتجع")}</span>
                          ) : (
                            <span className="pill border-olive/25 bg-olive-soft text-olive">{t("مكتملة")}</span>
                          )}
                        </td>
                        <td className={`ltr px-5 py-3 text-end font-semibold ${ret ? "text-danger" : ""}`}>{fmtPrice(b.invnetamt)}</td>
                      </tr>
                    );
                  })}
                  {!bills &&
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i} className="border-t border-line">
                        <td colSpan={6} className="px-5 py-3">
                          <div className="h-6 animate-pulse rounded-lg bg-sand/60" />
                        </td>
                      </tr>
                    ))}
                  {bills && bills.bills.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-muted">
                        {t("لا توجد فواتير في هذه الفترة.")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}

      {!isAdmin && <StockHealth counts={counts} located={located} />}
    </div>
  );
}

function StockHealth({ counts, located, className = "" }: { counts: Record<string, number>; located: number; className?: string }) {
  const rows: { key: string; label: string; icon: LucideIcon; tone: string }[] = [
    { key: "negative", label: t("كمية سالبة"), icon: AlertTriangle, tone: "bg-danger-soft text-danger" },
    { key: "below_reorder", label: t("تحت حد الطلب"), icon: TrendingDown, tone: "bg-amber-soft text-amber" },
    { key: "mismatch", label: t("غير مطابق"), icon: Layers, tone: "bg-clay-soft text-clay" },
    { key: "no_location", label: t("بدون موقع"), icon: MapPinOff, tone: "bg-sand text-muted" },
  ];
  return (
    <Panel title={t("صحة المخزون")} className={className} action={<span className="ltr text-sm text-muted">{fmtQty(counts.all)} {t("صنف")}</span>}>
      <div className="flex items-center gap-5">
        <Donut value={located} label={t("لها موقع")} />
        <div className="grid min-w-0 flex-1 gap-1.5">
          {rows.map((r) => {
            const Icon = r.icon;
            return (
              <Link key={r.key} href={`/dashboard/items/?filter=${r.key}`} className="group flex items-center gap-3 rounded-xl px-2 py-1.5 transition hover:bg-sand/60">
                <span className={`icon-tile h-8 w-8 ${r.tone}`}>
                  <Icon size={15} />
                </span>
                <span className="truncate text-sm">{r.label}</span>
                <span className="ltr ms-auto font-semibold">{counts[r.key] == null ? "…" : fmtQty(counts[r.key])}</span>
                <Arrow size={15} className="text-muted opacity-0 transition group-hover:opacity-100" />
              </Link>
            );
          })}
        </div>
      </div>
    </Panel>
  );
}

