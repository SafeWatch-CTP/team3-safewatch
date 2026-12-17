// Shown to a browser an under-13 answer marked. Names no age, so it does not
// suggest what answer would have worked (docs/specs/auth/github-oauth.md).
export const AGE_BLOCK_NOTICE =
  "SafeWatch isn't available to you, and the details you gave it have been deleted.";

export function getAuthErrorNotice(error: string | string[] | undefined) {
  const code = Array.isArray(error) ? error[0] : error;

  if (!code) return null;
  if (code === "OAuthAccessDenied") {
    return "GitHub authorization was canceled. You can try signing in again whenever you're ready.";
  }
  // Email linking is off (docs/specs/auth/github-oauth.md), so a retry fails the same way.
  if (code === "OAuthAccountNotLinked") {
    return "This GitHub account's email is already used by another SafeWatch account, so it can't sign you in. Trying again won't help: ask the SafeWatch team to review the account.";
  }

  return "GitHub sign-in could not be completed. Please try again.";
}
