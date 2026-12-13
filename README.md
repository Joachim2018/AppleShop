# Orchard & Co.

## Run locally

1. Keep your Stripe keys in the root `.env` file. The server reads `STRIPE_SECRET`; it never sends the secret to the browser. `STRIPE_PUBLISHABLE` may stay in `.env`, but Stripe-hosted Checkout does not need it.
2. Install dependencies with `npm.cmd install` in Windows PowerShell (or `npm install` in Command Prompt).
3. Start the storefront with `npm.cmd start` in Windows PowerShell (or `npm start` in Command Prompt) and open <http://localhost:4242>.

The existing `.env` is excluded from Git. Do not copy real keys into HTML, JavaScript, or `.env.example`.

The checkout uses USD, collects US shipping addresses, charges $5 standard delivery below $40, and applies free delivery to orders of $40 or more. Stripe test keys send customers to test-mode Checkout; use test payment details from Stripe when trying it out.

For deployment, host the Node server (GitHub Pages is static and cannot run the Stripe API). Set `STRIPE_SECRET`, `PORT`, and `PUBLIC_URL` as server environment variables. `PUBLIC_URL` must be the public HTTPS origin when using a live Stripe key.

The app verifies Checkout's return status but does not yet save orders or trigger fulfillment. Set up a verified Stripe webhook and order storage before using it to fulfill production orders.
