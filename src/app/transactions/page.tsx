import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { BanknoteIcon } from "@/components/icons";
import { MerchantAccessGate } from "@/components/merchant-access-gate";
import { LiveTransactionsView } from "@/components/merchant/live-transactions-view";
import { EmptyState } from "@/components/ui/empty-state";
import { resolveMerchantPageContext } from "@/lib/payments/server-page";

export const dynamic = "force-dynamic";

export default async function TransactionsPage() {
  const context = await resolveMerchantPageContext("/transactions");

  if (context.mode === "demo") {
    return (
      <AppShell
        active="transactions"
        title="Transactions"
        description="View recorded income and expenses with deterministic minor-unit summaries."
      >
        <section className="panel">
          <EmptyState
            icon={BanknoteIcon}
            tone="neutral"
            title="Transactions ledger requires a Supabase workspace"
            description="Browser demo mode stores payment requests in localStorage only. Configure Supabase to persist transactions, record manual entries, and calculate SQL-backed summaries."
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

  return <LiveTransactionsView context={context} />;
}
