import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { CreditsError, type Entry } from '@usercredits/sdk';
import { GENERATE_COST, readBalance, readHistory } from '@/lib/credits';
import { getUser } from '@/lib/supabase/server';
import { GeneratePanel } from './generate-panel';
import { signOut } from './login/actions';
import { Pricing } from './pricing';

export default function Home() {
  return (
    <main>
      <h1>UserCredits starter</h1>
      <p className="muted">
        A small AI app with prepaid credits: buy them through Paddle, spend them on “Generate”. Built with Next.js, Supabase Auth and the UserCredits SDK.
      </p>
      {/* Everything below depends on who is signed in, so it is rendered for each request. */}
      <Suspense fallback={<p className="muted">Loading…</p>}>
        <Account />
      </Suspense>
    </main>
  );
}

async function Account() {
  await io(); // tells Next.js that what follows is per request: never prerender or prefetch it
  const user = await getUser();
  const missing = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'USERCREDITS_API_KEY'].filter((name) => !process.env[name]);

  const setupNotice = missing.length > 0 && <p className="notice warn">Setup is not finished. Missing in .env.local: {missing.join(', ')}. See README.md.</p>;

  if (!user) {
    return (
      <>
        {setupNotice}
        <section className="card row">
          <span>Sign in to get a credit balance.</span>
          <Link className="button" href="/login">
            Sign in
          </Link>
        </section>
        <Pricing userId={null} email={null} />
      </>
    );
  }

  // The balance and the history are read here, on the server, with the secret key.
  const credits = await loadCredits(user.id);
  return (
    <>
      {setupNotice}
      <section className="card row">
        <span>Signed in as {user.email ?? user.id}</span>
        <form action={signOut}>
          <button className="secondary">Sign out</button>
        </form>
      </section>
      {credits.ok ? (
        <section className="card">
          <h2>Your balance</h2>
          <p className="balance">{credits.balance.available} credits</p>
          {credits.balance.held > 0 && <p className="muted">{credits.balance.held} more are on hold for work in progress.</p>}
        </section>
      ) : (
        <p className="notice warn">Could not read your credits: {credits.problem} Check USERCREDITS_API_KEY and README.md.</p>
      )}
      <GeneratePanel cost={GENERATE_COST} />
      <Pricing userId={user.id} email={user.email} />
      {credits.ok && <History entries={credits.history} />}
    </>
  );
}

async function loadCredits(userId: string) {
  try {
    const [balance, history] = await Promise.all([readBalance(userId), readHistory(userId)]);
    return { ok: true as const, balance, history };
  } catch (err) {
    if (err instanceof CreditsError) return { ok: false as const, problem: err.message };
    throw err;
  }
}

function History({ entries }: { entries: Entry[] }) {
  return (
    <section className="card">
      <h2>History</h2>
      {entries.length === 0 ? (
        <p className="muted">Nothing yet. Buy credits or generate something.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>When (UTC)</th>
              <th>What happened</th>
              <th>Change</th>
              <th>Balance after</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td>{entry.createdAt.slice(0, 19).replace('T', ' ')}</td>
                <td>{describe(entry)}</td>
                <td>{entry.availableDelta === 0 ? '–' : entry.availableDelta > 0 ? `+${entry.availableDelta}` : entry.availableDelta}</td>
                <td>{entry.availableAfter}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function describe(entry: Entry): string {
  switch (entry.type) {
    case 'grant':
      return 'Credits added';
    case 'reserve':
      return 'Put on hold for a generation';
    case 'confirm':
      return 'Hold charged: the generation succeeded';
    case 'release':
      return 'Hold given back: the generation failed';
    case 'expire':
      return entry.reservationId ? 'Hold expired: credits given back' : 'Unused credits expired';
    case 'clawback':
      return 'Taken back after a refund';
    case 'restore':
      return 'Given back again';
    case 'adjust':
      return 'Corrected by hand';
    default:
      return entry.type;
  }
}
