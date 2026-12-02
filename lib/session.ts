// Session-expiry signal (2026-12-02).
//
// `http.request` removes the stored token the moment any call answers 401, but nothing told the
// rest of the app: AuthContext kept the user in memory, so the customer stayed on the main screens
// with every list silently empty and every save silently failing — no message, no way back except
// killing the app. Measured against the shipped 1.0.36 bundle: no "session expired" string exists
// in it at all, while `request()` has always thrown `Unauthorized` and deleted the token.
//
// This module is deliberately framework-free: the transport layer fires it, AuthContext listens to
// it, and a plain node process can exercise the rules below without React Native.
type Listener = () => void;

const listeners = new Set<Listener>();

// Several screens can fire at once when a token dies (Home + Leads + Profile all read on regain of
// focus). One expiry is one sign-out, not three.
const MIN_GAP_MS = 1500;
let lastFiredAt = 0;

export function onSessionExpired(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Tell every listener the session is gone. Returns true when the signal was delivered, false when
 * it was a duplicate inside the debounce window.
 *
 * A listener must never break the 401 path — the caller is already about to throw — so a throwing
 * listener is swallowed.
 */
export function notifySessionExpired(now: number = Date.now()): boolean {
  if (now - lastFiredAt < MIN_GAP_MS) return false;
  lastFiredAt = now;
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      /* a broken listener must not stop the sign-out */
    }
  });
  return true;
}

/** A fresh sign-in clears the debounce so the NEXT expiry is signalled immediately. */
export function resetSessionExpiry(): void {
  lastFiredAt = 0;
}
