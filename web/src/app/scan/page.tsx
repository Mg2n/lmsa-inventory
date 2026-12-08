"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2, CircleSlash, Keyboard, Layers, Loader2, MapPin, Search } from "lucide-react";
import { RequireStaff } from "@/components/AuthProvider";
import { Scanner } from "@/components/Scanner";
import { ProductCard } from "@/components/ProductCard";
import { SyncBadge, Toast, useLastSync, useLocations, useToast } from "@/components/ui";
import { errorText, supabase } from "@/lib/supabase";
import { feedback, fmtPrice, fmtQty, normCode, timeAgo } from "@/lib/format";
import type { Location, LookupResult, Product, ProductRow } from "@/lib/types";
import { isEn, t } from "@/lib/i18n";

type View =
  | { kind: "idle" }
  | { kind: "loading"; code: string }
  | { kind: "product"; product: Product; open: boolean }
  | { kind: "pick"; products: Product[] }
  | { kind: "search"; q: string; rows: ProductRow[] }
  | { kind: "location"; location: Location; items: { itmcode: string; name_ar: string | null; qty: number }[] }
  | { kind: "notfound"; code: string; lastOk: string | null };

const Back = isEn ? ArrowLeft : ArrowRight;

export default function ScanPage() {
  return (
    <RequireStaff>
      <ScanScreen />
    </RequireStaff>
  );
}

function Initial({ name }: { name: string | null | undefined }) {
  return <span className="icon-tile h-12 w-12 bg-clay-soft text-lg font-semibold text-clay">{(name ?? "?").trim().slice(0, 1)}</span>;
}

