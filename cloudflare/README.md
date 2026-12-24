# Free hosting on Cloudflare

This folder runs the shop on Cloudflare Workers with a D1 database. It serves the
same pages from `../public` and does not use `../server.js` or MongoDB.

## Before you switch

This starts with an **empty** database. If the current site has real orders or wallet
balances, move them first. Customers also need to stay on the same web address: their
wallet is tied to an ID saved in their browser for that address.

## Put it online

Needs [Node.js](https://nodejs.org) 22 or newer and a free Cloudflare account. Run these in this folder:

1. `npm install`
2. `npx wrangler login`
3. `npx wrangler d1 create diamond-shop-bd`, then paste the `database_id` it prints into `wrangler.jsonc`
4. `npm run db:remote`
5. `npm run deploy`
6. Set the three secrets. Each command asks for the value; never write them in a file on GitHub.
   - `npx wrangler secret put JWT_SECRET` (a random string of 32 or more characters)
   - `npx wrangler secret put ADMIN_USER`
   - `npx wrangler secret put ADMIN_PASS` (long, and not used anywhere else)

Until step 6 is done, the pages open but the shop shows a setup error.

## Test on your computer

1. Copy `.dev.vars.example` to `.dev.vars`
2. `npm run db:local`
3. `npm run dev`, then open http://localhost:8787
4. In a second terminal: `npm test`

## Rules the server enforces

- An order and its wallet payment are saved together, or not at all.
- Rejecting a wallet order refunds it once. Rejected is final.
- Rejecting a bKash order does **not** send money back. Refund it in bKash, or use Add Money.
- A bKash TrxID can be used once, across orders and top-ups, even if the first use was rejected.
- Amounts and prices are whole taka.
- Five wrong admin passwords block that IP address for 15 minutes.
- Customers have no password. Anyone who gets a customer's Client ID can use that wallet.
