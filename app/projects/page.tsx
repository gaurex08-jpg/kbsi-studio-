import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TopNav } from "@/components/TopNav";
import { ProjectsVaultClient } from "@/components/ProjectsVaultClient";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const { user, settings } = await getAuthContext();
  if (!user || user.isBanned) {
    redirect("/login?next=/projects");
  }

  const supabase = await createClient();
  const { data: projects } = await supabase
    .from("saved_projects")
    .select("id, user_id, title, bundle_name, unity_version, asset_count, manifest, is_public, created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <TopNav
        user={{ id: user.id, email: user.email, role: user.role, plan: user.plan }}
        active="projects"
        announcement={settings.announcement}
      />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <ProjectsVaultClient
          userId={user.id}
          initialProjects={projects ?? []}
        />
      </main>
    </div>
  );
}
