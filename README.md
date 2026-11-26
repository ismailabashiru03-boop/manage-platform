# Managed account platform (v2)

Zero-dependency Node.js app (Node 18+, no `npm install`). Two separate apps run from one process:

| App | Default address | What it is |
|---|---|---|
| Public site + client area | http://localhost:3000 and /account | Marketing site, sign-up, KYC upload, crypto/card payment, payouts |
| Admin panel (separate) | http://127.0.0.1:4000 | Own login, own cookie, optional 2FA. Not linked from the site. The public server has no admin routes at all. |

## Run locally
    ADMIN_PASSWORD="a-long-password-12+" node server.js

## Admin security (set these in production)
- `ADMIN_PASSWORD` (required, 12+ characters).
- `ADMIN_TOTP_SECRET`: turns on 2FA. Run `node server.js --totp-secret` to generate one and add it to an authenticator app.
- `ADMIN_BIND` (default 127.0.0.1): the admin port is not reachable from the internet. Reach it via SSH tunnel, VPN, or a reverse proxy.
- `ADMIN_DOMAIN` (e.g. admin.yourdomain.com): alternative for hosts with a single port. Requests for that hostname get the admin app, all others get the site. Pair with `ADMIN_IPS` (comma-separated allowed IPs).
- `KYC_KEY` and `SESSION_SECRET`: long random strings. If unset, random keys are created in DATA_DIR. Keep them safe and backed up: without `KYC_KEY` stored ID photos cannot be decrypted.

## Environment variables
`PORT`, `ADMIN_PORT`, `DATA_DIR` (mount persistent storage here), `BASE_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`, `MAIL_FROM`, `ADMIN_EMAIL`.

## KYC
1. Client uploads ID front (and back) and a selfie, enters name, date of birth, country, document type and ticks consent. Photos are resized in the browser, checked on the server, and stored encrypted (AES-256-GCM).
2. Admin opens the KYC tab, views the photos, then approves or rejects with a reason. Rejection deletes the photos and the client re-uploads. You can also delete stored documents after approval.
3. Withdrawals are blocked until KYC is approved. Every admin view and decision is written to `DATA_DIR/audit.log`.
This is manual document review. It does not detect forged documents or do liveness checks. Consider a KYC provider as you grow.

## Crypto payments
1. In Admin > Wallets add your receiving addresses, set each coin's USD rate (stablecoins: 1) and tick Enabled. USDT on TRC20, ERC20 and BEP20 are pre-listed, BTC and ETH need a rate you keep updated.
2. A client picks a coin on their account page and gets an invoice: exact amount, network, address, reference, expiry.
3. After paying, the client submits the transaction ID. Duplicate IDs are refused.
4. Admin > Crypto payments: check the transaction on the explorer link (network, address, amount, confirmations), then Confirm. The client is activated for 30 days and the ledger is updated. Unpaid invoices expire automatically. Lapsed subscriptions are flagged past due.
Payments are verified by you, not automatically on-chain.

## Transactions
Admin > Transactions is one ledger of money in and out: crypto and card payments, withdrawals (with payout transaction ID), refunds and manual entries. Filter, search, change status, add manual rows, and export CSV.

## Other features
Admin > Site/Plans/Traders (with public weekly growth)/Risk levels/FAQ edit the public site. Clients, withdrawals and refunds are managed in their tabs. Stripe card billing and Resend email are optional (see v1 notes: webhook `/api/stripe/webhook` with events checkout.session.completed, invoice.paid, invoice.payment_failed, customer.subscription.deleted).

## Deploy
Any Node 18+ host or VPS. Start command `node server.js`. Attach persistent storage for `DATA_DIR`, serve over HTTPS, and back up `DATA_DIR` (JSON files, encrypted KYC folder, keys). Docker: `docker build -t platform . && docker run -p 3000:3000 -e ADMIN_PASSWORD=... -v data:/data platform` (admin binds to 127.0.0.1 inside the container; use ADMIN_DOMAIN or `-e ADMIN_BIND=0.0.0.0 -p 127.0.0.1:4000:4000`).

## Before going live
- Have a lawyer review: KYC/AML duties, data protection (ID documents are sensitive personal data; you need a privacy policy, retention rules, and a lawful basis), crypto and money-transmission rules, financial-promotion rules for showing trader performance, and your terms and refund terms.
- Test Stripe in test mode and test a small real crypto payment end to end.
- Stripe, Resend, and on-chain wallets were not tested against live services here.
