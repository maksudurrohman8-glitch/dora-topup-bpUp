# Diamond Shop BD: how to edit and deploy safely

This guide is for AI assistants and people who change this shop. Read all of it before
you change anything. Follow the steps in order. If a step fails, **stop and tell the owner**.
Do not guess.

Real customers pay real money here. A small mistake can lose their money.

## 1. Quick facts

| What | Value |
|---|---|
| Live shop | https://store.diamondshop.workers.dev |
| Admin page | https://store.diamondshop.workers.dev/dsbd-secret-panel-8492 |
| Hosting | Cloudflare Workers, free plan |
| Cloudflare site name | `store` |
| Database | Cloudflare D1, `diamond-shop-bd` (called `DB` in the code) |
| Branch with this code | `freefire-art`. Deploy only from this branch |
| bKash and WhatsApp number | `01767952819` (WhatsApp links use `8801767952819`) |

Pushing to GitHub does **not** update the live shop. Only `npm run deploy` does.

## 2. Which file to edit

| To change | Edit |
|---|---|
| Shop page: text, design, buttons, translations | `public/index.html` |
| Name, logo, colours, fonts, layout, mobile navigation | No code needed: admin page → ডিজাইন. The defaults are in `cloudflare/src/config.js` and the `:root` block of `public/index.html` |
| Banners, popup, notices, marquee | No code needed: admin page → ব্যানার ও নোটিশ |
| Home page order, extra pages | No code needed: admin page → হোমপেজ, পেজ বিল্ডার |
| Payment methods (bKash, Nagad, Rocket, bank), numbers, wallet on/off | No code needed: admin page → পেমেন্ট মেথড. The rules are in `cloudflare/src/payments.js` |
| Support links, SEO, maintenance | No code needed: admin page |
| How the shop draws those settings | `public/site.js` |
| Pictures | `public/img/`: `ff/` holds the Free Fire art: `logo.webp`, `slide-1.webp` to `slide-3.webp` (home banner on computers), the same with `-m` (phones), `help.webp` (help banner), `win.webp` (order popup), `id-bd.webp`, `id-indo.webp` and one order-page background per category. `pile-1.webp` to `pile-6.webp` are the diamonds on packages (our own art). `gem.webp` is the logo, and `uid.webp` and the others are the small category icons. Replace a file but keep its name and size. |
| Order cards with the three steps | `orderCard()` in `public/index.html`. Pending = step 1, Processing = step 2, Completed = all done. The page checks for changes every 15 seconds |
| "Order placed" popup | `<dialog id="orderDone">` in `public/index.html` |
| How to buy, help banner | `<!-- How to buy -->` and `<!-- Help -->` in `public/index.html` |
| Reward percent | No code needed: the owner changes it in the admin page (রিওয়ার্ড). It starts at 0 = off, and 10 is the most. Do not change it without asking the owner |
| Reward card and texts | `renderRewards()` and `rewardLine()` in `public/index.html` |
| Home banner (three slides) | `<div id="slides">` and `showSlide()` in `public/index.html` |
| Game store on the home page | `CATEGORIES`, `showStore()`, `itemCard()` and `packagePicture()` in `public/index.html`. Packages and prices come from the admin page. |
| Diamond slider on the home page | `loadHook()` and `renderHook()` in `public/index.html`. It uses the real UID and Diamond packages named like `115 Diamond`, so change prices in the admin page, not here. |
| Phone order bar (price and next step) | `missingStep()`, `renderBuyBar()` and `nextStep()` in `public/index.html`. Most customers use phones, so check every change at 360px wide first. |
| Admin page | `public/admin/`: `core.js` (shared), `store.js` (dashboard, orders, payments, customers, products), `site.js` (website), `system.js` (admins, backups), `style.css`. No inline scripts: the security headers block them |
| Orders, wallet, customer login and routes | `cloudflare/src/worker.js` |
| Admin login, roles, permissions | `cloudflare/src/admin-auth.js` |
| Other server parts | `cloudflare/src/`: `catalog.js` (products), `manage.js` (dashboard, orders, users), `content.js` (settings, pages, banners), `analytics.js`, `backup.js` |
| Database tables | a **new** file in `cloudflare/migrations/` |
| Tests | `cloudflare/test/api.test.mjs` (shop, money) and `platform.test.mjs` (admin) |
| Cloudflare settings | `cloudflare/wrangler.jsonc` (rarely needed) |

