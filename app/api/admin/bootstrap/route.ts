import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * One-time bootstrap endpoint for initializing the very first administrator
 * when zero user accounts exist in the database.
 */
export async function POST(request: Request) {
  try {
    const admin = createAdminClient();
    const { count, error: countErr } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true });

    if (countErr) {
      return NextResponse.json({ error: countErr.message }, { status: 500 });
    }
    if ((count ?? 0) > 0) {
      return NextResponse.json(
        { error: "Administrator already exists. Public signup is disabled." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const fullName =
      typeof body?.fullName === "string" ? body.fullName.trim() : "Studio Administrator";

    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters." },
        { status: 400 }
      );
    }

    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

    if (error || !data.user) {
      return NextResponse.json(
        { error: error?.message ?? "Failed to initialize admin user." },
        { status: 400 }
      );
    }

    const { error: profErr } = await admin
      .from("profiles")
      .upsert(
        { id: data.user.id, email, role: "admin", plan: "Max", full_name: fullName },
        { onConflict: "id" }
      );
    if (profErr) {
      return NextResponse.json({ error: profErr.message }, { status: 500 });
    }

    await admin.from("activity_logs").insert({
      user_id: data.user.id,
      actor_email: email,
      action: "bootstrap_admin",
      target: email,
    });

    return NextResponse.json({ ok: true, email });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Bootstrap failed" },
      { status: 500 }
    );
  }
}
