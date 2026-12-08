"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { lang, setLang, type Lang } from "@/lib/i18n";

export type Theme = "light" | "dark" | "system";

/** Runs in <head> before paint: sets dark class, lang and dir from saved prefs (no flash). */
export const PREFS_BOOT = `(function(){try{var d=document.documentElement,t=localStorage.getItem("theme")||"system",l=localStorage.getItem("lang")==="en"?"en":"ar";var k=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);d.classList.toggle("dark",k);d.lang=l;d.dir=l==="en"?"ltr":"rtl";var m=document.querySelector('meta[name="theme-color"]');if(m)m.content=k?"#0f0e0d":"#f4f4f2"}catch(e){}})()`;

const readTheme = (): Theme => {
  try {
    const v = localStorage.getItem("theme");
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
};

function apply(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0f0e0d" : "#f4f4f2");
}

interface Prefs {
  theme: Theme;
  setTheme: (t: Theme) => void;
  lang: Lang;
  setLang: (l: Lang) => void;
}
const Ctx = createContext<Prefs | null>(null);

export function PrefsProvider({ children }: { children: ReactNode }) {
  // render only after mount so the chosen language never mismatches the static HTML
  const [ready, setReady] = useState(false);
  const [theme, setThemeState] = useState<Theme>("system");

  useEffect(() => {
    setThemeState(readTheme());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    apply(theme);
    if (theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => apply("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [theme, ready]);

  const setTheme = (t: Theme) => {
    try {
      localStorage.setItem("theme", t);
    } catch {}
    setThemeState(t);
  };

  if (!ready) return null;
  return (
    <Ctx.Provider value={{ theme, setTheme, lang, setLang: (l) => l !== lang && setLang(l) }}>{children}</Ctx.Provider>
  );
}

export function usePrefs() {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePrefs outside PrefsProvider");
  return v;
}
