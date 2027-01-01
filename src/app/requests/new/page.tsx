import { MerchantAccessGate } from "@/components/merchant-access-gate";
import { DemoNewRequestView } from "@/components/merchant/demo-new-request-view";
import { LiveNewRequestView } from "@/components/merchant/live-new-request-view";
import { resolveMerchantPageContext } from "@/lib/payments/server-page";

export const dynamic = "force-dynamic";

export default async function NewRequestPage() {
  const context = await resolveMerchantPageContext("/requests/new");

  if (context.mode === "demo") {
    return <DemoNewRequestView />;
  }

  if (context.mode !== "live") {
    return <MerchantAccessGate context={context} />;
  }

  return <LiveNewRequestView context={context} />;
}
