"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ShieldCheck,
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export function LoginForm({
  allowSignups,
  initialError,
  nextPath,
}: {
  allowSignups: boolean;
  initialError?: string;
  nextPath: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(initialError || "");
  const [info, setInfo] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setInfo("");
    setBusy(true);

    try {
      const supabase = createClient();

      if (tab === "signin") {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;

        if (data.user) {
          await supabase.from("activity_logs").insert({
            user_id: data.user.id,
            actor_email: data.user.email ?? email.trim(),
            action: "portal_login",
            target: "login_portal",
          });

          const { data: prof } = await supabase
            .from("profiles")
            .select("role")
            .eq("id", data.user.id)
            .maybeSingle();

          if (prof?.role === "admin" && nextPath === "/") {
            router.push("/admin");
          } else {
            router.push(nextPath);
          }
          router.refresh();
        }
      } else {
        if (!allowSignups) {
          throw new Error("New registrations are disabled by the administrator.");
        }
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: fullName.trim() },
            emailRedirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent(nextPath)}`,
          },
        });
        if (error) throw error;

        if (data.session && data.user) {
          const { data: prof } = await supabase
            .from("profiles")
            .select("role")
            .eq("id", data.user.id)
            .maybeSingle();

          router.push(prof?.role === "admin" ? "/admin" : nextPath);
          router.refresh();
        } else {
          setInfo(
            "Account created! Check your email for the confirmation link to complete sign-in."
          );
        }
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--card)] p-6 shadow-2xl sm:p-8">
      <div className="pointer-events-none absolute -top-20 -right-20 h-44 w-44 rounded-full bg-emerald-500/15 blur-3xl" />

      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-500 ring-1 ring-emerald-500/30">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight">
          KBSI STUDIO <span className="text-emerald-500">MAX</span> Portal
        </h1>
        <p className="mt-1.5 text-xs text-[var(--mut)]">
          Sign in to access Cloud Vault &amp; Admin Management
        </p>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--line)] bg-[var(--bg-elevated)] p-1">
        <button
          type="button"
          onClick={() => {
            setTab("signin");
            setErr("");
            setInfo("");
          }}
          className={`rounded-xl py-2 text-xs font-semibold transition ${
            tab === "signin"
              ? "bg-emerald-500 text-[#03150c] shadow"
              : "text-[var(--mut)] hover:text-[var(--fg)]"
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          disabled={!allowSignups}
          onClick={() => {
            setTab("signup");
            setErr("");
            setInfo("");
          }}
          className={`rounded-xl py-2 text-xs font-semibold transition disabled:opacity-40 ${
            tab === "signup"
              ? "bg-emerald-500 text-[#03150c] shadow"
              : "text-[var(--mut)] hover:text-[var(--fg)]"
          }`}
        >
          Create Account
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
        {tab === "signup" && (
          <div>
            <label className="mb-1.5 block font-medium text-[var(--mut)]">
              Full Name
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--mut)]" />
              <input
                type="text"
                placeholder="Your name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] py-2.5 pr-3.5 pl-10 text-sm text-[var(--fg)] outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        )}

        <div>
          <label className="mb-1.5 block font-medium text-[var(--mut)]">
            Email Address
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--mut)]" />
            <input
              type="email"
              required
              placeholder="admin@kbsistudio.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] py-2.5 pr-3.5 pl-10 text-sm text-[var(--fg)] outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block font-medium text-[var(--mut)]">
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--mut)]" />
            <input
              type={showPw ? "text" : "password"}
              required
              minLength={6}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] py-2.5 pr-10 pl-10 text-sm text-[var(--fg)] outline-none focus:border-emerald-500"
            />
            <button
              type="button"
              onClick={() => setShowPw(!showPw)}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-[var(--mut)] hover:text-[var(--fg)]"
              aria-label="Toggle password visibility"
            >
              {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {tab === "signup" && (
          <p className="rounded-xl border border-emerald-500/20 bg-emerald-500/8 px-3 py-2 text-[11px] text-emerald-500">
            First-time setup: the very first account created on this deployment is automatically granted <strong>Admin</strong> privileges.
          </p>
        )}

        {err && (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{err}</span>
          </div>
        )}

        {info && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-400">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{info}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm"
        >
          <span>
            {busy
              ? "Please wait…"
              : tab === "signin"
                ? "Sign In to Portal"
                : "Create Account"}
          </span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </form>

      <div className="mt-5 text-center">
        <Link
          href="/"
          className="text-xs text-[var(--mut)] underline-offset-4 hover:text-[var(--fg)] hover:underline"
        >
          Return to KBSI STUDIO MAX Workbench
        </Link>
      </div>
    </div>
  );
}
