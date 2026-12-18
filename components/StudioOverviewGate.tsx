"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Cpu,
  Edit3,
  Eye,
  FileArchive,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Lock,
  Music,
  Package,
  Puzzle,
  ShieldCheck,
  Sparkles,
  Type as TypeIcon,
  X,
} from "lucide-react";
import { TopNav } from "./TopNav";
import { ThreeAssetShowcase } from "./ThreeAssetShowcase";

interface FeatureModule {
  id: string;
  title: string;
  badge: string;
  summary: string;
  capabilities: string[];
  actionLabel: string;
}

const MODULES: FeatureModule[] = [
  {
    id: "bundle",
    title: "UnityFS & Split Bundle Engine",
    badge: "LZ4 / LZMA",
    summary:
      "Unpack and repack compressed UnityFS bundles, WebFile packages, and split .split0/.split1 archives directly in browser memory.",
    capabilities: [
      "LZ4 & LZMA block decompression and UnityFS re-compression",
      "Multi-AssetsFile workspace with PathID & FileID tracking",
      "Clean bundle save & instant download without desktop binaries",
    ],
    actionLabel: "Open Bundle File",
  },
  {
    id: "tpk",
    title: "TPK ClassData & TypeTree Inspector",
    badge: "398 Classes",
    summary:
      "Decode serialized MonoBehaviour, GameObject, Transform, and Material structures across 1,008 Unity engine revisions.",
    capabilities: [
      "Bundled 289 KB classdata.tpk with version matching",
      "Recursive TypeTree field viewer and inline value editor",
      "Full Scene Hierarchy tree for parent/child Transform inspection",
    ],
    actionLabel: "Inspect View Data",
  },
  {
    id: "texture",
    title: "Texture2D, Sprite & Livery Codec",
    badge: "BC1-BC5 / PNG",
    summary:
      "Preview, slice, extract, and replace Texture2D & Sprite assets for bus liveries and UI atlases with instant RGBA rebuilds.",
    capabilities: [
      "Supports RGBA32, DXT1/DXT5, BC4/BC5, ETC2, R16/Half/Float",
      "Automatic Sprite sheet cropping, rotation handling & PNG export",
      "Direct PNG/WebP upload replacement with vertical flip control",
    ],
    actionLabel: "Launch Texture / Sprite Plugin",
  },
  {
    id: "audio",
    title: "3D Mesh (.obj), Material, Audio & Font",
    badge: "3D / Shader / WAV",
    summary:
      "Preview Unity 3D Mesh geometry in Three.js, inspect Materials & ShaderLab code, play AudioClips, and extract TTF/OTF fonts.",
    capabilities: [
      "Interactive 3D Mesh viewer with wireframe mode & Wavefront .obj export",
      "Material color/texture slot inspector & .shader code exporter",
      "Playable WAV audio & TTF/OTF glyph previews",
    ],
    actionLabel: "Open 3D / Audio / Shader Plugin",
  },
  {
    id: "dump",
    title: "JSON / TXT Dump & Raw Binary",
    badge: "Import / Export",
    summary:
      "Export structured asset dumps as JSON or UABEA text format, patch properties externally, and re-inject cleanly.",
    capabilities: [
      "Lossless JSON & UABEA TXT TypeTree serialization",
      "Raw binary import/export and batch ZIP extraction",
      "Wildcard search & Type-filtered asset tables",
    ],
    actionLabel: "Import / Export Dump",
  },
  {
    id: "emip",
    title: "EMIP Mod Installer & Cloud Vault",
    badge: "Mod Distribution",
    summary:
      "Package asset replacements into portable .emip installer files and sync workspace snapshots securely to Supabase Cloud Vault.",
    capabilities: [
      "Build & apply .emip patches across AssetsFiles",
      "Admin-provisioned team access with activity audit logs",
      "Cloud project backup for cross-device workflows",
    ],
    actionLabel: "Build EMIP Mod Package",
  },
];

