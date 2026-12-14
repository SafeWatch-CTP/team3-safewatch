import { hasCompletedProfile } from "@project/auth";

export function profileCompletionRedirect(
  phoneNumber: string | null | undefined,
) {
  return hasCompletedProfile(phoneNumber) ? null : "/signup";
}