**Prices and packages are not in the code.** The owner changes them in the admin page.

`server.js` and the `package.json` in the main folder belong to the **old** server (MongoDB).
The live shop does not use them. Do not edit them to change the live shop.

**The old server does not support customer accounts.** If the old site is still online, do not put
this `public/index.html` on it: its customers could no longer use their wallets.

## 3. Rules that must never be broken

**Secrets**
1. Never ask for, print, or save the values of `ADMIN_USER`, `ADMIN_PASS` or `JWT_SECRET`.
2. Never put a password, key, or `.dev.vars` file on GitHub.

**Customer wallets**

3. Never rename the site `store` or change its web address. Guests' orders are tied to an ID saved
   in their browser for that address. A new address means they lose them.
4. Never change `dsbd_client_id` in `public/index.html`, for the same reason. Never change
   `derivePasskey` there either: every customer would be locked out of their account.

**Money**

5. In `worker.js`, never split up a `env.DB.batch([...])`. A batch saves everything or nothing.
6. Never remove the `used_trx` check. It stops one bKash payment being used twice.
7. Never remove `refund_ref` or `review_ref`. They stop a refund or top-up being paid twice.
8. Never make a `Rejected` order changeable again.
9. Never remove `requireAdmin`, `requireAccount` or the login attempt limits. Never accept an
   account ID (`acct_...`) sent by the browser: accounts are known only by their login session.

**Live database**

10. Never run `UPDATE`, `DELETE`, `DROP` or a restore with `--remote` unless the owner has agreed
    to that exact command.
11. Never edit a migration file that already exists. Add a new one with the next number.

**Honesty**

12. Recent Orders shows real orders only. Never add made-up orders, reviews or customer numbers.
13. The pictures in `public/img/ff/` belong to Garena. The owner said on 25 December 2026 that Garena has given written permission, so they are live. If that permission ends, take them down. The `cloudflare-hosting` branch has the same shop with original art. Do not write "official" or "authorised" anywhere before the dealership is signed.

**Tests**

14. Never deploy when a test fails. Never delete or weaken a test to make it pass.

## 4. Set up (once per computer)

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22 or newer. The commands
are for Windows PowerShell. Use a short folder path, because long paths break the tools on Windows.

```powershell
git clone -b freefire-art https://github.com/maksudurrohman8-glitch/dora-topup-bpUp.git C:\dsbd
```

Do not deploy from `main` or `cloudflare-hosting`: they would replace the live shop with an older one.

```powershell
cd C:\dsbd\cloudflare
```

```powershell
npm ci
```

```powershell
Copy-Item .dev.vars.example .dev.vars
```

`.dev.vars` holds fake logins for testing on this computer. Never put the real ones in it.

Connect to Cloudflare. The **owner** must click **Authorize** within 2 minutes:

```powershell
npx wrangler login --scopes account:read user:read workers:write workers_scripts:write d1:write
```

Wrangler may suggest installing another tool called `cf`. Ignore that.

## 5. Make a change

Run every command from here on inside the `cloudflare` folder.

1. Get the newest code and check that nothing is half finished. `git status` must say
   `nothing to commit, working tree clean`:

   ```powershell
   git pull
   ```

   ```powershell
   git status
   ```

2. Make the **smallest** change that does the job. Do not reformat or rewrite whole files.
3. Look at exactly what changed. Undo anything you did not mean to change:

   ```powershell
   git diff
   ```

