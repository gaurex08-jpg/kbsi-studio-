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
  KeyRound,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export function LoginForm({
  needsAdminBootstrap,
  initialError,
  nextPath,
}: {
  needsAdminBootstrap: boolean;
  initialError?: string;
  nextPath: string;
}) {
  const router = useRouter();
  const [bootstrapMode, setBootstrapMode] = useState(false);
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

      if (bootstrapMode && needsAdminBootstrap) {
        const res = await fetch("/api/admin/bootstrap", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: email.trim(),
            password,
            fullName: fullName.trim() || "Studio Administrator",
          }),
        });
        const payload = await res.json();
        if (!res.ok) {
          throw new Error(payload.error || "Administrator initialization failed.");
        }
        setInfo("Owner admin account initialized. Signing in…");
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;

      if (data.user) {
        const { data: prof } = await supabase
          .from("profiles")
          .select("role, is_banned")
          .eq("id", data.user.id)
          .maybeSingle();

        if (!prof) {
          await supabase.auth.signOut();
          throw new Error(
            "This Supabase account is not enrolled in KBSI STUDIO MAX. Ask your MAX administrator to grant access."
          );
        }
        if (prof.is_banned) {
          await supabase.auth.signOut();
          throw new Error("Your KBSI STUDIO MAX account is suspended.");
        }

        await supabase.from("activity_logs").insert({
          user_id: data.user.id,
          actor_email: data.user.email ?? email.trim(),
          action: "portal_login",
          target: "login_portal",
        });

        if (prof.role === "admin" && nextPath === "/") {
          router.push("/admin");
        } else {
          router.push(nextPath);
        }
        router.refresh();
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
          {bootstrapMode ? (
            <KeyRound className="h-6 w-6" />
          ) : (
            <ShieldCheck className="h-6 w-6" />
          )}
        </div>
        <h1 className="text-2xl font-bold tracking-tight">
          {bootstrapMode ? "Initialize Studio Admin" : "Sign In to KBSI STUDIO MAX"}
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--mut)]">
          {bootstrapMode
            ? "First-time deployment setup: register the master administrator account."
            : "Invite-only studio access. Enter the email and password issued by your administrator to unlock your account."}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {bootstrapMode && needsAdminBootstrap && (
          <div>
            <label htmlFor="login-fullname" className="mb-1.5 block font-medium text-[var(--mut)]">
              Administrator Name
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--mut)]" />
              <input
                id="login-fullname"
                type="text"
                placeholder="Studio Owner"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] py-2.5 pr-3.5 pl-10 text-sm text-[var(--fg)] outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        )}

        <div>
          <label htmlFor="login-email" className="mb-1.5 block font-medium text-[var(--mut)]">
            Email Address
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--mut)]" />
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              placeholder="operator@kbsistudio.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] py-2.5 pr-3.5 pl-10 text-sm text-[var(--fg)] outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div>
          <label htmlFor="login-password" className="mb-1.5 block font-medium text-[var(--mut)]">
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--mut)]" />
            <input
              id="login-password"
              type={showPw ? "text" : "password"}
              required
              minLength={6}
              autoComplete={bootstrapMode ? "new-password" : "current-password"}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] py-2.5 pr-11 pl-10 text-sm text-[var(--fg)] outline-none focus:border-emerald-500"
            />
            <button
              type="button"
              onClick={() => setShowPw(!showPw)}
              className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[var(--mut)] hover:text-[var(--fg)]"
              aria-label={showPw ? "Hide password" : "Show password"}
            >
              {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {!bootstrapMode && (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-[11px] leading-relaxed text-[var(--mut)]">
            Public registration is disabled. Need access? Ask an administrator to provision your email and password in the{" "}
            <strong className="text-[var(--fg)]">Admin Portal</strong>.
          </div>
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
          className="btn-primary flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl py-3 text-sm"
        >
          <span>
            {busy
              ? "Verifying credentials…"
              : bootstrapMode
                ? "Initialize Admin & Sign In"
                : "Unlock Studio Account"}
          </span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </form>

      {needsAdminBootstrap && (
        <div className="mt-4 rounded-xl border border-emerald-500/25 bg-emerald-500/8 p-3 text-center text-[11px]">
          <button
            type="button"
            onClick={() => {
              setBootstrapMode(!bootstrapMode);
              setErr("");
              setInfo("");
            }}
            className="cursor-pointer font-semibold text-emerald-500 underline-offset-4 hover:underline"
          >
            {bootstrapMode
              ? "Back to Standard Sign In"
              : "First-Time Deployment? Initialize Master Admin Account"}
          </button>
        </div>
      )}

      <div className="mt-5 text-center">
        <Link
          href="/"
          className="text-xs text-[var(--mut)] underline-offset-4 hover:text-[var(--fg)] hover:underline"
        >
          Explore Studio Overview
        </Link>
      </div>
    </div>
  );
}
