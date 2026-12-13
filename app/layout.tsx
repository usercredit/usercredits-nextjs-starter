import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'UserCredits starter',
  description: 'Next.js + Supabase + Paddle example: prepaid credits for an AI app, with UserCredits.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
