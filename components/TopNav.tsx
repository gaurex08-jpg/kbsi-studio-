"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Cpu,
  Moon,
  Sun,
  ShieldCheck,
  LogIn,
  LogOut,
  FolderKanban,
  Sparkles,
} from "lucide-react";

export interface NavUser {
  id: string;
  email: string;
  role: "user" | "admin";
  plan?: string;
}

export function TopNav({
  user,
  active = "studio",
  tpkReady,
  announcement,
}: {
  user?: NavUser | null;
  active?: "studio" | "projects" | "admin" | "login";
  tpkReady?: boolean;
  announcement?: string;
}) {
  const [dark, setDark] = useState(true);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("kbsi-theme", next ? "dark" : "light");
    } catch {}
  };

  return (
    <>
      {announcement && announcement.trim() !== "" && (
        <div className="border-b border-emerald-500/25 bg-emerald-500/10 px-4 py-1.5 text-center text-xs font-medium text-emerald-600 dark:text-emerald-300">
          <Sparkles className="mr-1.5 inline h-3.5 w-3.5" />
          {announcement}
        </div>
      )}
      <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--bg)]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="group flex items-center gap-2.5 transition-opacity hover:opacity-90"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500 text-[#03150c] shadow-[0_0_20px_-4px_rgba(16,185,129,0.7)]">
                <Cpu className="h-4.5 w-4.5 stroke-[2.3]" />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[15px] font-bold tracking-tight text-[var(--fg)]">
                  KBSI STUDIO
                </span>
                <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-emerald-600 ring-1 ring-emerald-500/30 dark:text-emerald-400">
                  MAX
                </span>
              </div>
            </Link>

            {tpkReady !== undefined && (
              <span
                className={`hidden items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium sm:inline-flex ${
                  tpkReady
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    tpkReady ? "bg-emerald-500" : "animate-pulse bg-amber-500"
                  }`}
                />
                {tpkReady ? "TPK 398 Classes Ready" : "Loading ClassDB…"}
              </span>
            )}
          </div>

          <nav className="flex items-center gap-1.5 sm:gap-2">
            <Link
              href="/"
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                active === "studio"
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                  : "text-[var(--mut)] hover:bg-[var(--card-hover)] hover:text-[var(--fg)]"
              }`}
            >
              {user ? "Workbench" : "Overview"}
            </Link>

            {user && (
              <Link
                href="/projects"
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active === "projects"
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : "text-[var(--mut)] hover:bg-[var(--card-hover)] hover:text-[var(--fg)]"
                }`}
              >
                <FolderKanban className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Cloud Vault</span>
              </Link>
            )}

            {user?.role === "admin" && (
              <Link
                href="/admin"
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active === "admin"
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : "text-[var(--mut)] hover:bg-[var(--card-hover)] hover:text-[var(--fg)]"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Admin</span>
              </Link>
            )}

            <button
              onClick={toggleTheme}
              title={dark ? "Switch to White Mode" : "Switch to Black Mode"}
              className="btn-surface flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs"
              aria-label="Toggle dark or light theme"
            >
              {dark ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="hidden md:inline">White</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="hidden md:inline">Black</span>
                </>
              )}
            </button>

            {user ? (
              <div className="flex items-center gap-2 pl-1">
                <span className="hidden rounded-full border border-[var(--line)] bg-[var(--card)] px-2.5 py-1 text-[11px] font-medium text-[var(--mut)] lg:inline-block">
                  {user.email}
                </span>
                <form action="/auth/signout" method="post">
                  <button
                    type="submit"
                    className="btn-surface flex h-8 items-center gap-1.5 rounded-full px-3 text-xs text-[var(--mut)] hover:text-[var(--fg)]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Sign Out</span>
                  </button>
                </form>
              </div>
            ) : (
              <Link
                href="/login"
                className="btn-primary flex h-9 items-center gap-1.5 rounded-full px-4 text-xs"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </Link>
            )}
          </nav>
        </div>
      </header>
    </>
  );
}