function Row({ name, sub, qty, onClick, danger }: { name: string | null; sub: React.ReactNode; qty: number; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-card p-3 text-start transition hover:bg-sand/60">
      <Initial name={name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        <span className="block truncate text-xs text-muted">{sub}</span>
      </span>
      <span className={`ltr shrink-0 text-xl font-semibold ${danger ? "text-danger" : ""}`}>{fmtQty(qty)}</span>
    </button>
  );
}

function ScanScreen() {
  const sync = useLastSync();
  const { locations } = useLocations();
  const toast = useToast();
  const [view, setView] = useState<View>({ kind: "idle" });
  const [typing, setTyping] = useState(false);
  const [code, setCode] = useState("");
  const cameraOn = view.kind === "idle" || view.kind === "loading";

  const lookup = useCallback(
    async (raw: string, fromCamera: boolean) => {
      const c = normCode(raw);
      // a shelf label?
      const loc = locations.find((l) => l.code === c);
      if (loc) {
        if (fromCamera) feedback(true);
        const { data } = await supabase.rpc("location_contents", { p_location_id: loc.id });
        setView({ kind: "location", location: loc, items: (data as never[]) ?? [] });
        return;
      }
      setView({ kind: "loading", code: raw });
      const { data, error } = await supabase.rpc("lookup_barcode", { code: raw });
      if (error) {
        toast.show(errorText(error), "error");
        setView({ kind: "idle" });
        return;
      }
      const r = data as LookupResult;
      if (r.found && r.products.length === 1) {
        if (fromCamera) feedback(true);
        setView({ kind: "product", product: r.products[0], open: false });
      } else if (r.found) {
        if (fromCamera) feedback(true);
        setView({ kind: "pick", products: r.products });
      } else if (!fromCamera && raw.trim().length >= 2) {
        // typed text: fall back to name / code search
        const s = await supabase.rpc("search_products", { p_q: raw, p_filter: null }).range(0, 29);
        const rows = (s.data as ProductRow[]) ?? [];
        if (rows.length) setView({ kind: "search", q: raw, rows });
        else setView({ kind: "notfound", code: raw, lastOk: r.last_sync?.last_ok_at ?? null });
      } else {
        feedback(false);
        setView({ kind: "notfound", code: raw, lastOk: r.last_sync?.last_ok_at ?? null });
      }
    },
    [locations, toast],
  );

  const onDetected = useCallback((c: string) => lookup(c, true), [lookup]);
  const again = () => setView({ kind: "idle" });

  async function openItem(itmcode: string) {
    const { data } = await supabase.rpc("get_product", { p_itmcode: itmcode });
    if (data) setView({ kind: "product", product: data as Product, open: true });
  }

  const status =
    view.kind === "loading"
      ? t("جارٍ البحث عن")
      : view.kind === "product"
        ? t("تم العثور على الصنف")
        : view.kind === "notfound"
          ? t("غير موجود في سبارك تك")
          : t("وجّه الكاميرا نحو الباركود");

  return (
    <>
      <Toast message={toast.message} tone={toast.tone} />

      {/* camera screen: always dark, like the kit */}
      <main className="dark fixed inset-0 flex flex-col bg-[#0c0d0c] text-ink">
        <div className="pointer-events-none absolute inset-x-0 top-1/3 mx-auto h-72 w-72 rounded-full bg-clay/15 blur-3xl" />
        <header className="relative flex items-center gap-3 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
          <Link href="/dashboard/" className="grid h-11 w-11 place-items-center rounded-xl border border-[#ffffff1f] bg-[#ffffff12]" aria-label={t("الرئيسية")}>
            <Back size={20} />
          </Link>
          <h1 className="flex-1 text-center text-lg font-medium">{t("مسح الباركود")}</h1>
          <Link href="/scan/setup/" className="grid h-11 w-11 place-items-center rounded-xl border border-[#ffffff1f] bg-[#ffffff12]" aria-label={t("تجهيز الرفوف")} title={t("تجهيز الرفوف")}>
            <Layers size={19} />
          </Link>
        </header>

        <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-5 px-5">
          <div className="w-full max-w-md rounded-[2rem] border border-[#ffffff1f] bg-[#ffffff0a] p-2.5 shadow-[0_30px_60px_-20px_rgba(0,0,0,0.6)]">
            <Scanner active={cameraOn} onDetected={onDetected} className="aspect-square w-full rounded-[1.6rem]" />
          </div>
          <div className="text-center">
            <div className="flex items-center justify-center gap-2 text-lg font-medium">
              {view.kind === "loading" && <Loader2 size={18} className="animate-spin text-clay" />}
              {status}
            </div>
            <div className="mt-1 text-sm text-muted">
              {view.kind === "loading" ? (
                <span className="ltr">{view.code}</span>
              ) : view.kind === "product" ? (
                <>
                  {view.product.name_ar} · <span className="ltr">{view.product.itmcode}</span>
                </>
              ) : (
                <SyncBadge sync={sync} />
              )}
            </div>
          </div>
        </div>

        {/* manual entry */}
        <div className="relative px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {typing ? (
            <form
              className="mx-auto flex max-w-md gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.trim()) lookup(code.trim(), false);
                setCode("");
              }}
            >
              <div className="relative flex-1">
                <Search size={18} className="pointer-events-none absolute inset-y-0 start-3.5 my-auto text-muted" />
                <input
                  autoFocus
                  className="input border-[#ffffff1f] bg-[#ffffff12] ps-10"
                  placeholder={t("امسح أو اكتب الباركود / رقم الصنف / الاسم")}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  enterKeyHint="search"
                />
              </div>
              <button className="btn-primary px-5">{t("بحث")}</button>
            </form>
          ) : (
            <button onClick={() => setTyping(true)} className="mx-auto flex items-center gap-2 rounded-xl border border-[#ffffff1f] bg-[#ffffff12] px-4 py-3 text-sm text-ink">
              <Keyboard size={18} /> {t("اكتب الرمز يدوياً")}
            </button>
          )}
        </div>
      </main>

      {/* result sheet (follows the app theme) */}
      {view.kind !== "idle" && view.kind !== "loading" && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40" onClick={again}>
          <div
            className="max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-[1.75rem] border-t border-line bg-card px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 sm:mb-4 sm:rounded-[1.75rem] sm:border"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-line" />

            {view.kind === "product" && !view.open && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-sm font-medium text-olive">
                  <CheckCircle2 size={17} /> {t("تمت مطابقة الباركود")}
                </div>
                <div className="flex items-center gap-3">
                  <Initial name={view.product.name_ar} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-lg font-semibold">{view.product.name_ar}</div>
                    <div className="truncate text-sm text-muted">
                      <span className="ltr">{view.product.itmcode}</span> · {fmtPrice(view.product.sale_price)} ·{" "}
                      {t("{n} متوفر", { n: fmtQty(view.product.total_qty) })}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button className="btn-soft py-3" onClick={again}>
                    {t("مسح مرة أخرى")}
                  </button>
                  <button className="btn-primary py-3" onClick={() => setView({ ...view, open: true })}>
                    {t("فتح الصنف")}
                  </button>
                </div>
              </div>
            )}

            {view.kind === "product" && view.open && (
              <ProductCard
                key={view.product.itmcode}
                product={view.product}
                autoAssign
                onChange={(p) => setView({ kind: "product", product: p, open: true })}
                onToast={(msg, tone) => toast.show(tone === "error" ? msg : t("{msg} — امسح الصنف التالي", { msg }), tone)}
                onSaved={again}
              />
            )}

            {view.kind === "pick" && (
              <div className="space-y-2">
                <p className="font-medium">{t("هذا الباركود مسجّل لأكثر من صنف — اختر الصنف:")}</p>
                {view.products.map((p) => (
                  <Row key={p.itmcode} name={p.name_ar} sub={<span className="ltr">{p.itmcode}</span>} qty={p.total_qty} onClick={() => setView({ kind: "product", product: p, open: false })} />
                ))}
              </div>
            )}

            {view.kind === "search" && (
              <div className="space-y-2">
                <p className="text-sm text-muted">
                  {t("نتائج البحث عن «")}
                  {view.q}»
                </p>
                {view.rows.map((r) => (
                  <Row
                    key={r.itmcode}
                    name={r.name_ar}
                    sub={
                      <span className="ltr">
                        {r.itmcode} {r.location_codes ? `· ${r.location_codes}` : ""}
                      </span>
                    }
                    qty={r.total_qty}
                    danger={r.negative_stock}
                    onClick={() => openItem(r.itmcode)}
                  />
                ))}
              </div>
            )}

            {view.kind === "location" && (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <span className="icon-tile bg-clay-soft text-clay">
                    <MapPin size={20} />
                  </span>
                  <div className="min-w-0">
                    <div className="ltr text-start text-xl font-semibold">{view.location.code}</div>
                    <div className="truncate text-sm text-muted">{view.location.description}</div>
                  </div>
                </div>
                {view.items.length === 0 ? (
                  <p className="text-muted">{t("هذا الرف فارغ.")}</p>
                ) : (
                  view.items.map((i) => <Row key={i.itmcode} name={i.name_ar} sub={<span className="ltr">{i.itmcode}</span>} qty={i.qty} onClick={() => openItem(i.itmcode)} />)
                )}
              </div>
            )}

            {view.kind === "notfound" && (
              <div className="py-2 text-center">
                <span className="icon-tile mx-auto mb-3 h-14 w-14 rounded-2xl bg-danger-soft text-danger">
                  <CircleSlash size={26} />
                </span>
                <p className="text-xl font-semibold">{t("غير موجود في سبارك تك")}</p>
                <p className="ltr mt-1 text-muted">{view.code}</p>
                <p className="mt-3 text-sm text-muted">
                  {t("آخر مزامنة:")} {timeAgo(view.lastOk)} {t("— إذا أُضيف الصنف حديثاً انتظر المزامنة التالية (كل ٥ دقائق).")}
                </p>
              </div>
            )}

            {!(view.kind === "product" && !view.open) && (
              <button className="btn-soft mt-4 w-full py-3" onClick={again}>
                {t("مسح مرة أخرى")}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
