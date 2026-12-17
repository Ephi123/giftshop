import {
  createHmac,
  randomBytes,
  randomInt,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import type { PoolClient } from "pg";
import { getDb } from "./db";
import { sendSms } from "./sms";
import { toE164Phone, validateNewPassword, validatePersonName } from "../validation";

const scrypt = promisify(scryptCallback);

function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email address.");
  }
  return email;
}

function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return scrypt(password, salt, 64).then((derived) =>
    `${salt.toString("hex")}:${(derived as Buffer).toString("hex")}`,
  );
}

async function passwordMatches(password: string, encoded: string): Promise<boolean> {
  const [saltHex, hashHex] = encoded.split(":");
  if (!/^[0-9a-f]{32}$/i.test(saltHex || "") || !/^[0-9a-f]{128}$/i.test(hashHex || "")) {
    return false;
  }
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), 64) as Buffer;
  const expected = Buffer.from(hashHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function adminEmails(): Set<string> {
  return new Set(
    (process.env.MESBO_ADMIN_EMAILS || "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export async function registerEmailAccount(
  nameValue: string,
  emailValue: string,
  password: string,
) {
  const name = nameValue.trim();
  const email = normalizeEmail(emailValue);
  if (validatePersonName(name)) throw new Error("Enter your name (2–70 characters, including letters).");
  if (password.length < 12 || password.length > 128) {
    throw new Error("Choose a password between 12 and 128 characters.");
  }

  const isAdmin = adminEmails().has(email);
  if (isAdmin && (!process.env.MESBO_ADMIN_INITIAL_PASSWORD ||
      password !== process.env.MESBO_ADMIN_INITIAL_PASSWORD)) {
    throw new Error("This admin email must be initialized with its private setup password.");
  }

  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query(
      "SELECT 1 FROM customer_profiles WHERE lower(email) = $1 FOR UPDATE",
      [email],
    );
    if (existing.rowCount) {
      await client.query("ROLLBACK");
      throw new Error("An account already uses this email. Sign in instead.");
    }

    const created = await client.query<{ id: string }>(
      `INSERT INTO app_users (display_name, must_change_password)
       VALUES ($1, $2) RETURNING id`,
      [name, isAdmin],
    );
    const userId = created.rows[0]?.id;
    if (!userId) throw new Error("Could not create the account.");
    await client.query(
      "INSERT INTO user_roles (user_id, role) VALUES ($1, $2)",
      [userId, isAdmin ? "admin" : "customer"],
    );
    await client.query(
      "INSERT INTO customer_profiles (user_id, email) VALUES ($1, $2)",
      [userId, email],
    );
    await client.query(
      `INSERT INTO auth_identities (user_id, provider, provider_subject, email, password_hash)
       VALUES ($1, 'email_password', $2, $2, $3)`,
      [userId, email, await hashPassword(password)],
    );
    await client.query("COMMIT");
    return { id: userId, name, email, mustChangePassword: isAdmin };
  } catch (error) {
    await client.query("ROLLBACK");
    if (
      typeof error === "object" && error !== null && "code" in error &&
      error.code === "23505"
    ) {
      throw new Error("An account already uses this email. Sign in instead.");
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function authenticateEmailAccount(loginValue: string, password: string) {
  let login: string;
  try {
    login = loginValue.includes("@")
      ? normalizeEmail(loginValue)
      : normalizePhone(loginValue);
  } catch {
    return null;
  }
  if (!password || password.length > 128) return null;

  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO email_login_attempts (email) VALUES ($1)
       ON CONFLICT (email) DO NOTHING`,
      [login],
    );
    const attempts = await client.query<{ failed_attempts: number; locked_until: Date | null }>(
      "SELECT failed_attempts, locked_until FROM email_login_attempts WHERE email = $1 FOR UPDATE",
      [login],
    );
    const attempt = attempts.rows[0];
    if (attempt?.locked_until && attempt.locked_until.getTime() > Date.now()) {
      await client.query("COMMIT");
      return null;
    }

    const identity = await client.query<{ id: string; name: string; email: string | null; password_hash: string }>(
      `SELECT users.id::text, users.display_name AS name,
              profiles.email, identity.password_hash
         FROM auth_identities identity
         JOIN app_users users ON users.id = identity.user_id
         JOIN customer_profiles profiles ON profiles.user_id = users.id
        WHERE identity.provider = 'email_password'
          AND users.account_status = 'active'
          AND (
            identity.provider_subject = $1
            -- Phone sign-in also works for accounts whose password identity is keyed by email.
            OR (profiles.phone_e164 = $1 AND profiles.phone_verified_at IS NOT NULL)
          )
        LIMIT 1`,
      [login],
    );
    const account = identity.rows[0];
    const matches = await passwordMatches(
      password,
      account?.password_hash || `${"0".repeat(32)}:${"0".repeat(128)}`,
    );
    if (!account || !matches) {
      await client.query(
        `UPDATE email_login_attempts
            SET failed_attempts = CASE
                  WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1
                  ELSE failed_attempts + 1
                END,
                locked_until = CASE
                  WHEN (CASE
                    WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1
                    ELSE failed_attempts + 1
                  END) >= 5 THEN now() + interval '15 minutes'
                  ELSE NULL
                END,
                updated_at = now()
          WHERE email = $1`,
        [login],
      );
      await client.query("COMMIT");
      return null;
    }

    await client.query(
      "UPDATE email_login_attempts SET failed_attempts = 0, locked_until = NULL, updated_at = now() WHERE email = $1",
      [login],
    );
    await client.query("COMMIT");
    return { id: account.id, name: account.name, email: account.email };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Asks for the password again before something important, such as withdrawing money. Five wrong
 * ones stop it for 15 minutes, apart from the count for signing in.
 */
export async function checkAccountPassword(userId: string, password: string): Promise<"ok" | "wrong" | "locked" | "none"> {
  const key = `confirm:${userId}`;
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const identity = await client.query<{ password_hash: string }>(
      "SELECT password_hash FROM auth_identities WHERE user_id = $1 AND provider = 'email_password' AND password_hash IS NOT NULL",
      [userId],
    );
    if (!identity.rowCount) {
      await client.query("ROLLBACK");
      return "none";
    }
    await client.query("INSERT INTO email_login_attempts (email) VALUES ($1) ON CONFLICT (email) DO NOTHING", [key]);
    const attempts = await client.query<{ failed_attempts: number; locked_until: Date | null }>(
      "SELECT failed_attempts, locked_until FROM email_login_attempts WHERE email = $1 FOR UPDATE",
      [key],
    );
    const { failed_attempts: failed, locked_until: lockedUntil } = attempts.rows[0];
    if (lockedUntil && lockedUntil.getTime() > Date.now()) {
      await client.query("COMMIT");
      return "locked";
    }
    let matches = false;
    if (password && password.length <= 128) {
      // Someone may have more than one way to sign in with a password.
      for (const row of identity.rows) matches = await passwordMatches(password, row.password_hash) || matches;
    }
    const count = matches ? 0 : (lockedUntil ? 0 : failed) + 1;
    await client.query(
      `UPDATE email_login_attempts SET failed_attempts = $2, updated_at = now(),
              locked_until = CASE WHEN $2 >= 5 THEN now() + interval '15 minutes' END WHERE email = $1`,
      [key, count],
    );
    await client.query("COMMIT");
    return matches ? "ok" : count >= 5 ? "locked" : "wrong";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function changeAccountPassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  mustChangePassword: boolean,
) {
  if (newPassword.length < 12 || newPassword.length > 128) {
    throw new Error("Choose a new password between 12 and 128 characters.");
  }
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const identity = await client.query<{
      email: string | null;
      phone_e164: string | null;
      phone_verified_at: Date | null;
      password_hash: string | null;
    }>(
      `SELECT profiles.email, profiles.phone_e164, profiles.phone_verified_at,
              identity.password_hash
         FROM customer_profiles profiles
         LEFT JOIN auth_identities identity
           ON identity.user_id = profiles.user_id
          AND identity.provider = 'email_password'
        WHERE profiles.user_id = $1
        FOR UPDATE OF profiles`,
      [userId],
    );
    const account = identity.rows[0];
    const login = account?.email?.toLowerCase() ||
      (account?.phone_verified_at ? account.phone_e164 : null);
    if (!account || !login) {
      await client.query("ROLLBACK");
      throw new Error("Add an email address or verify a phone number before setting a password.");
    }
    if (
      account.password_hash &&
      !mustChangePassword &&
      !(await passwordMatches(currentPassword, account.password_hash))
    ) {
      await client.query("ROLLBACK");
      throw new Error("Your current password is incorrect.");
    }

    const nextHash = await hashPassword(newPassword);
    await client.query(
      `INSERT INTO auth_identities
         (user_id, provider, provider_subject, email, password_hash)
       VALUES ($1, 'email_password', $2, $4, $3)
       ON CONFLICT (provider, provider_subject)
       DO UPDATE SET password_hash = EXCLUDED.password_hash`,
      [userId, login, nextHash, account.email],
    );
    await client.query(
      "UPDATE app_users SET must_change_password = false WHERE id = $1",
      [userId],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function createDeliveryAccount(name: string, email: string, phone: string, password: string) {
  return createStaffAccount(name, email, phone, password, null);
}

/** An account for someone who sells services; the admin says which kind. */
export function createServiceOwnerAccount(
  name: string, email: string, phone: string, password: string,
  business: { businessName: string; serviceType: string },
) {
  return createStaffAccount(name, email, phone, password, business);
}

/** An account for someone who sells their own products of one kind (a shop category). */
export function createShopOwnerAccount(
  name: string, email: string, phone: string, password: string,
  shop: { businessName: string; categoryId: string },
) {
  return createStaffAccount(name, email, phone, password, null, shop);
}

/** An account the admin makes: a delivery person, or with a business, a service or shop owner. */
async function createStaffAccount(
  nameValue: string,
  emailValue: string,
  phoneValue: string,
  password: string,
  business: { businessName: string; serviceType: string } | null,
  shop: { businessName: string; categoryId: string } | null = null,
) {
  const name = nameValue.trim();
  const email = normalizeEmail(emailValue);
  const phone = normalizePhone(phoneValue);
  if (validatePersonName(name)) throw new Error("Enter a name of 2–70 characters, including letters.");
  if (password.length < 12 || password.length > 128) {
    throw new Error("Choose a temporary password between 12 and 128 characters.");
  }
  if (adminEmails().has(email)) {
    throw new Error("Use a different email address for this account.");
  }

  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const created = await client.query<{ id: string }>(
      `INSERT INTO app_users (display_name, must_change_password)
       VALUES ($1, true) RETURNING id`,
      [name],
    );
    const userId = created.rows[0]?.id;
    if (!userId) throw new Error("Could not create the account.");

    await client.query(
      `INSERT INTO customer_profiles (user_id, email, phone_e164, phone_verified_at)
       VALUES ($1, $2, $3, now())`,
      [userId, email, phone],
    );
    await client.query(
      "INSERT INTO user_roles (user_id, role) VALUES ($1, $2)",
      [userId, business ? "service_owner" : shop ? "shop_owner" : "delivery"],
    );
    if (shop) {
      await client.query(
        "INSERT INTO shop_owner_profiles (user_id, business_name, category_id) VALUES ($1, $2, $3)",
        [userId, shop.businessName, shop.categoryId],
      );
    } else if (business) {
      await client.query(
        "INSERT INTO service_owner_profiles (user_id, business_name, service_type) VALUES ($1, $2, $3)",
        [userId, business.businessName, business.serviceType],
      );
    } else {
      await client.query(
        `INSERT INTO delivery_profiles (user_id, phone_e164, phone_verified_at, active)
         VALUES ($1, $2, now(), true)`,
        [userId, phone],
      );
    }
    await client.query(
      `INSERT INTO auth_identities (user_id, provider, provider_subject, email, password_hash)
       VALUES ($1, 'email_password', $2, $2, $3)`,
      [userId, email, await hashPassword(password)],
    );
    await client.query("COMMIT");
    return { id: userId, name, email, phone };
  } catch (error) {
    await client.query("ROLLBACK");
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      throw new Error("An account already uses this email or phone number.");
    }
    throw error;
  } finally {
    client.release();
  }
}

export function normalizePhone(value: string): string {
  const phone = toE164Phone(value);
  if (!phone) {
    throw new Error("Enter a valid phone number, such as 0912 345 678 or +251 912 345 678.");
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
  if (validatePersonName(name)) throw new Error("Enter your full name (2–70 characters, including letters).");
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
    const result = await sendSms(phone, `Your Mesob verification code is ${code}. It expires in 10 minutes.`);
    return {
      verificationId,
      ...(result.mocked && process.env.NODE_ENV !== "production" ? { demoCode: code } : {}),
    };
  } catch (error) {
    await getDb().query("DELETE FROM phone_verifications WHERE id = $1", [verificationId]);
    throw error;
  }
}

type PhoneAccount = { id: string; display_name: string; account_status: string; has_password: boolean };

// The account that owns a phone number: a phone sign-up, or an email/Google
// account whose phone was verified later.
async function findPhoneAccount(client: PoolClient, phone: string, lock: boolean): Promise<PhoneAccount | undefined> {
  const result = await client.query<PhoneAccount>(
    `SELECT users.id::text, users.display_name, users.account_status,
            EXISTS (
              SELECT 1 FROM auth_identities password_identity
               WHERE password_identity.user_id = users.id
                 AND password_identity.provider = 'email_password'
                 AND password_identity.password_hash IS NOT NULL
            ) AS has_password
       FROM app_users users
      WHERE users.id IN (
              SELECT identity.user_id FROM auth_identities identity
               WHERE identity.provider = 'phone' AND identity.provider_subject = $1
              UNION
              SELECT profiles.user_id FROM customer_profiles profiles
               WHERE profiles.phone_e164 = $1 AND profiles.phone_verified_at IS NOT NULL
            )
      ORDER BY users.created_at
      LIMIT 1
      ${lock ? "FOR UPDATE OF users" : ""}`,
    [phone],
  );
  return result.rows[0];
}

/**
 * Step 2 of phone sign-up: checks the SMS code without using it up, so the
 * person can go on to choose a password. Wrong codes count toward the
 * 5-try limit. The code is used up when the account is created.
 */
export async function checkSignupCode(
  phoneValue: string,
  code: string,
): Promise<{ ok: true; existingAccount: boolean; hasPassword: boolean } | { ok: false; error: string }> {
  let phone: string;
  try {
    phone = normalizePhone(phoneValue);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Enter a valid phone number." };
  }
  if (!/^\d{6}$/.test(code)) return { ok: false, error: "The verification code is exactly 6 digits." };

  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const verification = await client.query<{ id: string; code_hash: string; attempts: number }>(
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
      return { ok: false, error: "That code has expired or had too many tries. Request a new code." };
    }
    if (!phoneCodeMatches(code, challenge.code_hash)) {
      await client.query("UPDATE phone_verifications SET attempts = attempts + 1 WHERE id = $1", [challenge.id]);
      await client.query("COMMIT");
      return { ok: false, error: "That code is incorrect. Check the SMS and try again." };
    }
    const account = await findPhoneAccount(client, phone, false);
    await client.query("COMMIT");
    if (account && account.account_status !== "active") {
      return { ok: false, error: "This account can't be used. Contact Mesob support." };
    }
    return { ok: true, existingAccount: Boolean(account), hasPassword: Boolean(account?.has_password) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function setPhoneAccountPassword(client: PoolClient, userId: string, phone: string, password: string) {
  const hash = await hashPassword(password);
  const updated = await client.query(
    `UPDATE auth_identities SET password_hash = $2
      WHERE user_id = $1 AND provider = 'email_password'`,
    [userId, hash],
  );
  if (!updated.rowCount) {
    await client.query(
      `INSERT INTO auth_identities (user_id, provider, provider_subject, phone_e164, phone_verified_at, password_hash)
       VALUES ($1, 'email_password', $2, $2, now(), $3)`,
      [userId, phone, hash],
    );
  }
  await client.query("UPDATE app_users SET must_change_password = false WHERE id = $1", [userId]);
  // A fresh password starts with a clean sign-in record for this number.
  await client.query("DELETE FROM email_login_attempts WHERE email = $1", [phone]);
}

/**
 * Signs in with a phone code. Account sign-up always passes a password, which
 * becomes the password for signing in with this phone number later (or
 * replaces a forgotten one). Gift recipients opening a message pass no password.
 */
export async function verifySignupCode(
  phoneValue: string,
  code: string,
  name: string,
  password?: string,
) {
  const phone = normalizePhone(phoneValue);
  if (!/^\d{6}$/.test(code) || !name.trim()) return null;
  if (password !== undefined && validateNewPassword(password)) return null;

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

    await client.query(
      "UPDATE phone_verifications SET consumed_at = now() WHERE id = $1",
      [challenge.id],
    );
    const existing = await findPhoneAccount(client, phone, true);
    if (existing) {
      if (existing.account_status !== "active") {
        await client.query("COMMIT");
        return null;
      }
      if (password !== undefined) await setPhoneAccountPassword(client, existing.id, phone, password);
      await client.query("COMMIT");
      return { id: existing.id, name: existing.display_name, phone };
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
    if (password !== undefined) await setPhoneAccountPassword(client, user.id, phone, password);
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
    const existing = await client.query<{ user_id: string; account_status: string }>(
      `SELECT identity.user_id, users.account_status
         FROM auth_identities identity
         JOIN app_users users ON users.id = identity.user_id
        WHERE identity.provider = 'google' AND identity.provider_subject = $1`,
      [subject],
    );
    if (existing.rows[0]) {
      if (existing.rows[0].account_status !== "active") {
        await client.query("COMMIT");
        return existing.rows[0].user_id;
      }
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

/** Gives an account a temporary password (the admin's, or a random one); they choose their own at the next sign-in. */
export async function resetAccountPasswordByAdmin(userId: string, chosen?: string): Promise<string> {
  if (chosen !== undefined && (chosen.length < 12 || chosen.length > 128)) {
    throw new Error("Choose a temporary password between 12 and 128 characters.");
  }
  const temporaryPassword = chosen ?? randomBytes(24).toString("base64url");
  const passwordHash = await hashPassword(temporaryPassword);
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const account = await client.query<{
      email: string | null;
      phone: string | null;
      phoneVerifiedAt: Date | null;
      accountStatus: string;
    }>(
      `SELECT profiles.email, profiles.phone_e164 AS phone,
              profiles.phone_verified_at AS "phoneVerifiedAt",
              users.account_status AS "accountStatus"
         FROM app_users users
         LEFT JOIN customer_profiles profiles ON profiles.user_id = users.id
        WHERE users.id = $1
        FOR UPDATE OF users`,
      [userId],
    );
    const user = account.rows[0];
    if (!user || user.accountStatus === "deleted") {
      await client.query("ROLLBACK");
      throw new Error("This account cannot have its password reset.");
    }

    const currentIdentity = await client.query<{ provider_subject: string }>(
      `SELECT provider_subject FROM auth_identities
        WHERE user_id = $1 AND provider = 'email_password'
        FOR UPDATE`,
      [userId],
    );
    const login = currentIdentity.rows[0]?.provider_subject ||
      user.email?.trim().toLowerCase() ||
      (user.phoneVerifiedAt ? user.phone : null);
    if (!login) {
      await client.query("ROLLBACK");
      throw new Error("This account needs an email or verified phone number before a password can be set.");
    }

    const conflictingIdentity = await client.query(
      `SELECT 1 FROM auth_identities
        WHERE provider = 'email_password' AND provider_subject = $1 AND user_id <> $2`,
      [login, userId],
    );
    if (conflictingIdentity.rowCount) {
      await client.query("ROLLBACK");
      throw new Error("The account login identifier is already linked to another account.");
    }

    const savedIdentity = await client.query(
      `INSERT INTO auth_identities
         (user_id, provider, provider_subject, email, phone_e164, password_hash)
       VALUES ($1, 'email_password', $2, $3, $4, $5)
       ON CONFLICT (provider, provider_subject)
       DO UPDATE SET password_hash = EXCLUDED.password_hash
        WHERE auth_identities.user_id = EXCLUDED.user_id`,
      [userId, login, user.email, user.phoneVerifiedAt ? user.phone : null, passwordHash],
    );
    if (!savedIdentity.rowCount) {
      await client.query("ROLLBACK");
      throw new Error("The account login identifier is already linked to another account.");
    }
    await client.query(
      "UPDATE app_users SET must_change_password = true, updated_at = now() WHERE id = $1",
      [userId],
    );
    await client.query("COMMIT");
    return temporaryPassword;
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
