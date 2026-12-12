import assert from 'node:assert/strict';
import { isNewAccount, NEW_ACCOUNT_WINDOW_MS } from '../src/lib/ad-conversions';

const now = Date.parse('2026-12-12T20:00:00Z');
// A sign-up counts only for an account created within the last 24 hours.
assert.equal(NEW_ACCOUNT_WINDOW_MS, 24 * 60 * 60 * 1000);
assert.equal(isNewAccount('2026-12-12T19:59:00Z', now), true);
assert.equal(isNewAccount('2026-12-11T20:30:00Z', now), true);
assert.equal(isNewAccount('2026-12-11T19:00:00Z', now), false, 'a returning user signing in is not a sign-up');
assert.equal(isNewAccount(undefined, now), false);
console.log('PASS: only accounts created in the last 24 hours count as sign-ups');

// Consent is required before ad tracking in the campaign markets UK, Ireland and Canada.
const { readFileSync } = await import('node:fs');
const consent = readFileSync('src/lib/consent.ts', 'utf8');
const list = consent.match(/"([A-Z,-]+)"\.split/)?.[1].split(',') ?? [];
for (const c of ['GB', 'IE', 'CA']) assert.ok(list.includes(c), `${c} must see the cookie banner`);
for (const c of ['US', 'AU', 'NZ']) assert.ok(!list.includes(c), `${c} does not need the banner`);
console.log('PASS: the banner is asked in the UK, Ireland and Canada, not in the US, Australia or New Zealand');
