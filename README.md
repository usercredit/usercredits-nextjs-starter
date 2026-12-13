# UserCredits Next.js starter

> **Status, December 2026: UserCredits is not live yet.** The hosted service (usercredits.dev) and the
> SDK's npm package (working name `usercredits`) have not launched as of this writing. Until they do, there is no account to
> create and `npm install` cannot download the SDK. What works today: the tests, and the app itself,
> run against a small local stub of the service. See [Before UserCredits is live](#before-usercredits-is-live).
> The rest of this README describes how the starter works once the service is live.

A small example app: **Next.js + Supabase Auth + Paddle (sandbox) + UserCredits**.

Your user buys credits through Paddle. The credits show up on their balance by themselves. Your server
spends them when the user presses "Generate". The app has **no webhook handler and no credits table**:
UserCredits listens to Paddle and keeps the balance.

## What it shows

| Feature | Where |
| --- | --- |
| Sign-in with Supabase Auth (email + password, session in cookies, checked on the server). The Supabase user id is the UserCredits user id. | `app/login/`, `lib/supabase/server.ts`, `proxy.ts` |
| Pricing: one monthly plan and two credit packs, bought in Paddle's overlay checkout with `customData: { user_id }` | `app/pricing.tsx`, `lib/plans.ts` |
| The balance, read on the server | `app/page.tsx`, `lib/credits.ts` |
| "Generate": reserve credits, run a (simulated) AI call, charge on success, give back on failure | `app/api/generate/route.ts` |
| A short history of what happened to the credits | `app/page.tsx` |

The secret UserCredits key is only ever used on the server. The browser talks to `/api/generate` and
never sees it.

## How spending works: reserve, then confirm or release

A paid action has three steps:

1. **Reserve.** Before the AI call, put the credits on hold. If the user does not have enough, stop here:
   the AI call never runs.
2. **Do the work.** Call the model.
3. **Confirm or release.** If the work succeeded, **confirm**: the hold is charged. If it failed,
   **release**: the credits go back to the user.

Why not simply "check the balance, then deduct"? Because two requests at the same moment would both pass
the check and spend the same credits. A hold prevents that. And if your server crashes between step 1 and
step 3, the hold expires by itself (after 15 minutes by default) and the credits go back.

The route in this starter spells the three steps out:

```ts
// app/api/generate/route.ts (shortened)
const credits = creditsClient();

// 1. Reserve. Throws InsufficientCreditsError when the user cannot afford it.
const hold = await credits.reserve({ userId: user.id, amount: GENERATE_COST, idempotencyKey });
if (hold.replayed) return duplicateRequest(); // the same request again: never do paid work twice

let text: string;
try {
  text = await fakeAiCall(prompt);              // 2. Do the work
} catch {
  await credits.release(hold.reservation.id);   // 3b. It failed: give the credits back
  return generationFailed();
}
await credits.confirm(hold.reservation.id);     // 3a. It worked: charge the hold
```

The browser sends an `Idempotency-Key` header with every click. If the same request arrives twice (a
double click, or an automatic retry after a lost answer), the second one is recognised and refused: the
AI call does not run again and the user is charged once.

For work your own server starts (a queue job, a scheduled task), the SDK has a shortcut that does steps
1 and 3 around your function in one call:

```ts
const result = await credits.withCredits(job.userId, 10, () => render(job), { idempotencyKey: `render-${job.id}` });
```

What the user of this starter sees:

| Situation | Answer from `/api/generate` | Credits |
| --- | --- | --- |
| Enough credits, the AI call works | 200 with the text | 10 charged |
| Enough credits, the AI call fails | 502 "The AI call failed. Your credits were given back." | nothing charged |
| Not enough credits | 402 "This costs 10 credits and you have 5." plus a link to the pricing section | nothing charged, the AI call did not run |
| The same request arrives twice (a double click, a retry) | 200 the first time, then 409 "This request was already received." | charged once, the AI call runs once |
| Nobody is signed in | 401 | nothing |

The AI call in this starter is a pretend one (`lib/fake-ai.ts`): it waits a moment and fails about one
time in three. Three radio buttons on the page switch it to "always succeeds" or "always fails", so you
can watch both paths in the history list.

## Set up in five minutes

You need Node.js 22 or newer, a Supabase project, a Paddle **sandbox** account and a UserCredits account.
Everything below happens in sandbox: no real money moves.

1. **Get the code.**

   ```bash
   git clone <this repository> && cd usercredits-nextjs-starter
   npm install
   cp .env.example .env.local
   ```

2. **Supabase.** Create a project at supabase.com. From the project's API settings copy the project URL
   and the publishable key into `.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`;
   an older project's "anon" key works in the same place). New users must confirm their email by default:
   either click the link in the email (it comes back to `/auth/confirm`), or switch "Confirm email" off
   in the project's Authentication settings (Email provider) while you try things out.

3. **Create a UserCredits account** at https://app.usercredits.dev/app/. You get a sandbox environment
   and a sandbox key (`ck_test_…`) at once. The key is shown one time: put it in `.env.local` as
   `USERCREDITS_API_KEY`.

4. **Connect your Paddle sandbox.** In Paddle's sandbox dashboard create an API key
   (*Developer tools → Authentication*) and paste it on the UserCredits dashboard's **Paddle connection**
   page; the page lists the permissions the key needs. UserCredits then creates its own webhook
   destination in your Paddle account. You do not write a webhook handler.

5. **Create three prices in Paddle and say how many credits each one grants.** One recurring monthly
   price and two one-time prices. Then, on the UserCredits dashboard's **Prices to credits** page, map
   them, for example: monthly → 1,000 credits, small pack → 200, large pack → 1,000. (Or add custom data
   `credits = 200` to the price in Paddle.) Subscription credits are a monthly allowance that expires at
   the end of the period; pack credits stay until used. The labels in `lib/plans.ts` are only text: keep
   them in step with what you map.

6. **Fill in the Paddle values** in `.env.local`: the client-side token
   (*Developer tools → Authentication → Client-side tokens*, starts with `test_` in sandbox) and the three
   price ids (`pri_…`). If Paddle refuses to open the checkout because no default payment link is set,
   set one under *Checkout → Checkout settings* (`http://localhost:3000` is fine for the sandbox).

7. **Run it.**

   ```bash
   npm run dev
   ```

   Open http://localhost:3000, create an account, buy a pack with one of Paddle's test cards, and wait a
   few seconds: the balance appears. Press Generate and watch the balance and the history change.

## Before UserCredits is live

As of this writing the service and the npm package are not public. Two things follow.

**1. The SDK cannot be downloaded from npm yet, and its npm name is not final.** `package.json` names it
`usercredits` for now (`"usercredits": "^0.1.0"`), so a plain `npm install` fails with a "404 Not Found" for
`usercredits`. The published name may differ; this starter will be updated when the package is released.
Until then, install it from a tarball built from the SDK's source
(only people with access to the UserCredits source can do this):

```bash
# in the UserCredits source repository
cd packages/sdk && pnpm build && pnpm pack --pack-destination /some/folder

# in this starter: installs everything, including the SDK from the tarball
npm install --no-save /some/folder/usercredits-0.1.0.tgz
```

`--no-save` matters: it keeps the tarball path out of `package.json` and `package-lock.json`, so nothing
machine-specific is committed. `package-lock.json` therefore has no entry for `usercredits` yet. After
the package is published, run `npm install` once and commit the updated lock file; from then on this
section can be deleted.

**2. There is no hosted service to talk to yet.** The repository contains a small stand-in for the
UserCredits API (`tests/stub/usercredits-stub.mjs`, about a hundred lines, everything in memory). It is a
test double, not the product: no Paddle, no expiry, no refunds, nothing saved.

- The tests use it automatically: `npm test` needs no account and no network.
- To click through the app, run it as a local server:

  ```bash
  npm run stub
  ```

  It prints two lines for `.env.local` (`USERCREDITS_BASE_URL` and a fake `USERCREDITS_API_KEY`). You
  still need a Supabase project to sign in. Every new user starts with 100 pretend credits, because no
  Paddle purchase can reach the stub: the checkout opens, but buying does not add credits.

**What cannot work until launch:** creating a UserCredits account, getting a real key, connecting
Paddle, and therefore the real path "pay in Paddle → credits appear". Steps 3 to 5 of the setup above
describe the service as it is being built and may change in details.

## Tests

```bash
npm test
```

The tests call the real `/api/generate` route and the balance and history reads. Supabase Auth is mocked;
UserCredits is the in-memory stand-in. They check that:

- a successful generation charges the credits;
- a failed generation gives them back;
- too few credits (or none at all) answers 402 and spends nothing;
- the same request sent twice with the same `Idempotency-Key` is charged once and the AI call is not
  repeated, also when the first attempt failed; two different requests are charged twice;
- a request without a signed-in user is refused;
- an empty prompt is refused without touching the credits;
- the balance and the history show what happened, newest first, with held credits shown separately.

To run the same tests against a real UserCredits API instead of the stand-in, set both variables to a
**sandbox** key and its API address (the tests refuse any other kind of key). They create users named
`starter-test-…` in that sandbox and grant them test credits:

```bash
USERCREDITS_BASE_URL=https://api.usercredits.dev USERCREDITS_API_KEY=ck_test_... npm test
```

## Going to production

- **Use live values.** In UserCredits switch to Live, start a plan, connect your live Paddle account and
  create a live key (`ck_live_…`). In your host's settings set that key, the production Paddle
  client-side token and price ids, and `NEXT_PUBLIC_PADDLE_ENVIRONMENT=production`. Leave
  `USERCREDITS_BASE_URL` empty. Sandbox and live never mix.
- **Keep the key on the server.** Never give `USERCREDITS_API_KEY` a `NEXT_PUBLIC_` name and never import
  `lib/credits.ts` from browser code (the build fails if you try).
- **Replace the pretend AI call** in `lib/fake-ai.ts` with your model, and remove the "mode" switch from
  the page and the route.
- **Decide what one credit buys** and keep it stable (`GENERATE_COST` in `lib/credits.ts`). If the real
  cost is only known afterwards (tokens used), reserve the most it can cost and confirm the real amount:
  `credits.confirm(id, { amount: actual })`. The rest goes back to the user.
- **Remember results for retries.** The starter refuses a repeated request, so nobody gets a second AI
  call for one charge, but the answer of the first attempt is not kept. In a real app, store the result
  under the request's key and return it again when the same request is retried.
- **Decide what happens when credits are unreachable.** The starter answers 503 and does not run the AI
  call, so nobody gets anything for free. If you would rather serve users uncharged during an outage,
  change that branch of the route.
- **One subscription per user.** Hide the monthly "Buy" button for users who already subscribe, and give
  them a way to cancel (Paddle's customer portal).
- **Show real prices.** The prices in `lib/plans.ts` are plain text. Paddle can give you localized
  prices with tax for display.
- **Supabase.** Keep email confirmation on, and set your site URL and allowed redirect URLs to your
  domain so the confirmation link comes back to `/auth/confirm`.
- **Protect the route.** Add a rate limit to `/api/generate`; it is the part of your app that costs money.
- **Refunds.** When Paddle approves a refund or chargeback, UserCredits takes the credits back by itself.
  Depending on your setting a balance can then be negative; the page shows whatever the balance is.

## Files worth reading

```
app/api/generate/route.ts   the paid action: reserve, work, confirm or release
lib/credits.ts              the UserCredits client (server only), balance and history reads
app/pricing.tsx             Paddle overlay checkout with customData.user_id
lib/supabase/server.ts      who is signed in
proxy.ts                    keeps the Supabase session fresh
tests/                      the tests and the stand-in they run against
```

## Licence

MIT. See [LICENSE](LICENSE).
