'use client';

import { initializePaddle, type Paddle } from '@paddle/paddle-js';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { paddle as paddleSettings, plans, type Plan } from '@/lib/plans';

/**
 * The pricing section. "Buy" opens Paddle's overlay checkout.
 *
 * The one line that matters is `customData: { user_id }`: it tells UserCredits who paid. UserCredits
 * hears about the payment from Paddle and adds the credits. This app has no webhook handler.
 */
export function Pricing({ userId, email }: { userId: string | null; email: string | null }) {
  const router = useRouter();
  const paddleRef = useRef<Paddle | null>(null);
  const [notice, setNotice] = useState('');

  async function buy(plan: Plan) {
    if (!userId) return;
    setNotice('');
    // Paddle.js is downloaded from Paddle the first time somebody clicks "Buy".
    paddleRef.current ??=
      (await initializePaddle({
        environment: paddleSettings.environment,
        token: paddleSettings.clientToken,
        eventCallback(event) {
          if (event.name !== 'checkout.completed') return;
          setNotice('Payment received. Your credits arrive within a few seconds.');
          // The credits are added by UserCredits, not by this page: just read the balance again.
          setTimeout(() => router.refresh(), 3000);
          setTimeout(() => router.refresh(), 10000);
        },
      })) ?? null;
    if (!paddleRef.current) {
      setNotice('Paddle.js could not be loaded.');
      return;
    }
    paddleRef.current.Checkout.open({
      items: [{ priceId: plan.priceId, quantity: 1 }],
      customData: { user_id: userId }, // required: this is how the credits find the user
      ...(email ? { customer: { email } } : {}),
    });
  }

  return (
    <section id="pricing" className="card">
      <h2>Buy credits</h2>
      <div className="plans">
        {plans.map((plan) => (
          <div key={plan.id} className="plan">
            <h3>{plan.name}</h3>
            <p className="price">{plan.price}</p>
            <p>{plan.credits}</p>
            <p className="muted">{plan.note}</p>
            {!userId ? (
              <Link className="button" href="/login">
                Sign in to buy
              </Link>
            ) : (
              <button onClick={() => buy(plan)} disabled={!plan.priceId || !paddleSettings.clientToken}>
                Buy
              </button>
            )}
          </div>
        ))}
      </div>
      {userId && (!paddleSettings.clientToken || plans.some((plan) => !plan.priceId)) && (
        <p className="muted">Buying is switched off until the NEXT_PUBLIC_PADDLE_ values are set in .env.local.</p>
      )}
      {notice && <p className="notice">{notice}</p>}
      <p className="muted">
        {paddleSettings.environment === 'sandbox' ? 'Paddle sandbox: pay with a Paddle test card, no real money moves.' : 'Payments are handled by Paddle.'}
      </p>
    </section>
  );
}
