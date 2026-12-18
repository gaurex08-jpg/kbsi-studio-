import { createClient } from "@/lib/supabase/server";

export interface AuthContextUser {
  id: string;
  email: string;
  fullName: string;
  role: "user" | "admin";
  plan: string;
  isBanned: boolean;
}

export interface StudioSettings {
  site_name: string;
  announcement: string;
  require_login: boolean;
  maintenance_mode: boolean;
  allow_signups: boolean;
  max_bundle_mb: number;
}

export async function getAuthContext(): Promise<{
  user: AuthContextUser | null;
  settings: StudioSettings;
}> {
  const supabase = await createClient();

  const [claimsRes, settingsRes] = await Promise.all([
    supabase.auth.getClaims(),
    supabase
      .from("studio_settings")
      .select(
        "site_name, announcement, require_login, maintenance_mode, allow_signups, max_bundle_mb"
      )
      .eq("id", 1)
      .maybeSingle(),
  ]);

  const settings: StudioSettings = settingsRes.data ?? {
    site_name: "KBSI STUDIO MAX",
    announcement: "",
    require_login: false,
    maintenance_mode: false,
    allow_signups: true,
    max_bundle_mb: 512,
  };

  const claims = claimsRes.data?.claims;
  if (!claims?.sub) {
    return { user: null, settings };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name, role, plan, is_banned")
    .eq("id", claims.sub)
    .maybeSingle();

  if (!profile) {
    return {
      user: {
        id: claims.sub,
        email: String(claims.email ?? ""),
        fullName: "",
        role: "user",
        plan: "Max",
        isBanned: false,
      },
      settings,
    };
  }

  return {
    user: {
      id: profile.id,
      email: profile.email,
      fullName: profile.full_name ?? "",
      role: profile.role === "admin" ? "admin" : "user",
      plan: profile.plan ?? "Max",
      isBanned: Boolean(profile.is_banned),
    },
    settings,
  };
}
