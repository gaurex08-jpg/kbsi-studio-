import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg)] px-6 text-center text-[var(--fg)]">
      <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-500">
        404 · Not Found
      </span>
      <h1 className="mt-3 text-2xl font-bold tracking-tight">Page Not Found</h1>
      <p className="mt-2 max-w-sm text-xs text-[var(--mut)]">
        The requested route does not exist in KBSI STUDIO MAX.
      </p>
      <Link href="/" className="btn-primary mt-6 rounded-full px-5 py-2 text-xs">
        Return to Studio Overview
      </Link>
    </div>
  );
}
