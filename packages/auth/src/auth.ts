import type {} from "./types/next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@project/db";
import NextAuth, { type NextAuthConfig } from "next-auth";
import GitHub from "next-auth/providers/github";
import { isAgeBlocked } from "./age-block";
import { getVerifiedGitHubEmail } from "./github-email";

// Exported as a named config so tests can assert on it without starting
// Auth.js: cookie handling is the library's default, and nothing overrides it.
export const authConfig: NextAuthConfig = {
  adapter: PrismaAdapter(prisma),
  session: { strategy: "database" },
  pages: { signIn: "/", error: "/" },
  providers: [
    GitHub({
      clientId: process.env.GITHUB_ID,
      clientSecret: process.env.GITHUB_SECRET,
      authorization: { params: { scope: "read:user user:email" } },
      allowDangerousEmailAccountLinking: false,
      profile: async (profile, tokens) => {
        if (!tokens.access_token) {
          throw new Error("GitHub did not return an access token");
        }

        const email = await getVerifiedGitHubEmail(tokens.access_token);
        return {
          id: String(profile.id),
          name: profile.name ?? profile.login,
          email,
          emailVerified: new Date(),
          image: profile.avatar_url,
        };
      },
    }),
  ],
  callbacks: {
    // Runs before the adapter creates or links anything, so a browser an
    // under-13 answer has marked signs in to nothing and writes no row
    // (docs/specs/auth/github-oauth.md).
    signIn: async () => !(await isAgeBlocked()),
    // `user` is the full User row the adapter loads with the session on every
    // request, so the phone number is read from it, not with another query.
    session: ({ session, user }) => {
      if (session.user) {
        session.user.id = user.id;
        session.user.phoneNumber = user.phoneNumber ?? null;
      }
      return session;
    },
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth(authConfig);