### Changing text on the shop page

The shop is in Bangla and English. All text is in the `TEXTS` list in `public/texts.js`:

```js
["হোম", "Home"],
```

- To change text, edit it in `TEXTS`. If the same words are also in the HTML, change them there
  too, **exactly** the same, or the translation stops working.
- To add text, write it in the HTML and add a `[Bangla, English]` pair to `TEXTS`.
- No text may appear twice in `TEXTS`, in either language.
- The owner can also reword any text in the admin page (লেখা ও অনুবাদ).
- If the server sends a new message to customers, add that message to `TEXTS` too.

### Changing a payment or WhatsApp number

The owner does this in the admin page (পেমেন্ট মেথড, and সাপোর্ট ও যোগাযোগ). Every new payment
number must be typed twice. A wrong number sends customers' money to a stranger.
The numbers written in the code are only the defaults used before the owner saves a setting.

In the database, `payment_method` is `Wallet` or `bKash`, where `bKash` means any money sent by
hand. `pay_method`, `pay_name` and `pay_to` say which method and number the customer used.

### Changing the database

1. Add a file such as `migrations/0008_short_name.sql`. Only add tables or columns. Do not remove
   or rename them.
2. Test it on this computer (section 6).
3. When deploying, update the live database **before** the code (section 7, step 3).

## 6. Test on this computer

This uses a separate test database. It cannot touch real orders.

1. Prepare the test database:

   ```powershell
   npm run db:local
   ```

2. Start the shop, and leave this window open:

   ```powershell
   npm run dev
   ```

3. In a **second** window, in the same folder, run the tests:

   ```powershell
   npm test
   ```

   The result must say `fail 0`. Changed a rule in `worker.js`? Add a test for it.

4. Open http://localhost:8787 and check the change:
   - in **both** Bangla and English
   - at phone width
   - on the admin page, if you changed it: http://localhost:8787/dsbd-secret-panel-8492
     (the test login is in `.dev.vars`)
5. Stop the shop with `Ctrl+C`.

## 7. Deploy

Deploy only when **all** of these are true:

- [ ] The owner asked for this change and agreed to put it online.
- [ ] `npm test` says `fail 0`.
- [ ] You checked the page yourself, in both languages.
- [ ] `git diff` shows only the change you meant to make.

1. Save the change to GitHub first, so the live shop always matches the code there. Add only the
   files you changed:

   ```powershell
   git add ../public src test migrations
   ```

   ```powershell
   git commit -m "Say what changed in a few words"
   ```

   ```powershell
   git push
   ```

2. Write down the current version, in case you need to go back. It is the `Version(s)` ID of the
   **last** entry in the list:

   ```powershell
   npx wrangler deployments list
   ```

3. **Only if you added a migration:**

   ```powershell
   npm run db:remote
   ```

4. Put it online:

   ```powershell
   npm run deploy
   ```

   It must show `https://store.diamondshop.workers.dev`. If it shows another address, or an
   error, stop and tell the owner.

## 8. Check the live shop

1. This must show `"ok":true,"dbConnected":true`:

   ```powershell
   curl.exe -s https://store.diamondshop.workers.dev/api/health
   ```

2. Open the shop and check the change. The old page can still show for about a minute. Wait, then
   refresh.
3. Open a category and check that its packages load.
4. Do not place test orders on the live shop. Ask the owner to do that.
5. Tell the owner what changed, what you tested and what you did **not** test.

## 9. If something goes wrong

**The live shop broke after a deploy.** Go back to the version you wrote down:

```powershell
npx wrangler rollback VERSION_ID -m "Why you went back"
```

This brings back the old code only. It does not undo database changes. The version
`664fcd1f-f2b0-42cd-a961-cddc90ad83ef` (25 December 2026) was the first one with customer accounts.
Do not go back to anything older than that: customers could not log in or reach their wallets.

