'use client';

import { useActionState } from 'react';
import { authenticate, type AuthState } from './actions';

const initialState: AuthState = {};

export function LoginForm() {
  const [state, formAction, pending] = useActionState(authenticate, initialState);

  return (
    <form action={formAction} className="card form">
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="current-password" minLength={6} required />
      </label>
      <div className="row">
        <button name="intent" value="sign-in" disabled={pending}>
          Sign in
        </button>
        <button name="intent" value="sign-up" className="secondary" disabled={pending}>
          Create account
        </button>
      </div>
      {state.error && <p className="notice warn">{state.error}</p>}
      {state.message && <p className="notice">{state.message}</p>}
    </form>
  );
}
