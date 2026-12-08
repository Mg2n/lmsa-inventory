import { EN } from "./i18n-en";

/**
 * Tiny i18n: Arabic text is the key, English comes from i18n-en.ts.
 * The language is read once when the app loads; changing it saves the choice
 * and reloads the page (so module-level labels pick it up too).
 */
export type Lang = "ar" | "en";

const read = (): Lang => {
  try {
    return typeof window !== "undefined" && localStorage.getItem("lang") === "en" ? "en" : "ar";
  } catch {
    return "ar";
  }
};

export const lang: Lang = read();
export const isEn = lang === "en";

/** t("قبل {m} دقيقة", { m: 5 }) */
export function t(ar: string, vars?: Record<string, string | number>): string {
  let s = isEn ? (EN[ar] ?? ar) : ar;
  if (vars) for (const k in vars) s = s.split(`{${k}}`).join(String(vars[k]));
  return s;
}

export function setLang(next: Lang) {
  try {
    localStorage.setItem("lang", next);
  } catch {}
  location.reload();
}
