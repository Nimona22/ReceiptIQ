# Demo Script (Submission)

## Scenario
A student buys an item at a campus shop. The merchant creates a payment request. The student pays through their existing mobile-banking app and submits a transaction reference. ReceiptIQ records the evidence and shows it as pending review. The merchant reviews the record and can mark it manually confirmed or rejected, with a reason.

## Demonstration sequence
1. Sign in as a demo merchant.
2. Create a payment request with a fictional ETB amount and description.
3. Open the customer-facing request page.
4. Submit a clearly fictional transaction reference and optional sample evidence.
5. Show that the submission is pending review, not verified.
6. Sign in as merchant and review the submission.
7. Manually confirm it; show the distinct manually-confirmed label.
8. Open the transaction list and summary to show persisted records and deterministic totals.
9. If OCR/AI is demonstrated, use synthetic/redacted receipts and show extracted fields as suggestions requiring confirmation.

## Honest demo language
Say: "This prototype records payment evidence and supports merchant review. Automatic bank verification requires an authorized provider integration and is not connected in this demo."

Do not say that ReceiptIQ independently confirms a bank transfer based on a screenshot.
