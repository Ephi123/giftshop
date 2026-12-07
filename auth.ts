import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { getDb } from "./app/lib/server/db";
import { findGoogleAccount, verifySignupCode } from "./app/lib/server/accounts";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    ...(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET ? [Google] : []),
    Credentials({
      id: "phone-otp",
      name: "Phone verification",
      credentials: {
        phone: { label: "Phone number", type: "tel" },
        code: { label: "Verification code", type: "text" },
        name: { label: "Full name", type: "text" },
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
      return true;
    },
    async session({ session, token }) {
      if (!session.user || !token.sub) return session;
      const result = await getDb().query<{
        display_name: string;
        email: string | null;
        phone_e164: string | null;
        phone_verified_at: Date | null;
        roles: string[];
      }>(
        `SELECT users.display_name, profiles.email, profiles.phone_e164, profiles.phone_verified_at,
                COALESCE((
                  SELECT array_agg(user_roles.role)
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
          (role): role is "customer" | "admin" | "delivery" =>
            role === "customer" || role === "admin" || role === "delivery",
        );
        session.user.id = token.sub;
        session.user.name = account.display_name;
        if (account.email) session.user.email = account.email;
        session.user.phone = account.phone_e164;
        session.user.phoneVerified = Boolean(account.phone_verified_at);
        session.user.roles = validRoles;
      }
      return session;
    },
  },
});
