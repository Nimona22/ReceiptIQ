import { MerchantAccessGate } from "@/components/merchant-access-gate";
import { DemoRequestsView } from "@/components/merchant/demo-requests-view";
import { LiveRequestsView } from "@/components/merchant/live-requests-view";
import { resolveMerchantPageContext } from "@/lib/payments/server-page";

export const dynamic = "force-dynamic";

export default async function RequestsPage() {
  const context = await resolveMerchantPageContext("/requests");

  if (context.mode === "demo") {
    return <DemoRequestsView />;
  }

  if (context.mode !== "live") {
    return <MerchantAccessGate context={context} />;
  }

  return <LiveRequestsView context={context} />;
}
