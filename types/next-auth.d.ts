import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      profileImage: string | null;
      phone: string | null;
      phoneVerified: boolean;
      mustChangePassword: boolean;
      accountStatus: "active" | "suspended" | "deleted";
      authMethod: "google" | "phone" | "email";
      roles: Array<"customer" | "admin" | "delivery" | "service_owner">;
    } & DefaultSession["user"];
  }
}
