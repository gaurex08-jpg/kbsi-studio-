import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth";
import { TopNav } from "@/components/TopNav";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { user, settings } = await getAuthContext();
  const params = await searchParams;
  const nextPath = params.next && params.next.startsWith("/") ? params.next : "/";

  if (user && !user.isBanned) {
    redirect(user.role === "admin" && nextPath === "/" ? "/admin" : nextPath);
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <TopNav user={null} active="login" announcement={settings.announcement} />
      <main className="mx-auto flex max-w-md flex-col justify-center px-4 py-14 sm:py-20">
        <LoginForm
          allowSignups={settings.allow_signups}
          initialError={params.error}
          nextPath={nextPath}
        />
      </main>
    </div>
  );
}
