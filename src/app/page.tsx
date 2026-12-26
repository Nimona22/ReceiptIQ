const features = [
  { title: "Payment records", description: "Create payment requests and track submitted references without mistaking screenshots for settlement proof." },
  { title: "Receipt management", description: "Keep receipt records organized, with optional OCR suggestions and human correction." },
  { title: "Transactions", description: "Maintain searchable income and expense records with clear status and provenance." },
  { title: "Financial summaries", description: "Calculate totals from database records. AI can explain results but never invent them." },
];

export default function Home() {
  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: "72px 24px" }}>
      <p style={{ color: "#0f766e", fontWeight: 700, letterSpacing: 2 }}>RECEIPTIQ</p>
      <h1 style={{ fontSize: "clamp(2.5rem, 7vw, 5rem)", lineHeight: 1.02, margin: "16px 0" }}>
        Verify. Organize. Understand.
      </h1>
      <p style={{ maxWidth: 650, color: "#475569", fontSize: 18, lineHeight: 1.7 }}>
        A simpler way for campus merchants and students to manage payment records and receipts.
      </p>
      <div style={{ display: "inline-block", marginTop: 16, padding: "9px 13px", borderRadius: 999, background: "#fef3c7", color: "#92400e", fontSize: 13 }}>
        MVP foundation — payment-provider verification is not connected yet
      </div>
      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 16, marginTop: 56 }}>
        {features.map((feature) => (
          <article key={feature.title} style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 16, padding: 22 }}>
            <h2 style={{ fontSize: 19, marginTop: 0 }}>{feature.title}</h2>
            <p style={{ color: "#64748b", lineHeight: 1.6, marginBottom: 0 }}>{feature.description}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
