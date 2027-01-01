import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { InboxIcon } from "@/components/icons";
import { MerchantAccessGate } from "@/components/merchant-access-gate";
import { LiveReceiptsView } from "@/components/merchant/live-receipts-view";
import { EmptyState } from "@/components/ui/empty-state";
import { resolveMerchantPageContext } from "@/lib/payments/server-page";

export const dynamic = "force-dynamic";

export default async function ReceiptsPage() {
  const context = await resolveMerchantPageContext("/receipts");

  if (context.mode === "demo") {
    return (
      <AppShell
        active="receipts"
        title="Receipts"
        description="Upload private receipts and confirm extracted details before using them in records."
      >
        <section className="panel">
          <EmptyState
            icon={InboxIcon}
            tone="neutral"
            title="Receipts require a Supabase workspace"
            description="Browser demo mode stores payment requests in localStorage only. Configure Supabase and private storage to upload, view, and confirm receipt records."
            action={
              <div className="workspace-demo-actions">
                <Link href="/workspace" className="button button-primary">
                  Open workspace setup
                </Link>
                <Link href="/" className="button button-secondary">
                  Back to demo overview
                </Link>
              </div>
            }
          />
        </section>
      </AppShell>
    );
  }

  if (context.mode !== "live") {
    return <MerchantAccessGate context={context} />;
  }

  return <LiveReceiptsView context={context} />;
}
