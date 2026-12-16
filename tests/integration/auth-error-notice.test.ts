import { describe, expect, it } from "vitest";
import { getAuthErrorNotice } from "../../apps/web/app/_components/auth-error-notice";

describe("GitHub sign-in notices", () => {
  it("explains that authorization was canceled", () => {
    expect(getAuthErrorNotice("OAuthAccessDenied")).toContain("authorization was canceled");
  });

  it("shows a generic message for other callback errors", () => {
    const notice = getAuthErrorNotice("OAuthCallbackError");

    expect(notice).toContain("could not be completed");
    expect(notice).not.toContain("OAuthCallbackError");
  });

  it("says a GitHub email that belongs to another account won't sign in on retry", () => {
    const notice = getAuthErrorNotice("OAuthAccountNotLinked");

    expect(notice).toContain("already used by another SafeWatch account");
    expect(notice).toContain("Trying again won't help");
    expect(notice).not.toContain("OAuthAccountNotLinked");
  });

  it("does not show a notice when there is no error", () => {
    expect(getAuthErrorNotice(undefined)).toBeNull();
  });
});
