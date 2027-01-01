import { LandingHeroPage } from "@/components/landing/landing-hero-page";
import { MerchantAccessGate } from "@/components/merchant-access-gate";
import { DemoDashboardView } from "@/components/merchant/demo-dashboard-view";
import { LiveDashboardView } from "@/components/merchant/live-dashboard-view";
import { resolveMerchantPageContext } from "@/lib/payments/server-page";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const context = await resolveMerchantPageContext("/");

  if (context.mode === "demo") {
    return <DemoDashboardView />;
  }

  if (context.mode === "unauthenticated") {
    return <LandingHeroPage />;
  }

  if (context.mode !== "live") {
    return <MerchantAccessGate context={context} />;
  }

  return <LiveDashboardView context={context} />;
}
