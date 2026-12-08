const num = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
import { t } from "@/lib/i18n";
const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtQty = (n: number | null | undefined) => num.format(Number(n ?? 0));
export const fmtPrice = (n: number | null | undefined) => (n == null ? "—" : t("{n} ر.س", { n: money.format(Number(n)) }));

export function minutesSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
}

export function timeAgo(iso: string | null | undefined): string {
  const m = minutesSince(iso);
  if (m == null) return t("لم تتم مزامنة بعد");
  if (m < 1) return t("الآن");
  if (m < 60) return t("قبل {m} دقيقة", { m });
  const h = Math.floor(m / 60);
  if (h < 24) return t("قبل {h} ساعة", { h });
  return t("قبل {d} يوم", { d: Math.floor(h / 24) });
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });
}

/** Same normalisation as private.norm_code in the database. */
export const normCode = (s: string) => s.replace(/[\s\u0000-\u001f]+/g, "").toUpperCase();

/** Haptic + audible confirmation (iPhone Safari has no vibration API, so we also beep). */
let audio: AudioContext | null = null;
export function feedback(ok = true) {
  try {
    navigator.vibrate?.(ok ? 60 : [80, 60, 80]);
  } catch {}
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = ok ? 1250 : 330;
    g.gain.value = 0.08;
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + (ok ? 0.09 : 0.25));
  } catch {}
}

/** The day used by reports: normal calendar day (00:00 -> 24:00) store time. Change the hour here and in private.business_day_start() to shift it. */
export const BUSINESS_DAY_START_HOUR = 0;
export function businessToday(): string {
  const d = new Date(Date.now() - BUSINESS_DAY_START_HOUR * 3600_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
