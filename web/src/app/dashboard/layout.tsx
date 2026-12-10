"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AlertTriangle, Bell, Grip, LogOut, Moon, MoreHorizontal, ScanLine, Search, Settings, Store, Sun, X } from "lucide-react";
import { RequireStaff, useAuth } from "@/components/AuthProvider";
import { Avatar, STALE_MINUTES, SyncBadge, useLastSync } from "@/components/ui";
import { NAV, PROFILE_LINK, SCANNER_LINK, visibleNav, type NavItem } from "@/components/nav";
import { minutesSince } from "@/lib/format";
import { branchLabel, useBranches } from "@/lib/branches";
import { supabase } from "@/lib/supabase";
import { Assistant } from "@/components/Assistant";
import { Logo } from "@/components/Logo";
import { usePrefs } from "@/components/Prefs";
import { t } from "@/lib/i18n";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireStaff>
      <Shell>{children}</Shell>
    </RequireStaff>
  );
}

function useIsDark() {
  const { theme } = usePrefs();
  return theme === "dark" || (theme === "system" && typeof window !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches);
}

function ThemeButton() {
  const { setTheme } = usePrefs();
  const dark = useIsDark();
  return (
    <button onClick={() => setTheme(dark ? "light" : "dark")} className="icon-btn" aria-label={t("الوضع الداكن")} title={t("الوضع الداكن")}>
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

/** items that need attention: negative stock + below reorder */
function useAlerts() {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    supabase.rpc("product_counts").then(({ data }) => {
      const c = (data as Record<string, number>) ?? {};
      setN((c.negative ?? 0) + (c.below_reorder ?? 0));
    });
  }, []);
  return n;
}

