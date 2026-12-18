import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

const ALLOWED_ROLES = new Set(["user", "admin"]);
const ALLOWED_PLANS = new Set(["Free", "Pro", "Max", "Lifetime"]);

async function requireAdmin() {
  const { user } = await getAuthContext();
  if (!user || user.role !== "admin" || user.isBanned) {
    return null;
  }
  return user;
}

export async function POST(request: Request) {
  const actor = await requireAdmin();
  if (!actor) {
    return NextResponse.json({ error: "Admin authorization required." }, { status: 403 });
  }

  try {
    const body = await request.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const fullName = typeof body?.fullName === "string" ? body.fullName.trim() : "";
    const role = ALLOWED_ROLES.has(body?.role) ? (body.role as string) : "user";
    const plan = ALLOWED_PLANS.has(body?.plan) ? (body.plan as string) : "Max";

    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Valid email address is required." }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName || undefined },
    });

    if (error || !data.user) {
      return NextResponse.json(
        { error: error?.message ?? "Failed to create user account." },
        { status: 400 }
      );
    }

    const { data: profile, error: profErr } = await admin
      .from("profiles")
      .update({
        role,
        plan,
        full_name: fullName || null,
      })
      .eq("id", data.user.id)
      .select("id, email, full_name, role, plan, is_banned, created_at")
      .single();

    if (profErr) {
      return NextResponse.json({ error: profErr.message }, { status: 500 });
    }

    await admin.from("activity_logs").insert({
      user_id: actor.id,
      actor_email: actor.email,
      action: "admin_provision_user",
      target: `${email} (${role} / ${plan})`,
    });

    return NextResponse.json({ profile });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create user" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const actor = await requireAdmin();
  if (!actor) {
    return NextResponse.json({ error: "Admin authorization required." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const targetId = searchParams.get("id")?.trim() ?? "";
  if (!targetId) {
    return NextResponse.json({ error: "Missing user id." }, { status: 400 });
  }
  if (targetId === actor.id) {
    return NextResponse.json(
      { error: "You cannot delete your own active admin account." },
      { status: 400 }
    );
  }

  try {
    const admin = createAdminClient();
    const { data: targetProfile } = await admin
      .from("profiles")
      .select("email")
      .eq("id", targetId)
      .maybeSingle();

    const { error } = await admin.auth.admin.deleteUser(targetId);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await admin.from("activity_logs").insert({
      user_id: actor.id,
      actor_email: actor.email,
      action: "admin_delete_user",
      target: targetProfile?.email ?? targetId,
    });

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete user" },
      { status: 500 }
    );
  }
}
