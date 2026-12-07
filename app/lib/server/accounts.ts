import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import { getDb } from "./db";
import { sendSms } from "./sms";

export function normalizePhone(value: string): string {
  const phone = value.replace(/[\s()-]/g, "");
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) {
    throw new Error("Enter a phone number with country code, such as +251912345678.");
  }
  return phone;
}

export function hashPhoneCode(code: string): string {
  const secret = process.env.OTP_HASH_SECRET;
  if (!secret) throw new Error("OTP_HASH_SECRET must be configured.");
  return createHmac("sha256", secret).update(code).digest("hex");
}

export function phoneCodeMatches(code: string, hash: string): boolean {
  const submittedHash = Buffer.from(hashPhoneCode(code), "hex");
  const expectedHash = Buffer.from(hash, "hex");
  return submittedHash.length === expectedHash.length &&
    timingSafeEqual(submittedHash, expectedHash);
}

export async function sendPhoneVerification(
  phoneValue: string,
  name: string,
  purpose: "signup" | "profile",
  userId?: string,
): Promise<{ verificationId: string; demoCode?: string }> {
  const phone = normalizePhone(phoneValue);
  if (!name.trim()) throw new Error("Enter your full name.");
  if (purpose === "profile" && !userId) {
    throw new Error("Sign in before verifying your account phone.");
  }

  const registeredPhone = await getDb().query<{ user_id: string }>(
    "SELECT user_id FROM customer_profiles WHERE phone_e164 = $1",
    [phone],
  );
  if (
    registeredPhone.rows[0] &&
    purpose === "profile" &&
    registeredPhone.rows[0].user_id !== userId
  ) {
    throw new Error("This phone number is already connected to an account.");
  }

  const recent = await getDb().query<{ count: string; last_sent_at: Date | null }>(
    `SELECT COUNT(*)::text AS count, MAX(created_at) AS last_sent_at
       FROM phone_verifications
      WHERE phone_e164 = $1 AND purpose = $2
        AND created_at > now() - interval '1 hour'`,
    [phone, purpose],
  );
  const count = Number(recent.rows[0]?.count || 0);
  const lastSentAt = recent.rows[0]?.last_sent_at;
  if (count >= 5 || (lastSentAt && Date.now() - lastSentAt.getTime() < 60_000)) {
    throw new Error("Please wait before requesting another verification code.");
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const codeHash = hashPhoneCode(code);
  const inserted = await getDb().query<{ id: string }>(
    `INSERT INTO phone_verifications
       (phone_e164, purpose, code_hash, user_id, expires_at)
     VALUES ($1, $2, $3, $4, now() + interval '10 minutes')
     RETURNING id`,
    [phone, purpose, codeHash, userId || null],
  );
  const verificationId = inserted.rows[0]?.id;
  if (!verificationId) throw new Error("Could not create a phone verification.");

  try {
    const result = await sendSms(phone, `Your Mesbo verification code is ${code}. It expires in 10 minutes.`);
    return {
      verificationId,
      ...(result.mocked && process.env.NODE_ENV !== "production" ? { demoCode: code } : {}),
    };
  } catch (error) {
    await getDb().query("DELETE FROM phone_verifications WHERE id = $1", [verificationId]);
    throw error;
  }
}

export async function verifySignupCode(
  phoneValue: string,
  code: string,
  name: string,
) {
  const phone = normalizePhone(phoneValue);
  if (!/^\d{6}$/.test(code) || !name.trim()) return null;

  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const verification = await client.query<{
      id: string;
      code_hash: string;
      attempts: number;
    }>(
      `SELECT id, code_hash, attempts
         FROM phone_verifications
        WHERE phone_e164 = $1 AND purpose = 'signup'
          AND consumed_at IS NULL AND expires_at > now()
        ORDER BY created_at DESC
        LIMIT 1
        FOR UPDATE`,
      [phone],
    );
    const challenge = verification.rows[0];
    if (!challenge || challenge.attempts >= 5) {
      await client.query("ROLLBACK");
      return null;
    }

    const matches = phoneCodeMatches(code, challenge.code_hash);
    if (!matches) {
      await client.query(
        "UPDATE phone_verifications SET attempts = attempts + 1 WHERE id = $1",
        [challenge.id],
      );
      await client.query("COMMIT");
      return null;
    }

    const existing = await client.query<{ id: string; display_name: string }>(
      `SELECT users.id, users.display_name
         FROM auth_identities identity
         JOIN app_users users ON users.id = identity.user_id
        WHERE identity.provider = 'phone' AND identity.provider_subject = $1
        FOR UPDATE OF users`,
      [phone],
    );
    if (existing.rows[0]) {
      await client.query(
        "UPDATE phone_verifications SET consumed_at = now() WHERE id = $1",
        [challenge.id],
      );
      await client.query("COMMIT");
      return { id: existing.rows[0].id, name: existing.rows[0].display_name, phone };
    }

    const account = await client.query<{ id: string; display_name: string }>(
      `INSERT INTO app_users (display_name) VALUES ($1) RETURNING id, display_name`,
      [name.trim()],
    );
    const user = account.rows[0];
    if (!user) throw new Error("Could not create the customer account.");
    await client.query(
      "INSERT INTO user_roles (user_id, role) VALUES ($1, 'customer')",
      [user.id],
    );
    await client.query(
      `INSERT INTO customer_profiles (user_id, phone_e164, phone_verified_at)
       VALUES ($1, $2, now())`,
      [user.id, phone],
    );
    await client.query(
      `INSERT INTO auth_identities (user_id, provider, provider_subject, phone_e164, phone_verified_at)
       VALUES ($1, 'phone', $2, $2, now())`,
      [user.id, phone],
    );
    await client.query(
      "UPDATE phone_verifications SET consumed_at = now() WHERE id = $1",
      [challenge.id],
    );
    await client.query("COMMIT");
    return { id: user.id, name: user.display_name, phone };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function findGoogleAccount(
  subject: string,
  name: string,
  email: string,
  isAdmin: boolean,
) {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{ user_id: string }>(
      `SELECT user_id FROM auth_identities
        WHERE provider = 'google' AND provider_subject = $1`,
      [subject],
    );
    if (existing.rows[0]) {
      await client.query(
        "UPDATE app_users SET display_name = $2 WHERE id = $1",
        [existing.rows[0].user_id, name],
      );
      await client.query(
        "UPDATE customer_profiles SET email = $2 WHERE user_id = $1",
        [existing.rows[0].user_id, email],
      );
      if (isAdmin) {
        await client.query(
          "INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin') ON CONFLICT DO NOTHING",
          [existing.rows[0].user_id],
        );
      }
      await client.query("COMMIT");
      return existing.rows[0].user_id;
    }

    const created = await client.query<{ id: string }>(
      "INSERT INTO app_users (display_name) VALUES ($1) RETURNING id",
      [name],
    );
    const userId = created.rows[0]?.id;
    if (!userId) throw new Error("Could not create the Google customer account.");
    await client.query(
      "INSERT INTO user_roles (user_id, role) VALUES ($1, $2)",
      [userId, isAdmin ? "admin" : "customer"],
    );
    await client.query(
      "INSERT INTO customer_profiles (user_id, email) VALUES ($1, $2)",
      [userId, email],
    );
    await client.query(
      `INSERT INTO auth_identities (user_id, provider, provider_subject, email)
       VALUES ($1, 'google', $2, $3)`,
      [userId, subject, email],
    );
    await client.query("COMMIT");
    return userId;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function attachVerifiedPhone(
  userId: string,
  phoneValue: string,
  code: string,
  name: string,
) {
  const phone = normalizePhone(phoneValue);
  if (!/^\d{6}$/.test(code) || !name.trim()) return false;

  const client: PoolClient = await getDb().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{
      id: string;
      code_hash: string;
      attempts: number;
    }>(
      `SELECT id, code_hash, attempts
         FROM phone_verifications
        WHERE phone_e164 = $1 AND purpose = 'profile'
          AND user_id = $2 AND consumed_at IS NULL AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [phone, userId],
    );
    const challenge = result.rows[0];
    if (!challenge || challenge.attempts >= 5) {
      await client.query("ROLLBACK");
      return false;
    }

    if (!phoneCodeMatches(code, challenge.code_hash)) {
      await client.query(
        "UPDATE phone_verifications SET attempts = attempts + 1 WHERE id = $1",
        [challenge.id],
      );
      await client.query("COMMIT");
      return false;
    }
    await client.query(
      "UPDATE app_users SET display_name = $2 WHERE id = $1",
      [userId, name.trim()],
    );
    await client.query(
      `UPDATE customer_profiles
          SET phone_e164 = $2, phone_verified_at = now()
        WHERE user_id = $1`,
      [userId, phone],
    );
    await client.query(
      `INSERT INTO auth_identities (user_id, provider, provider_subject, phone_e164, phone_verified_at)
       VALUES ($1, 'phone', $2, $2, now())
       ON CONFLICT (provider, provider_subject)
       DO UPDATE SET phone_verified_at = now()`,
      [userId, phone],
    );
    await client.query(
      "UPDATE phone_verifications SET consumed_at = now() WHERE id = $1",
      [challenge.id],
    );
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
