// The browser block an under-13 answer sets: docs/specs/auth/github-oauth.md.
// Read by the landing page and the sign-in callback; never imports next-auth,
// and reaches next/headers only inside a call, so the seam still loads anywhere.

export const AGE_BLOCK_COOKIE = "safewatch-age-block";
export const AGE_BLOCK_SECONDS = 24 * 60 * 60;

/** The Set-Cookie value that marks this browser. Secure whenever the app is served over https. */
export function ageBlockCookie(secure: boolean): string {
  return [
    `${AGE_BLOCK_COOKIE}=1`,
    "Path=/",
    `Max-Age=${AGE_BLOCK_SECONDS}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

/** Whether the current request comes from a marked browser. */
export async function isAgeBlocked(): Promise<boolean> {
  const { cookies } = await import("next/headers");
  return (await cookies()).get(AGE_BLOCK_COOKIE)?.value === "1";
}
