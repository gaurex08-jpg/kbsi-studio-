"use client";

import { useState } from "react";
import { FolderKanban, Globe, Lock, Trash2, Eye, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export interface SavedProjectRow {
  id: number;
  user_id: string;
  title: string;
  bundle_name: string | null;
  unity_version: string | null;
  asset_count: number;
  manifest: Record<string, unknown>;
  is_public: boolean;
  created_at: string;
}

export function ProjectsVaultClient({
  userId,
  initialProjects,
}: {
  userId: string;
  initialProjects: SavedProjectRow[];
}) {
  const [projects, setProjects] = useState<SavedProjectRow[]>(initialProjects);
  const [inspect, setInspect] = useState<SavedProjectRow | null>(null);

  const togglePublic = async (proj: SavedProjectRow) => {
    const supabase = createClient();
    const { error } = await supabase
      .from("saved_projects")
      .update({ is_public: !proj.is_public })
      .eq("id", proj.id);
    if (!error) {
      setProjects((prev) =>
        prev.map((p) => (p.id === proj.id ? { ...p, is_public: !p.is_public } : p))
      );
    }
  };

  const removeProject = async (id: number) => {
    const supabase = createClient();
    const { error } = await supabase.from("saved_projects").delete().eq("id", id);
    if (!error) {
      setProjects((prev) => prev.filter((p) => p.id !== id));
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight">
          <FolderKanban className="h-6 w-6 text-emerald-500" />
          Cloud Vault &amp; Snapshots
        </h1>
        <p className="mt-1 text-xs text-[var(--mut)]">
          Saved bundle manifests and community mod snapshots synced with Supabase.
        </p>
      </div>

      {projects.length === 0 ? (
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-10 text-center text-xs text-[var(--mut)]">
          No snapshots saved yet. Open a Unity bundle in the Workbench and click{" "}
          <span className="font-semibold text-emerald-500">Save Cloud Snapshot</span>.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => {
            const isMine = p.user_id === userId;
            return (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold">{p.title}</h3>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        p.is_public
                          ? "bg-emerald-500/15 text-emerald-500"
                          : "bg-[var(--bg-elevated)] text-[var(--mut)]"
                      }`}
                    >
                      {p.is_public ? <Globe className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                      {p.is_public ? "Public" : "Private"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--mut)]">
                    {p.bundle_name || "Assets Workspace"} · {p.unity_version || "Unity"}
                  </p>
                  <p className="mt-2 font-mono-apple text-[11px] text-emerald-500">
                    {p.asset_count} assets
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[var(--line)] pt-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setInspect(p)}
                    className="btn-surface flex items-center gap-1 rounded-lg px-2.5 py-1.5"
                  >
                    <Eye className="h-3.5 w-3.5 text-emerald-500" />
                    Manifest
                  </button>
                  {isMine && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => togglePublic(p)}
                        className="btn-surface rounded-lg px-2.5 py-1.5 text-[11px]"
                      >
                        {p.is_public ? "Make Private" : "Share"}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeProject(p.id)}
                        className="btn-surface rounded-lg p-1.5 text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {inspect && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-[var(--line-strong)] bg-[var(--card)] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">{inspect.title} — Manifest</h3>
              <button
                type="button"
                onClick={() => setInspect(null)}
                className="btn-surface flex h-7 w-7 items-center justify-center rounded-full"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <pre className="font-mono-apple max-h-[60vh] overflow-auto rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3 text-xs">
              {JSON.stringify(inspect.manifest, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
