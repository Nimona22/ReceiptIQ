import Link from "next/link";
import { Brand } from "@/components/brand";
import {
  ArrowRightIcon,
  ListChecksIcon,
  LockIcon,
  ReceiptTextIcon,
  SendIcon,
} from "@/components/icons";
import { JourneyExperience } from "@/components/landing/journey-experience";
import { ThreeCardHero } from "@/components/landing/three-card-hero";
import { StatusBadge } from "@/components/status-badge";
import "@/app/landing.css";

const workflow = [
  {
    title: "Share a request",
    description:
      "Set the amount in ETB, add a description and choose an expiry. Send the link to your customer.",
    icon: SendIcon,
  },
  {
    title: "Collect a reference",
    description:
      "Your customer pays in their banking app, then submits a reference and an optional private receipt for review.",
    icon: ReceiptTextIcon,
  },
  {
    title: "Review and record",
    description:
      "Check your own account, then confirm or reject the submission. PostgreSQL totals the income you confirm.",
    icon: ListChecksIcon,
  },
];

export function LandingHeroPage() {
  return (
    <div className="landing-page">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <header className="landing-header">
        <div className="landing-header-inner">
          <Link className="landing-brand-link" href="/" aria-label="ReceiptIQ home">
            <Brand tone="light" size={30} />
          </Link>
          <nav className="landing-nav" aria-label="Main navigation">
            <a href="#how-it-works">How it works</a>
            <a href="#trust-boundary">Trust boundary</a>
            <a href="#receipt-journey">Receipt journey</a>
          </nav>
          <div className="landing-header-actions">
            <Link className="landing-sign-in" href="/sign-in">
              Sign in
            </Link>
            <Link className="button button-primary" href="/sign-up">
              Start workspace
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        <ThreeCardHero />

        <div className="landing-below-fold">
          <div className="landing-container">
            <section
              id="how-it-works"
              className="landing-workflow"
              aria-labelledby="workflow-title"
            >
              <div className="landing-workflow-header">
                <div>
                  <h2 id="workflow-title">How it works</h2>
                  <p className="landing-workflow-intro">
                    Share ETB payment links, review customer references and private receipts, and
                    see totals calculated from your merchant ledger.
                  </p>
                </div>
              </div>
              <ol className="landing-workflow-steps">
                {workflow.map(({ title, description, icon: Icon }, index) => (
                  <li key={title}>
                    <div className="landing-step-heading">
                      <span className="landing-step-icon">
                        <Icon size={20} />
                      </span>
                      <span className="landing-step-number">Step {index + 1}</span>
                    </div>
                    <h3>{title}</h3>
                    <p>{description}</p>
                  </li>
                ))}
              </ol>
            </section>

            <section id="trust-boundary" className="landing-trust" aria-labelledby="trust-title">
              <div className="landing-trust-copy">
                <span className="landing-trust-label">
                  <LockIcon size={18} />
                  The trust boundary
                </span>
                <h2 id="trust-title">Who confirms a payment?</h2>
                <p>
                  A screenshot, receipt or AI suggestion can help you review a submission. None can
                  prove that money arrived or mark a payment as bank-verified.
                </p>
                <p className="landing-trust-disclosure">
                  No bank or payment-provider integration is connected.
                </p>
              </div>
              <div className="landing-trust-states">
                <div className="landing-trust-state">
                  <StatusBadge status="manually_confirmed" />
                  <p>
                    You checked your account and recorded a decision. The audit trail shows who
                    confirmed the payment.
                  </p>
                </div>
                <div className="landing-trust-state">
                  <div className="landing-provider-label">
                    <StatusBadge status="verified" />
                    <span>Not connected</span>
                  </div>
                  <p>
                    Only an authenticated confirmation from an authorized payment provider can give
                    a payment this status.
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>

        <JourneyExperience />

        <section className="landing-closing-band" aria-labelledby="closing-cta-title">
          <div className="landing-container landing-closing">
            <div className="landing-closing-copy">
              <h2 id="closing-cta-title">Start your merchant ledger.</h2>
              <p>
                Create a workspace to share ETB payment requests, review submitted references, and
                keep deterministic totals in PostgreSQL.
              </p>
            </div>
            <div className="landing-closing-actions">
              <Link className="button button-primary" href="/sign-up">
                <span>Start workspace</span>
                <ArrowRightIcon size={17} />
              </Link>
              <Link className="button button-secondary" href="/sign-in">
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer-band">
        <div className="landing-footer landing-container">
          <Brand size={24} />
          <a href="#main-content">Back to top</a>
        </div>
      </footer>
    </div>
  );
}
