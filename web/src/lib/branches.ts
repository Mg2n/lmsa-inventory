"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { t } from "@/lib/i18n";

export interface Branch {
  brnid: string;
  whsno: string;
  name: string | null;
  /** bills for this branch exist on the store PC (only its own branch today) */
  has_sales: boolean;
}

export const branchLabel = (whsno: string, name?: string | null) => name || t("مستودع {n}", { n: whsno });

let cache: Promise<Branch[]> | null = null;
const fetchBranches = () =>
  (cache ??= Promise.resolve(supabase.rpc("branches")).then(({ data, error }) => {
    if (error) cache = null; // try again next time
    return (data as Branch[]) ?? [];
  }));

/** Every branch (Spark Tech warehouse); loaded once per page load. */
export function useBranches() {
  const [branches, setBranches] = useState<Branch[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetchBranches().then((b) => alive && setBranches(b));
    return () => {
      alive = false;
    };
  }, []);
  const reload = useCallback(() => {
    cache = null;
    return fetchBranches().then(setBranches);
  }, []);
  return { branches, reload };
}
