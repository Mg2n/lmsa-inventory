"use client";

import { useCallback, useEffect, useState } from "react";
import { ProductCard } from "@/components/ProductCard";
import { ScanInput, Sheet, Toast, useToast } from "@/components/ui";
import { errorText, supabase } from "@/lib/supabase";
import { fmtPrice, fmtQty } from "@/lib/format";
import type { LookupResult, Product, ProductRow } from "@/lib/types";
import { t } from "@/lib/i18n";

const FILTERS = [
  { key: "all", label: t("الكل") },
  { key: "no_location", label: t("بدون موقع") },
  { key: "negative", label: t("كمية سالبة") },
  { key: "below_reorder", label: t("تحت حد الطلب") },
  { key: "mismatch", label: t("غير مطابق") },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];
const PAGE = 50;

export default function ProductsPage() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<ProductRow[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Product | null>(null);
  const [reload, setReload] = useState(0);

  // deep links from the overview / top search: ?filter=negative, ?q=...
  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    const f = sp.get("filter");
    if (f && FILTERS.some((x) => x.key === f)) setFilter(f as FilterKey);
    const qq = sp.get("q");
    if (qq) setQ(qq);
  }, []);

  useEffect(() => {
    supabase.rpc("product_counts").then(({ data }) => setCounts((data as Record<string, number>) ?? {}));
  }, [reload]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const timer = setTimeout(async () => {
      const { data, count, error } = await supabase
        .rpc("search_products", { p_q: q || null, p_filter: filter === "all" ? null : filter }, { count: "exact" })
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (!alive) return;
      if (error) toast.show(errorText(error), "error");
      setRows((data as ProductRow[]) ?? []);
      setTotal(count ?? 0);
      setLoading(false);
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filter, page, reload]);

  const openItem = useCallback(async (itmcode: string) => {
    const { data } = await supabase.rpc("get_product", { p_itmcode: itmcode });
    if (data) setOpen(data as Product);
  }, []);

  const openCode = useCallback(
    async (code: string) => {
      const { data } = await supabase.rpc("lookup_barcode", { code });
      const r = data as LookupResult | null;
      if (r?.found) setOpen(r.products[0]);
      return !!r?.found;
    },
    [],
  );

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <ScanInput
        autoFocus
        clearOnSubmit={false}
        placeholder={t("امسح بجهاز الباركود أو ابحث بالاسم / رقم الصنف")}
        onChange={(v) => {
          setQ(v);
          setPage(0);
        }}
        onSubmit={async (v) => {
          // USB scanner sends Enter: open the exact match directly
          if (!(await openCode(v)) && rows.length === 1) openItem(rows[0].itmcode);
        }}
      />

      <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => {
              setFilter(f.key);
              setPage(0);
            }}
            className={`fchip ${filter === f.key ? "on" : ""}`}
          >
            {f.label}
            <span className="n ltr">{counts[f.key] ?? "…"}</span>
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between px-1 text-sm text-muted">
        <span>{loading ? t("جارٍ التحميل…") : t("{n} صنف", { n: fmtQty(total) })}</span>
      </div>

      {/* phone: kit-style list rows */}
      <div className="space-y-2.5 md:hidden">
        {rows.map((r) => (
          <button key={`${r.brnid}-${r.itmcode}`} onClick={() => openItem(r.itmcode)} className="glass flex w-full items-center gap-3 rounded-2xl p-3 text-start">
            <span className="icon-tile h-12 w-12 bg-clay-soft text-lg font-semibold text-clay">{(r.name_ar ?? r.itmcode).trim().slice(0, 1)}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate font-medium">{r.name_ar}</span>
                <Status r={r} />
              </span>
              <span className="block truncate text-xs text-muted">
                <span className="ltr">
                  {r.itmcode}
                  {r.barcode ? ` · ${r.barcode}` : ""}
                </span>
              </span>
              <StockBar r={r} />
            </span>
            <span className="shrink-0 text-end">
              <span className={`ltr block text-lg font-semibold ${r.negative_stock ? "text-danger" : ""}`}>{fmtQty(r.total_qty)}</span>
              <span className="ltr block text-xs text-muted">{fmtPrice(r.sale_price)}</span>
            </span>
          </button>
        ))}
        {!loading && rows.length === 0 && <p className="card text-center text-muted">{t("لا توجد نتائج")}</p>}
      </div>

      {/* desktop: table */}
      <div className="panel hidden overflow-x-auto md:block">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-cream/70 text-muted">
            <tr>
              <th className="px-5 py-3 text-start font-normal">{t("الصنف")}</th>
              <th className="px-3 py-3 text-start font-normal">{t("رقم الصنف")}</th>
              <th className="px-3 py-3 text-start font-normal">{t("الحالة")}</th>
              <th className="px-3 py-3 text-start font-normal">{t("السعر")}</th>
              <th className="px-3 py-3 text-center font-normal">{t("الكمية")}</th>
              <th className="px-3 py-3 text-center font-normal">{t("في المواقع")}</th>
              <th className="px-5 py-3 text-start font-normal">{t("المواقع")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.brnid}-${r.itmcode}`} className="cursor-pointer border-t border-line transition hover:bg-cream/70" onClick={() => openItem(r.itmcode)}>
                <td className="px-5 py-3">
                  <div className="flex items-center gap-3">
                    <span className="icon-tile h-10 w-10 bg-clay-soft font-semibold text-clay">{(r.name_ar ?? r.itmcode).trim().slice(0, 1)}</span>
                    <div className="min-w-0">
                      <div className="truncate font-medium">{r.name_ar}</div>
                      <div className="w-40">
                        <StockBar r={r} />
                      </div>
                    </div>
                  </div>
                </td>
                <td className="ltr px-3 py-3 text-start">
                  {r.itmcode}
                  <div className="text-xs text-muted">{r.barcode}</div>
                </td>
                <td className="px-3 py-3">
                  <div className="flex flex-wrap gap-1">
                    <Status r={r} />
                    {r.mismatch && <span className="pill border-amber/25 bg-amber-soft text-amber">{t("غير مطابق")}</span>}
                    {!r.is_active && <span className="pill border-line bg-sand text-muted">{t("موقوف")}</span>}
                  </div>
                </td>
                <td className="ltr px-3 py-3 text-start">{fmtPrice(r.sale_price)}</td>
                <td className={`ltr px-3 py-3 text-center text-lg font-semibold ${r.negative_stock ? "text-danger" : ""}`}>{fmtQty(r.total_qty)}</td>
                <td className={`ltr px-3 py-3 text-center ${r.mismatch ? "text-amber" : "text-muted"}`}>{r.location_count ? fmtQty(r.located_qty) : "—"}</td>
                <td className="ltr px-5 py-3 text-start text-muted">{r.location_codes ?? ""}</td>
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted">
                  {t("لا توجد نتائج")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-sm text-muted">
        <span>{t("{n} من {m} صنف", { n: fmtQty(Math.min(total, (page + 1) * PAGE)), m: fmtQty(total) })}</span>
        <div className="flex gap-2">
          <button className="btn-soft py-2" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            {t("السابق")}
          </button>
          <button className="btn-soft py-2" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)}>
            {t("التالي")}
          </button>
        </div>
      </div>

      <Sheet open={!!open} onClose={() => setOpen(null)} title={t("تفاصيل الصنف")}>
        {open && (
          <ProductCard
            product={open}
            onChange={(p) => {
              setOpen(p);
              setReload((n) => n + 1);
            }}
            onToast={toast.show}
          />
        )}
      </Sheet>
    </div>
  );
}

/** In stock / Low stock / Out of stock pill, like the kit */
function Status({ r }: { r: ProductRow }) {
  if (r.negative_stock) return <span className="pill border-danger/25 bg-danger-soft text-danger">{t("سالب")}</span>;
  if (Number(r.total_qty) <= 0) return <span className="pill border-danger/25 bg-danger-soft text-danger">{t("نفد")}</span>;
  if (r.below_reorder) return <span className="pill border-amber/25 bg-amber-soft text-amber">{t("منخفض")}</span>;
  return <span className="pill border-olive/25 bg-olive-soft text-olive">{t("متوفر")}</span>;
}

function StockBar({ r }: { r: ProductRow }) {
  const q = Number(r.total_qty);
  const ref = Math.max(Number(r.reorder_level ?? 0) * 3, 20);
  const w = q <= 0 ? 4 : Math.min(100, Math.max(6, (q / ref) * 100));
  const c = q <= 0 || r.negative_stock ? "bg-danger" : r.below_reorder ? "bg-amber" : "bg-olive";
  return (
    <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-sand">
      <span className={`block h-full rounded-full ${c}`} style={{ width: `${w}%` }} />
    </span>
  );
}
