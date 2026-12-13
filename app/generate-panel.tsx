'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { FakeAiMode } from '@/lib/fake-ai';

type Result = { kind: 'ok' | 'failed' | 'no_credits' | 'error'; text: string } | null;

const MODES: Array<{ value: FakeAiMode; label: string }> = [
  { value: 'random', label: 'Sometimes fails' },
  { value: 'succeed', label: 'Always succeeds' },
  { value: 'fail', label: 'Always fails' },
];

/** The prompt box and the Generate button. It only talks to /api/generate; it never sees the secret key. */
export function GeneratePanel({ cost }: { cost: number }) {
  const router = useRouter();
  const [prompt, setPrompt] = useState('A tagline for a coffee shop on Mars');
  const [mode, setMode] = useState<FakeAiMode>('random');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);

  async function generate() {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, // one key per click
        body: JSON.stringify({ prompt, mode }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) setResult({ kind: 'ok', text: `${body.text} (${body.charged} credits charged)` });
      else if (response.status === 409) setResult({ kind: 'error', text: body.message ?? 'This request was already received.' });
      else if (response.status === 402) setResult({ kind: 'no_credits', text: body.message ?? 'Not enough credits.' });
      else if (response.status === 502) setResult({ kind: 'failed', text: body.message ?? 'The AI call failed.' });
      else setResult({ kind: 'error', text: body.message ?? 'Something went wrong.' });
    } catch {
      setResult({ kind: 'error', text: 'The request did not reach the server. Try again.' });
    }
    setBusy(false);
    router.refresh(); // the balance and history are rendered on the server: ask for them again
  }

  return (
    <section className="card">
      <h2>Generate</h2>
      <p className="muted">One generation costs {cost} credits. The AI call is simulated; choose how it behaves:</p>
      <div className="modes">
        {MODES.map((m) => (
          <label key={m.value}>
            <input type="radio" name="mode" checked={mode === m.value} onChange={() => setMode(m.value)} /> {m.label}
          </label>
        ))}
      </div>
      <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={2} maxLength={500} aria-label="Prompt" />
      <button onClick={generate} disabled={busy || !prompt.trim()}>
        {busy ? 'Generating…' : `Generate (${cost} credits)`}
      </button>
      {result && (
        <p className={result.kind === 'ok' ? 'notice' : 'notice warn'} role="status">
          {result.text}{' '}
          {result.kind === 'no_credits' && <a href="#pricing">Buy credits</a>}
        </p>
      )}
    </section>
  );
}