Then fix the code on GitHub too. Otherwise the next deploy puts the problem back.

**The live data is wrong.** Stop and tell the owner straight away. Do not try to repair it.
Cloudflare can restore the database to any time in the last 7 days, but a restore also **erases
every order and payment made after that time**. Only the owner can decide that.

| Problem | What to do |
|---|---|
| `সার্ভার সেটআপ সম্পূর্ণ হয়নি` / "not fully set up yet" | A secret is missing. The owner adds it: Cloudflare → Workers & Pages → `store` → Settings → Variables and secrets. The names are `ADMIN_USER`, `ADMIN_PASS`, `JWT_SECRET`. |
| `You are not authenticated` | Run the login command in section 4 again. |
| `Timed out waiting for authorization code` | The owner did not click Authorize in time. Run it again. |
| `Filename too long` | The folder path is too long. Use `C:\dsbd`. |
| `npm test` cannot connect | `npm run dev` is not running in the other window. |
| Tests fail with 404, or your change does not show | Another copy of the shop is still running on port 8787. `npm run dev` prints the address it really uses. Close the old window and start again. |
| A customer forgot their password | The owner makes a reset code in the admin page, and sends it **only** to the WhatsApp of the number on that account. |
| `npm test` cannot find `.dev.vars` | Do the `.dev.vars` step in section 4. |
| Admin login says to wait 15 minutes | There were 5 wrong passwords. Wait. Do not remove the limit. |
| Orders fail until 6 AM Bangladesh time | A free daily limit was reached. Tell the owner. |

## 10. How the shop works

- Admin accounts: the owner signs in with the `ADMIN_USER` / `ADMIN_PASS` secrets and is always
  Super Admin. Other admins are made in the admin page, each with a role. The server checks the
  permission on every admin request.
- Owner settings are kept in the database and put into the page by the Worker. Customers see a
  design or home page change only after **Publish**.
- Backups are made in the admin page (ব্যাকআপ). They live in the same database, so the owner should
  also download them. A restore never changes wallet balances.
- A daily timer (`triggers.crons` in `wrangler.jsonc`) makes the automatic backup and removes old
  visitor details. Visitor counting keeps no IP addresses.

- Customers pay by bKash and type the TrxID. The site **cannot** tell whether a TrxID is real. The
  owner checks bKash before completing an order or approving Add Money.
- An order and its wallet payment are saved together, or not at all.
- Rejecting a wallet order refunds it once, automatically. Rejecting a bKash order does **not**
  send money back.
- Rewards: when an order is first set to `Completed`, the reward percent of its price goes to the customer's wallet,
  once. If that order is later rejected, the reward is taken back (never below zero). Rewards are
  counted in paisa, and every 100 paisa becomes ৳1 in the balance. Guests earn too, but must log in
  to spend it.
- Each TrxID works once, even if the first use was rejected.
- All amounts are whole taka.
- Login is optional. Guests can look and buy with bKash. The wallet needs an account.
- An account is a phone number and a password. Phone numbers are **not** checked by SMS, so an
  account does not prove who owns the number.
- The browser scrambles the password before sending it, and the server scrambles it again. Nobody
  can read it. Logins last 30 days.
- On login or sign-up, the guest orders and wallet in that browser move into the account, once.
- Anyone who gets a guest's Client ID can see that guest's orders, so never show a full Client ID
  or Player ID in public.
- Recent Orders shows the 5 newest `Processing` or `Completed` orders, with Player IDs hidden.

## 11. Using a different Cloudflare account

This makes a **new, empty** shop at a new address. Do it only if the owner asks.

1. Log in to the new account (section 4).
2. Run `npx wrangler d1 create diamond-shop-bd` and put the `database_id` it prints in
   `wrangler.jsonc`.
3. Run `npm run db:remote`, then `npm run deploy`.
4. The owner adds the three secrets (section 9 says where).
