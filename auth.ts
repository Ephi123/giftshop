import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { getDb } from "./app/lib/server/db";
import {
  authenticateEmailAccount,
  findGoogleAccount,
  verifySignupCode,
} from "./app/lib/server/accounts";
import { signInWithTelegram } from "./app/lib/server/telegramAuth";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    ...(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET ? [Google] : []),
    Credentials({
      id: "email-password",
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (
          typeof credentials?.email !== "string" ||
          typeof credentials.password !== "string"
        ) return null;
        return authenticateEmailAccount(credentials.email, credentials.password);
      },
    }),
    Credentials({
      id: "phone-otp",
      name: "Phone verification",
      credentials: {
        phone: { label: "Phone number", type: "tel" },
        code: { label: "Verification code", type: "text" },
        name: { label: "Full name", type: "text" },
        password: { label: "New password", type: "password" },
      },
      async authorize(credentials) {
        if (
          typeof credentials?.phone !== "string" ||
          typeof credentials.code !== "string" ||
          typeof credentials.name !== "string"
        ) {
          return null;
        }
        return verifySignupCode(
          credentials.phone,
          credentials.code,
          credentials.name,
          typeof credentials.password === "string" && credentials.password ? credentials.password : undefined,
        );
      },
    }),
    Credentials({
      // Inside the Telegram Mini App: Telegram's signed data, checked with the bot token.
      id: "telegram",
      name: "Telegram",
      credentials: {
        initData: { label: "Telegram data", type: "text" },
        contact: { label: "Shared phone number", type: "text" },
        create: { label: "Create an account", type: "text" },
      },
      async authorize(credentials) {
        if (typeof credentials?.initData !== "string") return null;
        return signInWithTelegram(
          credentials.initData,
          typeof credentials.contact === "string" ? credentials.contact : "",
          credentials.create === "1",
        );
      },
    }),
  ],
  session: { strategy: "jwt" },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider !== "google") return true;
      if (
        typeof account.providerAccountId !== "string" ||
        typeof user.email !== "string" ||
        !user.email ||
        (profile && "email_verified" in profile && profile.email_verified !== true)
      ) {
        return false;
      }
      user.id = await findGoogleAccount(
        account.providerAccountId,
        user.name?.trim() || user.email,
        user.email,
        (process.env.MESBO_ADMIN_EMAILS || "")
          .split(",")
          .map((address) => address.trim().toLowerCase())
          .includes(user.email.toLowerCase()),
      );
      const accountStatus = await getDb().query<{ account_status: string }>(
        "SELECT account_status FROM app_users WHERE id = $1",
        [user.id],
      );
      return accountStatus.rows[0]?.account_status === "active";
    },
    async session({ session, token }) {
      if (!session.user) return session;
      session.user.roles = [];
      session.user.adminAreas = null;
      session.user.adminCities = [];
      session.user.accountStatus = "deleted";
      if (!token.sub) return session;
      const result = await getDb().query<{
        display_name: string;
        profile_image: string | null;
        email: string | null;
        phone_e164: string | null;
        phone_verified_at: Date | null;
        must_change_password: boolean;
        account_status: "active" | "suspended" | "deleted";
        auth_method: string;
        roles: string[];
      }>(
        `SELECT users.display_name, users.profile_image, users.must_change_password,
                users.account_status,
                profiles.email, profiles.phone_e164, profiles.phone_verified_at,
                COALESCE((
                  SELECT identity.provider::text
                    FROM auth_identities identity
                   WHERE identity.user_id = users.id
                   ORDER BY CASE identity.provider
                     WHEN 'email_password' THEN 0
                     WHEN 'google' THEN 1
                     WHEN 'telegram' THEN 2
                     ELSE 3
                   END
                   LIMIT 1
                ), 'phone') AS auth_method,
                COALESCE((
                  SELECT array_agg(user_roles.role::text)
                    FROM user_roles WHERE user_roles.user_id = users.id
                ), '{}') AS roles
           FROM app_users users
           LEFT JOIN customer_profiles profiles ON profiles.user_id = users.id
          WHERE users.id = $1`,
        [token.sub],
      );
      const account = result.rows[0];
      if (account) {
        const validRoles = account.roles.filter(
          (role): role is "customer" | "admin" | "delivery" | "service_owner" | "shop_owner" =>
            role === "customer" || role === "admin" || role === "delivery" || role === "service_owner" || role === "shop_owner",
        );
        session.user.id = token.sub;
        session.user.name = account.display_name;
        session.user.profileImage = account.profile_image;
        if (account.email) session.user.email = account.email;
        session.user.phone = account.phone_e164;
        session.user.phoneVerified = Boolean(account.phone_verified_at);
        session.user.mustChangePassword = account.must_change_password;
        session.user.accountStatus = account.account_status;
        session.user.authMethod = account.auth_method === "email_password"
          ? "email"
          : account.auth_method === "google" ? "google"
          : account.auth_method === "telegram" ? "telegram" : "phone";
        session.user.roles = account.account_status !== "active" || account.must_change_password
          ? []
          : validRoles;
        if (session.user.roles.includes("admin")) {
          // No row means a full admin. Before the table exists, nobody has limits yet.
          const limits = await getDb()
            .query<{ areas: string[]; cities: string[] | null }>("SELECT areas, city_ids::text[] AS cities FROM admin_permissions WHERE user_id = $1", [token.sub])
            .catch(() => getDb()
              .query<{ areas: string[]; cities: string[] | null }>("SELECT areas, NULL::text[] AS cities FROM admin_permissions WHERE user_id = $1", [token.sub])
              .catch(() => null));
          session.user.adminAreas = limits?.rows[0]?.areas ?? null;
          // Only a limited admin can be limited to cities.
          session.user.adminCities = limits?.rows[0] ? limits.rows[0].cities ?? [] : [];
        }
      }
      return session;
    },
  },
});