function AlertsButton({ n }: { n: number | null }) {
  return (
    <Link href="/dashboard/items/?filter=negative" className="icon-btn" aria-label={t("التنبيهات")} title={t("التنبيهات")}>
      <Bell size={18} />
      {!!n && (
        <span className="ltr absolute -end-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger px-1 text-[10px] font-semibold text-onaccent ring-2 ring-card">
          {n > 99 ? "99+" : n}
        </span>
      )}
    </Link>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { isAdmin, profile, signOut } = useAuth();
  const sync = useLastSync();
  const alerts = useAlerts();
  const { branches } = useBranches();
  const branch = branches && profile ? branchLabel(profile.whsno, branches.find((b) => b.whsno === profile.whsno)?.name) : null;
  const [more, setMore] = useState(false);
  const [q, setQ] = useState("");
  const m = minutesSince(sync?.last_ok_at);
  const stale = sync !== null && (m == null || m >= STALE_MINUTES);
  const nav = visibleNav(isAdmin);
  const all: Pick<NavItem, "href" | "label" | "icon">[] = [...nav, PROFILE_LINK];
  const current = all.find((n) => n.href === path) ?? nav[0];
  const group = NAV.find((n) => n.href === path)?.group;
  const eyebrow = path === PROFILE_LINK.href ? t("الحساب والإعدادات") : group === "manage" ? t("الإدارة") : t("الرئيسية");
  const tabs = nav.filter((n) => n.tab).slice(0, 2);
  const third = nav.find((n) => n.href === (isAdmin ? "/dashboard/sales/" : "/dashboard/locations/"))!;
  const who = profile?.full_name || profile?.email?.replace(/@.*/, "") || "";
  const groups = [
    { key: "main", label: t("الرئيسية"), items: nav.filter((n) => n.group === "main") },
    { key: "manage", label: t("الإدارة"), items: nav.filter((n) => n.group === "manage") },
  ];

  const tabLink = (n: Pick<NavItem, "href" | "short" | "icon">) => {
    const Icon = n.icon;
    const on = n.href === path;
    return (
      <Link key={n.href} href={n.href} className={`relative flex flex-col items-center gap-1 pb-1 pt-2.5 text-[11px] font-medium ${on ? "text-side-ink" : "text-side-muted"}`}>
        {on && <span className="absolute top-0.5 h-1 w-1 rounded-full bg-clay" />}
        <Icon size={21} strokeWidth={on ? 2.1 : 1.8} />
        {n.short}
      </Link>
    );
  };

  const side = (n: { href: string; label: string; icon: NavItem["icon"] }) => {
    const Icon = n.icon;
    const on = n.href === path;
    return (
      <Link
        key={n.href}
        href={n.href}
        className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] transition ${
          on
            ? "bg-clay font-medium text-onaccent shadow-[0_6px_16px_-6px_color-mix(in_oklab,var(--clay)_80%,transparent)]"
            : "text-side-muted hover:bg-side-2 hover:text-side-ink"
        }`}
      >
        <Icon size={19} strokeWidth={on ? 2.1 : 1.8} />
        {n.label}
      </Link>
    );
  };

  return (
    <div className="min-h-dvh lg:ps-[17rem]">
      {/* sidebar (PC): dark panel, solid orange active item */}
      <aside className="no-print fixed inset-y-3 start-3 z-30 hidden w-64 flex-col rounded-3xl bg-side px-3 py-5 text-side-ink lg:flex">
        <Link href="/dashboard/" className="mb-7 flex items-center gap-3 px-2">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-clay text-onaccent shadow-[0_6px_16px_-4px_color-mix(in_oklab,var(--clay)_70%,transparent)]">
            <Logo className="w-8" />
          </span>
          <span className="text-xl font-semibold tracking-tight">LMSA</span>
        </Link>

        <nav className="flex-1 space-y-6 overflow-y-auto">
          {groups.map(
            (g) =>
              g.items.length > 0 && (
                <div key={g.key}>
                  <div className="mb-2 px-3 text-xs text-side-muted">{g.label}</div>
                  <div className="space-y-1">{g.items.map(side)}</div>
                </div>
              ),
          )}
          <div>
            <div className="mb-2 px-3 text-xs text-side-muted">{t("أخرى")}</div>
            <div className="space-y-1">
              {side(SCANNER_LINK)}
              {side({ href: PROFILE_LINK.href, label: t("الإعدادات"), icon: Settings })}
            </div>
          </div>
        </nav>

        <div className="mt-4 flex items-center gap-3 rounded-2xl bg-side-2 p-2.5">
          <Link href={PROFILE_LINK.href} className="flex min-w-0 flex-1 items-center gap-3">
            <Avatar name={who} className="h-10 w-10 text-sm ring-2 ring-side" />
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-sm font-medium">{who}</span>
              <span className="ltr block truncate text-start text-xs text-side-muted">{profile?.email}</span>
            </span>
          </Link>
          <button onClick={signOut} className="grid h-8 w-8 place-items-center rounded-lg text-side-muted hover:text-side-ink" aria-label={t("خروج")} title={t("خروج")}>
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      {/* top bar (PC): greeting · search · icons */}
      <header className="no-print sticky top-0 z-20 hidden items-center gap-4 border-b border-line bg-card/90 px-8 py-3.5 backdrop-blur lg:flex">
        <Sun size={20} className="text-amber" />
        <span className="font-medium">{t("مرحباً، {name}", { name: who })}!</span>
        {branch && (
          <Link href={PROFILE_LINK.href} className="chip whitespace-nowrap bg-sand text-ink" title={t("الفرع")}>
            <Store size={14} className="text-clay" /> {branch}
          </Link>
        )}
        <form
          className="relative ms-auto w-full max-w-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) router.push(`/dashboard/items/?q=${encodeURIComponent(q.trim())}`);
          }}
        >
          <Search size={17} className="pointer-events-none absolute inset-y-0 start-3.5 my-auto text-muted" />
          <input className="input py-2.5 ps-10 text-sm" placeholder={t("ابحث عن صنف…")} value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
        <SyncBadge sync={sync} />
        <ThemeButton />
        <AlertsButton n={alerts} />
        <Link href={PROFILE_LINK.href} aria-label={PROFILE_LINK.label}>
          <Avatar name={who} className="h-10 w-10 text-sm ring-2 ring-clay-soft" />
        </Link>
      </header>

      {/* top bar (phone): menu · eyebrow + title · bell · avatar */}
      <header className="no-print sticky top-0 z-20 flex items-center gap-3 border-b border-line bg-card/95 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] backdrop-blur lg:hidden">
        <button onClick={() => setMore(true)} className="icon-btn" aria-label={t("القائمة")}>
          <Grip size={18} />
        </button>
        <div className="min-w-0 leading-tight">
          <div className="eyebrow truncate">{branch ?? eyebrow}</div>
          <div className="truncate text-lg font-semibold">{path === "/dashboard/" ? t("مرحباً، {name}", { name: who }) : current.label}</div>
        </div>
        <div className="ms-auto flex items-center gap-2">
          <AlertsButton n={alerts} />
          <Link href={PROFILE_LINK.href} aria-label={PROFILE_LINK.label}>
            <Avatar name={who} className="h-10 w-10 text-sm ring-2 ring-clay-soft" />
          </Link>
        </div>
      </header>

      <main className="mx-auto min-w-0 max-w-[1400px] px-3 pb-32 pt-4 sm:px-5 lg:px-8 lg:pb-10 lg:pt-6">
        {path !== "/dashboard/" && (
          <div className="no-print mb-5 hidden items-center gap-3 lg:flex">
            <div className="leading-tight">
              <div className="eyebrow">{eyebrow}</div>
              <h1 className="text-2xl">{current.label}</h1>
            </div>
          </div>
        )}

        {stale && (
          <div className="no-print mb-4 flex items-center gap-3 rounded-2xl border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger">
            <AlertTriangle size={19} className="shrink-0" />
            <span>
              {t("لم تتم أي مزامنة ناجحة منذ")} {m == null ? t("البداية") : t("{m} دقيقة", { m })}
              {t(". تأكد أن جهاز الكاشير يعمل ومتصل بالإنترنت.")}
            </span>
          </div>
        )}

        {children}
      </main>

      <Assistant className="bottom-28 end-4 lg:bottom-6 lg:end-6" />

      {/* phone tab bar: dark pill, raised orange scan button */}
      <nav className="no-print fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 grid grid-cols-5 items-end rounded-[1.6rem] bg-side px-2 pb-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.28)] dark:border dark:border-line lg:hidden">
        {tabs.map(tabLink)}
        <div className="flex justify-center">
          <Link
            href={SCANNER_LINK.href}
            className="-mt-6 grid h-[62px] w-[62px] place-items-center rounded-full bg-linear-to-b from-[color-mix(in_oklab,var(--clay)_80%,white)] to-clay text-onaccent shadow-[0_0_0_6px_color-mix(in_oklab,var(--clay)_18%,transparent),0_10px_24px_-4px_color-mix(in_oklab,var(--clay)_70%,transparent)]"
            aria-label={SCANNER_LINK.label}
          >
            <ScanLine size={26} />
          </Link>
        </div>
        {tabLink(third)}
        <button onClick={() => setMore(true)} className="flex flex-col items-center gap-1 pb-1 pt-2.5 text-[11px] font-medium text-side-muted">
          <MoreHorizontal size={21} />
          {t("المزيد")}
        </button>
      </nav>

      {/* menu sheet (phone) */}
      {more && (
        <div className="no-print fixed inset-0 z-40 bg-scrim/45 lg:hidden" onClick={() => setMore(false)}>
          <div
            className="absolute inset-x-0 bottom-0 max-h-[88dvh] overflow-y-auto rounded-t-3xl border-t border-line bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line" />
            <div className="mb-3 flex items-center justify-between">
              <span className="text-lg font-semibold">{t("القائمة")}</span>
              <button onClick={() => setMore(false)} className="icon-btn h-9 w-9" aria-label={t("إغلاق")}>
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[...nav, SCANNER_LINK].map((n) => {
                const Icon = n.icon;
                const on = n.href === path;
                return (
                  <Link
                    key={n.href}
                    href={n.href}
                    onClick={() => setMore(false)}
                    className={`flex flex-col items-start gap-3 rounded-2xl border p-3 text-start text-[13px] font-medium ${
                      on ? "border-clay bg-clay text-onaccent" : "border-line bg-card"
                    }`}
                  >
                    <span className={`icon-tile h-9 w-9 ${on ? "bg-onaccent/20 text-onaccent" : "bg-clay-soft text-clay"}`}>
                      <Icon size={18} />
                    </span>
                    {n.label}
                  </Link>
                );
              })}
            </div>
            <div className="mt-3 flex items-center gap-3 rounded-2xl border border-line p-2.5">
              <Link href={PROFILE_LINK.href} onClick={() => setMore(false)} className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={who} className="h-10 w-10 text-sm" />
                <span className="min-w-0 leading-tight">
                  <span className="block truncate text-sm font-medium">{who}</span>
                  <span className="block text-xs text-muted">{t("الحساب والإعدادات")}</span>
                </span>
              </Link>
              <ThemeButton />
              <button onClick={signOut} className="icon-btn text-danger" aria-label={t("خروج")}>
                <LogOut size={18} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
