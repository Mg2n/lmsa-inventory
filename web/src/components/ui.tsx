"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, CircleAlert, RefreshCw, Search, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { minutesSince, timeAgo } from "@/lib/format";
import type { LastSync, Location } from "@/lib/types";
import { initials } from "@/components/nav";
import { t } from "@/lib/i18n";

/** Bottom sheet on phones, centered dialog on wider screens. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-scrim/45 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div
        className="glass max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white/85 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-bold">{title}</h2>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-xl bg-sand/80 text-muted" aria-label={t("إغلاق")}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Text field that works with a USB barcode scanner (keyboard wedge: types the
 * code and presses Enter) and with manual typing.
 */
export function ScanInput({
  onSubmit,
  onChange,
  placeholder = t("امسح أو اكتب الباركود / رقم الصنف / الاسم"),
  autoFocus = false,
  clearOnSubmit = true,
  className = "",
}: {
  onSubmit: (value: string) => void;
  onChange?: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  clearOnSubmit?: boolean;
  className?: string;
}) {
  const [v, setV] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  return (
    <form
      className={`flex gap-2 ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        const val = v.trim();
        if (!val) return;
        onSubmit(val);
        if (clearOnSubmit) {
          setV("");
          onChange?.("");
        }
        ref.current?.focus();
      }}
    >
      <div className="relative flex-1">
      <Search size={19} className="pointer-events-none absolute inset-y-0 start-4 my-auto text-muted" />
      <input
        ref={ref}
        className="input ps-11"
        value={v}
        autoFocus={autoFocus}
        placeholder={placeholder}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="search"
        onChange={(e) => {
          setV(e.target.value);
          onChange?.(e.target.value);
        }}
      />
      </div>
      <button className="btn-primary shrink-0" type="submit">
        {t("بحث")}
      </button>
    </form>
  );
}

export function useLastSync(pollMs = 60000) {
  const [sync, setSync] = useState<LastSync | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      supabase.rpc("last_sync").then(({ data }) => {
        if (alive) setSync((data as LastSync) ?? null);
      });
    load();
    const iv = setInterval(load, pollMs);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [pollMs]);
  return sync;
}

export const STALE_MINUTES = 15;

export function SyncBadge({ sync }: { sync: LastSync | null }) {
  const m = minutesSince(sync?.last_ok_at);
  const stale = m == null || m >= STALE_MINUTES;
  return (
    <span className={`chip whitespace-nowrap ${stale ? "bg-danger-soft/90 text-danger" : "bg-olive-soft/90 text-olive"}`} title={t("آخر مزامنة ناجحة مع سبارك تك")}>
      <RefreshCw size={14} />
      <span className="hidden sm:inline">{t("مزامنة:")}</span> {timeAgo(sync?.last_ok_at)}
    </span>
  );
}

export function useLocations() {
  const [locations, setLocations] = useState<Location[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    supabase
      .from("locations")
      .select("id,code,zone,aisle,shelf,bin,description,is_active")
      .order("code")
      .then(({ data }) => setLocations((data as Location[]) ?? []));
  }, [reloadKey]);
  return { locations, reload: () => setReloadKey((k) => k + 1) };
}

export function Toast({ message, tone = "ok" }: { message: string | null; tone?: "ok" | "error" }) {
  if (!message) return null;
  return (
    <div
      className={`no-print fixed inset-x-4 top-4 z-50 mx-auto flex max-w-md items-center justify-center gap-2 rounded-2xl px-4 py-3 text-center font-semibold text-onaccent shadow-[0_12px_30px_rgba(59,47,42,0.25)] backdrop-blur ${
        tone === "ok" ? "bg-olive/95" : "bg-danger/95"
      }`}
    >
      {tone === "ok" ? <CheckCircle2 size={19} className="shrink-0" /> : <CircleAlert size={19} className="shrink-0" />}
      {message}
    </div>
  );
}

export function useToast() {
  const [state, setState] = useState<{ message: string | null; tone: "ok" | "error" }>({ message: null, tone: "ok" });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = (message: string, tone: "ok" | "error" = "ok") => {
    setState({ message, tone });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState({ message: null, tone }), 2600);
  };
  return { ...state, show };
}

/** Orange initials circle used for the signed-in user. */
export function Avatar({ name, className = "h-9 w-9 text-sm" }: { name: string | null | undefined; className?: string }) {
  return <span className={`grid shrink-0 place-items-center rounded-full bg-clay font-bold text-onaccent ${className}`}>{initials(name)}</span>;
}
