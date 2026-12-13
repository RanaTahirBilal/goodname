'use client';

/**
 * The right-hand side of the header, which has to know who you are.
 *
 * It said "Sign in" to everybody, including somebody already signed in, and
 * there was no way out of a session from anywhere in the product: a customer
 * could reach their own account only through the "Your data" link in the
 * footer, and could not sign out at all. `/api/auth/me` and
 * `/api/auth/signout` both existed, both tested, with no caller in the
 * interface. That is rule 16af exactly, and the staff console had had its
 * sign-out button the whole time.
 *
 * ## Why this is a client component rather than the layout reading the cookie
 *
 * The layout wraps every page, the marketing pages included. Reading cookies
 * there makes the whole site dynamic to render a single word in the header,
 * which trades the static homepage for a nav label. So the header stays
 * static and this asks afterwards.
 *
 * The cost is that the answer arrives a moment late, and the honest way to
 * spend it is to show nothing until we know. Guessing "Sign in" and swapping
 * it for an address is worse than a brief gap: the gap is a page still
 * loading, whereas the swap tells somebody they are signed out and then
 * corrects itself.
 */
import { useEffect, useState } from 'react';

/**
 * Dispatched when the session changes without a page load.
 *
 * Signing in happens on the sign-in page itself, which never navigates: the
 * form swaps to a confirmation panel in place. So the header, which asked
 * who you were when the page loaded, went on saying "Sign in" to somebody
 * who had just signed in, until they clicked something. A page load fixed
 * it, which is exactly the kind of defect that survives testing by hand.
 *
 * Signing out does reload, so it needs no event. This is here for the
 * transition that does not.
 */
export const SESSION_CHANGED = 'rep:session-changed';

interface Me {
  signedIn: boolean;
  verified: boolean;
  email: string | null;
}

export function SessionNav() {
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let live = true;

    const ask = () =>
      fetch('/api/auth/me')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (live && data) setMe(data as Me);
        })
      /**
       * A header is not worth an error state. If this fails the slot stays
       * empty, every other route into the account still works, and nothing
       * tells the reader something is wrong with their session when the only
       * thing that failed was one request for a label.
       */
        .catch(() => {});

    ask();
    window.addEventListener(SESSION_CHANGED, ask);

    return () => {
      live = false;
      window.removeEventListener(SESSION_CHANGED, ask);
    };
  }, []);

  if (me === null) return null;

  /**
   * An anonymous session is not a signed-in person.
   *
   * Running an audit without an account creates a real session, so `signedIn`
   * is true for a visitor who has never given us an address. Showing them an
   * account link and a sign-out would be claiming they have an account. The
   * verified flag is the one that means what the header needs.
   */
  if (!me.verified) {
    return (
      <a href="/signin" className="small" style={{ fontWeight: 600 }}>
        Sign in
      </a>
    );
  }

  return (
    <>
      {/*
        Not `nav-compact`. That class hides "Check My Reputation" on a phone,
        and wearing it here left a signed-in customer on a phone looking at
        "Sign out" on its own, with their account reachable only from the
        footer again. Two short words fit beside it at 375px.
      */}
      <a
        href="/account"
        className="small"
        style={{ fontWeight: 600, whiteSpace: 'nowrap' }}
        title={me.email ?? undefined}
      >
        {/*
          "Account", not "Your account". The longer label pushed the wordmark
          onto two lines at 375px once there were two items here instead of
          one, which is the sort of thing that only shows up on a phone.
        */}
        Account
      </a>
      <button
        type="button"
        className="small"
        /**
         * Drawn as the link beside it, because that is what it behaves like.
         * A button carries none of the surrounding type by default, and the
         * `font` shorthand would undo `.small` rather than inherit it, so the
         * family is inherited and the size and colour are left to the class.
         */
        style={{
          fontWeight: 600,
          background: 'none',
          border: 'none',
          padding: 0,
          cursor: 'pointer',
          fontFamily: 'inherit',
          textDecoration: 'underline',
          whiteSpace: 'nowrap',
        }}
        onClick={async () => {
          await fetch('/api/auth/signout', { method: 'POST' });
          // A full load rather than a router push: the session is gone, and
          // every cached server render made for it should go with it.
          window.location.href = '/';
        }}
      >
        Sign out
      </button>
    </>
  );
}
