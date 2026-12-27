import { MerchantAccessGate } from "@/components/merchant-access-gate";
import { DemoReviewView } from "@/components/merchant/demo-review-view";
import { LiveReviewView } from "@/components/merchant/live-review-view";
import { resolveMerchantPageContext } from "@/lib/payments/server-page";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const context = await resolveMerchantPageContext("/review");

  if (context.mode === "demo") {
    return <DemoReviewView />;
  }

  if (context.mode !== "live") {
    return <MerchantAccessGate context={context} />;
  }

  return <LiveReviewView context={context} />;
}
