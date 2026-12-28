import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { TrendingUpIcon } from "@/components/icons";
import { MerchantAccessGate } from "@/components/merchant-access-gate";
import { LiveReportsView } from "@/components/merchant/live-reports-view";
import { EmptyState } from "@/components/ui/empty-state";
import { resolveMerchantPageContext } from "@/lib/payments/server-page";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const context = await resolveMerchantPageContext("/reports");

  if (context.mode === "demo") {
    return (
      <AppShell
        active="reports"
        title="Reports"
        description="Deterministic financial summaries calculated from persisted PostgreSQL records."
      >
        <section className="panel">
          <EmptyState
            icon={TrendingUpIcon}
            tone="neutral"
            title="Reports require a Supabase workspace"
            description="Browser demo mode stores payment requests in localStorage only. Configure Supabase to view SQL-backed income, expense, net balance, and source breakdowns grouped by currency."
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

  return <LiveReportsView context={context} />;
}
