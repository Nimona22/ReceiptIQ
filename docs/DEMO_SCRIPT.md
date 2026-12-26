# Demo Script — Campus Merchant Prototype

## Scope disclosure
This is a browser-local prototype. It does not use authentication, Supabase persistence, or a bank/payment-provider integration. Use fictional data only. A manually confirmed record means the merchant claims to have checked the payment outside ReceiptIQ; it is not bank-verified.

## Before the demo
1. Run `npm install` and `npm run dev`.
2. Open `http://localhost:3000` in a modern browser.
3. The app loads sample merchant data from localStorage. Use the same browser profile for both merchant and customer tabs.

## Demonstration sequence
1. Show the Overview dashboard and explain the three numbers: recorded income, submissions awaiting review, and open requests.
2. Open **Payment requests** and create a new request with a fictional description and ETB amount.
3. Copy the share link. Open it in a new tab in the same browser profile.
4. On the customer page, enter a fictional customer name, provider, reference and matching amount. Do not use an actual bank reference.
5. Submit the reference. Explain that the record is pending merchant review, not verified.
6. Return to the merchant tab and open **Review queue**.
7. Review the amount and reference. For the demo, manually confirm only after explaining that a real merchant would check their banking app independently.
8. Return to Overview and show the recorded income total update.
9. Optionally reject another submission with a reason to demonstrate the alternative state.
10. Use **Reset demo data** on Overview to restore the sample scenario.

## Honest demo language
Say: "This prototype demonstrates payment-request creation, reference submission, merchant review and financial record-keeping. It stores data in this browser only. Automatic bank verification requires an authorized provider integration and is not connected in this prototype."

Do not say that ReceiptIQ independently confirms a bank transfer based on a screenshot or transaction reference.
