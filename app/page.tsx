import { getAuthContext } from "@/lib/auth";
import { KbsiStudioWorkbench } from "@/components/KbsiStudioWorkbench";
import { StudioOverviewGate } from "@/components/StudioOverviewGate";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { user, settings } = await getAuthContext();

  if (!user || user.isBanned) {
    return <StudioOverviewGate announcement={settings.announcement} />;
  }

  return (
    <KbsiStudioWorkbench
      user={{
        id: user.id,
        email: user.email,
        role: user.role,
        plan: user.plan,
      }}
      announcement={settings.announcement}
      requireLogin={settings.require_login}
      maintenanceMode={settings.maintenance_mode}
    />
  );
}
