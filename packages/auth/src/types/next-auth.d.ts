import "next-auth";
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  // The adapter hands the session callback the whole User row.
  interface User {
    phoneNumber?: string | null;
  }

  interface Session {
    user: {
      id: string;
      phoneNumber: string | null;
    } & DefaultSession["user"];
  }
}
