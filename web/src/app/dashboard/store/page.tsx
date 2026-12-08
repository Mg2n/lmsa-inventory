"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera, Crosshair, Eye, EyeOff, Footprints, Map as MapIcon, MapPin, MapPinned,
  Package, PencilRuler, Plus, RotateCcw, ScanLine, Trash2, Warehouse, X,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { ScanInput, Sheet, Toast, useLocations, useToast } from "@/components/ui";
import { LOGO_PATH, LOGO_SIZE } from "@/components/Logo";
import { PhotoPicker, dominantColor, photoUrls, uploadItemPhoto } from "@/components/PhotoPicker";
import { Scanner } from "@/components/Scanner";
import { createStore, type PlacedItem, type ScenePick, type StoreScene, type ViewMode, type WalkDir } from "@/components/store3d/scene";
import { errorText, supabase } from "@/lib/supabase";
import { fmtQty } from "@/lib/format";
import { KIND_LABEL, SLOT_BY_ID, baseSpots, isStorageCode, kindFromName, type ItemKind } from "@/lib/storeLayout";
import type { LookupResult, Product, ProductRow } from "@/lib/types";
import { t } from "@/lib/i18n";

const PHOTO_BUCKET = "store-item-photos";

interface StoreItem extends PlacedItem {
  itmcode: string;
  barcode: string | null;
  photo_path: string | null;
  created_at: string;
}
interface Place {
  code: string;
  qty: number;
  slot: string | null;
}
type Panel =
  | { kind: "none" }
  | { kind: "product"; product: Product; places: Place[]; placed: StoreItem[] }
  | { kind: "pick"; rows: ProductRow[] }
  | { kind: "slot"; slot: string; code: string | null; shelf: { itmcode: string; name_ar: string | null; qty: number }[] }
  | { kind: "placed"; item: StoreItem; product: Product | null; photo: string | null };

/** Add-item flow: where it goes, then barcode → product → photo → colour/type/qty. */
interface AddState {
  slot: string;
  pos: number;
  product: Product | null;
  barcode: string;
  choices: ProductRow[];
  scanning: boolean;
  file: File | null;
  color: string;
  kind: ItemKind;
  qty: number;
  saving: boolean;
}

const nextFreePos = (items: StoreItem[], slot: string, from = 0) => {
  const used = new Set(items.filter((i) => i.slot_id === slot).map((i) => i.pos));
  let p = from;
  while (used.has(p)) p++;
  return p;
};

