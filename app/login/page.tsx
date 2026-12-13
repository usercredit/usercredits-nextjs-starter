import Link from 'next/link';
import { LoginForm } from './login-form';

export default function LoginPage() {
  return (
    <main>
      <h1>Sign in</h1>
      <p className="muted">Email and password, handled by Supabase Auth. New here? Fill in both fields and choose “Create account”.</p>
      <LoginForm />
      <p>
        <Link href="/">Back to the start page</Link>
      </p>
    </main>
  );
}
