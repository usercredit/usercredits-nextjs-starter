import { startStub } from './stub/usercredits-stub.mjs';

/**
 * Runs once before all tests and decides what they talk to:
 *
 *  - normally: an in-memory stand-in for the UserCredits API, started here (no account, no network);
 *  - when USERCREDITS_BASE_URL and USERCREDITS_API_KEY are both set: that real UserCredits API.
 *    Use a sandbox key (ck_test_...): the tests create users named "starter-test-..." and grant them credits.
 */
export default async function setup() {
  if (process.env.USERCREDITS_BASE_URL && process.env.USERCREDITS_API_KEY) {
    if (!process.env.USERCREDITS_API_KEY.startsWith('ck_test_')) throw new Error('Refusing to run the tests with a key that is not a sandbox key (ck_test_...).');
    console.log(`\nTests run against the UserCredits API at ${process.env.USERCREDITS_BASE_URL}\n`);
    return;
  }
  const stub = await startStub();
  process.env.USERCREDITS_BASE_URL = stub.url;
  process.env.USERCREDITS_API_KEY = stub.apiKey;
  console.log(`\nTests run against the in-memory stand-in at ${stub.url}\n`);
  return () => stub.close();
}