export default function StorePage() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const { locations } = useLocations();
  const host = useRef<HTMLDivElement>(null);
  const store = useRef<StoreScene | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({}); // slot -> code
  const [items, setItems] = useState<StoreItem[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [panel, setPanel] = useState<Panel>({ kind: "none" });
  const [labels, setLabels] = useState(true);
  const [mode, setMode] = useState<ViewMode>("walk");
  const [edit, setEdit] = useState(false);
  const [pending, setPending] = useState<string | null>(null); // shelf code waiting to be placed
  const [add, setAdd] = useState<AddState | null>(null);
  const pickRef = useRef<(p: ScenePick) => void>(() => {});

  const slotOf = useMemo(() => Object.fromEntries(Object.entries(mapping).map(([s, c]) => [c, s])) as Record<string, string>, [mapping]);
  const floorCodes = useMemo(() => locations.filter((l) => l.is_active && !isStorageCode(l.code)).map((l) => l.code), [locations]);
  const unplaced = floorCodes.filter((c) => !slotOf[c]);

  const loadMapping = useCallback(async () => {
    const { data } = await supabase.from("store_layout_slots").select("slot_id,location_code");
    const m: Record<string, string> = {};
    for (const r of (data as { slot_id: string; location_code: string }[]) ?? []) m[r.slot_id] = r.location_code;
    setMapping(m);
  }, []);

  const loadItems = useCallback(async () => {
    const { data, error } = await supabase.from("store_items").select("id,slot_id,pos,itmcode,barcode,kind,color,qty,photo_path,created_at").order("id");
    if (error) return;
    const list = ((data as StoreItem[]) ?? []).map((i) => ({ ...i, qty: Number(i.qty) }));
    setItems(list);
    const codes = [...new Set(list.map((i) => i.itmcode))];
    if (codes.length) {
      const { data: p } = await supabase.from("v_products").select("itmcode,name_ar").in("itmcode", codes);
      setNames(Object.fromEntries(((p as { itmcode: string; name_ar: string | null }[]) ?? []).map((r) => [r.itmcode, r.name_ar ?? r.itmcode])));
    }
  }, []);

  // build the 3D store once
  useEffect(() => {
    if (!host.current) return;
    const s = createStore(host.current, { logoPath: LOGO_PATH, logoView: LOGO_SIZE, onPick: (p) => pickRef.current(p), onMode: setMode });
    store.current = s;
    loadMapping();
    loadItems();
    return () => {
      s.dispose();
      store.current = null;
    };
  }, [loadMapping, loadItems]);

  useEffect(() => store.current?.setMapping(mapping), [mapping]);
  useEffect(() => store.current?.setLabels(labels), [labels]);
  useEffect(() => store.current?.setItems(items), [items]);

  // arrow keys walk on a PC
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (add || (e.target as HTMLElement)?.closest?.("input,textarea,select")) return;
      const dir = ({ ArrowUp: "forward", ArrowDown: "back", ArrowLeft: "left", ArrowRight: "right" } as Record<string, WalkDir>)[e.key];
      if (!dir) return;
      e.preventDefault();
      store.current?.walk(dir);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [add]);

  function closePanel() {
    setPanel({ kind: "none" });
    store.current?.highlight([], null);
    store.current?.select(null);
  }

  function startAdd(slot: string, pos: number) {
    store.current?.select(slot, pos);
    setAdd({ slot, pos, product: null, barcode: "", choices: [], scanning: true, file: null, color: "#3a3a3a", kind: "hoodie", qty: 1, saving: false });
  }

  // tapping in the 3D store
  pickRef.current = async (p) => {
    if (!p) return closePanel();
    if (edit && pending) {
      const { error } = await supabase.rpc("set_layout_slot", { p_slot: p.slotId, p_code: pending });
      if (error) return toast.show(errorText(error), "error");
      toast.show(t("تم وضع {n} على: {slot}", { n: pending, slot: SLOT_BY_ID[p.slotId].label }));
      setPending(null);
      return loadMapping();
    }
    if (p.type === "ghost") {
      store.current?.focusSlot(p.slotId);
      return startAdd(p.slotId, p.pos);
    }
    if (p.type === "item") {
      const item = items.find((i) => i.id === p.id);
      if (item) openPlaced(item);
      return;
    }
    openSlot(p.slotId);
  };

  async function openSlot(slot: string) {
    store.current?.select(slot);
    store.current?.focusSlot(slot);
    const code = mapping[slot] ?? null;
    let shelf: { itmcode: string; name_ar: string | null; qty: number }[] = [];
    const loc = code ? locations.find((l) => l.code === code) : null;
    if (loc) {
      const { data } = await supabase.rpc("location_contents", { p_location_id: loc.id });
      shelf = (data as typeof shelf) ?? [];
    }
    setPanel({ kind: "slot", slot, code, shelf });
  }

  async function openPlaced(item: StoreItem) {
    store.current?.select(item.slot_id);
    setPanel({ kind: "placed", item, product: null, photo: null });
    const [{ data }, urls] = await Promise.all([
      supabase.rpc("get_product", { p_itmcode: item.itmcode }),
      item.photo_path ? photoUrls([item.photo_path], PHOTO_BUCKET) : Promise.resolve({} as Record<string, string>),
    ]);
    setPanel((cur) => (cur.kind === "placed" && cur.item.id === item.id ? { ...cur, product: (data as Product) ?? null, photo: item.photo_path ? urls[item.photo_path] ?? null : null } : cur));
  }

  function showProduct(p: Product) {
    const places: Place[] = p.locations.map((l) => ({ code: l.code, qty: Number(l.qty), slot: slotOf[l.code] ?? null }));
    const placed = items.filter((i) => i.itmcode === p.itmcode);
    const slots = [...new Set([...placed.map((i) => i.slot_id), ...(places.map((x) => x.slot).filter(Boolean) as string[])])];
    store.current?.highlight(slots, slots[0] ?? null);
    store.current?.select(null);
    setPanel({ kind: "product", product: p, places, placed });
    if (!slots.length) toast.show(t("هذا الصنف ليس له مكان على المجسم بعد"), "error");
  }

  async function search(q: string) {
    const { data } = await supabase.rpc("lookup_barcode", { code: q });
    const r = data as LookupResult;
    if (r?.found) return showProduct(r.products[0]);
    const s = await supabase.rpc("search_products", { p_q: q, p_filter: null }).range(0, 19);
    const rows = (s.data as ProductRow[]) ?? [];
    if (rows.length === 1) return openItem(rows[0].itmcode);
    if (rows.length) return setPanel({ kind: "pick", rows });
    toast.show(t("لم يُعثر على الصنف"), "error");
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

  async function removePlaced(item: StoreItem) {
    if (!confirm(t("إزالة هذا الصنف من المجسم؟ (ستُطرح كميته من الرف المرتبط)"))) return;
    const { error } = await supabase.rpc("remove_store_item", { p_id: item.id });
    if (error) return toast.show(errorText(error), "error");
    toast.show(t("تمت الإزالة"));
    closePanel();
    loadItems();
  }

  /* ---------------- add flow */
  function chooseProduct(p: Product, barcode: string) {
    setAdd((a) => (a ? { ...a, product: p, barcode: barcode || p.barcodes[0]?.barcode || "", choices: [], scanning: false, kind: kindFromName(`${p.name_ar ?? ""} ${p.name_en ?? ""} ${p.category ?? ""}`, baseSpots(SLOT_BY_ID[a.slot])[a.pos % baseSpots(SLOT_BY_ID[a.slot]).length]?.cat) } : a));
  }

  async function addLookup(code: string) {
    const { data } = await supabase.rpc("lookup_barcode", { code });
    const r = data as LookupResult;
    if (r?.found) return chooseProduct(r.products[0], r.matched_by === "barcode" ? code : "");
    const s = await supabase.rpc("search_products", { p_q: code, p_filter: null }).range(0, 9);
    const rows = (s.data as ProductRow[]) ?? [];
    if (!rows.length) return toast.show(t("الباركود غير موجود في سبارك تك"), "error");
    if (rows.length === 1) return addPick(rows[0].itmcode);
    setAdd((a) => (a ? { ...a, choices: rows, scanning: false } : a));
  }

  async function addPick(itmcode: string) {
    const { data } = await supabase.rpc("get_product", { p_itmcode: itmcode });
    if (data) chooseProduct(data as Product, "");
  }

  async function addPhoto(file: File | null) {
    setAdd((a) => (a ? { ...a, file } : a));
    if (!file) return;
    try {
      const color = await dominantColor(file);
      setAdd((a) => (a && a.file === file ? { ...a, color } : a));
    } catch {
      /* keep the default colour */
    }
  }

  async function saveAdd(another: boolean) {
    if (!add?.product || !add.file) return;
    setAdd({ ...add, saving: true });
    try {
      const path = await uploadItemPhoto(add.file, PHOTO_BUCKET);
      const { error } = await supabase.rpc("add_store_item", {
        p_slot: add.slot, p_pos: add.pos, p_itmcode: add.product.itmcode, p_barcode: add.barcode || null,
        p_kind: add.kind, p_color: add.color, p_qty: add.qty, p_photo_path: path,
      });
      if (error) throw error;
      toast.show(t("تمت إضافة {name}", { name: add.product.name_ar ?? add.product.itmcode }));
      const { data } = await supabase.from("store_items").select("slot_id,pos").eq("slot_id", add.slot);
      const used = new Set(((data as { pos: number }[]) ?? []).map((r) => r.pos));
      let next = 0;
      while (used.has(next)) next++;
      await loadItems();
      if (another) {
        store.current?.select(add.slot, next);
        setAdd({ slot: add.slot, pos: next, product: null, barcode: "", choices: [], scanning: true, file: null, color: "#3a3a3a", kind: add.kind, qty: 1, saving: false });
      } else {
        setAdd(null);
        store.current?.select(null);
      }
    } catch (e) {
      toast.show(errorText(e as Error), "error");
      setAdd((a) => (a ? { ...a, saving: false } : a));
    }
  }

  const slotItems = (slot: string) => items.filter((i) => i.slot_id === slot).sort((a, b) => a.pos - b.pos);
  const walk = (d: WalkDir) => store.current?.walk(d);

  return (
    <div className="space-y-3">
      <Toast message={toast.message} tone={toast.tone} />
      <div className="relative h-[calc(100dvh-14rem)] min-h-[420px] overflow-hidden rounded-3xl border border-white/70 shadow-[0_8px_30px_rgba(59,47,42,0.08)] lg:h-[calc(100dvh-9.5rem)]">
        <div ref={host} className="absolute inset-0" />

        {/* top bar */}
        <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start gap-2">
          <div className="glass pointer-events-auto min-w-[240px] flex-1 rounded-2xl p-1.5 sm:max-w-md">
            <ScanInput onSubmit={search} placeholder={t("ابحث عن صنف: الاسم أو الباركود أو الرقم")} />
          </div>
          <div className="pointer-events-auto flex gap-2">
            <button
              className="btn-soft h-12 px-3"
              title={mode === "walk" ? t("عرض من الأعلى") : t("تجوّل داخل المحل")}
              onClick={() => store.current?.setMode(mode === "walk" ? "bird" : "walk")}
            >
              {mode === "walk" ? <MapIcon size={18} /> : <Footprints size={18} />}
              <span className="hidden sm:inline">{mode === "walk" ? t("من الأعلى") : t("تجوّل")}</span>
            </button>
            <button className="btn-soft h-12 w-12 p-0" title={mode === "walk" ? t("العودة للمدخل") : t("العرض الكامل")} onClick={() => store.current?.resetView()}>
              <RotateCcw size={18} />
            </button>
            <button className="btn-soft h-12 w-12 p-0" title={t("رموز الرفوف")} onClick={() => setLabels((v) => !v)}>
              {labels ? <Eye size={18} /> : <EyeOff size={18} />}
            </button>
            {isAdmin && (
              <button
                className={`h-12 px-3 ${edit ? "btn-primary" : "btn-soft"}`}
                title={t("تحديد أماكن الرفوف")}
                onClick={() => {
                  setEdit((v) => !v);
                  setPending(null);
                }}
              >
                <PencilRuler size={18} /> <span className="hidden sm:inline">{t("تحديد الرفوف")}</span>
              </button>
            )}
          </div>
        </div>

        {/* edit mode: shelf codes waiting to be placed */}
        {edit && (
          <div className="glass absolute inset-x-3 top-[4.6rem] rounded-2xl p-3 text-sm sm:max-w-xl">
            <div className="mb-2 flex items-center gap-2 font-semibold">
              <MapPinned size={16} className="text-clay" />
              {pending ? (
                <>
                  {t("اضغط على المكان في المجسم لوضع")} <b className="ltr">{pending}</b>
                  <button className="ms-auto text-muted" onClick={() => setPending(null)}>
                    {t("إلغاء")}
                  </button>
                </>
              ) : (
                t("اختر رمز رف ثم اضغط مكانه في المجسم (يمكن نقل الرموز الموجودة أيضاً)")
              )}
            </div>
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
              {floorCodes.map((c) => (
                <button
                  key={c}
                  onClick={() => setPending(c)}
                  className={`ltr chip ${pending === c ? "bg-clay text-onaccent" : slotOf[c] ? "bg-white/70 text-muted" : "bg-amber-soft text-amber"}`}
                  title={slotOf[c] ? SLOT_BY_ID[slotOf[c]]?.label : t("غير محدد على المجسم")}
                >
                  {c}
                </button>
              ))}
            </div>
            {unplaced.length > 0 && <div className="mt-1 text-xs text-amber">{t("بالأصفر:")} {unplaced.length} {t("رمز لم يُحدد مكانه بعد")}</div>}
          </div>
        )}

        {/* walking arrows */}
        {mode === "walk" && (
          <div dir="ltr" className={`absolute bottom-3 right-3 grid grid-cols-3 gap-1.5 ${panel.kind !== "none" ? "max-sm:hidden" : ""}`}>
            <span />
            <button className="btn-soft h-12 w-12 p-0" aria-label={t("للأمام")} onClick={() => walk("forward")}>
              <ArrowUp size={20} />
            </button>
            <span />
            <button className="btn-soft h-12 w-12 p-0" aria-label={t("يسار")} onClick={() => walk("left")}>
              <ArrowLeft size={20} />
            </button>
            <button className="btn-soft h-12 w-12 p-0" aria-label={t("للخلف")} onClick={() => walk("back")}>
              <ArrowDown size={20} />
            </button>
            <button className="btn-soft h-12 w-12 p-0" aria-label={t("يمين")} onClick={() => walk("right")}>
              <ArrowRight size={20} />
            </button>
          </div>
        )}

        {/* info panel */}
        {panel.kind !== "none" && (
          <div className="glass absolute inset-x-3 bottom-3 max-h-[48%] overflow-y-auto rounded-3xl bg-white/80 p-4 sm:inset-x-auto sm:end-3 sm:w-96">
            <button className="absolute end-3 top-3 grid h-8 w-8 place-items-center rounded-xl bg-white/70 text-muted" onClick={closePanel} aria-label={t("إغلاق")}>
              <X size={16} />
            </button>

            {panel.kind === "product" && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 pe-8">
                  <Package size={18} className="text-clay" />
                  <div className="min-w-0">
                    <div className="truncate font-bold">{panel.product.name_ar}</div>
                    <div className="ltr text-start text-xs text-muted">{panel.product.itmcode} {t("· في سبارك تك")} {fmtQty(panel.product.total_qty)}</div>
                  </div>
                </div>
                {panel.placed.map((i) => (
                  <button key={i.id} onClick={() => openPlaced(i)} className="flex w-full items-center gap-3 rounded-2xl bg-white/80 px-3 py-2 text-start">
                    <span className="h-5 w-5 shrink-0 rounded-full border border-black/10" style={{ background: i.color }} />
                    <div className="min-w-0 flex-1 truncate text-sm">{SLOT_BY_ID[i.slot_id]?.label}</div>
                    <span className="ltr font-bold text-clay">{fmtQty(i.qty)}</span>
                    <Crosshair size={16} className="text-muted" />
                  </button>
                ))}
                {panel.places.map((p) => (
                  <button
                    key={p.code}
                    onClick={() => p.slot && store.current?.focusSlot(p.slot)}
                    className="flex w-full items-center gap-3 rounded-2xl bg-white/80 px-3 py-2 text-start"
                  >
                    {isStorageCode(p.code) ? <Warehouse size={18} className="text-olive" /> : <MapPin size={18} className="text-clay" />}
                    <div className="min-w-0 flex-1">
                      <div className="ltr text-start font-bold">{p.code}</div>
                      <div className="truncate text-xs text-muted">
                        {isStorageCode(p.code) ? t("في المستودع") : p.slot ? SLOT_BY_ID[p.slot].label : t("لم يُحدد مكانه على المجسم بعد")}
                      </div>
                    </div>
                    <span className="ltr text-xl font-bold text-clay">{fmtQty(p.qty)}</span>
                    {p.slot && <Crosshair size={16} className="text-muted" />}
                  </button>
                ))}
                {panel.places.length === 0 && panel.placed.length === 0 && <p className="text-sm text-muted">{t("لا يوجد مكان مسجّل لهذا الصنف.")}</p>}
              </div>
            )}

            {panel.kind === "pick" && (
              <div className="space-y-1.5">
                <div className="pe-8 font-semibold">{t("اختر الصنف")}</div>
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
                        {t("الرف")} <b className="ltr text-ink">{panel.code}</b> · {slotItems(panel.slot).length} {t("صنف على المجسم")}
                      </>
                    ) : (
                      <>{t("لم يُحدد رمز رف لهذا المكان ·")} {slotItems(panel.slot).length} {t("صنف على المجسم")}</>
                    )}
                  </div>
                </div>
                <button className="btn-primary w-full py-2.5" onClick={() => startAdd(panel.slot, nextFreePos(items, panel.slot))}>
                  <Plus size={18} /> {t("إضافة صنف هنا")}
                </button>
                {slotItems(panel.slot).map((i) => (
                  <button key={i.id} onClick={() => openPlaced(i)} className="flex w-full items-center gap-3 rounded-2xl bg-white/80 px-3 py-2 text-start">
                    <span className="h-5 w-5 shrink-0 rounded-full border border-black/10" style={{ background: i.color }} />
                    <span className="min-w-0 flex-1 truncate">
                      {names[i.itmcode] ?? i.itmcode} <span className="ltr text-xs text-muted">{i.itmcode}</span>
                    </span>
                    <span className="ltr font-bold text-clay">{fmtQty(i.qty)}</span>
                  </button>
                ))}
                {panel.shelf.length > 0 && (
                  <>
                    <div className="pt-1 text-xs font-semibold text-muted">{t("مسجّل على الرف")} {panel.code}</div>
                    {panel.shelf.map((i) => (
                      <button key={i.itmcode} onClick={() => openItem(i.itmcode)} className="flex w-full items-center justify-between rounded-2xl bg-white/60 px-3 py-2 text-start text-sm">
                        <span className="truncate">
                          {i.name_ar} <span className="ltr text-xs text-muted">{i.itmcode}</span>
                        </span>
                        <span className="ltr font-bold text-clay">{fmtQty(i.qty)}</span>
                      </button>
                    ))}
                  </>
                )}
                {isAdmin && edit && panel.code && (
                  <button className="btn-soft w-full py-2 text-sm" onClick={() => clearSlot(panel.slot)}>
                    {t("إزالة الرمز من هذا المكان")}
                  </button>
                )}
              </div>
            )}

            {panel.kind === "placed" && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 pe-8">
                  <span className="h-6 w-6 shrink-0 rounded-full border border-black/10" style={{ background: panel.item.color }} />
                  <div className="min-w-0">
                    <div className="truncate font-bold">{panel.product?.name_ar ?? names[panel.item.itmcode] ?? panel.item.itmcode}</div>
                    <div className="text-xs text-muted">{KIND_LABEL[panel.item.kind]}</div>
                  </div>
                </div>
                {panel.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={panel.photo} alt={t("صورة الصنف")} className="h-44 w-full rounded-2xl object-cover" />
                ) : panel.item.photo_path ? (
                  <div className="h-44 w-full animate-pulse rounded-2xl bg-white/70" />
                ) : null}
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-2xl bg-white/80 px-3 py-2">
                    <div className="text-xs text-muted">{t("الباركود")}</div>
                    <div className="ltr text-start font-bold">{panel.item.barcode ?? panel.product?.barcodes[0]?.barcode ?? "—"}</div>
                  </div>
                  <div className="rounded-2xl bg-white/80 px-3 py-2">
                    <div className="text-xs text-muted">{t("رقم الصنف")}</div>
                    <div className="ltr text-start font-bold">{panel.item.itmcode}</div>
                  </div>
                  <div className="rounded-2xl bg-white/80 px-3 py-2">
                    <div className="text-xs text-muted">{t("الكمية هنا")}</div>
                    <div className="ltr text-start text-xl font-bold text-clay">{fmtQty(panel.item.qty)}</div>
                  </div>
                  <div className="rounded-2xl bg-white/80 px-3 py-2">
                    <div className="text-xs text-muted">{t("الكمية في سبارك تك")}</div>
                    <div className="ltr text-start text-xl font-bold">{panel.product ? fmtQty(panel.product.total_qty) : "…"}</div>
                  </div>
                </div>
                <div className="rounded-2xl bg-white/60 px-3 py-2 text-sm">
                  <MapPin size={14} className="me-1 inline text-clay" />
                  {SLOT_BY_ID[panel.item.slot_id]?.label}
                  {mapping[panel.item.slot_id] && <span className="ltr ms-1 font-bold">({mapping[panel.item.slot_id]})</span>}
                  <div className="text-xs text-muted">{t("أُضيف")} {new Date(panel.item.created_at).toLocaleDateString("ar-SA-u-nu-latn", { day: "numeric", month: "long" })}</div>
                </div>
                <button className="btn-soft w-full py-2 text-sm text-red-700" onClick={() => removePlaced(panel.item)}>
                  <Trash2 size={16} /> {t("إزالة من المجسم")}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <p className="text-center text-xs text-muted">
        {mode === "walk"
          ? t("الأسهم للتجوّل · اسحب للنظر حولك · اضغط المكان الزجاجي الفارغ لإضافة صنف · اضغط أي صنف لرؤية تفاصيله")
          : t("اسحب للتدوير · قرّب بإصبعين أو بعجلة الفأرة · اضغط أي رف أو صنف")}
      </p>

      {/* add an item to a spot */}
      <Sheet
        open={!!add}
        onClose={() => {
          setAdd(null);
          store.current?.select(null);
        }}
        title={t("إضافة صنف إلى المجسم")}
      >
        {add && (
          <div className="space-y-3">
            <div className="rounded-2xl bg-white/70 px-3 py-2 text-sm">
              <MapPin size={14} className="me-1 inline text-clay" />
              {SLOT_BY_ID[add.slot]?.label} {t("· مكان")} {add.pos + 1}
            </div>

            {!add.product ? (
              <>
                <div className="font-semibold">{t("١. صوّر باركود الصنف")}</div>
                {add.scanning ? (
                  <div className="overflow-hidden rounded-2xl">
                    <Scanner active onDetected={addLookup} className="aspect-[4/3] w-full" />
                  </div>
                ) : (
                  <button className="btn-soft w-full py-3" onClick={() => setAdd({ ...add, scanning: true })}>
                    <ScanLine size={18} /> {t("تشغيل الكاميرا")}
                  </button>
                )}
                <ScanInput onSubmit={addLookup} placeholder={t("أو اكتب الباركود / رقم الصنف / الاسم")} />
                {add.choices.map((r) => (
                  <button key={r.itmcode} onClick={() => addPick(r.itmcode)} className="flex w-full items-center justify-between rounded-2xl bg-white/80 px-3 py-2 text-start">
                    <span className="truncate">
                      {r.name_ar} <span className="ltr text-xs text-muted">{r.itmcode}</span>
                    </span>
                  </button>
                ))}
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 rounded-2xl bg-white/80 px-3 py-2">
                  <Package size={18} className="text-clay" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold">{add.product.name_ar}</div>
                    <div className="ltr text-start text-xs text-muted">
                      {add.barcode || add.product.itmcode} {t("· في سبارك تك")} {fmtQty(add.product.total_qty)}
                    </div>
                  </div>
                  <button className="text-sm text-muted" onClick={() => setAdd({ ...add, product: null, scanning: true })}>
                    {t("تغيير")}
                  </button>
                </div>

                <div className="font-semibold">
                  <Camera size={16} className="me-1 inline text-clay" />
                  {t("٢. صوّر القطعة نفسها (لأخذ لونها)")}
                </div>
                <PhotoPicker file={add.file} onChange={addPhoto} compact />

                <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-sm">
                  <span className="text-muted">{t("اللون")}</span>
                  <label className="flex items-center gap-2">
                    <input type="color" value={add.color} onChange={(e) => setAdd({ ...add, color: e.target.value })} className="h-9 w-14 cursor-pointer rounded-lg border border-black/10 bg-transparent" />
                    <span className="ltr text-xs text-muted">{add.color}</span>
                  </label>
                  <span className="text-muted">{t("النوع")}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {(Object.keys(KIND_LABEL) as ItemKind[]).map((k) => (
                      <button key={k} onClick={() => setAdd({ ...add, kind: k })} className={`chip ${add.kind === k ? "bg-clay text-onaccent" : "bg-white/70"}`}>
                        {KIND_LABEL[k]}
                      </button>
                    ))}
                  </div>
                  <span className="text-muted">{t("الكمية")}</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    className="input ltr w-28"
                    value={add.qty}
                    onChange={(e) => setAdd({ ...add, qty: Math.max(1, Number(e.target.value) || 1) })}
                  />
                </div>

                <div className="flex gap-2 pt-1">
                  <button className="btn-primary flex-1 py-3" disabled={!add.file || add.saving} onClick={() => saveAdd(false)}>
                    {add.saving ? t("جارٍ الحفظ…") : t("حفظ")}
                  </button>
                  <button className="btn-soft flex-1 py-3" disabled={!add.file || add.saving} onClick={() => saveAdd(true)}>
                    <Plus size={16} /> {t("حفظ وإضافة آخر")}
                  </button>
                </div>
                {!add.file && <p className="text-center text-xs text-amber">{t("الصورة مطلوبة قبل الحفظ")}</p>}
              </>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}
