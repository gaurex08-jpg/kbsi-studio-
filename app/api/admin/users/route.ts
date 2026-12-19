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

async function findAuthUserIdByEmail(
  admin: ReturnType<typeof createAdminClient>,
  email: string
): Promise<string | null> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 500 });
    if (error || !data.users.length) break;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit.id;
    if (data.users.length < 500) break;
  }
  return null;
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

    const admin = createAdminClient();
    let userId = await findAuthUserIdByEmail(admin, email);
    let linkedExistingAuth = false;

    if (userId) {
      // Preserve shared Supabase Auth password so other apps (e.g. KBSI ULTRA) are unaffected.
      linkedExistingAuth = true;
    } else {
      if (password.length < 6) {
        return NextResponse.json(
          { error: "Password must be at least 6 characters for new accounts." },
          { status: 400 }
        );
      }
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
      userId = data.user.id;
    }

    const { data: profile, error: profErr } = await admin
      .from("profiles")
      .upsert(
        {
          id: userId,
          email,
          role,
          plan,
          full_name: fullName || null,
          is_banned: false,
        },
        { onConflict: "id" }
      )
      .select("id, email, full_name, role, plan, is_banned, created_at")
      .single();

    if (profErr) {
      return NextResponse.json({ error: profErr.message }, { status: 500 });
    }

    await admin.from("activity_logs").insert({
      user_id: actor.id,
      actor_email: actor.email,
      action: linkedExistingAuth ? "admin_link_existing_user" : "admin_provision_user",
      target: `${email} (${role} / ${plan})`,
    });

    return NextResponse.json({ profile, linkedExistingAuth });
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

    const { error: delProfErr } = await admin
      .from("profiles")
      .delete()
      .eq("id", targetId);
    if (delProfErr) {
      return NextResponse.json({ error: delProfErr.message }, { status: 400 });
    }

    // Only delete from shared auth.users if the user is not active in KBSI ULTRA.
    const { data: ultraProfile } = await admin
      .from("ultra_profiles")
      .select("id")
      .eq("id", targetId)
      .maybeSingle();

    let authDeleted = false;
    if (!ultraProfile) {
      const { error } = await admin.auth.admin.deleteUser(targetId);
      if (!error) authDeleted = true;
    }

    await admin.from("activity_logs").insert({
      user_id: actor.id,
      actor_email: actor.email,
      action: "admin_delete_user",
      target: `${targetProfile?.email ?? targetId} (${authDeleted ? "auth+max" : "max-only"})`,
    });

    return NextResponse.json({ ok: true, authDeleted });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete user" },
      { status: 500 }
    );
  }
}
