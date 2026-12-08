// The once-per-session rule for the facilities coachmark, kept out of the
// component so it is testable without a DOM.
// Behavior: docs/specs/incidents/facilities-coachmark.md.

// The subset of Storage used here, so tests can pass a fake.
export type SessionStorageLike = Pick<Storage, "getItem" | "setItem">;

const SEEN_KEY = "safewatch:facilities-coachmark-seen";
const SEEN_VALUE = "1";

// sessionStorage can throw on access (blocked storage, some private modes).
export function sessionStore(): SessionStorageLike | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

// No storage means no memory of a dismissal, so the hint shows. Being wrong
// here costs the user one tap; staying silent costs them the control.
export function shouldOpenCoachmark(storage: SessionStorageLike | null): boolean {
  if (!storage) return true;
  try {
    return storage.getItem(SEEN_KEY) !== SEEN_VALUE;
  } catch {
    return true;
  }
}

export function markCoachmarkSeen(storage: SessionStorageLike | null): void {
  if (!storage) return;
  try {
    storage.setItem(SEEN_KEY, SEEN_VALUE);
  } catch {
    // A dismissal we can't record just means the hint returns next render.
  }
}
