import { redirect } from "next/navigation";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { getAuthContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TopNav } from "@/components/TopNav";
import { AdminPortalClient } from "@/components/AdminPortalClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const { user, settings } = await getAuthContext();

  if (!user) {
    redirect("/login?next=/admin");
  }

  if (user.role !== "admin" || user.isBanned) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
        <TopNav
          user={{ id: user.id, email: user.email, role: user.role, plan: user.plan }}
          active="admin"
          announcement={settings.announcement}
        />
        <main className="mx-auto max-w-md px-6 py-24 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-red-500">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold">Admin Access Required</h1>
          <p className="mt-2 text-xs leading-relaxed text-[var(--mut)]">
            Signed in as <strong className="text-[var(--fg)]">{user.email}</strong> (role:{" "}
            <span className="font-mono-apple">{user.role}</span>). Only administrator accounts may access the Admin Portal.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/" className="btn-primary rounded-full px-5 py-2 text-xs">
              Back to Workbench
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const supabase = await createClient();
  const [profilesRes, keysRes, projectsRes, logsRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, email, full_name, role, plan, is_banned, created_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("license_keys")
      .select("id, code, plan, max_uses, uses_count, is_active, expires_at, assigned_email, notes, created_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("saved_projects")
      .select("id, user_id, title, bundle_name, unity_version, asset_count, is_public, created_at")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("activity_logs")
      .select("id, actor_email, action, target, created_at")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <TopNav
        user={{ id: user.id, email: user.email, role: user.role, plan: user.plan }}
        active="admin"
        announcement={settings.announcement}
      />
      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        <AdminPortalClient
          currentAdminId={user.id}
          currentAdminEmail={user.email}
          initialProfiles={profilesRes.data ?? []}
          initialKeys={keysRes.data ?? []}
          initialProjects={projectsRes.data ?? []}
          initialLogs={logsRes.data ?? []}
          initialSettings={settings}
        />
      </main>
    </div>
  );
}
