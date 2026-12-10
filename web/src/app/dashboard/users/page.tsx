"use client";

import { useEffect, useState } from "react";
import { RequireStaff, useAuth } from "@/components/AuthProvider";
import { Toast, useToast } from "@/components/ui";
import { branchLabel, useBranches, type Branch } from "@/lib/branches";
import { FUNCTIONS_URL, errorText, supabase } from "@/lib/supabase";
import type { Profile, Role } from "@/lib/types";
import { t } from "@/lib/i18n";

const ROLE_LABEL: Record<Role, string> = { admin: t("مدير"), staff: t("موظف"), pending: t("بانتظار الموافقة") };

async function adminCall(body: Record<string, string>) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`${FUNCTIONS_URL}/admin-users`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json;
}

/** Branch picker; `value` "" shows the placeholder. */
function BranchSelect({ branches, value, onChange, className, required, label }: { branches: Branch[]; value: string; onChange: (v: string) => void; className: string; required?: boolean; label: string }) {
  return (
    <select className={className} value={value} required={required} aria-label={label} onChange={(e) => onChange(e.target.value)}>
      {value === "" && <option value="">{t("اختر الفرع")}</option>}
      {branches.map((b) => (
        <option key={b.whsno} value={b.whsno}>
          {branchLabel(b.whsno, b.name)}
        </option>
      ))}
    </select>
  );
}

/** Spark Tech only names the store's own warehouse, so the admin names the rest here. */
function BranchNames({ branches, onSaved }: { branches: Branch[]; onSaved: () => void }) {
  const toast = useToast();
  async function save(b: Branch, value: string) {
    const name = value.trim();
    if (!name || name === (b.name ?? "")) return;
    const { error } = await supabase.from("warehouse_names").upsert({ brnid: b.brnid, whsno: b.whsno, name });
    if (error) return toast.show(errorText(error), "error");
    toast.show(t("تم حفظ اسم الفرع"));
    onSaved();
  }
  return (
    <div className="card space-y-3">
      <Toast message={toast.message} tone={toast.tone} />
      <div>
        <h2 className="font-bold">{t("أسماء الفروع")}</h2>
        <p className="text-sm text-muted">{t("تظهر في الحسابات والإعدادات")}</p>
      </div>
      {branches.map((b) => (
        <label key={b.whsno} className="flex items-center gap-3">
          <span className="ltr w-6 shrink-0 text-center font-bold text-muted">{b.whsno}</span>
          <input
            className="input"
            defaultValue={b.name ?? ""}
            placeholder={branchLabel(b.whsno)}
            maxLength={60}
            onBlur={(e) => save(b, e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        </label>
      ))}
    </div>
  );
}

const EMPTY = { email: "", password: "", full_name: "", role: "staff", whsno: "" };

export default function UsersPage() {
  return (
    <RequireStaff admin>
      <Users />
    </RequireStaff>
  );
}

function Users() {
  const { profile: me } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<Profile[]>([]);
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const { branches, reload: reloadBranches } = useBranches();

  useEffect(() => {
    supabase
      .from("profiles")
      .select("id,email,full_name,role,whsno,created_at")
      .order("created_at")
      .then(({ data }) => setUsers(((data as Profile[]) ?? []).filter((u) => (u.role as string) !== "assistant")));
  }, [reload]);

  async function setRole(id: string, role: Role) {
    const { error } = await supabase.rpc("set_user_role", { p_user_id: id, p_role: role });
    if (error) toast.show(/last admin/.test(error.message) ? t("لا يمكن إزالة آخر مدير") : errorText(error), "error");
    else toast.show(t("تم تحديث الصلاحية"));
    setReload((n) => n + 1);
  }

  async function setBranch(u: Profile, whsno: string) {
    const { error } = await supabase.rpc("set_user_branch", { p_user_id: u.id, p_whsno: whsno });
    if (error) return toast.show(errorText(error), "error");
    if (u.id === me?.id) return location.reload(); // every page follows the branch
    toast.show(t("تم نقل الحساب إلى {b}", { b: branchLabel(whsno, branches?.find((b) => b.whsno === whsno)?.name) }));
    setReload((n) => n + 1);
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { whsno, ...account } = form;
      const created = await adminCall({ action: "create", ...account });
      const { error } = await supabase.rpc("set_user_branch", { p_user_id: created.id, p_whsno: whsno });
      if (error) toast.show(t("أُنشئ الحساب لكن لم يُحفظ الفرع. اختره من القائمة."), "error");
      else toast.show(t("تم إنشاء الحساب"));
      setForm(EMPTY);
      setReload((n) => n + 1);
    } catch (err) {
      toast.show(errorText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(id: string) {
    const password = prompt("كلمة المرور الجديدة (٨ أحرف على الأقل)");
    if (!password) return;
    try {
      await adminCall({ action: "reset_password", user_id: id, password });
      toast.show(t("تم تغيير كلمة المرور"));
    } catch (err) {
      toast.show(errorText(err), "error");
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <Toast message={toast.message} tone={toast.tone} />
      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[700px] text-sm">
          <thead className="bg-sand text-muted">
            <tr>
              <th className="px-4 py-3 text-start">{t("الاسم")}</th>
              <th className="px-4 py-3 text-start">{t("البريد")}</th>
              <th className="px-4 py-3 text-start">{t("الصلاحية")}</th>
              <th className="px-4 py-3 text-start">{t("الفرع")}</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-line">
                <td className="px-4 py-3 font-semibold">{u.full_name}</td>
                <td className="ltr px-4 py-3 text-start">{u.email}</td>
                <td className="px-4 py-3">
                  <select
                    className="rounded-xl border border-line bg-white px-3 py-2"
                    value={u.role}
                    disabled={u.id === me?.id}
                    onChange={(e) => setRole(u.id, e.target.value as Role)}
                  >
                    {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-3">
                  <BranchSelect
                    className="rounded-xl border border-line bg-white px-3 py-2"
                    branches={branches ?? []}
                    value={branches ? u.whsno : ""}
                    onChange={(v) => setBranch(u, v)}
                    label={t("فرع {name}", { name: u.full_name ?? u.email ?? "" })}
                  />
                </td>
                <td className="px-4 py-3">
                  <button className="whitespace-nowrap rounded-xl bg-sand px-3 py-1" onClick={() => resetPassword(u.id)}>
                    {t("تغيير كلمة المرور")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-5">
      <form className="card space-y-3" onSubmit={create}>
        <h2 className="font-bold">{t("حساب جديد")}</h2>
        <input className="input" placeholder={t("الاسم")} value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
        <input className="input ltr text-start" type="email" required placeholder="email@example.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input className="input ltr text-start" type="text" required minLength={8} placeholder={t("كلمة مرور مؤقتة")} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
          <option value="staff">{t("موظف")}</option>
          <option value="admin">{t("مدير")}</option>
        </select>
        <BranchSelect className="input" branches={branches ?? []} value={form.whsno} onChange={(whsno) => setForm({ ...form, whsno })} required label={t("الفرع")} />
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? t("جارٍ الإنشاء…") : t("إنشاء الحساب")}
        </button>
      </form>
      {branches && branches.length > 0 && <BranchNames branches={branches} onSaved={reloadBranches} />}
      </div>
    </div>
  );
}
