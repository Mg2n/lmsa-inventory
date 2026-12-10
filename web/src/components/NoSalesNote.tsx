"use client";

import Link from "next/link";
import { Info } from "lucide-react";
import { branchLabel, useBranches } from "@/lib/branches";
import { t } from "@/lib/i18n";

/** Explains empty sales pages: the store PC only holds its own branch's bills. */
export function NoSalesNote({ whsno }: { whsno: string }) {
  const { branches } = useBranches();
  const b = branches?.find((x) => x.whsno === whsno);
  if (!b || b.has_sales) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-amber-soft px-4 py-3 text-sm text-amber">
      <Info size={18} className="shrink-0" />
      <span>{t("لا توجد فواتير لفرع {b} على جهاز المحل. الكميات فقط متوفرة.", { b: branchLabel(b.whsno, b.name) })}</span>
      <Link href="/dashboard/profile/" className="ms-auto font-semibold underline underline-offset-4">
        {t("تغيير الفرع")}
      </Link>
    </div>
  );
}
