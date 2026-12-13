// `npm run stub`: runs the test double as a local server, so the app can be clicked through
// before the hosted UserCredits service exists. See "Before UserCredits is live" in the README.
import { startStub } from './usercredits-stub.mjs';

const WELCOME_CREDITS = 100; // no Paddle webhook reaches the stub, so every new user simply starts with some credits
const stub = await startStub({ port: Number(process.env.STUB_PORT ?? 8790), welcomeCredits: WELCOME_CREDITS });

console.log(`UserCredits STUB (a test double, not the real service) is listening on ${stub.url}

Put these two lines in .env.local, then restart "npm run dev":
  USERCREDITS_BASE_URL=${stub.url}
  USERCREDITS_API_KEY=${stub.apiKey}

Every new user starts with ${WELCOME_CREDITS} pretend credits. Purchases do not add credits here.
Nothing is saved: stopping the stub (Ctrl+C) forgets all balances.`);
