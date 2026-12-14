/**
 * A TEST DOUBLE of the UserCredits HTTP API. It is not the product and not how the product works inside.
 *
 * It answers the handful of endpoints the SDK calls, with the same JSON shapes, and keeps everything in
 * memory. Left out on purpose: expiry, allowances, rate limits, storage, and everything a payment provider
 * does. A refund can only be acted out through the test-only address /__stub/refund. Use it for the tests
 * and for clicking through the app before the hosted service exists; never for anything real.
 */
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

/** Not a secret. The SDK only accepts keys that start with ck_test_ or ck_live_. */
export const STUB_API_KEY = 'ck_test_local_stub_not_a_real_key';

/**
 * @param {{ port?: number, welcomeCredits?: number }} [options] port 0 picks a free port; welcomeCredits are given to every new user
 * @returns {Promise<{ url: string, apiKey: string, close: () => Promise<void> }>}
 */
export function startStub({ port = 0, welcomeCredits = 0 } = {}) {
  const accounts = new Map(); // user id -> { available, held, entries }
  const reservations = new Map(); // reservation id -> reservation
  const answered = new Map(); // idempotency key -> the first successful answer
  let nextEntryId = 1;

  const account = (userId) => {
    if (!accounts.has(userId)) {
      accounts.set(userId, { available: 0, held: 0, entries: [] });
      if (welcomeCredits > 0) move(userId, 'grant', welcomeCredits, 0);
    }
    return accounts.get(userId);
  };
  /** Changes a balance and writes the history line for it. */
  const move = (userId, type, availableDelta, heldDelta, reservationId = null) => {
    const a = account(userId);
    a.available += availableDelta;
    a.held += heldDelta;
    a.entries.unshift({
      id: nextEntryId++, type, available_delta: availableDelta, held_delta: heldDelta, available_after: a.available, held_after: a.held,
      reservation_id: reservationId, grant_id: null, metadata: {}, created_at: new Date().toISOString(),
    });
    return { available: a.available, held: a.held };
  };
  const ok = (body, status = 200) => ({ status, body });
  const refuse = (status, code, message, details) => ({ status, body: { error: { code, message, ...(details ? { details } : {}) } } });

  function handle(method, path, query, body) {
    let m;
    if (method === 'GET' && (m = /^\/v1\/accounts\/([^/]+)\/balance$/.exec(path))) {
      const userId = decodeURIComponent(m[1]);
      const { available, held } = account(userId);
      return ok({ user_id: userId, available, held, grants: available > 0 ? [{ kind: 'pack', remaining: available, expires_at: null }] : [] });
    }
    if (method === 'GET' && (m = /^\/v1\/accounts\/([^/]+)\/entries$/.exec(path))) {
      const limit = Number(query.get('limit') ?? 50);
      const before = Number(query.get('before') ?? Infinity);
      const entries = account(decodeURIComponent(m[1])).entries.filter((e) => e.id < before).slice(0, limit);
      return ok({ entries, next_before: entries.length === limit ? entries[entries.length - 1].id : null });
    }
    if (method === 'POST' && path === '/v1/grants') {
      const balance = move(body.user_id, 'grant', body.amount, 0);
      const grant = { id: randomUUID(), user_id: body.user_id, kind: 'pack', amount: body.amount, remaining: body.amount, expires_at: null, created_at: new Date().toISOString() };
      return ok({ grant, balance, manual: true }, 201);
    }
    if (method === 'POST' && path === '/v1/reservations') {
      const { available } = account(body.user_id);
      if (available < body.amount) return refuse(402, 'insufficient_credits', 'Not enough credits', { available, requested: body.amount });
      const now = Date.now();
      const reservation = {
        id: randomUUID(), user_id: body.user_id, amount: body.amount, status: 'held', confirmed_amount: null,
        expires_at: new Date(now + (body.ttl_seconds ?? 900) * 1000).toISOString(), created_at: new Date(now).toISOString(), resolved_at: null,
      };
      reservations.set(reservation.id, reservation);
      return ok({ reservation: { ...reservation }, balance: move(body.user_id, 'reserve', -body.amount, body.amount, reservation.id) }, 201);
    }
    if ((m = /^\/v1\/reservations\/([^/]+)(\/confirm|\/release)?$/.exec(path))) {
      const r = reservations.get(m[1]);
      if (!r) return refuse(404, 'reservation_not_found', 'Reservation not found');
      if (method === 'GET' && !m[2]) return ok({ reservation: { ...r } });
      if (method === 'POST' && m[2]) {
        const target = m[2] === '/confirm' ? 'confirmed' : 'released';
        if (r.status !== 'held' && r.status !== target) return refuse(409, `reservation_${r.status === 'confirmed' ? 'already_confirmed' : r.status}`, `The reservation is already ${r.status}`);
        if (r.status === 'held') {
          const spent = target === 'confirmed' ? (body.amount ?? r.amount) : 0;
          move(r.user_id, target === 'confirmed' ? 'confirm' : 'release', r.amount - spent, -r.amount, r.id);
          Object.assign(r, { status: target, confirmed_amount: target === 'confirmed' ? spent : null, resolved_at: new Date().toISOString() });
        } // doing the same thing twice changes nothing
        const { available, held } = account(r.user_id);
        return ok({ reservation: { ...r }, balance: { available, held } });
      }
    }
    // TEST ONLY, not part of the UserCredits API. It stands in for "Paddle or Stripe reported a refund".
    // The real service takes the credits back by itself when the provider's webhook arrives; an app calls nothing.
    if (method === 'POST' && path === '/__stub/refund') {
      const balance = move(body.user_id, 'clawback', -body.amount, 0);
      account(body.user_id).entries[0].metadata = { reason: 'refund' };
      return ok({ balance });
    }
    return refuse(404, 'not_found', 'No such endpoint');
  }

  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const send = ({ status, body }, replayed = false) => {
      res.writeHead(status, { 'content-type': 'application/json', ...(replayed ? { 'idempotent-replayed': 'true' } : {}) });
      res.end(JSON.stringify(body));
    };
    if (req.headers.authorization !== `Bearer ${STUB_API_KEY}`) return send(refuse(401, 'invalid_api_key', 'Unknown API key'));
    const key = req.headers['idempotency-key'];
    if (req.method === 'POST' && !key) return send(refuse(400, 'idempotency_key_required', 'Send an Idempotency-Key header with every POST'));
    // A POST repeated with the same key gets the first answer again and nothing happens twice.
    if (req.method === 'POST' && answered.has(key)) return send(answered.get(key), true);
    const url = new URL(req.url ?? '/', 'http://stub');
    const answer = handle(req.method, url.pathname, url.searchParams, raw ? JSON.parse(raw) : {});
    if (req.method === 'POST' && answer.status < 300) answered.set(key, answer);
    send(answer);
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const close = () => new Promise((done) => (server.closeAllConnections(), server.close(() => done(undefined))));
      resolve({ url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : port}`, apiKey: STUB_API_KEY, close });
    });
  });
}
