import { getAuthContext } from "@/lib/auth";
import { KbsiStudioWorkbench } from "@/components/KbsiStudioWorkbench";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { user, settings } = await getAuthContext();

  return (
    <KbsiStudioWorkbench
      user={
        user
          ? {
              id: user.id,
              email: user.email,
              role: user.role,
              plan: user.plan,
            }
          : null
      }
      announcement={settings.announcement}
      requireLogin={settings.require_login}
      maintenanceMode={settings.maintenance_mode}
    />
  );
}
