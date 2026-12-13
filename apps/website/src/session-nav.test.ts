/**
 * The header knows who you are, and says so carefully.
 *
 * Two routes existed for weeks with no caller anywhere in the interface:
 * `/api/auth/me` and `/api/auth/signout`, both tested, both unreachable. A
 * customer could not sign out of this product at all, and reached their own
 * account only through a link in the footer, while the staff console had had
 * its sign-out button since the day it was written. Rule 16af is about
 * exactly that gap: a right nobody can exercise is not a right.
 *
 * Tested as source text because `SessionNav.tsx` is JSX and Node's type
 * stripping cannot load it. That is weaker than mounting the component, so
 * these assert the decisions rather than the rendering: which signal the
 * header believes, and that the two routes have a caller.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..', 'app');

const NAV = readFileSync(join(app, 'components', 'SessionNav.tsx'), 'utf8');
const LAYOUT = readFileSync(join(app, 'layout.tsx'), 'utf8');
const SIGNIN = readFileSync(join(app, 'signin', 'SignInClient.tsx'), 'utf8');

test('the header is the session component, not a hardcoded link', () => {
  assert.match(LAYOUT, /<SessionNav \/>/, 'the header no longer asks who the reader is');

  const nav = LAYOUT.slice(LAYOUT.indexOf('<nav'), LAYOUT.indexOf('</nav>'));
  assert.doesNotMatch(
    nav,
    /href="\/signin"/,
    'the header links to sign-in unconditionally again, which is what it said to signed-in customers'
  );
});

/**
 * The distinction the whole component turns on.
 *
 * Running an audit without an account creates a real session, so `signedIn`
 * is true for somebody who has never given us an address. Branching on it
 * would offer a visitor an account page and a sign-out for an account they
 * do not have. `verified` is the flag that means what the header needs.
 */
test('an anonymous session is not treated as a signed-in person', () => {
  assert.match(NAV, /!me\.verified/, 'the header no longer branches on the verified flag');

  const branch = NAV.slice(NAV.indexOf('if (!me.verified)'), NAV.indexOf('Account'));
  assert.match(branch, /Sign in/, 'an unverified session is no longer offered sign-in');
});

test('the unknown state renders nothing rather than guessing', () => {
  assert.match(
    NAV,
    /if \(me === null\) return null;/,
    'the header now shows a guess while it waits, which tells a signed-in reader they are signed out'
  );
});

test('signing out has a caller, and ends the session server side', () => {
  assert.match(NAV, /'\/api\/auth\/signout'/, 'nothing in the interface calls the sign-out route');
  assert.match(NAV, /method: 'POST'/);
  assert.match(
    NAV,
    /window\.location\.href/,
    'sign-out leaves server-rendered pages made for the old session on screen'
  );
});

/**
 * Signing in happens in place, so nothing reloads and the header would keep
 * its answer from page load. This is the defect that only shows up if you
 * actually sign in while watching the header, which is why it is pinned.
 */
test('signing in tells the header, because the page does not reload', () => {
  assert.match(NAV, /export const SESSION_CHANGED/, 'the session event is gone');
  assert.match(NAV, /addEventListener\(SESSION_CHANGED/, 'the header no longer listens for it');
  assert.match(NAV, /removeEventListener\(SESSION_CHANGED/, 'the listener is never removed');
  assert.match(
    SIGNIN,
    /dispatchEvent\(new Event\(SESSION_CHANGED\)\)/,
    'a successful sign-in no longer tells the header'
  );
});
