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
      authMethod: "google" | "phone" | "email" | "telegram";
      roles: Array<"customer" | "admin" | "delivery" | "service_owner" | "shop_owner">;
      /** The parts of Admin this admin may use; null for a full admin (and for non-admins). */
      adminAreas: string[] | null;
      /** Delivery cities a limited admin works in; empty means every city. */
      adminCities: string[];
    } & DefaultSession["user"];
  }
}
