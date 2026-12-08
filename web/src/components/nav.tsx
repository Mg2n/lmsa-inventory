import {
  CalendarCheck,
  Box,
  ClipboardCheck,
  LayoutDashboard,
  LayoutGrid,
  PackagePlus,
  MapPin,
  Receipt,
  RefreshCw,
  ScanLine,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { t } from "@/lib/i18n";

export interface NavItem {
  href: string;
  label: string;
  short: string; // label for the phone tab bar
  icon: LucideIcon;
  admin?: boolean;
  /** shown in the phone tab bar (others live under "More") */
  tab?: boolean;
  /** sidebar group */
  group: "main" | "manage";
}

export const NAV: NavItem[] = [
  { href: "/dashboard/", label: t("لوحة المؤشرات"), short: t("الرئيسية"), icon: LayoutDashboard, tab: true, group: "main" },
  { href: "/dashboard/items/", label: t("الأصناف"), short: t("الأصناف"), icon: LayoutGrid, tab: true, group: "main" },
  { href: "/dashboard/locations/", label: t("المواقع والملصقات"), short: t("المواقع"), icon: MapPin, group: "main" },
  { href: "/dashboard/store/", label: t("مخطط المحل ثلاثي الأبعاد"), short: t("المخطط"), icon: Box, group: "main" },
  { href: "/dashboard/new-items/", label: t("أصناف جديدة"), short: t("جديدة"), icon: PackagePlus, group: "main" },
  { href: "/dashboard/daily/", label: t("المراجعة اليومية"), short: t("اليومية"), icon: CalendarCheck, admin: true, group: "manage" },
  { href: "/dashboard/sales/", label: t("سجل المبيعات"), short: t("المبيعات"), icon: Receipt, admin: true, group: "manage" },
  { href: "/dashboard/check/", label: t("مطابقة الكمية"), short: t("المطابقة"), icon: ClipboardCheck, group: "manage" },
  { href: "/dashboard/sync/", label: t("المزامنة"), short: t("المزامنة"), icon: RefreshCw, group: "manage" },
  { href: "/dashboard/users/", label: t("المستخدمون"), short: t("المستخدمون"), icon: Users, admin: true, group: "manage" },
];

export const SCANNER_LINK = { href: "/scan/", label: t("الماسح"), icon: ScanLine };
export const PROFILE_LINK = { href: "/dashboard/profile/", label: t("الملف الشخصي"), short: t("الحساب"), icon: UserRound };

export const visibleNav = (isAdmin: boolean) => NAV.filter((n) => !n.admin || isAdmin);

/** Two-letter initials for the avatar circle. */
export function initials(name: string | null | undefined) {
  const parts = (name ?? "").replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}
