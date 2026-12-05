"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Crosshair, Eye, EyeOff, MapPin, MapPinned, Package, PencilRuler, RotateCcw, Warehouse, X } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { ScanInput, Toast, useLocations, useToast } from "@/components/ui";
import { LOGO_PATH, LOGO_SIZE } from "@/components/Logo";
import { createStore, type StoreScene } from "@/components/store3d/scene";
import { errorText, supabase } from "@/lib/supabase";
import { fmtQty } from "@/lib/format";
import { SLOT_BY_ID, isStorageCode } from "@/lib/storeLayout";
import type { LookupResult, Product, ProductRow } from "@/lib/types";

interface Place {
  code: string;
  qty: number;
  slot: string | null;
}
type Panel =
  | { kind: "none" }
  | { kind: "item"; product: Product; places: Place[] }
  | { kind: "pick"; rows: ProductRow[] }
  | { kind: "slot"; slot: string; code: string | null; items: { itmcode: string; name_ar: string | null; qty: number }[] };

export default function StorePage() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const { locations } = useLocations();
  const host = useRef<HTMLDivElement>(null);
  const store = useRef<StoreScene | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({}); // slot -> code
  const [panel, setPanel] = useState<Panel>({ kind: "none" });
  const [labels, setLabels] = useState(true);
  const [edit, setEdit] = useState(false);
  const [pending, setPending] = useState<string | null>(null); // code waiting to be placed
  const pickRef = useRef<(slot: string | null) => void>(() => {});

  const slotOf = useMemo(() => Object.fromEntries(Object.entries(mapping).map(([s, c]) => [c, s])) as Record<string, string>, [mapping]);
  const floorCodes = useMemo(() => locations.filter((l) => l.is_active && !isStorageCode(l.code)).map((l) => l.code), [locations]);
  const unplaced = floorCodes.filter((c) => !slotOf[c]);

  const loadMapping = useCallback(async () => {
    const { data } = await supabase.from("store_layout_slots").select("slot_id,location_code");
    const m: Record<string, string> = {};
    for (const r of (data as { slot_id: string; location_code: string }[]) ?? []) m[r.slot_id] = r.location_code;
    setMapping(m);
  }, []);

  // build the 3D store once
  useEffect(() => {
    if (!host.current) return;
    const s = createStore(host.current, { logoPath: LOGO_PATH, logoView: LOGO_SIZE, onPick: (id) => pickRef.current(id) });
    store.current = s;
    loadMapping();
    return () => {
      s.dispose();
      store.current = null;
    };
  }, [loadMapping]);

  useEffect(() => store.current?.setMapping(mapping), [mapping]);
  useEffect(() => store.current?.setLabels(labels), [labels]);

  // tapping a fixture
  pickRef.current = async (slot) => {
    if (!slot) {
      store.current?.select(null);
      return;
    }
    store.current?.select(slot);
    if (edit && pending) {
      const { error } = await supabase.rpc("set_layout_slot", { p_slot: slot, p_code: pending });
      if (error) return toast.show(errorText(error), "error");
      toast.show(`تم وضع ${pending} على: ${SLOT_BY_ID[slot].label}`);
      setPending(null);
      await loadMapping();
      return;
    }
    const code = mapping[slot] ?? null;
    let items: { itmcode: string; name_ar: string | null; qty: number }[] = [];
    const loc = code ? locations.find((l) => l.code === code) : null;
    if (loc) {
      const { data } = await supabase.rpc("location_contents", { p_location_id: loc.id });
      items = (data as typeof items) ?? [];
    }
    store.current?.highlight([slot], slot);
    setPanel({ kind: "slot", slot, code, items });
  };

  function showProduct(p: Product) {
    const places: Place[] = p.locations.map((l) => ({ code: l.code, qty: Number(l.qty), slot: slotOf[l.code] ?? null }));
    const slots = places.map((x) => x.slot).filter(Boolean) as string[];
    store.current?.highlight(slots, slots[0] ?? null);
    store.current?.select(null);
    setPanel({ kind: "item", product: p, places });
    if (!places.length) toast.show("هذا الصنف ليس له موقع مسجّل بعد", "error");
  }

  async function search(q: string) {
    const { data } = await supabase.rpc("lookup_barcode", { code: q });
    const r = data as LookupResult;
    if (r?.found) return showProduct(r.products[0]);
    const s = await supabase.rpc("search_products", { p_q: q, p_filter: null }).range(0, 19);
    const rows = (s.data as ProductRow[]) ?? [];
    if (rows.length === 1) return openItem(rows[0].itmcode);
    if (rows.length) return setPanel({ kind: "pick", rows });
    toast.show("لم يُعثر على الصنف", "error");
  }

  async function openItem(itmcode: string) {
    const { data } = await supabase.rpc("get_product", { p_itmcode: itmcode });
    if (data) showProduct(data as Product);
  }

  async function clearSlot(slot: string) {
    const { error } = await supabase.rpc("set_layout_slot", { p_slot: slot, p_code: null });
    if (error) return toast.show(errorText(error), "error");
    await loadMapping();
    setPanel({ kind: "none" });
  }

  return (
    <div className="space-y-3">
      <Toast message={toast.message} tone={toast.tone} />
      <div className="relative h-[calc(100dvh-14rem)] min-h-[420px] overflow-hidden rounded-3xl border border-white/70 shadow-[0_8px_30px_rgba(59,47,42,0.08)] lg:h-[calc(100dvh-9.5rem)]">
        <div ref={host} className="absolute inset-0" />

        {/* top bar */}
        <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start gap-2">
          <div className="glass pointer-events-auto min-w-[240px] flex-1 rounded-2xl p-1.5 sm:max-w-md">
            <ScanInput onSubmit={search} placeholder="ابحث عن صنف: الاسم أو الباركود أو الرقم" />
          </div>
          <div className="pointer-events-auto flex gap-2">
            <button className="btn-soft h-12 w-12 p-0" title="العرض الكامل" onClick={() => store.current?.resetView()}>
              <RotateCcw size={18} />
            </button>
            <button className="btn-soft h-12 w-12 p-0" title="رموز الرفوف" onClick={() => setLabels((v) => !v)}>
              {labels ? <Eye size={18} /> : <EyeOff size={18} />}
            </button>
            {isAdmin && (
              <button
                className={`h-12 px-3 ${edit ? "btn-primary" : "btn-soft"}`}
                title="تحديد أماكن الرفوف"
                onClick={() => {
                  setEdit((v) => !v);
                  setPending(null);
                }}
              >
                <PencilRuler size={18} /> <span className="hidden sm:inline">تحديد الرفوف</span>
              </button>
            )}
          </div>
        </div>

        {/* edit mode: codes waiting to be placed */}
        {edit && (
          <div className="glass absolute inset-x-3 top-[4.6rem] rounded-2xl p-3 text-sm sm:max-w-xl">
            <div className="mb-2 flex items-center gap-2 font-semibold">
              <MapPinned size={16} className="text-clay" />
              {pending ? (
                <>
                  اضغط على المكان في المجسم لوضع <b className="ltr">{pending}</b>
                  <button className="ms-auto text-muted" onClick={() => setPending(null)}>
                    إلغاء
                  </button>
                </>
              ) : (
                "اختر رمز رف ثم اضغط مكانه في المجسم (يمكن نقل الرموز الموجودة أيضاً)"
              )}
            </div>
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
              {floorCodes.map((c) => (
                <button
                  key={c}
                  onClick={() => setPending(c)}
                  className={`ltr chip ${pending === c ? "bg-clay text-white" : slotOf[c] ? "bg-white/70 text-muted" : "bg-amber-soft text-amber"}`}
                  title={slotOf[c] ? SLOT_BY_ID[slotOf[c]]?.label : "غير محدد على المجسم"}
                >
                  {c}
                </button>
              ))}
            </div>
            {unplaced.length > 0 && <div className="mt-1 text-xs text-amber">بالأصفر: {unplaced.length} رمز لم يُحدد مكانه بعد</div>}
          </div>
        )}

        {/* info panel */}
        {panel.kind !== "none" && (
          <div className="glass absolute inset-x-3 bottom-3 max-h-[45%] overflow-y-auto rounded-3xl bg-white/80 p-4 sm:inset-x-auto sm:end-3 sm:w-96">
            <button className="absolute end-3 top-3 grid h-8 w-8 place-items-center rounded-xl bg-white/70 text-muted" onClick={() => {
              setPanel({ kind: "none" });
              store.current?.highlight([], null);
              store.current?.select(null);
            }} aria-label="إغلاق">
              <X size={16} />
            </button>

            {panel.kind === "item" && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 pe-8">
                  <Package size={18} className="text-clay" />
                  <div className="min-w-0">
                    <div className="truncate font-bold">{panel.product.name_ar}</div>
                    <div className="ltr text-start text-xs text-muted">{panel.product.itmcode} · في سبارك تك {fmtQty(panel.product.total_qty)}</div>
                  </div>
                </div>
                {panel.places.length === 0 && <p className="text-sm text-muted">لا يوجد موقع مسجّل لهذا الصنف.</p>}
                {panel.places.map((p) => (
                  <button
                    key={p.code}
                    onClick={() => p.slot && store.current?.highlight(panel.places.map((x) => x.slot).filter(Boolean) as string[], p.slot)}
                    className="flex w-full items-center gap-3 rounded-2xl bg-white/80 px-3 py-2 text-start"
                  >
                    {isStorageCode(p.code) ? <Warehouse size={18} className="text-olive" /> : <MapPin size={18} className="text-clay" />}
                    <div className="min-w-0 flex-1">
                      <div className="ltr text-start font-bold">{p.code}</div>
                      <div className="truncate text-xs text-muted">
                        {isStorageCode(p.code) ? "في المستودع" : p.slot ? SLOT_BY_ID[p.slot].label : "لم يُحدد مكانه على المجسم بعد"}
                      </div>
                    </div>
                    <span className="ltr text-xl font-bold text-clay">{fmtQty(p.qty)}</span>
                    {p.slot && <Crosshair size={16} className="text-muted" />}
                  </button>
                ))}
              </div>
            )}

            {panel.kind === "pick" && (
              <div className="space-y-1.5">
                <div className="pe-8 font-semibold">اختر الصنف</div>
                {panel.rows.map((r) => (
                  <button key={r.itmcode} onClick={() => openItem(r.itmcode)} className="flex w-full items-center justify-between rounded-2xl bg-white/80 px-3 py-2 text-start">
                    <span className="truncate">
                      {r.name_ar} <span className="ltr text-xs text-muted">{r.itmcode}</span>
                    </span>
                    <span className="ltr text-xs text-muted">{r.location_codes ?? "—"}</span>
                  </button>
                ))}
              </div>
            )}

            {panel.kind === "slot" && (
              <div className="space-y-2">
                <div className="pe-8">
                  <div className="font-bold">{SLOT_BY_ID[panel.slot].label}</div>
                  <div className="text-sm text-muted">
                    {panel.code ? (
                      <>
                        الرف <b className="ltr text-ink">{panel.code}</b> · {panel.items.length} صنف
                      </>
                    ) : (
                      "لم يُحدد رمز لهذا المكان بعد"
                    )}
                  </div>
                </div>
                {panel.items.map((i) => (
                  <button key={i.itmcode} onClick={() => openItem(i.itmcode)} className="flex w-full items-center justify-between rounded-2xl bg-white/80 px-3 py-2 text-start">
                    <span className="truncate">
                      {i.name_ar} <span className="ltr text-xs text-muted">{i.itmcode}</span>
                    </span>
                    <span className="ltr font-bold text-clay">{fmtQty(i.qty)}</span>
                  </button>
                ))}
                {isAdmin && edit && panel.code && (
                  <button className="btn-soft w-full py-2 text-sm" onClick={() => clearSlot(panel.slot)}>
                    إزالة الرمز من هذا المكان
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      <p className="text-center text-xs text-muted">اسحب للتدوير · قرّب بإصبعين أو بعجلة الفأرة · اضغط أي رف لرؤية محتوياته</p>
    </div>
  );
}
