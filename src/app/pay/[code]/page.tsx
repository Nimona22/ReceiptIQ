import { DemoPaymentView } from "@/components/pay/demo-payment-view";
import { LivePaymentView } from "@/components/pay/live-payment-view";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ code: string }>;
};

export default async function CustomerPaymentPage({ params }: PageProps) {
  const { code } = await params;

  if (!isSupabaseConfigured()) {
    return <DemoPaymentView code={code} />;
  }

  return <LivePaymentView code={code} />;
}
