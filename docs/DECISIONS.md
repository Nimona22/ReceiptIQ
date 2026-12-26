# Architecture Decision Records

## ADR-001: AI is optional and non-authoritative
**Decision:** AI may assist with extraction, categorization and explanations. Deterministic code, database constraints and authorized providers remain authoritative.

**Reason:** Free API quotas and model availability are not dependable enough for core transaction correctness. AI can hallucinate and must not verify settlement.

## ADR-002: Managed database for MVP
**Decision:** Use Supabase PostgreSQL/Auth/Storage rather than self-hosting PostgreSQL.

**Reason:** Reduces operations burden for a university MVP. Free-tier pausing/quotas are accepted for a demo, not assumed adequate for production.

## ADR-003: Browser OCR first
**Decision:** Evaluate Tesseract.js in-browser before operating a dedicated OCR server.

**Reason:** Avoids a separate always-on OCR service. OCR remains optional and manual correction is always available.

## ADR-004: Payment evidence is not payment verification
**Decision:** Screenshots and customer-entered references remain pending review. Provider verification requires an authorized integration and authenticated provider confirmation. Manual confirmation has a separate status.

**Reason:** Prevents the product from making a false financial claim.

## ADR-005: Request-driven hosting
**Decision:** Use Vercel functions and managed Supabase for the initial deployment.

**Reason:** Avoids maintaining an always-on custom backend. Free-tier limits and cold starts must be documented and tested.

## ADR-006: Provider-independent AI adapter
**Decision:** Hide AI provider details behind a server-side adapter with timeouts, schema validation and a no-AI fallback.

**Reason:** Allows switching between Ollama, OpenRouter or another provider without changing domain logic.
