"use client";

import { useState } from "react";
import {
  ShieldCheck,
  Users,
  KeyRound,
  Settings,
  Activity,
  FolderKanban,
  Plus,
  Copy,
  Check,
  Trash2,
  Ban,
  CheckCircle2,
  Sparkles,
  Search,
  UserPlus,
  CopyCheck,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { StudioSettings } from "@/lib/auth";

interface AdminProfile {
  id: string;
  email: string;
  full_name: string | null;
  role: string;
  plan: string;
  is_banned: boolean;
  created_at: string;
}

interface AdminLicenseKey {
  id: number;
  code: string;
  plan: string;
  max_uses: number;
  uses_count: number;
  is_active: boolean;
  expires_at: string | null;
  assigned_email: string | null;
  notes: string | null;
  created_at: string;
}

interface AdminProject {
  id: number;
  user_id: string;
  title: string;
  bundle_name: string | null;
  unity_version: string | null;
  asset_count: number;
  is_public: boolean;
  created_at: string;
}

interface AdminLog {
  id: number;
  actor_email: string | null;
  action: string;
  target: string | null;
  created_at: string;
}

function generateLicenseCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const seg = () =>
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  return `KBSI-${seg()}-${seg()}-${seg()}`;
}

export function AdminPortalClient({
  currentAdminId,
  currentAdminEmail,
  initialProfiles,
  initialKeys,
  initialProjects,
  initialLogs,
  initialSettings,
}: {
  currentAdminId: string;
  currentAdminEmail: string;
  initialProfiles: AdminProfile[];
  initialKeys: AdminLicenseKey[];
  initialProjects: AdminProject[];
  initialLogs: AdminLog[];
  initialSettings: StudioSettings;
}) {
  const [tab, setTab] = useState<
    "overview" | "users" | "keys" | "settings" | "projects" | "logs"
  >("overview");
  const [profiles, setProfiles] = useState<AdminProfile[]>(initialProfiles);
  const [keys, setKeys] = useState<AdminLicenseKey[]>(initialKeys);
  const [projects, setProjects] = useState<AdminProject[]>(initialProjects);
  const [logs, setLogs] = useState<AdminLog[]>(initialLogs);
  const [settings, setSettings] = useState<StudioSettings>(initialSettings);

  const [userSearch, setUserSearch] = useState("");
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [msg, setMsg] = useState("");

  // New license key form
  const [newKeyCode, setNewKeyCode] = useState(generateLicenseCode);
  const [newKeyPlan, setNewKeyPlan] = useState("Max");
  const [newKeyMaxUses, setNewKeyMaxUses] = useState(1);
  const [newKeyEmail, setNewKeyEmail] = useState("");
  const [newKeyDays, setNewKeyDays] = useState(90);
  const [newKeyNotes, setNewKeyNotes] = useState("");

  // Admin user provisioning form
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserName, setNewUserName] = useState("");
  const [newUserRole, setNewUserRole] = useState<"user" | "admin">("user");
  const [newUserPlan, setNewUserPlan] = useState("Max");
  const [provisioning, setProvisioning] = useState(false);
  const [issuedCreds, setIssuedCreds] = useState<{
    email: string;
    password: string;
    role: string;
    plan: string;
    linkedExistingAuth?: boolean;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  const generateUserPassword = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#";
    const pw = Array.from({ length: 12 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
    setNewUserPassword(pw);
  };

  const provisionUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setProvisioning(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: newUserEmail.trim(),
          password: newUserPassword,
          fullName: newUserName.trim(),
          role: newUserRole,
          plan: newUserPlan,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        flash(data.error || "Failed to provision user.");
        return;
      }
      if (data.profile) {
        setProfiles((prev) => [
          data.profile,
          ...prev.filter((p) => p.id !== data.profile.id),
        ]);
      }
      setIssuedCreds({
        email: newUserEmail.trim(),
        password: newUserPassword,
        role: newUserRole,
        plan: newUserPlan,
        linkedExistingAuth: Boolean(data.linkedExistingAuth),
      });
      setCopiedCreds(false);
      setNewUserEmail("");
      setNewUserPassword("");
      setNewUserName("");
      flash(`Provisioned account for ${data.profile?.email ?? "user"}`);
    } catch {
      flash("Network error while provisioning user.");
    } finally {
      setProvisioning(false);
    }
  };

  const deleteUser = async (id: string, email: string) => {
    const res = await fetch(`/api/admin/users?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      flash(data.error || "Could not delete user.");
      return;
    }
    setProfiles((prev) => prev.filter((p) => p.id !== id));
    flash(`Removed user ${email}`);
  };

  const flash = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(""), 3500);
  };

  const logAdminAction = async (action: string, target: string) => {
    const supabase = createClient();
    const { data } = await supabase
      .from("activity_logs")
      .insert({
        user_id: currentAdminId,
        actor_email: currentAdminEmail,
        action,
        target,
      })
      .select("id, actor_email, action, target, created_at")
      .maybeSingle();
    if (data) setLogs((prev) => [data, ...prev]);
  };

  const updateUser = async (
    targetId: string,
    patch: Partial<Pick<AdminProfile, "role" | "plan" | "is_banned">>
  ) => {
    const supabase = createClient();
    const { error } = await supabase
      .from("profiles")
      .update(patch)
      .eq("id", targetId);
    if (error) {
      flash(error.message);
      return;
    }
    setProfiles((prev) =>
      prev.map((p) => (p.id === targetId ? { ...p, ...patch } : p))
    );
    await logAdminAction("admin_update_user", `${targetId} -> ${JSON.stringify(patch)}`);
    flash("Updated user account");
  };

  const createKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = createClient();
    const expiresAt =
      newKeyDays > 0
        ? new Date(Date.now() + newKeyDays * 86400_000).toISOString()
        : null;
    const { data, error } = await supabase
      .from("license_keys")
      .insert({
        code: newKeyCode.trim().toUpperCase(),
        plan: newKeyPlan,
        max_uses: Math.max(1, newKeyMaxUses),
        assigned_email: newKeyEmail.trim(),
        notes: newKeyNotes.trim(),
        expires_at: expiresAt,
        created_by: currentAdminId,
      })
      .select()
      .single();

    if (error) {
      flash(error.message);
      return;
    }
    if (data) {
      setKeys((prev) => [data, ...prev]);
      await logAdminAction("create_license_key", data.code);
      setNewKeyCode(generateLicenseCode());
      setNewKeyEmail("");
      setNewKeyNotes("");
      flash(`Created license key ${data.code}`);
    }
  };

  const toggleKeyActive = async (k: AdminLicenseKey) => {
    const supabase = createClient();
    const { error } = await supabase
      .from("license_keys")
      .update({ is_active: !k.is_active })
      .eq("id", k.id);
    if (!error) {
      setKeys((prev) =>
        prev.map((x) => (x.id === k.id ? { ...x, is_active: !x.is_active } : x))
      );
      await logAdminAction("toggle_license_key", `${k.code}: ${!k.is_active}`);
    }
  };

  const deleteKey = async (k: AdminLicenseKey) => {
    const supabase = createClient();
    const { error } = await supabase.from("license_keys").delete().eq("id", k.id);
    if (!error) {
      setKeys((prev) => prev.filter((x) => x.id !== k.id));
      await logAdminAction("delete_license_key", k.code);
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = createClient();
    const { error } = await supabase
      .from("studio_settings")
      .update({
        ...settings,
        updated_at: new Date().toISOString(),
        updated_by: currentAdminId,
      })
      .eq("id", 1);
    if (error) {
      flash(error.message);
      return;
    }
    await logAdminAction("update_studio_settings", settings.site_name);
    flash("Studio settings saved and applied live!");
  };

  const deleteProject = async (id: number, title: string) => {
    const supabase = createClient();
    const { error } = await supabase.from("saved_projects").delete().eq("id", id);
    if (!error) {
      setProjects((prev) => prev.filter((p) => p.id !== id));
      await logAdminAction("admin_delete_project", title);
    }
  };

  const filteredProfiles = profiles.filter((p) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      p.email.toLowerCase().includes(q) ||
      (p.full_name ?? "").toLowerCase().includes(q) ||
      p.role.includes(q)
    );
  });

  const activeKeysCount = keys.filter((k) => k.is_active).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-0.5 text-[11px] font-semibold text-emerald-500">
            <ShieldCheck className="h-3.5 w-3.5" />
            ADMINISTRATOR CONSOLE
          </span>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">
            KBSI STUDIO <span className="text-emerald-500">MAX</span> Admin Portal
          </h1>
          <p className="mt-0.5 text-xs text-[var(--mut)]">
            Manage users, license keys, studio configuration, cloud snapshots, and security logs.
          </p>
        </div>

        {msg && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-medium text-emerald-400">
            <Sparkles className="h-3.5 w-3.5" />
            <span>{msg}</span>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[var(--line)] pb-3">
        {(
          [
            ["overview", "Overview", ShieldCheck],
            ["users", `Users (${profiles.length})`, Users],
            ["keys", `License Keys (${keys.length})`, KeyRound],
            ["settings", "Studio Settings", Settings],
            ["projects", `Cloud Vault (${projects.length})`, FolderKanban],
            ["logs", `Audit Logs (${logs.length})`, Activity],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              tab === id
                ? "btn-primary"
                : "btn-surface text-[var(--mut)] hover:text-[var(--fg)]"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Overview */}
      {tab === "overview" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Registered Users", profiles.length, `${profiles.filter((p) => p.role === "admin").length} admin(s)`],
              ["Active License Keys", activeKeysCount, `${keys.length} total generated`],
              ["Cloud Snapshots", projects.length, `${projects.filter((p) => p.is_public).length} public`],
              ["Audit Events", logs.length, settings.require_login ? "Login Gated" : "Public Workbench"],
            ].map(([label, val, sub]) => (
              <div
                key={String(label)}
                className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5"
              >
                <div className="text-xs font-medium text-[var(--mut)]">{label}</div>
                <div className="mt-2 text-3xl font-bold tracking-tight text-emerald-500">
                  {val}
                </div>
                <div className="mt-1 text-[11px] text-[var(--mut)]">{sub}</div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5">
            <h2 className="text-sm font-semibold">Recent Portal &amp; Studio Activity</h2>
            <div className="mt-3 divide-y divide-[var(--line)] text-xs">
              {logs.slice(0, 8).map((l) => (
                <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <span className="font-semibold text-emerald-500">{l.action}</span>
                    <span className="mx-2 text-[var(--mut)]">·</span>
                    <span>{l.target || "—"}</span>
                  </div>
                  <div className="text-[11px] text-[var(--mut)]">
                    {l.actor_email || "system"} · {new Date(l.created_at).toLocaleString()}
                  </div>
                </div>
              ))}
              {logs.length === 0 && (
                <p className="py-4 text-center text-[var(--mut)]">No activity recorded yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Users */}
      {tab === "users" && (
        <div className="space-y-5">
          <form
            onSubmit={provisionUser}
            className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 text-xs"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <UserPlus className="h-4 w-4 text-emerald-500" />
                  <span>Provision User Credentials</span>
                </h2>
                <p className="mt-0.5 text-[11px] text-[var(--mut)]">
                  Self-signup is disabled. Create an email &amp; password here and share it with the user to unlock their studio access.
                </p>
              </div>
              <button
                type="button"
                onClick={generateUserPassword}
                className="btn-surface cursor-pointer rounded-xl px-3 py-1.5 text-[11px]"
              >
                Generate Password
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div className="lg:col-span-2">
                <label className="mb-1 block text-[var(--mut)]">User Email</label>
                <input
                  type="email"
                  required
                  placeholder="user@company.com"
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[var(--mut)]">Initial Password</label>
                <input
                  type="text"
                  required
                  minLength={6}
                  placeholder="Min 6 chars"
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  className="font-mono-apple w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[var(--mut)]">Full Name</label>
                <input
                  type="text"
                  placeholder="Optional"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[var(--mut)]">Role / Plan</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value as "user" | "admin")}
                    className="rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2"
                  >
                    <option value="user">user</option>
                    <option value="admin">admin</option>
                  </select>
                  <select
                    value={newUserPlan}
                    onChange={(e) => setNewUserPlan(e.target.value)}
                    className="rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2"
                  >
                    <option value="Max">Max</option>
                    <option value="Pro">Pro</option>
                    <option value="Lifetime">Lifetime</option>
                    <option value="Free">Free</option>
                  </select>
                </div>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={provisioning}
                  className="btn-primary flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>{provisioning ? "Creating…" : "Create User"}</span>
                </button>
              </div>
            </div>

            {issuedCreds && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                <div className="space-y-0.5 text-[11px]">
                  <div className="font-semibold text-emerald-400">
                    {issuedCreds.linkedExistingAuth
                      ? "Existing Shared Auth Linked — User keeps their current Supabase password:"
                      : "Account Ready — Share these credentials with the user:"}
                  </div>
                  <div className="font-mono-apple text-[var(--fg)]">
                    Email: <strong>{issuedCreds.email}</strong>
                    {!issuedCreds.linkedExistingAuth && (
                      <>
                        {" "}· Password: <strong>{issuedCreds.password}</strong>
                      </>
                    )}{" "}
                    ({issuedCreds.role} / {issuedCreds.plan})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(
                      `KBSI STUDIO MAX Login\nEmail: ${issuedCreds.email}\nPassword: ${issuedCreds.password}`
                    );
                    setCopiedCreds(true);
                  }}
                  className="btn-surface flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px]"
                >
                  {copiedCreds ? (
                    <>
                      <CopyCheck className="h-3.5 w-3.5 text-emerald-500" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Login
                    </>
                  )}
                </button>
              </div>
            )}
          </form>

          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--mut)]" />
            <input
              placeholder="Search user email or name…"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--card)] py-2 pr-3 pl-9 text-xs outline-none focus:border-emerald-500"
            />
          </div>

          <div className="overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--card)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--line)] bg-[var(--bg-elevated)] text-[11px] font-semibold text-[var(--mut)]">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Joined</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filteredProfiles.map((p) => (
                  <tr key={p.id} className="hover:bg-[var(--card-hover)]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[var(--fg)]">{p.email}</div>
                      {p.full_name && (
                        <div className="text-[11px] text-[var(--mut)]">{p.full_name}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={p.role}
                        disabled={p.id === currentAdminId}
                        onChange={(e) =>
                          updateUser(p.id, { role: e.target.value })
                        }
                        className="rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs"
                      >
                        <option value="user">user</option>
                        <option value="admin">admin</option>
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={p.plan}
                        onChange={(e) =>
                          updateUser(p.id, { plan: e.target.value })
                        }
                        className="rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs"
                      >
                        <option value="Free">Free</option>
                        <option value="Pro">Pro</option>
                        <option value="Max">Max</option>
                        <option value="Lifetime">Lifetime</option>
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      {p.is_banned ? (
                        <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-red-400">
                          Suspended
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-500">
                          Active
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[var(--mut)]">
                      {new Date(p.created_at).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={p.id === currentAdminId}
                          onClick={() => updateUser(p.id, { is_banned: !p.is_banned })}
                          className="btn-surface inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] disabled:opacity-40"
                        >
                          {p.is_banned ? (
                            <>
                              <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                              Unban
                            </>
                          ) : (
                            <>
                              <Ban className="h-3 w-3 text-red-400" />
                              Suspend
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={p.id === currentAdminId}
                          onClick={() => deleteUser(p.id, p.email)}
                          aria-label={`Delete ${p.email}`}
                          className="btn-surface inline-flex cursor-pointer items-center rounded-lg px-2 py-1 text-red-400 hover:border-red-500/40 disabled:opacity-40"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* License Keys */}
      {tab === "keys" && (
        <div className="space-y-5">
          <form
            onSubmit={createKey}
            className="grid gap-3 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 text-xs sm:grid-cols-2 lg:grid-cols-6"
          >
            <div className="lg:col-span-2">
              <label className="mb-1 block text-[var(--mut)]">License Code</label>
              <div className="flex gap-1.5">
                <input
                  required
                  value={newKeyCode}
                  onChange={(e) => setNewKeyCode(e.target.value)}
                  className="font-mono-apple w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
                />
                <button
                  type="button"
                  onClick={() => setNewKeyCode(generateLicenseCode())}
                  className="btn-surface shrink-0 rounded-xl px-3"
                >
                  Gen
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[var(--mut)]">Plan</label>
              <select
                value={newKeyPlan}
                onChange={(e) => setNewKeyPlan(e.target.value)}
                className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
              >
                <option value="1 Month">1 Month</option>
                <option value="3 Months">3 Months</option>
                <option value="6 Months">6 Months</option>
                <option value="Pro">Pro</option>
                <option value="Max">Max</option>
                <option value="Lifetime">Lifetime</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[var(--mut)]">Valid Days (0 = Never)</label>
              <input
                type="number"
                value={newKeyDays}
                onChange={(e) => setNewKeyDays(Number(e.target.value))}
                className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
              />
            </div>

            <div>
              <label className="mb-1 block text-[var(--mut)]">Assigned Email</label>
              <input
                placeholder="optional@email.com"
                value={newKeyEmail}
                onChange={(e) => setNewKeyEmail(e.target.value)}
                className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
              />
            </div>

            <div className="flex items-end">
              <button type="submit" className="btn-primary flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5">
                <Plus className="h-3.5 w-3.5" />
                Create Key
              </button>
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <input
                placeholder="Notes (optional)"
                value={newKeyNotes}
                onChange={(e) => setNewKeyNotes(e.target.value)}
                className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
              />
            </div>
            <div className="flex items-center gap-2 lg:col-span-2">
              <span className="text-[var(--mut)]">Max uses:</span>
              <input
                type="number"
                min={1}
                value={newKeyMaxUses}
                onChange={(e) => setNewKeyMaxUses(Number(e.target.value))}
                className="w-24 rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
              />
            </div>
          </form>

          <div className="overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--card)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--line)] bg-[var(--bg-elevated)] text-[11px] font-semibold text-[var(--mut)]">
                <tr>
                  <th className="px-4 py-3">Key Code</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Assigned To</th>
                  <th className="px-4 py-3">Uses</th>
                  <th className="px-4 py-3">Expires</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {keys.map((k) => (
                  <tr key={k.id} className="hover:bg-[var(--card-hover)]">
                    <td className="font-mono-apple px-4 py-3 font-semibold text-emerald-500">
                      <span className="inline-flex items-center gap-2">
                        {k.code}
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(k.code);
                            setCopiedId(k.id);
                            setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="text-[var(--mut)] hover:text-[var(--fg)]"
                        >
                          {copiedId === k.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </span>
                    </td>
                    <td className="px-4 py-3">{k.plan}</td>
                    <td className="px-4 py-3 text-[var(--mut)]">{k.assigned_email || "—"}</td>
                    <td className="font-mono-apple px-4 py-3">
                      {k.uses_count} / {k.max_uses}
                    </td>
                    <td className="px-4 py-3 text-[var(--mut)]">
                      {k.expires_at ? new Date(k.expires_at).toLocaleDateString() : "Lifetime"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                          k.is_active
                            ? "bg-emerald-500/15 text-emerald-500"
                            : "bg-red-500/15 text-red-400"
                        }`}
                      >
                        {k.is_active ? "Active" : "Revoked"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleKeyActive(k)}
                          className="btn-surface rounded-lg px-2.5 py-1 text-[11px]"
                        >
                          {k.is_active ? "Revoke" : "Activate"}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteKey(k)}
                          className="btn-surface rounded-lg p-1.5 text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {keys.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-[var(--mut)]">
                      No license keys created yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Studio Settings */}
      {tab === "settings" && (
        <form
          onSubmit={saveSettings}
          className="max-w-2xl space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6 text-xs"
        >
          <div>
            <label className="mb-1.5 block font-medium text-[var(--mut)]">Studio Title</label>
            <input
              value={settings.site_name}
              onChange={(e) => setSettings({ ...settings, site_name: e.target.value })}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-[var(--mut)]">
              Global Announcement Banner (leave empty to hide)
            </label>
            <input
              placeholder="e.g. Unity 6 & BUSSID v4.3 TPK database active!"
              value={settings.announcement}
              onChange={(e) => setSettings({ ...settings, announcement: e.target.value })}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-[var(--mut)]">
              Max Recommended Bundle Size (MB)
            </label>
            <input
              type="number"
              value={settings.max_bundle_mb}
              onChange={(e) =>
                setSettings({ ...settings, max_bundle_mb: Number(e.target.value) })
              }
              className="w-40 rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3.5 py-2 text-sm"
            />
          </div>

          <div className="space-y-3 pt-2">
            {[
              [
                "require_login",
                "Require Login for Studio Workbench",
                "When enabled, visitors must sign in before opening bundles on /.",
              ],
              [
                "allow_signups",
                "Allow New Account Registrations",
                "Controls whether new users can create accounts on /login.",
              ],
              [
                "maintenance_mode",
                "Maintenance Mode",
                "Shows maintenance notice to non-admin visitors.",
              ],
            ].map(([key, title, desc]) => {
              const k = key as "require_login" | "allow_signups" | "maintenance_mode";
              return (
                <label
                  key={key}
                  className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3.5"
                >
                  <div>
                    <div className="font-semibold text-[var(--fg)]">{title}</div>
                    <div className="text-[11px] text-[var(--mut)]">{desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings[k]}
                    onChange={(e) => setSettings({ ...settings, [k]: e.target.checked })}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
              );
            })}
          </div>

          <div className="flex justify-end pt-2">
            <button type="submit" className="btn-primary rounded-xl px-6 py-2.5 text-xs">
              Save Studio Settings
            </button>
          </div>
        </form>
      )}

      {/* Projects Moderation */}
      {tab === "projects" && (
        <div className="overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--card)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--line)] bg-[var(--bg-elevated)] text-[11px] font-semibold text-[var(--mut)]">
              <tr>
                <th className="px-4 py-3">Snapshot Title</th>
                <th className="px-4 py-3">Bundle</th>
                <th className="px-4 py-3">Unity</th>
                <th className="px-4 py-3">Assets</th>
                <th className="px-4 py-3">Visibility</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {projects.map((p) => (
                <tr key={p.id} className="hover:bg-[var(--card-hover)]">
                  <td className="px-4 py-3 font-semibold">{p.title}</td>
                  <td className="px-4 py-3 text-[var(--mut)]">{p.bundle_name || "—"}</td>
                  <td className="px-4 py-3 text-[var(--mut)]">{p.unity_version || "—"}</td>
                  <td className="font-mono-apple px-4 py-3">{p.asset_count}</td>
                  <td className="px-4 py-3">{p.is_public ? "Public" : "Private"}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => deleteProject(p.id, p.title)}
                      className="btn-surface rounded-lg p-1.5 text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {projects.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--mut)]">
                    No cloud snapshots saved yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Audit Logs */}
      {tab === "logs" && (
        <div className="overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--card)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--line)] bg-[var(--bg-elevated)] text-[11px] font-semibold text-[var(--mut)]">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Target</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {logs.map((l) => (
                <tr key={l.id} className="hover:bg-[var(--card-hover)]">
                  <td className="px-4 py-2.5 text-[var(--mut)]">
                    {new Date(l.created_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5">{l.actor_email || "system"}</td>
                  <td className="font-mono-apple px-4 py-2.5 font-semibold text-emerald-500">
                    {l.action}
                  </td>
                  <td className="px-4 py-2.5 text-[var(--mut)]">{l.target || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
