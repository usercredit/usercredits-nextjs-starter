import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

type CookieStore = Awaited<ReturnType<typeof cookies>>;

function clientFor(cookieStore: CookieStore) {
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Pages cannot write cookies while they render. proxy.ts keeps the session fresh instead.
        }
      },
    },
  });
}

/** A Supabase client for this one request. The session lives in the request's cookies. */
export async function createClient() {
  return clientFor(await cookies());
}

export interface AppUser {
  /** The Supabase user id. The same id is the UserCredits user id. */
  id: string;
  email: string | null;
}

/** The signed-in user, checked on the server, or null when nobody is signed in. */
export async function getUser(): Promise<AppUser | null> {
  const cookieStore = await cookies(); // always look at the request first, so "nobody is signed in" is never cached
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) return null; // not set up yet
  const { data, error } = await clientFor(cookieStore).auth.getClaims(); // verifies the session token, not just reads it
  if (error || !data?.claims.sub) return null;
  return { id: data.claims.sub, email: data.claims.email ?? null };
}
