"use client";

import { useState } from "react";
import { Check, Info, Languages, LogOut, Mail, Monitor, Moon, ShieldCheck, Store, Sun, RefreshCw, type LucideIcon } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { usePrefs, type Theme } from "@/components/Prefs";
import { Avatar, Toast, useLastSync, useToast } from "@/components/ui";
import { branchLabel, useBranches } from "@/lib/branches";
import { errorText, supabase } from "@/lib/supabase";
import { fmtDateTime, timeAgo } from "@/lib/format";
import type { Lang } from "@/lib/i18n";
import { t } from "@/lib/i18n";

function Row({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <span className="icon-tile h-9 w-9 bg-sand text-muted">
        <Icon size={17} />
      </span>
      <span className="shrink-0 whitespace-nowrap text-muted">{label}</span>
      <span className="ms-auto min-w-0 truncate font-semibold">{children}</span>
    </div>
  );
}

function Choice<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string; icon?: LucideIcon }[]; onChange: (v: T) => void }) {
  return (
    <div className="grid gap-1 rounded-xl bg-sand p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const on = o.v === value;
        const Icon = o.icon;
        return (
          <button
            key={o.v}
            onClick={() => onChange(o.v)}
            aria-pressed={on}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition ${
              on ? "bg-card text-ink shadow-(--shadow)" : "text-muted hover:text-ink"
            }`}
          >
            {Icon && <Icon size={16} className={on ? "text-clay" : ""} />}
            {o.label}
            {on && !Icon && <Check size={15} className="text-clay" />}
          </button>
        );
      })}
    </div>
  );
}

/** Admins switch the branch they work in; employees only see theirs. */
function BranchCard() {
  const { profile, isAdmin } = useAuth();
  const { branches } = useBranches();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const mine = profile?.whsno ?? "";
  const current = branches?.find((b) => b.whsno === mine);

  async function pick(whsno: string) {
    if (!profile || whsno === mine) return;
    setBusy(true);
    const { error } = await supabase.rpc("set_user_branch", { p_user_id: profile.id, p_whsno: whsno });
    if (error) {
      setBusy(false);
      return toast.show(errorText(error), "error");
    }
    location.reload(); // every page follows the branch
  }

  return (
    <div className="card space-y-3">
      <Toast message={toast.message} tone={toast.tone} />
      <div className="flex items-center gap-3">
        <span className="icon-tile bg-clay-soft text-clay">
          <Store size={19} />
        </span>
        <div className="min-w-0">
          <div className="font-bold">{t("الفرع")}</div>
          <div className="text-sm text-muted">{isAdmin ? t("الكميات والرفوف والمبيعات تتبع الفرع المختار") : t("يحدده المدير")}</div>
        </div>
        {!isAdmin && <span className="chip ms-auto bg-sand">{branches ? branchLabel(mine, current?.name) : "…"}</span>}
      </div>
      {isAdmin && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {(branches ?? []).map((b) => {
            const on = b.whsno === mine;
            return (
              <button
                key={b.whsno}
                onClick={() => pick(b.whsno)}
                disabled={busy}
                aria-pressed={on}
                className={`flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start text-sm font-semibold transition disabled:opacity-60 ${
                  on ? "border-clay bg-clay-soft text-clay-dark" : "border-line text-ink hover:border-clay/50"
                }`}
              >
                <span className="min-w-0 truncate">{branchLabel(b.whsno, b.name)}</span>
                {on && <Check size={16} className="shrink-0 text-clay" />}
              </button>
            );
          })}
        </div>
      )}
      {isAdmin && current && !current.has_sales && (
        <p className="rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber">{t("فواتير هذا الفرع غير متوفرة على جهاز المحل؛ تظهر الكميات فقط.")}</p>
      )}
    </div>
  );
}

export default function ProfilePage() {
  const { profile, session, isAdmin, signOut } = useAuth();
  const { theme, setTheme, lang, setLang } = usePrefs();
  const sync = useLastSync();
  const email = profile?.email ?? session?.user.email ?? "";
  const name = profile?.full_name || email.replace(/@.*/, "");

  return (
    <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-[minmax(0,340px)_1fr] lg:gap-6">
      {/* identity card */}
      <section className="overflow-hidden rounded-2xl border border-line bg-card shadow-(--shadow) lg:self-start">
        <div className="h-24 bg-clay bg-[radial-gradient(16rem_9rem_at_15%_0%,rgba(255,255,255,0.28),transparent),radial-gradient(14rem_8rem_at_100%_100%,rgba(0,0,0,0.18),transparent)]" />
        <div className="relative -mt-10 px-5 pb-5">
          <Avatar name={name} className="h-20 w-20 border-4 border-card text-2xl" />
          <h2 className="mt-3 text-xl font-bold">{name}</h2>
          <p className="ltr truncate text-start text-sm text-muted">{email}</p>
          <span className={`chip mt-3 ${isAdmin ? "bg-clay-soft text-clay-dark" : "bg-olive-soft text-olive"}`}>
            <ShieldCheck size={14} /> {isAdmin ? t("مدير") : t("موظف")}
          </span>
          <div className="mt-4 divide-y divide-line border-t border-line">
            <Row icon={Mail} label={t("البريد الإلكتروني")}>
              <span className="ltr">{email}</span>
            </Row>
            <Row icon={RefreshCw} label={t("آخر مزامنة ناجحة")}>
              <span title={fmtDateTime(sync?.last_ok_at)}>{timeAgo(sync?.last_ok_at)}</span>
            </Row>
          </div>
          <button onClick={signOut} className="btn mt-4 w-full border border-danger/25 bg-danger-soft text-danger hover:brightness-95">
            <LogOut size={18} /> {t("تسجيل الخروج")}
          </button>
        </div>
      </section>

      {/* settings */}
      <section className="space-y-4">
        <h2 className="px-1 text-lg font-bold">{t("الإعدادات")}</h2>

        <BranchCard />

        <div className="card space-y-3">
          <div className="flex items-center gap-3">
            <span className="icon-tile bg-clay-soft text-clay">
              <Moon size={19} />
            </span>
            <div>
              <div className="font-bold">{t("المظهر")}</div>
              <div className="text-sm text-muted">{theme === "system" ? t("يتبع إعداد جهازك") : theme === "dark" ? t("داكن") : t("فاتح")}</div>
            </div>
          </div>
          <Choice<Theme>
            value={theme}
            onChange={setTheme}
            options={[
              { v: "light", label: t("فاتح"), icon: Sun },
              { v: "dark", label: t("داكن"), icon: Moon },
              { v: "system", label: t("تلقائي"), icon: Monitor },
            ]}
          />
        </div>

        <div className="card space-y-3">
          <div className="flex items-center gap-3">
            <span className="icon-tile bg-clay-soft text-clay">
              <Languages size={19} />
            </span>
            <div>
              <div className="font-bold">{t("اللغة")}</div>
              <div className="text-sm text-muted">{t("تتغير اللغة على هذا الجهاز فقط")}</div>
            </div>
          </div>
          <Choice<Lang>
            value={lang}
            onChange={setLang}
            options={[
              { v: "ar", label: "العربية" },
              { v: "en", label: "English" },
            ]}
          />
        </div>

        <div className="card">
          <div className="flex items-center gap-3">
            <span className="icon-tile bg-sand text-muted">
              <Info size={19} />
            </span>
            <div className="min-w-0">
              <div className="font-bold">{t("حول التطبيق")}</div>
              <div className="text-sm text-muted">
                LMSA · {t("ماسح المخزون")}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
