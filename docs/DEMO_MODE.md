# Browser Demo Mode

The current merchant MVP stores sample and newly created records in the browser's localStorage under `receiptiq-demo-v1`.

## What works
- Create a payment request.
- Share/open its public demo URL in the same browser profile.
- Submit a customer transaction reference.
- Detect duplicate references in the local demo store.
- Review, manually confirm, or reject a submission.
- Record a demo income transaction after a manual confirmation.
- View dashboard totals and request history.

## What does not work
- Data is not shared between different browsers/devices/users.
- Data is not stored in Supabase.
- There is no authentication or multi-tenant access control.
- There is no real bank/payment-provider integration.
- No payment is automatically verified.
- Clearing browser storage resets/removes demo data.
- Do not enter real personal or financial information.

## Demo instructions
1. Open the app in one browser.
2. Create a request from the merchant dashboard.
3. Copy the link from Payment requests and open it in another tab in the same browser profile.
4. Submit a fictional transaction reference.
5. Return to the merchant tab and open Review queue.
6. Manually confirm or reject the submission.
7. Show the dashboard total update after manual confirmation.

The interface labels manual confirmation distinctly from provider verification. This is intentional and must remain so until a trusted payment integration is implemented.