export function StudioOverviewGate({ announcement }: { announcement?: string }) {
  const [activeModuleId, setActiveModuleId] = useState<string>("bundle");
  const [cautionAction, setCautionAction] = useState<string | null>(null);

  const activeModule = MODULES.find((m) => m.id === activeModuleId) ?? MODULES[0];

  const triggerCaution = (actionName: string) => {
    setCautionAction(actionName);
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <TopNav user={null} active="studio" tpkReady={true} announcement={announcement} />

      <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        {/* Hero Gate Banner */}
        <section className="relative overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--card)] p-6 shadow-xl sm:p-8">
          <div className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-emerald-500/15 blur-3xl" />

          <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-3 py-1 text-[11px] font-semibold text-emerald-500">
                <Lock className="h-3.5 w-3.5" />
                <span>FEATURE OVERVIEW MODE · SIGN IN TO UNLOCK WORKBENCH</span>
              </div>

              <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                KBSI STUDIO <span className="text-emerald-500">MAX</span>
              </h1>
              <p className="text-sm leading-relaxed text-[var(--mut)]">
                Explore the full Unity Asset Bundle Extractor, Livery Texture2D Pipeline, TPK TypeTree Inspector, and EMIP Mod Studio below. File editing, extraction, and patching tools require an administrator-issued account.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/login"
                  className="btn-primary inline-flex min-h-11 items-center gap-2 rounded-full px-6 py-2.5 text-sm"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>Sign In with Issued Account</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>

                <button
                  type="button"
                  onClick={() => triggerCaution("Open Bundle / Load Workspace")}
                  className="btn-surface inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-5 py-2.5 text-xs"
                >
                  <FolderOpen className="h-4 w-4 text-emerald-500" />
                  <span>Try Workbench Tool (Locked)</span>
                </button>
              </div>
            </div>

            <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:w-[390px]">
              {[
                ["Unity Classes", "398 TPK"],
                ["Bundle Codecs", "LZ4 / LZMA"],
                ["Access Policy", "Admin Invite"],
              ].map(([k, v]) => (
                <div
                  key={k}
                  className="rounded-2xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3.5"
                >
                  <div className="text-[11px] text-[var(--mut)]">{k}</div>
                  <div className="mt-1 text-sm font-bold text-emerald-500">{v}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Caution Banner when user clicks a protected tool */}
        {cautionAction && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-500/50 bg-amber-500/12 px-5 py-4 shadow-lg"
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-amber-300">
                  Caution: Sign in required to use &ldquo;{cautionAction}&rdquo;
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--mut)]">
                  Overview mode is read-only so you can explore KBSI STUDIO MAX features safely. Enter the email and password given by your administrator to unlock studio tools.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="btn-primary inline-flex min-h-10 items-center gap-1.5 rounded-full px-5 py-2 text-xs"
              >
                <span>Sign In to Use</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => setCautionAction(null)}
                aria-label="Dismiss sign-in caution"
                className="btn-surface flex h-10 w-10 cursor-pointer items-center justify-center rounded-full"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Guarded Preview Toolbar (shows tools users can inspect, triggers caution on click) */}
        <section className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2 text-[11px] text-[var(--mut)]">
            <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider">
              <Cpu className="h-3.5 w-3.5 text-emerald-500" />
              Studio Tool Preview (Locked until Sign In)
            </span>
            <span className="inline-flex items-center gap-1 text-amber-400">
              <Lock className="h-3 w-3" />
              Click any tool to see access requirement
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              { label: "Open Bundle / Assets", icon: FolderOpen },
              { label: "Load Sample Bundle", icon: Sparkles },
              { label: "View Data Tree", icon: Eye },
              { label: "Edit Asset Data", icon: Edit3 },
              { label: "Texture2D Swizzle", icon: ImageIcon },
              { label: "Audio / Font Plugin", icon: Music },
              { label: "Scene Hierarchy", icon: Layers },
              { label: "Compress / Save Bundle", icon: FileArchive },
              { label: "EMIP Package Builder", icon: Package },
            ].map(({ label, icon: Icon }) => (
              <button
                key={label}
                type="button"
                onClick={() => triggerCaution(label)}
                className="btn-surface inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs text-[var(--mut)] hover:border-amber-500/40 hover:text-[var(--fg)]"
              >
                <Icon className="h-3.5 w-3.5 text-emerald-500" />
                <span>{label}</span>
                <Lock className="ml-0.5 h-3 w-3 text-amber-400/80" />
              </button>
            ))}
          </div>
        </section>

        {/* Three.js Interactive 3D Viewport */}
        <ThreeAssetShowcase />

        {/* Interactive Feature Explorer Grid */}
        <section className="grid gap-5 lg:grid-cols-12">
          <div className="grid gap-3 sm:grid-cols-2 lg:col-span-7">
            {MODULES.map((mod) => {
              const selected = mod.id === activeModuleId;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => setActiveModuleId(mod.id)}
                  className={`cursor-pointer rounded-2xl border p-4 text-left transition ${
                    selected
                      ? "border-emerald-500 bg-emerald-500/10 shadow-[0_0_24px_-8px_rgba(16,185,129,0.5)]"
                      : "border-[var(--line)] bg-[var(--card)] hover:border-[var(--line-strong)] hover:bg-[var(--card-hover)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--fg)]">{mod.title}</span>
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-500">
                      {mod.badge}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--mut)]">
                    {mod.summary}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col justify-between rounded-3xl border border-[var(--line)] bg-[var(--card)] p-6 lg:col-span-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-semibold text-emerald-500">
                  <Puzzle className="h-3.5 w-3.5" />
                  Module Specification
                </span>
                <span className="font-mono-apple text-[11px] text-[var(--mut)]">
                  {activeModule.badge}
                </span>
              </div>

              <div>
                <h2 className="text-xl font-bold tracking-tight">{activeModule.title}</h2>
                <p className="mt-2 text-xs leading-relaxed text-[var(--mut)]">
                  {activeModule.summary}
                </p>
              </div>

              <ul className="space-y-2 border-t border-[var(--line)] pt-4 text-xs">
                {activeModule.capabilities.map((cap) => (
                  <li key={cap} className="flex items-start gap-2 text-[var(--fg)]">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                    <span>{cap}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-4">
              <button
                type="button"
                onClick={() => triggerCaution(activeModule.actionLabel)}
                className="btn-surface inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs"
              >
                <Lock className="h-3.5 w-3.5 text-amber-400" />
                <span>{activeModule.actionLabel}</span>
              </button>
              <Link
                href="/login"
                className="btn-primary inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 py-2 text-xs"
              >
                <TypeIcon className="h-3.5 w-3.5" />
                <span>Sign In to Access</span>
              </Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
