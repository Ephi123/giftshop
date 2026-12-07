import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      phone: string | null;
      phoneVerified: boolean;
      roles: Array<"customer" | "admin" | "delivery">;
    } & DefaultSession["user"];
  }
}
