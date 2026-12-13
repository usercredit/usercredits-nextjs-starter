'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export interface AuthState {
  error?: string;
  message?: string;
}

/** Handles both buttons of the sign-in form. The session is kept in cookies, so the server knows the user. */
export async function authenticate(_previous: AuthState, formData: FormData): Promise<AuthState> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    return { error: 'Supabase is not set up yet. Fill in .env.local first (see README).' };
  }
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const supabase = await createClient();

  if (formData.get('intent') === 'sign-up') {
    const origin = (await headers()).get('origin') ?? '';
    const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${origin}/auth/confirm` } });
    if (error) return { error: error.message };
    // Supabase asks new users to confirm their email unless you switched that off in the project.
    if (!data.session) return { message: 'Almost there: open the link in the email we just sent you.' };
  } else {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };
  }
  redirect('/');
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/');
}
